// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * 69n: the editor's service worker's `push` and `notificationclick`
 * handlers (`public/sw-push.js`), in a sandbox: what each message shows,
 * a timer whose page is in front and still rings it (nothing shown), one
 * that alerts until it is stopped, and where a tap goes.
 */
const PUSH_JS = readFileSync(
  path.resolve(
    __dirname,
    "../websites/recipe-website/editor/public/sw-push.js",
  ),
  "utf8",
);
const ORIGIN = "https://recipes.example";

interface FakeClient {
  url: string;
  focused?: boolean;
  visibilityState?: "visible" | "hidden";
  /** What the page answers "timer-ringing?" with; undefined: no answer. */
  ringing?: boolean;
  focus: ReturnType<typeof vi.fn>;
  navigate?: ReturnType<typeof vi.fn>;
  postMessage: (message: unknown, ports: MessagePort[]) => void;
  asked: unknown[];
  told: unknown[];
}

function client(
  url: string,
  over: Partial<
    Omit<FakeClient, "focus" | "postMessage" | "asked" | "told">
  > = {},
): FakeClient {
  const fake: FakeClient = {
    url: ORIGIN + url,
    visibilityState: "hidden",
    focused: false,
    ...over,
    asked: [],
    told: [],
    focus: vi.fn(async () => fake),
    postMessage(message, ports) {
      if (!ports) {
        fake.told.push(message);
        return;
      }
      fake.asked.push(message);
      if (fake.ringing !== undefined) {
        ports[0].postMessage({ ringing: fake.ringing });
      }
    },
  };
  return fake;
}

type Answer = (call: {
  url: string;
  method?: string;
  body: unknown;
  signal?: AbortSignal;
}) => Promise<Response> | Response;

function loadWorker(
  windows: FakeClient[] = [],
  answer: Answer = () => Response.json({}),
) {
  const listeners = new Map<string, (event: unknown) => void>();
  const shown: { title: string; options: Record<string, unknown> }[] = [];
  const opened: string[] = [];
  /* What is on the phone now, by tag; `close` as the browser's. */
  const showing = new Map<
    string,
    { tag: string; data: unknown; close: () => void }
  >();
  const heard = new Map<string, Response>();
  const cache = {
    keys: async () => [...heard.keys()],
    match: async (key: string) => heard.get(key)?.clone(),
    put: async (key: string, value: Response) => void heard.set(key, value),
    delete: async (key: string) => heard.delete(key),
  };
  const fetched: { url: string; method?: string; body: unknown }[] = [];
  const self = {
    caches: { open: async () => cache },
    fetch: vi.fn(
      async (
        url: string,
        init: { method?: string; body?: string; signal?: AbortSignal },
      ) => {
        const call = {
          url,
          ...(init.method ? { method: init.method } : {}),
          body: init.body && JSON.parse(init.body),
        };
        fetched.push(call);
        return answer({ ...call, signal: init.signal });
      },
    ),
    location: { origin: ORIGIN, href: `${ORIGIN}/sw.js?build=b1` },
    addEventListener: (type: string, fn: (event: unknown) => void) =>
      listeners.set(type, fn),
    registration: {
      showNotification: vi.fn(
        async (title: string, options: Record<string, unknown>) => {
          shown.push({ title, options });
          const tag = options.tag as string | undefined;
          if (tag) {
            const one = {
              tag,
              data: options.data,
              close: () => {
                if (showing.get(tag) === one) showing.delete(tag);
              },
            };
            showing.set(tag, one);
          }
        },
      ),
      getNotifications: async ({ tag }: { tag?: string } = {}) =>
        [...showing.values()].filter((one) => !tag || one.tag === tag),
      pushManager: {
        getSubscription: async () => ({ endpoint: "https://push.example/me" }),
      },
    },
    clients: {
      matchAll: vi.fn(async () => windows),
      openWindow: vi.fn(async (url: string) => {
        opened.push(url);
        return null;
      }),
    },
  };
  const context = vm.createContext({
    self,
    URL,
    MessageChannel,
    setTimeout,
    clearTimeout,
    AbortController,
    Promise,
    Response,
    Date,
    JSON,
    console,
  });
  vm.runInContext(PUSH_JS, context);

  async function push(data: unknown) {
    const pending: Promise<unknown>[] = [];
    listeners.get("push")!({
      data:
        data === undefined
          ? null
          : {
              json: () => {
                if (typeof data === "string") return JSON.parse(data);
                return data;
              },
            },
      waitUntil: (p: Promise<unknown>) => pending.push(p),
    });
    await Promise.all(pending);
  }

  async function click(data: unknown, action = "", tag = "") {
    const pending: Promise<unknown>[] = [];
    const close = vi.fn(() => {
      if (showing.get(tag)?.data === data) showing.delete(tag);
    });
    listeners.get("notificationclick")!({
      action,
      notification: { tag, data, close },
      waitUntil: (p: Promise<unknown>) => pending.push(p),
    });
    await Promise.all(pending);
    return close;
  }

  async function swipe(data: unknown, tag = "") {
    const pending: Promise<unknown>[] = [];
    listeners.get("notificationclose")!({
      notification: { tag, data },
      waitUntil: (p: Promise<unknown>) => pending.push(p),
    });
    await Promise.all(pending);
  }

  /** What a page posts to the worker. */
  async function tell(data: unknown) {
    const pending: Promise<unknown>[] = [];
    listeners.get("message")!({
      data,
      waitUntil: (p: Promise<unknown>) => pending.push(p),
    });
    await Promise.all(pending);
  }

  return { push, click, swipe, tell, shown, showing, fetched, opened, self };
}

