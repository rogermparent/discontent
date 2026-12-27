// @vitest-environment node
//
// The timers a whole home shares: what each device does to one, the server's
// clock and its pushes, and the service worker that rings a phone with the app
// closed. No push service, and no waiting.

import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import vm from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { answerTimers } from "@discontent/timers/server/answer";
import {
  RING_EVERY_MS,
  TimerBoard,
  type TimerNews,
} from "@discontent/timers/server/board";
import { Phones } from "@discontent/timers/server/phones";
import {
  changeTo,
  extended,
  heard,
  MORE_MS,
  msLeft,
  paused,
  resumed,
  RING_MS,
  started,
  takenAway,
  timerState,
  type Timer,
  type TimerChange,
} from "@discontent/timers/timer";

const MINUTE = 60_000;
const START = Date.UTC(2026, 11, 27, 18);
const washer = { id: "washer", label: "Washer", url: "/list/house" };

let folder: string;
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "timers-"));
});
afterEach(() => rm(folder, { recursive: true, force: true }));

/** A server whose clock and pushes are here to see. */
function home() {
  let now = START;
  const told: TimerNews[] = [];
  let due: { at: number; run: () => void } | undefined;
  const make = () =>
    new TimerBoard({
      folder,
      now: () => now,
      tell: async (news) => void told.push(news),
      after: (ms, run) => {
        const mine = (due = { at: now + ms, run });
        return () => {
          if (due === mine) due = undefined;
        };
      },
    });
  return {
    make,
    board: make(),
    told,
    now: () => now,
    /** The app is down meanwhile: nothing runs. */
    sleep: (ms: number) => {
      due = undefined;
      now += ms;
    },
    pass: (ms: number) => {
      const end = now + ms;
      while (due && due.at <= end) {
        now = Math.max(now, due.at);
        const { run } = due;
        due = undefined;
        run();
      }
      now = end;
    },
  };
}

describe("a timer", () => {
  it("counts by when it ends, through a pause and more time", () => {
    let timer = started(washer, 75 * 60, START);
    expect(msLeft(timer, START + 5 * MINUTE)).toBe(70 * MINUTE);
    timer = paused(timer, START + 5 * MINUTE);
    expect(timerState(timer, START + 90 * MINUTE)).toBe("paused");
    timer = extended(timer, MORE_MS, START + 90 * MINUTE);
    timer = resumed(timer, START + 90 * MINUTE);
    expect(msLeft(timer, START + 90 * MINUTE)).toBe(75 * MINUTE);
    expect(timerState(timer, timer.endsAt! + 1)).toBe("ringing");
    expect(timerState(timer, timer.endsAt! + RING_MS)).toBe("over");
    expect(timerState(heard(timer, timer.endsAt! + 1), timer.endsAt! + 2)).toBe(
      "over",
    );
  });
});

