// @vitest-environment node
//
// A phone rings when a todo is due: what is due when and where, the server's
// clock, and the service worker with its Done and Tomorrow. No push service, no
// real lists, and no waiting.

import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import vm from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { answerTimers } from "@discontent/timers/server/answer";
import { TimerBoard } from "@discontent/timers/server/board";
import { Phones } from "@discontent/timers/server/phones";
import {
  dueBetween,
  wallClock,
  type DueNews,
} from "@discontent/todo-collection/controller/due";
import type {
  Now,
  Todo,
  WithId,
} from "@discontent/todo-collection/controller/types";
import { DueClock } from "@discontent/todo-collection/server/dueClock";

const HOME = "America/New_York";
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** Eight in the morning at home, on a Monday. */
const START = Date.UTC(2026, 11, 28, 13);

const todo = (id: string, more: Partial<Todo> = {}): WithId<Todo> => ({
  id,
  title: `The ${id}`,
  done: false,
  list: "home",
  position: 1,
  ...more,
});
const listed = (...todos: WithId<Todo>[]): Pick<Now, "todos" | "lists"> => ({
  todos,
  lists: [{ id: "home", name: "Home", date: 1 }],
});

describe("what is due", () => {
  it("goes by the clock on the wall where the phone is", () => {
    expect(wallClock(START, HOME)).toBe("2026-12-28T08:00");
    expect(wallClock(START, "Asia/Tokyo")).toBe("2026-12-28T22:00");
    expect(wallClock(Date.UTC(2026, 11, 28), "UTC")).toBe("2026-12-28T00:00");
  });

  it("rings at its time, or in the morning where it has none", () => {
    const lists = listed(
      todo("rent", { deadline: "2026-12-28", repeat: "++1m" }),
      todo("call", { deadline: "2026-12-28T08:30" }),
      todo("done", { deadline: "2026-12-28", done: true }),
      todo("begin", { scheduled: "2026-12-28T09:00" }),
      todo("lost", { deadline: "2026-12-28", list: "deleted" }),
      todo("plain"),
    );
    const between = (after: string, until: string) =>
      dueBetween(
        lists,
        `2026-12-28T${after}`,
        `2026-12-28T${until}`,
        "09:00",
      ).map(({ id }) => id);
    expect(between("08:00", "08:29")).toEqual([]);
    expect(between("08:29", "08:30")).toEqual(["call"]);
    expect(between("08:30", "08:59")).toEqual([]);
    expect(between("08:59", "09:00")).toEqual(["rent"]);
    expect(between("09:00", "23:59")).toEqual([]);
    /* Together, the first one rings for all. */
    expect(
      dueBetween(lists, "2026-12-28T00:00", "2026-12-28T12:00", "09:00"),
    ).toEqual([
      {
        id: "call",
        title: "The call",
        list: "Home",
        url: "/list/home",
        deadline: "2026-12-28T08:30",
      },
      expect.objectContaining({ id: "rent", repeat: true, quiet: true }),
    ]);
  });
});

let folder: string;
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "due-"));
});
afterEach(() => rm(folder, { recursive: true, force: true }));

const phone = (name: string, zone = HOME, due: string | null = "09:00") => ({
  endpoint: `https://fcm.googleapis.com/fcm/send/${name}`,
  keys: { p256dh: "B".repeat(87), auth: "a".repeat(22) },
  zone,
  due,
});

/** The app's clock, with the time and the pushes here to see. */
async function app(...phones: ReturnType<typeof phone>[]) {
  let now = START;
  const state = { lists: listed(), internet: true };
  const told: string[] = [];
  const post = vi.fn(
    async ({ endpoint }: object & { endpoint: string }, body) => {
      if (!state.internet) throw { code: "ENOTFOUND" };
      const { due } = JSON.parse(String(body)) as { due: DueNews };
      told.push(`${endpoint.split("/").at(-1)}: ${due.id}`);
      return { statusCode: 201, body: "", headers: {} };
    },
  );
  const all = new Phones({ folder, post });
  for (const one of phones) await all.keep(one);
  const make = () =>
    new DueClock({
      folder,
      phones: all,
      lists: "nowhere",
      read: async () => state.lists,
      now: () => now,
    });
  let clock = make();
  await clock.look();
  return {
    state,
    told,
    phones: all,
    /** A minute at a time, as it runs. */
    until: async (at: number) => {
      while (now < at) {
        now = Math.min(at, now + MINUTE);
        await clock.look();
      }
    },
    /** The app is down meanwhile. */
    down: async (ms: number) => {
      now += ms;
      clock = make();
      await clock.look();
    },
  };
}