const timerPush = {
  v: 1,
  kind: "timers",
  title: "Timer done: Step 5 · 25 minutes",
  body: "Onion Soup",
  url: "/recipe/onion-soup?cook=1",
  tag: "timer:/recipe/onion-soup:step-5-0",
  timer: "step-5-0",
};

describe("push", () => {
  it("shows a timer with its vibration, tag and link", async () => {
    const worker = loadWorker();
    await worker.push(timerPush);
    expect(worker.shown).toHaveLength(1);
    const [{ title, options }] = worker.shown;
    expect(title).toBe("Timer done: Step 5 · 25 minutes");
    expect(options).toMatchObject({
      body: "Onion Soup",
      tag: "timer:/recipe/onion-soup:step-5-0",
      renotify: true,
      requireInteraction: true,
      vibrate: [400, 150, 400, 150, 400],
      data: { url: "/recipe/onion-soup?cook=1", kind: "timers" },
    });
  });

  it("shows nothing when the recipe in front still rings the timer itself", async () => {
    const page = client("/recipe/onion-soup", {
      focused: true,
      visibilityState: "visible",
      ringing: true,
    });
    const worker = loadWorker([page]);
    await worker.push(timerPush);
    expect(worker.shown).toHaveLength(0);
    expect(page.asked).toEqual([
      {
        type: "timer-ringing?",
        timer: "step-5-0",
        url: "/recipe/onion-soup?cook=1",
      },
    ]);
  });

  it("shows it when the page in front lost the timer (reloaded since)", async () => {
    const page = client("/recipe/onion-soup", {
      focused: true,
      visibilityState: "visible",
      ringing: false,
    });
    const worker = loadWorker([page]);
    await worker.push(timerPush);
    expect(worker.shown).toHaveLength(1);
  });

  it("shows it when the page in front doesn't answer in time", async () => {
    const page = client("/recipe/onion-soup", {
      focused: true,
      visibilityState: "visible",
    });
    const worker = loadWorker([page]);
    await worker.push(timerPush);
    expect(page.asked).toHaveLength(1);
    expect(worker.shown).toHaveLength(1);
  });

  it("asks the window in front, whatever page it shows (70c), and no other", async () => {
    const behind = client("/recipe/onion-soup", { ringing: true });
    const elsewhere = client("/shopping", {
      focused: true,
      visibilityState: "visible",
      ringing: true,
    });
    const rung = loadWorker([behind, elsewhere]);
    await rung.push(timerPush);
    expect(rung.shown).toHaveLength(0);
    expect(behind.asked).toEqual([]);
    expect(elsewhere.asked).toHaveLength(1);
    /* None in front: the notification. */
    const alone = loadWorker([behind]);
    await alone.push(timerPush);
    expect(alone.shown).toHaveLength(1);
  });

  it("shows an import and the curator's count even with the page in front", async () => {
    const page = client("/curator", {
      focused: true,
      visibilityState: "visible",
    });
    const worker = loadWorker([page]);
    await worker.push({
      v: 1,
      kind: "curator",
      title: "3 waiting on you",
      url: "/curator",
      tag: "curator-waiting",
    });
    await worker.push({
      v: 1,
      kind: "imports",
      title: "Imported Onion Soup",
      url: "/recipe/onion-soup",
    });
    expect(worker.shown.map((n) => n.title)).toEqual([
      "3 waiting on you",
      "Imported Onion Soup",
    ]);
    expect(worker.shown[0].options.vibrate).toBeUndefined();
    expect(worker.shown[1].options.tag).toBeUndefined();
  });

  it("shows a plain notification for a push it can't read, and keeps links on this editor", async () => {
    const worker = loadWorker();
    await worker.push(undefined);
    await worker.push({ title: "Imported", url: "https://evil.example/x" });
    expect(worker.shown[0]).toMatchObject({
      title: "Recipe editor",
      options: {
        data: { url: "/" },
        /* Android's status bar keeps a picture's shape alone. */
        badge: "/icons/badge-96.png",
      },
    });
    expect(worker.shown[1].options.data).toEqual({ url: "/", kind: "unknown" });
  });
});