describe("the timers of a home", () => {
  it("tells of one again and again until somebody hears it", async () => {
    const { board, told, pass, now } = home();
    const timer = started(washer, 75 * 60, now());
    await board.change([changeTo(timer)], now());
    pass(75 * MINUTE - 1);
    expect(told).toEqual([]);
    pass(1);
    expect(told).toMatchObject([
      { timer: { label: "Washer", url: "/list/house" }, now: timer.endsAt },
    ]);
    pass(2 * RING_EVERY_MS);
    expect(told).toHaveLength(3);
    await board.change([changeTo(heard(timer, now()))], now());
    pass(RING_MS);
    expect(told).toHaveLength(3);
  });

  it("gives up after ten minutes", async () => {
    const { board, told, pass, now } = home();
    await board.change([changeTo(started(washer, 60, now()))], now());
    pass(60 * MINUTE);
    expect(told).toHaveLength(RING_MS / RING_EVERY_MS);
  });

  it("goes on after a restart, and rings for what ended just before it", async () => {
    const { board, make, told, sleep, pass, now } = home();
    await board.change(
      [
        changeTo(started(washer, 10 * 60, now())),
        changeTo(started({ ...washer, id: "early" }, 60, now())),
        changeTo(started({ ...washer, id: "dryer" }, 55 * 60, now())),
      ],
      now(),
    );
    sleep(12 * MINUTE);
    const after = make();
    await after.start();
    expect(told.map(({ timer }) => timer.id)).toEqual(["washer"]);
    pass(43 * MINUTE);
    expect(told.at(-1)?.timer.id).toBe("dryer");
    expect((await stat(join(folder, "timers.json"))).mode & 0o077).toBe(0);
  });

  it("keeps the later of two changes, and none from before it was ended", async () => {
    const { board, now, sleep } = home();
    const first = started(washer, 75 * 60, now());
    await board.change([changeTo(first)], now());
    sleep(MINUTE);
    const more = extended(first, MORE_MS, now());
    await board.change([changeTo(more)], now());
    expect(await board.change([changeTo(first)], now())).toMatchObject([
      { at: more.at },
    ]);
    /* An alert that was overtaken by another device. */
    const stale = { ...changeTo(heard(first, now() + 5)), was: first.at };
    expect((await board.change([stale], now()))[0].heard).toBeUndefined();
    await board.change([takenAway(more, now())], now());
    expect(await board.change([changeTo(more)], now())).toEqual([]);
    const next = started(washer, 60, now() + 10, more);
    expect(await board.change([changeTo(next)], now())).toHaveLength(1);
  });

  it("goes by its own clock, whatever a phone's says", async () => {
    const { board, told, pass, now } = home();
    const wrong = now() + 7 * 60 * MINUTE;
    await board.change([changeTo(started(washer, 60, wrong))], wrong);
    pass(MINUTE);
    expect(told).toHaveLength(1);
  });
});

const phone = (name: string) => ({
  endpoint: `https://fcm.googleapis.com/fcm/send/${name}`,
  keys: { p256dh: "B".repeat(87), auth: "a".repeat(22) },
});
const news = { timer: started(washer, 60, START), now: START };

describe("telling the phones", () => {
  it("makes its own keys, once, and shows only the public one", async () => {
    const key = await new Phones({ folder }).publicKey();
    expect(key).toHaveLength(87);
    expect(await new Phones({ folder }).publicKey()).toBe(key);
    expect((await stat(join(folder, "push-keys.json"))).mode & 0o077).toBe(0);
  });

  it("forgets a phone that is gone, and is quiet to one signed out", async () => {
    const post = vi.fn(async ({ endpoint }: { endpoint: string }) => {
      if (endpoint.endsWith("gone")) throw { statusCode: 410 };
      return { statusCode: 201, body: "", headers: {} };
    });
    const phones = new Phones({
      folder,
      post,
      signedIn: async ({ session }) => session === "now",
    });
    await phones.keep({
      ...phone("here"),
      owner: { user: "a", session: "now" },
    });
    await phones.keep({
      ...phone("old"),
      owner: { user: "a", session: "then" },
    });
    await phones.keep(phone("gone"));
    await phones.tell(news, 600);
    expect(post.mock.calls.map(([{ endpoint }]) => endpoint.slice(-4))).toEqual(
      expect.arrayContaining(["here", "gone"]),
    );
    expect(post).toHaveBeenCalledTimes(2);
    expect(await phones.list()).toHaveLength(2);
    expect(post.mock.calls[0].slice(1)).toMatchObject([
      JSON.stringify(news),
      { TTL: 600, urgency: "high" },
    ]);
  });

  it("answers the page: takes a change, a phone, and nothing else", async () => {
    const { board } = home();
    const phones = new Phones({ folder });
    const ask = (method: string, body: unknown) =>
      answerTimers(
        new Request("http://todo/api/timers", {
          method,
          body: JSON.stringify(body),
        }),
        { board, phones },
      );
    const change = changeTo(started(washer, 60, START));
    const answer = await ask("POST", { sentAt: START, changes: [change] });
    expect(await answer.json()).toMatchObject({
      timers: [{ id: "washer" }],
      key: await phones.publicKey(),
    });
    expect((await ask("PUT", phone("one"))).status).toBe(200);
    expect(await phones.list()).toHaveLength(1);
    await ask("DELETE", { endpoint: phone("one").endpoint });
    expect(await phones.list()).toHaveLength(0);
    for (const body of [
      { ...phone("x"), endpoint: "https://192.168.1.4/push" },
      { ...phone("x"), endpoint: "http://fcm.googleapis.com/x" },
    ]) {
      expect((await ask("PUT", body)).status).toBe(400);
    }
    const away = { ...change.timer!, url: "//elsewhere.example" };
    const bad = { sentAt: START, changes: [{ ...change, timer: away }] };
    expect((await ask("POST", bad)).status).toBe(400);
  });
});