describe("the app's clock", () => {
  it("rings once, where each phone is, and as each one wants it", async () => {
    const { state, told, until } = await app(
      phone("home"),
      phone("late", HOME, "10:30"),
      phone("west", "America/Los_Angeles"),
      phone("never", HOME, null),
    );
    state.lists = listed(todo("rent", { deadline: "2026-12-28" }));
    await until(START + HOUR - MINUTE);
    expect(told).toEqual([]);
    await until(START + HOUR);
    expect(told).toEqual(["home: rent"]);
    await until(START + 6 * HOUR);
    expect(told).toEqual(["home: rent", "late: rent", "west: rent"]);
  });

  it("goes by the lists as they are now", async () => {
    const { state, told, until } = await app(phone("home"));
    state.lists = listed(todo("call", { deadline: "2026-12-28T08:30" }));
    await until(START + 20 * MINUTE);
    /* Put off, and then done, before its time. */
    state.lists = listed(todo("call", { deadline: "2026-12-28T09:30" }));
    await until(START + HOUR);
    state.lists = listed(
      todo("call", { deadline: "2026-12-28T09:30", done: true }),
      /* Its time was gone when it was typed. */
      todo("typed", { deadline: "2026-12-28T08:45" }),
    );
    await until(START + 2 * HOUR);
    expect(told).toEqual([]);
  });

  it("catches up after the app was down, and tells of nothing twice", async () => {
    const { state, told, until, down } = await app(phone("home"));
    state.lists = listed(
      todo("call", { deadline: "2026-12-28T08:30" }),
      todo("rent", { deadline: "2026-12-28" }),
    );
    await until(START + 40 * MINUTE);
    await down(3 * HOUR);
    expect(told).toEqual(["home: call", "home: rent"]);
    /* A day later, what was due this afternoon is no news. */
    state.lists = listed(todo("old", { deadline: "2026-12-28T13:00" }));
    await down(24 * HOUR);
    expect(told).toHaveLength(2);
  });

  it("tries again until it reaches the internet", async () => {
    const { state, told, until } = await app(phone("home"));
    vi.spyOn(console, "warn").mockImplementation(() => {});
    state.lists = listed(todo("rent", { deadline: "2026-12-28" }));
    state.internet = false;
    await until(START + 2 * HOUR);
    state.internet = true;
    await until(START + 3 * HOUR);
    expect(told).toEqual(["home: rent"]);
  });

  it("keeps where a phone is, and refuses what is no place or time", async () => {
    const phones = new Phones({ folder });
    const board = new TimerBoard({ folder, tell: async () => {} });
    const put = async (more: object) =>
      (
        await answerTimers(
          new Request("http://todo/api/timers", {
            method: "PUT",
            body: JSON.stringify({ ...phone("one"), ...more }),
          }),
          { board, phones },
        )
      ).status;
    expect(await put({ due: "07:15" })).toBe(200);
    expect(await phones.list()).toMatchObject([{ zone: HOME, due: "07:15" }]);
    expect(await put({ zone: "Mars/Base" })).toBe(400);
    expect(await put({ due: "25:00" })).toBe(400);
    /* A page from before there were any. */
    expect(await put({ zone: undefined, due: undefined })).toBe(200);
  });
});

/* --- the service worker ------------------------------------------------------- */

interface Shown {
  title: string;
  tag: string;
  silent?: boolean;
  body?: string;
  actions?: { action: string; title: string }[];
  data: { due: DueNews; note?: boolean };
}