describe("a timer that rings until it is stopped", () => {
  const ringing = { ...timerPush, run: "1766577600000", keepRinging: true };
  const data = {
    url: "/recipe/onion-soup?cook=1",
    kind: "timers",
    timer: "step-5-0",
    run: "1766577600000",
  };
  const heard = {
    type: "timer-heard",
    timer: "step-5-0",
    url: "/recipe/onion-soup?cook=1",
    run: "1766577600000",
  };

  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("alerts three times a push, with a Stop button, inside Chrome's 90 seconds", async () => {
    const worker = loadWorker();
    const pushed = worker.push(ringing);
    await vi.advanceTimersByTimeAsync(0);
    expect(worker.shown).toHaveLength(1);
    expect(worker.shown[0].options).toMatchObject({
      renotify: true,
      actions: [{ action: "stop", title: "Stop" }],
      data,
    });
    await vi.advanceTimersByTimeAsync(20_000);
    await pushed;
    expect(worker.shown).toHaveLength(3);
  });

  it("Stop ends it: the page, the editor, and a push already on its way", async () => {
    const page = client("/shopping");
    const worker = loadWorker([page]);
    const pushed = worker.push(ringing);
    await vi.advanceTimersByTimeAsync(0);
    worker.showing.clear();
    const close = await worker.click(data, "stop");
    expect(close).toHaveBeenCalled();
    expect(worker.opened).toEqual([]);
    expect(page.focus).not.toHaveBeenCalled();
    expect(page.told).toEqual([{ ...heard, gone: true }]);
    expect(worker.fetched).toEqual([
      {
        url: "/api/push/timer",
        method: "DELETE",
        body: {
          endpoint: "https://push.example/me",
          timer: "step-5-0",
          url: "/recipe/onion-soup?cook=1",
          run: "1766577600000",
          gone: true,
        },
      },
    ]);
    await vi.advanceTimersByTimeAsync(20_000);
    await pushed;
    await worker.push(ringing);
    expect(worker.shown).toHaveLength(1);
    /* The editor hadn't heard: told again. */
    expect(worker.fetched).toHaveLength(2);
    /* The same timer started again is another run. */
    void worker.push({ ...ringing, run: "1766577700000" });
    await vi.advanceTimersByTimeAsync(0);
    expect(worker.shown).toHaveLength(2);
  });

  it("a swipe ends it too, and a tap opens the recipe with it quiet", async () => {
    const page = client("/recipe/onion-soup");
    const worker = loadWorker([page]);
    await worker.swipe(data);
    await worker.click(data);
    expect(page.told).toEqual([
      { ...heard, gone: false },
      { ...heard, gone: false },
    ]);
    expect(page.focus).toHaveBeenCalledTimes(1);
    /* Another alert, swiped away, is nobody's timer. */
    await worker.swipe({ url: "/curator", kind: "curator" });
    expect(page.told).toHaveLength(2);
  });

  it("stops alerting once the page in front closed the notification", async () => {
    const worker = loadWorker();
    const pushed = worker.push(ringing);
    await vi.advanceTimersByTimeAsync(0);
    worker.showing.clear();
    await vi.advanceTimersByTimeAsync(20_000);
    await pushed;
    expect(worker.shown).toHaveLength(1);
  });

  it("goes quiet when it was stopped on another screen", async () => {
    let rings = true;
    const worker = loadWorker([], ({ body }) =>
      Response.json((body as { rings?: boolean }).rings ? { rings } : {}),
    );
    const pushed = worker.push(ringing);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(worker.shown).toHaveLength(2);
    expect(worker.fetched).toMatchObject([
      { method: "POST", body: { timer: "step-5-0", run: ringing.run } },
    ]);
    rings = false;
    await vi.advanceTimersByTimeAsync(10_000);
    await pushed;
    expect(worker.shown).toHaveLength(2);
    expect(worker.showing.size).toBe(0);
  });
});