/* --- the service worker ------------------------------------------------------- */

interface Shown {
  title: string;
  tag: string;
  silent?: boolean;
  body?: string;
  data: { timer: Timer; note?: boolean };
}

/** `sw-timers.js` as a browser runs it, with everything around it made up. */
async function worker() {
  let now = START;
  const shown = new Map<string, Shown>();
  const alerts: string[] = [];
  const kept = new Map<string, string>();
  const sent: TimerChange[] = [];
  const heardOf: unknown[] = [];
  const pages: {
    url: string;
    focused: boolean;
    visibilityState: string;
    postMessage: (message: unknown) => void;
    focus: () => void;
  }[] = [];
  const state = {
    timers: [] as Timer[],
    reach: true,
    opened: undefined as string | undefined,
    subscribed: true as boolean,
    /** After so long, this happens. */
    meanwhile: undefined as (() => void) | undefined,
  };
  const listeners = new Map<string, (event: object) => void>();
  const cache = {
    match: async (key: string) =>
      kept.has(key) ? new Response(kept.get(key)) : undefined,
    put: async (key: string, value: Response) =>
      void kept.set(key, await value.text()),
    delete: async (key: string) => kept.delete(key),
  };
  const self = {
    addEventListener: (type: string, run: (event: object) => void) =>
      listeners.set(type, run),
    registration: {
      showNotification: async (
        title: string,
        options: Omit<Shown, "title">,
      ) => {
        shown.set(options.tag, { title, ...options });
        if (!options.silent) alerts.push(title);
      },
      getNotifications: async (wanted?: { tag: string }) =>
        [...shown.values()]
          .filter(({ tag }) => !wanted || wanted.tag === tag)
          .map((one) => ({ ...one, close: () => shown.delete(one.tag) })),
      pushManager: {
        getSubscription: async () => (state.subscribed ? {} : null),
      },
    },
    clients: {
      matchAll: async () => pages,
      openWindow: async (url: string) => (state.opened = url),
    },
  };
  class FakeDate extends Date {
    constructor(at: number = now) {
      super(at);
    }
    static now() {
      return now;
    }
  }
  vm.runInNewContext(
    await readFile("websites/todo/public/sw-timers.js", "utf8"),
    {
      self,
      caches: { open: async () => cache },
      fetch: async (_address: string, { body }: { body: string }) => {
        if (!state.reach) throw new TypeError("no network");
        const { changes } = JSON.parse(body) as { changes: TimerChange[] };
        sent.push(...changes);
        return Response.json({ now, timers: state.timers });
      },
      Response,
      AbortSignal,
      URL,
      Date: FakeDate,
      setTimeout: (run: () => void, ms: number) => {
        now += ms;
        state.meanwhile?.();
        queueMicrotask(run);
      },
    },
  );
  const happen = async (type: string, event: object) => {
    const waits: Promise<unknown>[] = [];
    listeners.get(type)!({
      ...event,
      waitUntil: (wait: Promise<unknown>) => waits.push(wait),
    });
    await Promise.all(waits);
  };
  const tapped = (action: string, timer = "washer") => {
    const one = shown.get(`timer:${timer}`)!;
    return happen("notificationclick", {
      action,
      notification: { ...one, close: () => shown.delete(one.tag) },
    });
  };
  const page = (focused: boolean, visibilityState = "visible") =>
    pages.push({
      url: "https://todo.test/list/house",
      focused,
      visibilityState,
      postMessage: (message) => heardOf.push(message),
      focus: vi.fn(),
    });
  return {
    state,
    shown,
    alerts,
    kept,
    sent,
    heardOf,
    pages,
    page,
    tapped,
    happen,
    push: (timer: Timer) =>
      happen("push", { data: { json: () => ({ timer, now }) } }),
  };
}

