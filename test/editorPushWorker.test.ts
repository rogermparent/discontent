// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, it, vi } from "vitest";

/*
 * 69n: the editor's service worker's `push` and `notificationclick`
 * handlers (`public/sw-push.js`), in a sandbox: what each message shows,
 * a timer whose page is in front and still rings it (nothing shown), and
 * where a tap goes.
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
}

function client(
  url: string,
  over: Partial<Omit<FakeClient, "focus" | "postMessage" | "asked">> = {},
): FakeClient {
  const fake: FakeClient = {
    url: ORIGIN + url,
    visibilityState: "hidden",
    focused: false,
    ...over,
    asked: [],
    focus: vi.fn(async () => fake),
    postMessage(message, ports) {
      fake.asked.push(message);
      if (fake.ringing !== undefined) {
        ports[0].postMessage({ ringing: fake.ringing });
      }
    },
  };
  return fake;
}

function loadWorker(windows: FakeClient[] = []) {
  const listeners = new Map<string, (event: unknown) => void>();
  const shown: { title: string; options: Record<string, unknown> }[] = [];
  const opened: string[] = [];
  const self = {
    location: { origin: ORIGIN, href: `${ORIGIN}/sw.js?build=b1` },
    addEventListener: (type: string, fn: (event: unknown) => void) =>
      listeners.set(type, fn),
    registration: {
      showNotification: vi.fn(
        async (title: string, options: Record<string, unknown>) => {
          shown.push({ title, options });
        },
      ),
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
    Promise,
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

  async function click(data: unknown) {
    const pending: Promise<unknown>[] = [];
    const close = vi.fn();
    listeners.get("notificationclick")!({
      notification: { data, close },
      waitUntil: (p: Promise<unknown>) => pending.push(p),
    });
    await Promise.all(pending);
    return close;
  }

  return { push, click, shown, opened, self };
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
      options: { data: { url: "/" } },
    });
    expect(worker.shown[1].options.data).toEqual({ url: "/", kind: "unknown" });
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