describe("+5 min on a timer's alert", () => {
  const T0 = Date.UTC(2026, 11, 25, 0, 14, 0);
  const FIVE = 5 * 60_000;
  const run = String(T0 - 2000);
  const next = String(T0 + FIVE);
  const tag = timerPush.tag;
  const ringing = {
    ...timerPush,
    run,
    label: "Step 5 · 25 minutes",
    recipe: "Onion Soup",
    keepRinging: true,
  };
  const moved = {
    type: "timer-heard",
    timer: "step-5-0",
    url: "/recipe/onion-soup?cook=1",
    run,
    gone: false,
    next,
  };
  const added: Answer = ({ body }) =>
    Response.json({ scheduled: true, run: (body as { run?: string }).run });

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** A worker with the alert showing, its ring loop still going. */
  async function rung(windows: FakeClient[], answer: Answer) {
    const worker = loadWorker(windows, answer);
    const looping = worker.push(ringing);
    await vi.advanceTimersByTimeAsync(0);
    const data = worker.shown[0].options.data;
    return { worker, looping, data };
  }

  it("is beside Stop, and alone on a timer that alerts once", async () => {
    const { worker } = await rung([], added);
    expect(worker.shown[0].options.actions).toEqual([
      { action: "stop", title: "Stop" },
      { action: "more", title: "+5 min" },
    ]);
    const once = loadWorker();
    await once.push({ ...ringing, keepRinging: false });
    expect(once.shown[0].options.actions).toEqual([
      { action: "more", title: "+5 min" },
    ]);
  });

  it("moves the timer on the editor, then the page, and says when it rings", async () => {
    const page = client("/shopping");
    const { worker, looping, data } = await rung([page], added);
    await worker.click(data, "more", tag);
    expect(worker.fetched).toEqual([
      {
        url: "/api/push/timer",
        method: "POST",
        body: {
          endpoint: "https://push.example/me",
          timer: "step-5-0",
          url: "/recipe/onion-soup?cook=1",
          label: "Step 5 · 25 minutes",
          recipe: "Onion Soup",
          keepRinging: true,
          run: next,
          from: run,
          was: [],
          remainingMs: FIVE,
        },
      },
    ]);
    expect(page.told).toEqual([moved]);
    expect(page.focus).not.toHaveBeenCalled();
    expect(worker.opened).toEqual([]);
    expect(worker.shown).toHaveLength(2);
    const { title, options } = worker.shown[1];
    expect(title).toMatch(/^Onion Soup rings at \d{1,2}:\d{2}/);
    expect(options).toMatchObject({
      body: "Step 5 · 25 minutes",
      tag,
      silent: true,
    });
    /* Chrome refuses a silent notification that vibrates. */
    expect(options.vibrate).toBeUndefined();

    /* The old alert's rounds, and a push of it already on its way, are over;
       the note of the new time stays. */
    await vi.advanceTimersByTimeAsync(20_000);
    await looping;
    await worker.push(ringing);
    expect(worker.shown).toHaveLength(2);
    expect(worker.showing.has(tag)).toBe(true);
    /* Swiping that note away stops nothing. */
    await worker.swipe(options.data, tag);
    expect(page.told).toHaveLength(1);
    /* The new run rings, and can be given five more. */
    void worker.push({ ...ringing, run: next, was: [run] });
    await vi.advanceTimersByTimeAsync(0);
    expect(worker.shown).toHaveLength(3);
    await worker.click(worker.shown[2].options.data, "more", tag);
    expect(page.told.at(-1)).toMatchObject({ run: next, was: [run] });
  });

  it("adds five once however often it is tapped", async () => {
    const page = client("/shopping");
    const { worker, data } = await rung([page], added);
    await Promise.all([
      worker.click(data, "more", tag),
      worker.click(data, "more", tag),
    ]);
    await worker.click(data, "more", tag);
    expect(worker.fetched).toHaveLength(1);
    expect(page.told).toHaveLength(1);
  });

  it("shows no note over a window in front, which counts itself", async () => {
    const page = client("/recipe/onion-soup", {
      focused: true,
      visibilityState: "visible",
      ringing: false,
    });
    const { worker, data } = await rung([page], added);
    await worker.click(data, "more", tag);
    expect(page.told).toEqual([moved]);
    expect(worker.shown).toHaveLength(1);
  });

  it("says so when the editor can't be reached, and moves nothing", async () => {
    const page = client("/shopping");
    let away = true;
    const { worker, looping, data } = await rung([page], (call) => {
      if (!away) return added(call);
      /* As a phone off the home network: no answer at all. */
      return new Promise((_, reject) =>
        call.signal!.addEventListener("abort", () =>
          reject(new Error("aborted")),
        ),
      );
    });
    const tapped = worker.click(data, "more", tag);
    await vi.advanceTimersByTimeAsync(8000);
    await tapped;
    const trouble = "Couldn't add 5 minutes: the editor can't be reached.";
    expect(page.told).toEqual([]);
    expect(worker.shown).toHaveLength(2);
    expect(worker.shown[1]).toMatchObject({
      title: ringing.title,
      options: {
        body: trouble,
        tag,
        renotify: true,
        actions: [
          { action: "stop", title: "Stop" },
          { action: "more", title: "+5 min" },
        ],
      },
    });
    /* It rings on, still saying so: the first alert's rounds and the next push. */
    await vi.advanceTimersByTimeAsync(20_000);
    await looping;
    void worker.push(ringing);
    await vi.advanceTimersByTimeAsync(0);
    expect(worker.shown.slice(2).map(({ options }) => options.body)).toEqual(
      worker.shown.slice(2).map(() => trouble),
    );
    expect(worker.shown.length).toBeGreaterThan(2);

    /* Back home, the same button works. */
    away = false;
    await worker.click(worker.shown.at(-1)!.options.data, "more", tag);
    expect(page.told).toHaveLength(1);
    expect(worker.shown.at(-1)!.title).toMatch(/^Onion Soup rings at/);
  });

  it("stays stopped when the lost answer was a yes", async () => {
    const { worker, data } = await rung([], ({ method }) =>
      method === "POST"
        ? Promise.reject(new Error("the answer never came"))
        : Response.json({}),
    );
    await worker.click(data, "more", tag);
    await worker.click(data, "stop", tag);
    const before = worker.shown.length;
    await worker.push({ ...ringing, run: next, was: [run] });
    expect(worker.shown).toHaveLength(before);
    /* That run is taken back from the editor too. */
    expect(worker.fetched.at(-1)).toMatchObject({
      method: "DELETE",
      body: { run: next },
    });
  });

  it("asks for a sign-in, points to the app, or leaves a timer moved since", async () => {
    const outcomes: [Response, string | undefined][] = [
      [
        Response.json({}, { status: 401 }),
        "Couldn't add 5 minutes: sign in to the editor first.",
      ],
      [
        Response.json({ scheduled: false, reason: "timers-off" }),
        "Couldn't add 5 minutes. Open the app to add them there.",
      ],
      [Response.json({ scheduled: false, reason: "moved" }), undefined],
    ];
    for (const [response, body] of outcomes) {
      const { worker, data } = await rung([], () => response);
      await worker.click(data, "more", tag);
      expect(worker.shown[1]?.options.body).toBe(body);
    }
  });
});