/** Both alert files as a browser runs them, with all around them made up. */
async function worker(answer: () => Promise<Response>) {
  const shown = new Map<string, Shown>();
  const kept = new Map<string, string>();
  const sent: { address: string; body: unknown }[] = [];
  const opened: string[] = [];
  const listeners = new Map<string, ((event: object) => void)[]>();
  const now = new Date(2026, 11, 28, 17, 0).getTime();
  class FakeDate extends Date {
    constructor(at: number | string = now) {
      super(at);
    }
    static now() {
      return now;
    }
  }
  const cache = {
    put: async (key: string, value: Response) =>
      void kept.set(key, await value.text()),
    delete: async (key: string) => kept.delete(key),
  };
  const context = vm.createContext({
    self: {
      addEventListener: (type: string, run: (event: object) => void) =>
        listeners.set(type, [...(listeners.get(type) ?? []), run]),
      registration: {
        showNotification: async (
          title: string,
          options: Omit<Shown, "title">,
        ) => void shown.set(options.tag, { title, ...options }),
      },
      clients: {
        matchAll: async () => [],
        openWindow: async (url: string) => opened.push(url),
      },
    },
    caches: { open: async () => cache },
    fetch: async (address: string, { body }: { body: string }) => {
      sent.push({ address, body: JSON.parse(body) });
      return answer();
    },
    Response,
    AbortSignal,
    URL,
    Date: FakeDate,
  });
  for (const file of ["sw-timers", "sw-due"]) {
    vm.runInContext(
      await readFile(`websites/todo/public/${file}.js`, "utf8"),
      context,
    );
  }
  const happen = async (type: string, event: object) => {
    const waits: Promise<unknown>[] = [];
    for (const run of listeners.get(type) ?? []) {
      run({
        ...event,
        waitUntil: (wait: Promise<unknown>) => waits.push(wait),
      });
    }
    await Promise.all(waits);
  };
  return {
    shown,
    kept,
    sent,
    opened,
    push: (due: DueNews) => happen("push", { data: { json: () => ({ due }) } }),
    press: (action: string, id = "rent") => {
      const one = shown.get(`due:${id}`)!;
      return happen("notificationclick", {
        action,
        notification: { ...one, close: () => shown.delete(one.tag) },
      });
    },
  };
}

describe("the alert on a locked phone", () => {
  const rent: DueNews = {
    id: "rent",
    title: "Pay rent",
    list: "Home",
    url: "/list/home",
    deadline: "2026-12-28T17:00",
  };
  const saved = async () => Response.json({ ok: true });

  it("says what is due, with Done and Tomorrow on it", async () => {
    const phone = await worker(saved);
    await phone.push(rent);
    const alert = phone.shown.get("due:rent")!;
    expect(alert.title).toBe("Pay rent");
    expect(alert.body).toMatch(/^Due today, 5:00\sPM · Home$/);
    expect(alert.actions?.map(({ title }) => title)).toEqual([
      "Done",
      "Tomorrow",
    ]);
    expect(alert.silent).toBeUndefined();
    /* It was off all day, and another came with it. */
    await phone.push({ ...rent, deadline: "2026-12-27", quiet: true });
    expect(phone.shown.get("due:rent")).toMatchObject({
      body: "Was due Sun, Dec 27 · Home",
      silent: true,
    });
    await phone.press("");
    expect(phone.opened).toEqual(["/list/home"]);
    expect(phone.sent).toEqual([]);
  });

  it("ticks it, does one that repeats for this once, or puts it off", async () => {
    const phone = await worker(saved);
    const changes = async (due: DueNews, action: string) => {
      await phone.push(due);
      await phone.press(action);
      return phone.sent.at(-1);
    };
    expect(await changes(rent, "done")).toEqual({
      address: "/api/change",
      body: {
        at: expect.any(Number),
        change: { name: "setDone", args: ["rent", true] },
      },
    });
    expect(await changes({ ...rent, repeat: true }, "done")).toMatchObject({
      body: {
        change: {
          name: "doneFor",
          args: ["rent", "2026-12-28T17:00", "2026-12-28"],
        },
      },
    });
    expect(await changes(rent, "tomorrow")).toMatchObject({
      body: {
        change: {
          name: "postpone",
          args: ["rent", "2026-12-28T17:00", "2026-12-29T17:00"],
        },
      },
    });
    /* Tomorrow is the day after today, however late it was. */
    expect(
      await changes({ ...rent, deadline: "2026-12-20" }, "tomorrow"),
    ).toMatchObject({
      body: { change: { args: ["rent", "2026-12-20", "2026-12-29"] } },
    });
    expect(phone.shown.size).toBe(0);
    expect(phone.kept.size).toBe(0);
  });

  it("keeps the answer away from home, and says that it waits", async () => {
    const phone = await worker(async () => {
      throw new TypeError("no network");
    });
    await phone.push(rent);
    await phone.press("done");
    expect(JSON.parse(phone.kept.get("/rent")!)).toMatchObject({
      change: { name: "setDone", args: ["rent", true] },
    });
    expect(phone.shown.get("due:rent")).toMatchObject({
      title: "Pay rent: done, not sent yet",
      silent: true,
    });
  });
});