describe("a phone with the app closed", () => {
  const ended = started(washer, 60, START - MINUTE);

  it("rings, and again between two pushes", async () => {
    const phone = await worker();
    phone.state.timers = [ended];
    await phone.push(ended);
    expect(phone.alerts).toEqual(Array(3).fill("Washer: time’s up"));
    expect(phone.shown.size).toBe(1);
  });

  it("rings when the app can't be asked", async () => {
    const phone = await worker();
    phone.state.reach = false;
    await phone.push(ended);
    expect(phone.alerts).toHaveLength(3);
  });

  it("also with the app open behind the lock screen, and not in front", async () => {
    const phone = await worker();
    phone.state.timers = [ended];
    phone.page(true, "hidden");
    await phone.push(ended);
    expect(phone.alerts).toHaveLength(3);
    phone.pages[0].visibilityState = "visible";
    await phone.push(ended);
    expect(phone.alerts).toHaveLength(3);
    expect(phone.heardOf).toContainEqual({ type: "timers" });
  });

  it("goes quiet when it is heard on another device", async () => {
    const phone = await worker();
    phone.state.timers = [ended];
    phone.state.meanwhile = () => {
      phone.state.timers = [heard(ended, START)];
    };
    await phone.push(ended);
    expect(phone.alerts).toHaveLength(1);
    expect(phone.shown.size).toBe(0);
  });

  it("stops everywhere from its own button, or a swipe", async () => {
    const phone = await worker();
    phone.state.timers = [heard(ended, START)];
    phone.page(false);
    phone.shown.set("timer:washer", {
      title: "",
      tag: "timer:washer",
      data: { timer: ended },
    });
    await phone.happen("notificationclose", {
      notification: phone.shown.get("timer:washer"),
    });
    await phone.tapped("stop");
    for (const change of phone.sent) {
      expect(change).toMatchObject({
        id: "washer",
        was: ended.at,
        timer: { heard: true },
      });
    }
    expect(phone.sent).toHaveLength(2);
    expect(phone.heardOf).toMatchObject([
      { type: "timers", change: { id: "washer" } },
      { type: "timers", change: { id: "washer" } },
    ]);
    expect(phone.kept.size).toBe(0);
    expect(phone.shown.size).toBe(0);
  });

  it("gives five minutes more, and says when it rings then", async () => {
    const phone = await worker();
    phone.state.timers = [ended];
    phone.state.meanwhile = () => {};
    await phone.push(ended);
    await phone.tapped("more");
    const [change] = phone.sent;
    expect(msLeft(change.timer!, change.at)).toBe(MORE_MS);
    expect([...phone.shown.values()]).toMatchObject([
      { silent: true, data: { note: true } },
    ]);
    expect([...phone.shown.values()][0].title).toMatch(/^Washer rings at /);
  });

  it("keeps an answer it can't send, and stays quiet for that one only", async () => {
    const phone = await worker();
    phone.state.timers = [ended];
    await phone.push(ended);
    phone.state.reach = false;
    await phone.tapped("stop");
    expect(JSON.parse(phone.kept.get("/washer")!)).toMatchObject({
      timer: { heard: true },
    });
    phone.alerts.length = 0;
    await phone.push(ended);
    /* Shown for a moment: a browser wants something for each push. */
    expect(phone.alerts).toHaveLength(1);
    expect(phone.shown.size).toBe(0);
    await phone.push(started(washer, 60, START - MINUTE, ended));
    expect(phone.alerts).toHaveLength(4);
  });

  it("leaves a quiet note when the app is left, and takes it away again", async () => {
    const phone = await worker();
    const counting = started(washer, 75 * 60, START);
    const left = { type: "timers-left", timers: [counting], lost: ["washer"] };
    await phone.happen("message", { data: left });
    expect([...phone.shown.values()]).toMatchObject([
      { silent: true, body: "Only while the app is open." },
    ]);
    expect(phone.alerts).toEqual([]);
    await phone.happen("message", { data: { type: "timers-here" } });
    expect(phone.shown.size).toBe(0);
    phone.state.subscribed = false;
    await phone.happen("message", { data: left });
    expect(phone.shown.size).toBe(0);
  });

  it("opens the list on a tap, which counts as hearing it", async () => {
    const phone = await worker();
    phone.state.timers = [ended];
    await phone.push(ended);
    await phone.tapped("");
    expect(phone.state.opened).toBe("/list/house");
    expect(phone.sent).toMatchObject([{ timer: { heard: true } }]);
  });
});