describe("a timer still counting, once the app is left", () => {
  const T0 = new Date(2026, 11, 25, 18, 20).getTime();
  const MINUTE = 60_000;
  const run = String(T0 + 22 * MINUTE);
  const rice = {
    timer: "own-1",
    url: "/",
    label: "Rice",
    run,
    keepRinging: true,
    lost: false,
  };
  const tag = "timer:/:own-1";
  const step = {
    ...rice,
    timer: "step-5-0",
    url: "/recipe/onion-soup?cook=1",
    label: "Step 5 · 25 minutes",
    recipe: "Onion Soup",
  };
  const counting = (...timers: object[]) => ({
    type: "timer-counting",
    timers,
  });
  const added: Answer = ({ body }) =>
    Response.json({ scheduled: true, run: (body as { run?: string }).run });

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("is a silent note each, with when it rings and both buttons", async () => {
    const worker = loadWorker();
    await worker.tell(
      counting(
        rice,
        step,
        {
          ...step,
          timer: "step-6-0",
          recipe: "The Best Chocolate Chip Cookies",
        },
        { ...rice, timer: "own-2", run: String(T0 + 20 * 60 * MINUTE) },
      ),
    );
    expect(
      worker.shown.map(({ title, options }) => [title, options.body]),
    ).toEqual([
      ["Rice rings at 6:42 PM", ""],
      ["Onion Soup rings at 6:42 PM", "Step 5 · 25 minutes"],
      [
        "The Best Chocolate Chip… rings at 6:42 PM",
        "Step 5 · 25 minutes · The Best Chocolate Chip Cookies",
      ],
      ["Rice rings at 2:20 PM on Saturday", ""],
    ]);
    const [{ options }] = worker.shown;
    expect(options).toMatchObject({
      tag,
      silent: true,
      actions: [
        { action: "stop", title: "Stop" },
        { action: "more", title: "+5 min" },
      ],
    });
    /* Chrome refuses a silent one that vibrates; the same tag stays quiet. */
    expect(options.vibrate).toBeUndefined();
    expect(options.renotify).toBeUndefined();
    /* The tag its alert has (`timerMessage`). */
    expect(worker.shown[1].options.tag).toBe(timerPush.tag);
  });

  it("gives way to the alert, and never takes its place", async () => {
    const worker = loadWorker();
    await worker.tell(counting(rice));
    vi.setSystemTime(T0 + 22 * MINUTE - 500);
    void worker.push({ ...timerPush, ...rice, tag });
    await vi.advanceTimersByTimeAsync(0);
    expect(worker.shown).toHaveLength(2);
    expect(worker.shown[1].options).toMatchObject({ tag, renotify: true });
    await worker.tell(counting(rice));
    vi.setSystemTime(T0 + 23 * MINUTE);
    await worker.tell(counting(rice));
    expect(worker.shown).toHaveLength(2);
  });

  it("goes when the page in front rings the timer itself", async () => {
    const page = client("/", {
      focused: true,
      visibilityState: "visible",
      ringing: true,
    });
    const worker = loadWorker([page]);
    await worker.tell(counting(rice));
    await worker.push({ ...timerPush, ...rice, tag });
    expect(worker.shown).toHaveLength(1);
    expect(worker.showing.size).toBe(0);
  });

  it("a tap opens the app and leaves it; a swipe stops nothing", async () => {
    const page = client("/recipe/onion-soup");
    const worker = loadWorker([page]);
    await worker.tell(counting(step));
    const { data } = worker.shown[0].options;
    const close = await worker.click(data, "", timerPush.tag);
    expect(close).not.toHaveBeenCalled();
    expect(page.focus).toHaveBeenCalled();
    await worker.swipe(data, timerPush.tag);
    expect(page.told).toEqual([]);
    expect(worker.fetched).toEqual([]);
  });

  it("Stop takes the timer off the page and the editor", async () => {
    const page = client("/shopping");
    const worker = loadWorker([page]);
    await worker.tell(counting(rice));
    await worker.click(worker.shown[0].options.data, "stop", tag);
    expect(page.told).toEqual([
      { type: "timer-heard", timer: "own-1", url: "/", run, gone: true },
    ]);
    expect(worker.fetched).toMatchObject([{ method: "DELETE", body: { run } }]);
    /* A page that slept through it asks for the note again. */
    await worker.tell(counting(rice));
    expect(worker.shown).toHaveLength(1);
  });

  it("+5 min adds to its end, not to now, as often as it is asked", async () => {
    const page = client("/shopping");
    const worker = loadWorker([page], added);
    await worker.tell(counting(rice));
    await worker.click(worker.shown[0].options.data, "more", tag);
    const next = String(T0 + 27 * MINUTE);
    expect(worker.fetched).toMatchObject([
      { body: { run: next, from: run, remainingMs: 27 * MINUTE } },
    ]);
    expect(page.told).toMatchObject([{ run, gone: false, next }]);
    expect(worker.shown[1].title).toBe("Rice rings at 6:47 PM");
    await worker.click(worker.shown[1].options.data, "more", tag);
    expect(worker.fetched.at(-1)).toMatchObject({
      body: { run: String(T0 + 32 * MINUTE), from: next, was: [run] },
    });
    expect(worker.shown[2].title).toBe("Rice rings at 6:52 PM");
  });

  it("+5 min with the editor out of reach leaves the time and says so", async () => {
    const worker = loadWorker([], () => Promise.reject(new Error("away")));
    await worker.tell(counting({ ...rice, lost: true }));
    expect(worker.shown[0].options.body).toBe(
      "Rings only while the app is open.",
    );
    await worker.click(worker.shown[0].options.data, "more", tag);
    expect(worker.shown[1]).toMatchObject({
      title: "Rice rings at 6:42 PM",
      options: {
        body: "Couldn't add 5 minutes: the editor can't be reached.",
        silent: true,
      },
    });
    /* Its alert doesn't say so again. */
    vi.setSystemTime(T0 + 22 * MINUTE);
    void worker.push({ ...timerPush, ...rice, tag });
    await vi.advanceTimersByTimeAsync(0);
    expect(worker.shown[2].options.body).toBe("Onion Soup");
  });

  it("rings when the page says so, for a timer no push will come for", async () => {
    const worker = loadWorker();
    await worker.tell(counting({ ...step, lost: true }));
    vi.setSystemTime(T0 + 22 * MINUTE);
    void worker.tell({ type: "timer-done", timer: { ...step, lost: true } });
    await vi.advanceTimersByTimeAsync(0);
    expect(worker.shown[1]).toMatchObject({
      title: "Timer done: Step 5 · 25 minutes",
      options: { body: "Onion Soup", tag: timerPush.tag, renotify: true },
    });
    await vi.advanceTimersByTimeAsync(20_000);
    expect(worker.shown).toHaveLength(4);
  });

  it("leaves a note that says so already, and puts back one that went", async () => {
    const worker = loadWorker();
    const other = { ...rice, timer: "own-2", label: "Beans" };
    await worker.tell(counting(rice, other));
    await worker.tell(counting(rice, other));
    expect(worker.shown).toHaveLength(2);
    /* "Clear all", or a swipe: only the ones gone come back. */
    worker.showing.delete(tag);
    await worker.tell(counting(rice, other));
    expect(worker.shown.map(({ title }) => title)).toEqual([
      "Rice rings at 6:42 PM",
      "Beans rings at 6:42 PM",
      "Rice rings at 6:42 PM",
    ]);
    expect(worker.showing.size).toBe(2);
  });

  it("with the app in view on a computer, only puts right what is there", async () => {
    const worker = loadWorker();
    const update = (timer: object) => ({ ...counting(timer), update: true });
    await worker.tell(update(rice));
    expect(worker.shown).toEqual([]);
    await worker.tell(counting({ ...rice, lost: true }));
    await worker.tell(update({ ...rice, lost: true }));
    expect(worker.shown).toHaveLength(1);
    await worker.tell(update(rice));
    expect(worker.shown[1].options.body).toBe("");
  });

  it("shows nothing for what isn't a timer", async () => {
    const worker = loadWorker();
    await worker.tell(null);
    await worker.tell({ type: "skip-waiting" });
    await worker.tell(counting({}, { ...rice, run: "soon" }));
    await worker.tell({ type: "timer-done" });
    expect(worker.shown).toEqual([]);
  });
});

describe("import and curator alerts", () => {
  const imported = {
    v: 1,
    kind: "imports",
    title: "Imported Onion Soup",
    url: "/recipe/onion-soup",
    tag: "import:01JOB",
    image: "/image/uploads/recipe/onion-soup/uploads/a.jpg/a-w640q75.webp",
    at: 1000,
  };

  it("shows the recipe's photo, once it has loaded", async () => {
    const worker = loadWorker();
    await worker.push(imported);
    expect(worker.shown[0].options.image).toBe(imported.image);
    expect(worker.fetched[0].url).toBe(imported.image);
  });

  it("goes without a photo that is missing, slow or not one of ours", async () => {
    const gone = loadWorker([], () => new Response("", { status: 404 }));
    await gone.push(imported);
    expect(gone.shown[0].options.image).toBeUndefined();

    const other = loadWorker();
    await other.push({ ...imported, image: "https://evil.example/x.png" });
    expect(other.shown[0].options.image).toBeUndefined();
    expect(other.fetched).toEqual([]);

    vi.useFakeTimers();
    try {
      const away = loadWorker(
        [],
        ({ signal }) =>
          new Promise((_, reject) =>
            signal!.addEventListener("abort", () => reject(new Error("off"))),
          ),
      );
      const pushed = away.push(imported);
      await vi.advanceTimersByTimeAsync(3000);
      await pushed;
      expect(away.shown[0].options.image).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it("tells the editor one was opened or swiped away", async () => {
    const worker = loadWorker();
    const data = { url: "/recipe/onion-soup", kind: "imports", at: 1000 };
    await worker.click(data, "", "import:01JOB");
    await worker.swipe(data, "import:01JOB");
    const seen = {
      url: "/api/push/seen",
      method: "POST",
      body: { seen: [{ tag: "import:01JOB", at: 1000 }] },
    };
    expect(worker.fetched).toEqual([seen, seen]);
  });

  it("closes the ones seen on another device with the next alert", async () => {
    const worker = loadWorker();
    const { image: _image, ...plain } = imported;
    await worker.push(plain);
    await worker.push({ ...plain, tag: "import:02JOB" });
    await worker.push({
      v: 1,
      kind: "curator",
      title: "3 waiting on you",
      url: "/curator",
      tag: "curator-waiting",
      at: 3000,
      /* An older count of the curator's was seen, not this one. */
      seen: [
        { tag: "import:01JOB", at: 1000 },
        { tag: "curator-waiting", at: 2000 },
      ],
    });
    expect([...worker.showing.keys()]).toEqual([
      "import:02JOB",
      "curator-waiting",
    ]);
  });
});

describe("notificationclick", () => {
  it("brings a timer's recipe page forward as it is", async () => {
    const page = client("/recipe/onion-soup");
    page.navigate = vi.fn();
    const worker = loadWorker([client("/shopping"), page]);
    const close = await worker.click({
      url: "/recipe/onion-soup?cook=1",
      kind: "timers",
    });
    expect(close).toHaveBeenCalled();
    expect(page.focus).toHaveBeenCalled();
    expect(page.navigate).not.toHaveBeenCalled();
    expect(worker.opened).toEqual([]);
  });

  it("opens a timer's recipe in a new window when it isn't open", async () => {
    const other = client("/recipe/other-pie");
    other.navigate = vi.fn();
    const worker = loadWorker([other]);
    await worker.click({ url: "/recipe/onion-soup?cook=1", kind: "timers" });
    expect(other.navigate).not.toHaveBeenCalled();
    expect(other.focus).not.toHaveBeenCalled();
    expect(worker.opened).toEqual(["/recipe/onion-soup?cook=1"]);
  });

  it("brings any window forward for a timer no recipe started", async () => {
    const shopping = client("/shopping");
    shopping.navigate = vi.fn();
    const worker = loadWorker([shopping]);
    await worker.click({ url: "/", kind: "timers" });
    expect(shopping.focus).toHaveBeenCalled();
    expect(shopping.navigate).not.toHaveBeenCalled();
    expect(worker.opened).toEqual([]);
  });

  it("focuses an alert's page only when a window is on exactly that link", async () => {
    const recipe = client("/recipe/onion-soup");
    const worker = loadWorker([client("/shopping"), recipe]);
    await worker.click({ url: "/recipe/onion-soup", kind: "imports" });
    expect(recipe.focus).toHaveBeenCalled();
    expect(worker.opened).toEqual([]);
  });

  it("never takes a window in use somewhere else: an alert opens a new one", async () => {
    const shopping = client("/shopping");
    shopping.navigate = vi.fn();
    const sameRecipeOtherSearch = client("/recipe/onion-soup?cook=1");
    sameRecipeOtherSearch.navigate = vi.fn();
    const worker = loadWorker([shopping, sameRecipeOtherSearch]);
    await worker.click({ url: "/recipe/onion-soup", kind: "imports" });
    await worker.click({ url: "/jobs/01JOB", kind: "imports" });
    expect(shopping.navigate).not.toHaveBeenCalled();
    expect(sameRecipeOtherSearch.navigate).not.toHaveBeenCalled();
    expect(shopping.focus).not.toHaveBeenCalled();
    expect(sameRecipeOtherSearch.focus).not.toHaveBeenCalled();
    expect(worker.opened).toEqual(["/recipe/onion-soup", "/jobs/01JOB"]);
  });

  it("focuses the curator when it is open, and opens it when not", async () => {
    const curator = client("/curator");
    let worker = loadWorker([curator]);
    await worker.click({ url: "/curator", kind: "curator" });
    expect(curator.focus).toHaveBeenCalled();
    expect(worker.opened).toEqual([]);
    worker = loadWorker([]);
    await worker.click({ url: "/curator", kind: "curator" });
    expect(worker.opened).toEqual(["/curator"]);
  });

  it("never opens another site", async () => {
    const worker = loadWorker([client("/shopping")]);
    await worker.click({ url: "https://evil.example/", kind: "imports" });
    expect(worker.opened).toEqual(["/"]);
  });
});

describe("a step to start", () => {
  /* Noon, by a clock that stands: a meal after midnight is said with its day,
   * so these failed for the last hour or so of every day. */
  const NOW = new Date(2026, 11, 26, 12).getTime();
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  const EAT = NOW + 60 * 60_000;
  const TAG = "dinner:boxing-day:rice/1";
  const dinner = {
    about: "boxing-day",
    key: "rice/1",
    steps: ["rice/1"],
    eat: EAT,
    what: "Rice Pilaf",
  };
  const rice = {
    v: 1,
    kind: "dinner",
    title: "Start Rice Pilaf now",
    body: "Simmer the rice for 45 minutes.",
    url: "/group/boxing-day?mode=cook",
    tag: TAG,
    dinner,
  };
  const time = (ms: number) =>
    new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const state = (over = {}) => ({
    about: "boxing-day",
    at: 1120,
    eat: EAT + 10 * 60_000,
    started: {},
    ...over,
  });
  const press = async (
    worker: ReturnType<typeof loadWorker>,
    action: string,
  ) => {
    const { data } = worker.showing.get(TAG)!;
    await worker.click(data, action, TAG);
  };

  it("says what to start and when it is eaten, with both buttons", async () => {
    const worker = loadWorker();
    await worker.push(rice);
    const [{ title, options }] = worker.shown;
    expect(title).toBe("Start Rice Pilaf now");
    expect(options).toMatchObject({
      tag: TAG,
      silent: false,
      renotify: true,
      requireInteraction: true,
      actions: [
        { action: "started", title: "Started" },
        { action: "late", title: "10 min late" },
      ],
    });
    expect(options.body).toMatch(
      /^Simmer the rice for 45 minutes\.\nEat at \d/,
    );
    /* The oven's dial has nothing to tick. */
    await worker.push({ ...rice, dinner: { ...dinner, steps: [] } });
    expect(worker.shown[1].options.actions).toEqual([
      { action: "late", title: "10 min late" },
    ]);
  });

  it("10 min late tells the editor, the open pages and the phone", async () => {
    const page = client("/recipe/pie");
    const worker = loadWorker([page], () =>
      Response.json({ dinner: state({ next: EAT }) }),
    );
    await worker.push(rice);
    await worker.push({ ...rice, tag: "dinner:boxing-day:ham/2" });
    await worker.push({
      ...rice,
      tag: "dinner:other:ham/2",
      dinner: { ...dinner, about: "other" },
    });
    await press(worker, "late");
    expect(worker.fetched).toEqual([
      {
        url: "/api/push/dinner",
        method: "POST",
        body: {
          endpoint: "https://push.example/me",
          about: "boxing-day",
          eat: EAT,
          did: "late",
          key: "rice/1",
          steps: ["rice/1"],
        },
      },
    ]);
    expect(page.told).toEqual([
      { type: "dinner-heard", dinner: state({ next: EAT }) },
    ]);
    /* The meal's others go, to be said again; another meal's stays. */
    expect([...worker.showing.keys()].sort()).toEqual([
      TAG,
      "dinner:other:ham/2",
    ]);
    const { title, options } = worker.shown.at(-1)!;
    expect(title).toBe(`Moved: eat at ${time(EAT + 10 * 60_000)}`);
    expect(options).toMatchObject({
      silent: true,
      actions: [],
      body: `Rice Pilaf is at ${time(EAT)} now, and the rest moved with it.`,
    });
    /* Kept for a page opened later. */
    const cache = await worker.self.caches.open();
    const [key] = await cache.keys();
    expect(await (await cache.match(key))!.json()).toMatchObject({
      dinner: state({ next: EAT }),
    });
  });

  it("Started goes quietly, and a late start asks before anything moves", async () => {
    let late: object = {};
    const worker = loadWorker([], () => Response.json({ dinner: state(late) }));
    await worker.push(rice);
    await press(worker, "started");
    expect(worker.showing.size).toBe(0);
    expect(worker.shown).toHaveLength(1);

    late = { late: { minutes: 15, eat: EAT + 15 * 60_000 } };
    await worker.push(rice);
    await press(worker, "started");
    const { title, options } = worker.shown.at(-1)!;
    expect(title).toBe("About 15 min behind");
    expect(options).toMatchObject({
      silent: true,
      actions: [
        { action: "move", title: `Move to ${time(EAT + 15 * 60_000)}` },
        { action: "on-time", title: "Started on time" },
      ],
    });
    late = {};
    await press(worker, "move");
    /* With the time it was told, so the same tap twice moves it once. */
    expect(worker.fetched.at(-1)!.body).toMatchObject({
      did: "move",
      eat: EAT + 10 * 60_000,
    });
    expect(worker.shown.at(-1)!.title).toMatch(/^Moved: eat at /);
  });

  it.each([
    [
      "the editor out of reach",
      () => Promise.reject(new Error("offline")),
      /can't be reached/,
    ],
    ["signed out", () => Response.json({}, { status: 401 }), /sign in/],
    [
      "a meal no longer kept",
      () => Response.json({ dinner: null }),
      /time has changed/,
    ],
  ])("comes back saying why nothing was noted: %s", async (_, answer, why) => {
    const page = client("/recipe/pie");
    const worker = loadWorker([page], answer);
    await worker.push(rice);
    await press(worker, "late");
    expect(page.told).toEqual([]);
    const { title, options } = worker.shown.at(-1)!;
    expect(title).toBe("Start Rice Pilaf now");
    expect(options.body).toMatch(why);
    expect(options.actions).toHaveLength(2);
  });

  it("a tap opens the plan, or brings it forward, and says nothing", async () => {
    const worker = loadWorker();
    await worker.push(rice);
    await press(worker, "");
    expect(worker.opened).toEqual(["/group/boxing-day?mode=cook"]);
    expect(worker.fetched).toEqual([]);

    const plan = client("/group/boxing-day?mode=plan");
    const open = loadWorker([plan]);
    await open.push(rice);
    await press(open, "");
    expect(plan.focus).toHaveBeenCalled();
    expect(open.opened).toEqual([]);
  });
});
