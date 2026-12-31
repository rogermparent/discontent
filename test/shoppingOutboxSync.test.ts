// 64d: the `/shopping` page's outbox sync — never lose a change, replay it
// when the editor is back, and say what couldn't apply (D1–D4, D8's 401).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FLUSH_DELAY_MS } from "recipe-website-common/util/shoppingTickQueue";
import {
  OutboxSync,
  REPROBE_MS,
  type OutboxSyncSnapshot,
} from "recipe-website-common/util/shoppingOutboxSync";
import {
  memoryShoppingStore,
  type ShoppingOfflineStore,
} from "recipe-website-common/util/shoppingOfflineDb";
import {
  HELD_MAX_AGE_MS,
  noteText,
} from "recipe-website-common/util/shoppingOutbox";

interface Call {
  method: string;
  url: string;
  body: Record<string, unknown>;
  keepalive: boolean;
  /** The call gives up after a while (69d review). */
  signal: boolean;
}

type Answer = Response | "offline";

/**
 * A server: every call is recorded and answered by `respond` (by default a
 * 200 with the list as it would read), or thrown at when "offline".
 */
function fakeServer() {
  const calls: Call[] = [];
  let respond: (call: Call) => Answer = (call) =>
    Response.json(
      {
        items: [{ id: "eggs", text: "10 eggs" }],
        ...(call.method === "POST" ? { added: [] } : {}),
      },
      { headers: { date: "Sat, 19 Dec 2026 10:00:00 GMT" } },
    );
  const fetch = vi.fn(async (url: unknown, init?: RequestInit) => {
    const call: Call = {
      method: String(init?.method ?? "GET"),
      url: String(url),
      body: init?.body ? JSON.parse(String(init.body)) : {},
      keepalive: Boolean(init?.keepalive),
      signal: init?.signal instanceof AbortSignal,
    };
    calls.push(call);
    const answer = respond(call);
    if (answer === "offline") throw new TypeError("Failed to fetch");
    return answer;
  });
  return {
    calls,
    writes: () =>
      calls
        .filter((call) => call.method !== "GET")
        .map(({ signal: _signal, ...call }) => call),
    fetch: fetch as unknown as typeof globalThis.fetch,
    answer(next: (call: Call) => Answer) {
      respond = next;
    },
  };
}

const LABELS: Record<string, string> = { eggs: "10 eggs", milk: "milk" };
const label = (id: string) => LABELS[id] ?? id;

function setup({
  store = memoryShoppingStore(),
  server = fakeServer(),
  hold = false,
  list = "main",
  now = () => 1_000_000,
  owner,
}: {
  store?: ShoppingOfflineStore;
  server?: ReturnType<typeof fakeServer>;
  hold?: boolean;
  list?: string;
  now?: () => number;
  owner?: string;
} = {}) {
  const snapshots: OutboxSyncSnapshot[] = [];
  const items: { items: unknown[]; at: number | undefined }[] = [];
  const background = vi.fn();
  const shelf = vi.fn();
  const sync = new OutboxSync({
    list,
    store,
    fetch: server.fetch,
    hold,
    now,
    owner,
    onItems: (next, at) => items.push({ items: next, at }),
    onShelf: shelf,
    onChange: (snapshot) => snapshots.push(snapshot),
    backgroundSync: background,
  });
  const last = () => snapshots.at(-1) ?? sync.snapshot();
  return { sync, server, store, items, last, background, shelf, snapshots };
}

/** A store in memory that says it is IndexedDB (owner checks apply). */
function persistentMemory(): ShoppingOfflineStore {
  return { ...memoryShoppingStore(), persistent: true };
}

/** Web Locks, one holder at a time, with `ifAvailable`. */
function fakeLocks() {
  const held = new Set<string>();
  const waiting = new Map<string, (() => void)[]>();
  const taken: string[] = [];
  const free = (name: string) => {
    held.delete(name);
    waiting.get(name)?.shift()?.();
  };
  return {
    taken,
    async request(
      name: string,
      a: unknown,
      b?: (lock: unknown) => Promise<unknown>,
    ): Promise<unknown> {
      const fn = (typeof a === "function" ? a : b) as (
        lock: unknown,
      ) => Promise<unknown>;
      const ifAvailable =
        typeof a === "object" && (a as { ifAvailable?: boolean }).ifAvailable;
      if (held.has(name)) {
        if (ifAvailable) return fn(null);
        await new Promise<void>((resolve) =>
          waiting.set(name, [...(waiting.get(name) ?? []), resolve]),
        );
      }
      held.add(name);
      taken.push(name);
      try {
        return await fn({ name });
      } finally {
        free(name);
      }
    },
  };
}

/** Let timers and resolved promises run. */
const run = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("OutboxSync", () => {
  it("keeps a tick in the store, sends ticks as one PATCH after the quiet spell, then empties", async () => {
    const { sync, server, store, items, last } = setup();
    await sync.attach();
    sync.tick(["eggs"], true, label);
    sync.tick(["milk"], false, label);
    expect(last().pending).toEqual(
      new Map([
        ["eggs", true],
        ["milk", false],
      ]),
    );
    await run(0);
    expect((await store.readOutbox()).size).toBe(2);
    expect(server.writes()).toEqual([]);
    await run(FLUSH_DELAY_MS);
    expect(server.writes()).toEqual([
      {
        method: "PATCH",
        url: "/api/shopping",
        body: { check: ["eggs"], uncheck: ["milk"] },
        keepalive: false,
      },
    ]);
    expect((await store.readOutbox()).size).toBe(0);
    expect(last().status).toBe("idle");
    /* The server's answer, with its clock (the Date header). */
    expect(items).toEqual([
      {
        items: [{ id: "eggs", text: "10 eggs" }],
        at: Date.parse("Sat, 19 Dec 2026 10:00:00 GMT"),
      },
    ]);
  });

  it("what was bought waits offline, then goes on the shelf as one PATCH", async () => {
    const { sync, server, store, shelf } = setup({ owner: "a" });
    await store.writeOwner("a");
    server.answer(() => "offline");
    await sync.attach();
    sync.change({ kind: "stock", items: ["lemons", "olive oil"] }, label);
    await run(0);
    expect(sync.snapshot().status).toBe("offline");
    expect((await store.readOutbox()).size).toBe(2);
    expect(shelf).not.toHaveBeenCalled();

    server.calls.length = 0;
    server.answer((call) =>
      Response.json(
        call.url === "/api/inventory"
          ? { items: ["lemons", "olive oil"], added: ["lemons"], removed: [] }
          : { items: [] },
      ),
    );
    await sync.probe();
    await run(0);
    expect(server.writes()).toEqual([
      {
        method: "PATCH",
        url: "/api/inventory",
        body: { add: ["lemons", "olive oil"] },
        keepalive: false,
      },
    ]);
    expect((await store.readOutbox()).size).toBe(0);
    /* The oil was there before: nothing here may take it off. */
    expect(shelf).toHaveBeenCalledWith(["lemons", "olive oil"], ["olive oil"]);
  });

  it("sends an add at once: a POST with the id this device minted, then its changes", async () => {
    const { sync, server, store } = setup({ list: "01list" });
    await sync.attach();
    sync.change({ kind: "add", id: "01new", text: "paper towels" }, label);
    sync.change({ kind: "need", ids: ["01new"] }, label);
    await run(0);
    expect(
      server.writes().map(({ method, url, body }) => ({ method, url, body })),
    ).toEqual([
      {
        method: "POST",
        url: "/api/shopping?list=01list",
        body: { items: [{ id: "01new", text: "paper towels" }] },
      },
      {
        method: "PATCH",
        url: "/api/shopping?list=01list",
        body: { need: ["01new"] },
      },
    ]);
    expect((await store.readOutbox()).size).toBe(0);
  });

  it("offline: keeps every change, says so, asks the worker, and sends once the editor answers", async () => {
    const server = fakeServer();
    server.answer(() => "offline");
    const { sync, store, last, background } = setup({ server });
    await sync.attach();
    sync.tick(["eggs"], true, label);
    sync.change({ kind: "add", id: "01new", text: "paper towels" }, label);
    await run(FLUSH_DELAY_MS);
    expect(last().status).toBe("offline");
    expect(last().reachable).toBe(false);
    expect(background).toHaveBeenCalled();
    expect((await store.readOutbox()).size).toBe(2);
    expect(last().error).toBeUndefined();

    /* Back in range: the probe finds the editor and what waits goes. */
    server.answer((call) =>
      call.method === "GET"
        ? new Response("{}")
        : Response.json({ items: [{ id: "01new", text: "paper towels" }] }),
    );
    expect(await sync.probe()).toBe(true);
    await run(0);
    expect((await store.readOutbox()).size).toBe(0);
    expect(last().status).toBe("idle");
  });

  it("a page that loads later replays what an earlier one left (the store outlives it)", async () => {
    const store = memoryShoppingStore();
    const offline = fakeServer();
    offline.answer(() => "offline");
    const first = setup({ store, server: offline });
    await first.sync.attach();
    first.sync.tick(["eggs"], true, label);
    await run(FLUSH_DELAY_MS);
    first.sync.detach();

    const second = setup({ store });
    await second.sync.attach();
    expect(second.last().pending).toEqual(new Map([["eggs", true]]));
    await run(0);
    expect(second.server.writes().map((call) => call.body)).toEqual([
      { check: ["eggs"] },
    ]);
    expect((await store.readOutbox()).size).toBe(0);
  });

  it("signed out (401): keeps the changes, asks for a sign-in, retries nothing", async () => {
    const server = fakeServer();
    server.answer(() =>
      Response.json(
        {
          error: {
            code: "unauthenticated",
            message: "Authentication required",
          },
        },
        { status: 401 },
      ),
    );
    const { sync, store, last } = setup({ server });
    await sync.attach();
    sync.tick(["eggs"], true, label);
    await run(FLUSH_DELAY_MS);
    expect(last().status).toBe("signin");
    expect((await store.readOutbox()).size).toBe(1);
    const before = server.calls.length;
    await run(120_000);
    expect(server.calls.length).toBe(before);
  });

  it("retries a 5xx with backoff until it lands", async () => {
    const server = fakeServer();
    let fail = 2;
    server.answer(() =>
      fail-- > 0
        ? Response.json(
            { error: { code: "busy", message: "busy" } },
            { status: 503 },
          )
        : Response.json({ items: [] }),
    );
    const { sync, store, last } = setup({ server });
    await sync.attach();
    sync.tick(["eggs"], true, label);
    await run(FLUSH_DELAY_MS);
    expect(last().status).toBe("retrying");
    await run(1000);
    expect(last().status).toBe("retrying");
    await run(2000);
    expect(last().status).toBe("idle");
    expect(server.writes()).toHaveLength(3);
    expect((await store.readOutbox()).size).toBe(0);
  });

  it("drops a change for an item removed elsewhere, and names it (D3)", async () => {
    const server = fakeServer();
    server.answer(() => Response.json({ items: [], unknown: ["eggs"] }));
    const { sync, store, last } = setup({ server });
    await sync.attach();
    sync.tick(["eggs"], true, label);
    await run(FLUSH_DELAY_MS);
    expect((await store.readOutbox()).size).toBe(0);
    expect(last().notes.map(noteText)).toEqual([
      "tick “10 eggs” (removed on another device)",
    ]);
    expect((await store.readNotes()).length).toBe(1);
    sync.dismissNotes();
    expect(last().notes).toEqual([]);
    await run(0);
    expect(await store.readNotes()).toEqual([]);
  });

  it("a refused batch (a 4xx) is dropped with a note, so nothing wedges the outbox", async () => {
    const server = fakeServer();
    server.answer(() =>
      Response.json(
        { error: { code: "not_found", message: "No shopping list 01gone" } },
        { status: 404 },
      ),
    );
    const { sync, store, last } = setup({ server, list: "01gone" });
    await sync.attach();
    sync.change({ kind: "remove", ids: ["eggs"] }, label);
    await run(0);
    expect((await store.readOutbox()).size).toBe(0);
    expect(last().notes.map(noteText)).toEqual([
      "change “10 eggs” (No shopping list 01gone)",
    ]);
  });

  describe("held ticks (38d, D4)", () => {
    it("are kept, never sent, until Done shopping sends them as one PATCH", async () => {
      const { sync, server, store, last } = setup({ hold: true });
      await sync.attach();
      sync.tick(["eggs"], true, label);
      sync.change({ kind: "need", ids: ["milk"] }, label);
      await run(10_000);
      /* The need went; the tick waits. */
      expect(server.writes().map((call) => call.body)).toEqual([
        { need: ["milk"] },
      ]);
      expect(last().status).toBe("held");
      expect((await store.readOutbox()).size).toBe(1);
      const done = await sync.done();
      expect(done).toEqual({ ok: true, sent: 1 });
      expect(server.writes().at(-1)!.body).toEqual({ check: ["eggs"] });
      expect((await store.readOutbox()).size).toBe(0);
    });

    it("a refused Done keeps them held and says so; offline, they go when the editor is back", async () => {
      const server = fakeServer();
      server.answer(() =>
        Response.json({ error: { message: "busy" } }, { status: 503 }),
      );
      const { sync, store, last } = setup({ server, hold: true });
      await sync.attach();
      sync.tick(["eggs"], true, label);
      expect((await sync.done()).ok).toBe(false);
      expect(last().error).toBe(
        "busy. Your ticks are kept on this device — press Done shopping to try again.",
      );
      expect([...(await store.readOutbox()).values()][0].held).toBe(true);
      await run(60_000);
      expect(server.writes()).toHaveLength(1);

      server.answer(() => "offline");
      expect((await sync.done()).ok).toBe(false);
      expect(last().status).toBe("offline");
      /* Released: sent as soon as the editor answers again. */
      expect([...(await store.readOutbox()).values()][0].held).toBeUndefined();
      server.answer(() => Response.json({ items: [] }));
      await sync.probe();
      await run(0);
      expect((await store.readOutbox()).size).toBe(0);
    });

    it("turning holding off sends them; a held tick over a week old is dropped and named (39-D3)", async () => {
      let now = 1_000_000;
      const store = memoryShoppingStore();
      const first = setup({ store, hold: true, now: () => now });
      await first.sync.attach();
      first.sync.tick(["eggs"], true, label);
      first.sync.tick(["milk"], true, label);
      await run(0);
      first.sync.detach();

      now += HELD_MAX_AGE_MS + 1;
      const second = setup({ store, hold: true, now: () => now });
      await second.sync.attach();
      expect(second.last().expired).toEqual([
        { list: "main", id: "eggs", what: "tick" },
        { list: "main", id: "milk", what: "tick" },
      ]);
      expect((await store.readOutbox()).size).toBe(0);

      second.sync.tick(["eggs"], true, label);
      second.sync.setHold(false);
      await run(FLUSH_DELAY_MS);
      expect(second.server.writes().map((call) => call.body)).toEqual([
        { check: ["eggs"] },
      ]);
    });
  });

  it("Done shopping sends this list's held ticks, not another list's", async () => {
    const store = memoryShoppingStore();
    const other = setup({ store, hold: true, list: "01list" });
    await other.sync.attach();
    other.sync.tick(["milk"], true, label);
    await run(0);
    other.sync.detach();
    const { sync, server } = setup({ store, hold: true });
    await sync.attach();
    sync.tick(["eggs"], true, label);
    expect((await sync.done()).ok).toBe(true);
    expect(server.writes().map((call) => [call.url, call.body])).toEqual([
      ["/api/shopping", { check: ["eggs"] }],
    ]);
    expect([...(await store.readOutbox()).values()]).toMatchObject([
      { list: "01list", id: "milk", held: true },
    ]);
  });

  it("an unsent tick or need over a week old is dropped and named, held or not; Done offline keeps the week", async () => {
    let now = 1_000_000;
    const store = memoryShoppingStore();
    const offline = fakeServer();
    offline.answer(() => "offline");
    const first = setup({ store, server: offline, hold: true, now: () => now });
    await first.sync.attach();
    first.sync.tick(["eggs"], true, label);
    expect((await first.sync.done()).ok).toBe(false);
    first.sync.change({ kind: "need", ids: ["milk"] }, label);
    await run(FLUSH_DELAY_MS);
    first.sync.detach();
    /* Released by the offline Done, the eggs' tick keeps its time. */
    expect([...(await store.readOutbox()).values()]).toMatchObject([
      { id: "eggs", checked: true, tickAt: 1_000_000 },
      { id: "milk", need: true, needAt: 1_000_000 },
    ]);

    now += HELD_MAX_AGE_MS + 1;
    const second = setup({ store, server: offline, now: () => now });
    await second.sync.attach();
    expect(second.last().expired).toEqual([
      { list: "main", id: "eggs", what: "tick" },
      { list: "main", id: "milk", what: "need" },
    ]);
    expect((await store.readOutbox()).size).toBe(0);
  });

  it("sends nothing while the store is another account's", async () => {
    const store = persistentMemory();
    await store.writeOwner("someone-else");
    const { sync, server, last } = setup({ store, owner: "me" });
    await sync.attach();
    sync.change({ kind: "add", id: "01new", text: "paper towels" }, label);
    await run(FLUSH_DELAY_MS);
    expect(server.writes()).toEqual([]);
    expect(last().status).toBe("signin");
    expect((await store.readOutbox()).size).toBe(1);

    await store.writeOwner("me");
    const mine = setup({ store, owner: "me" });
    await mine.sync.attach();
    await run(0);
    expect(mine.server.writes()).toHaveLength(1);
    expect((await store.readOutbox()).size).toBe(0);
  });

  it("an editor that says the outbox is another account's (409 owner) keeps it all, unsent", async () => {
    const server = fakeServer();
    server.answer(() =>
      Response.json(
        { error: { code: "owner", message: "another account" } },
        { status: 409 },
      ),
    );
    const store = persistentMemory();
    await store.writeOwner("me");
    const { sync, last } = setup({ server, store, owner: "me" });
    await sync.attach();
    sync.change({ kind: "add", id: "01new", text: "paper towels" }, label);
    await run(60_000);
    /* Once, then no retrying: only a sign-in sends it. */
    expect(server.writes()).toHaveLength(1);
    expect(last().status).toBe("signin");
    expect(last().notes).toEqual([]);
    expect((await store.readOutbox()).size).toBe(1);
  });

  it("names this list's week-old changes, and leaves another list's for its page, unsent", async () => {
    let now = 1_000_000;
    const store = memoryShoppingStore();
    const offline = fakeServer();
    offline.answer(() => "offline");
    const other = setup({
      store,
      server: offline,
      list: "01list",
      now: () => now,
    });
    await other.sync.attach();
    other.sync.tick(["milk"], true, label);
    await run(FLUSH_DELAY_MS);
    other.sync.detach();
    const main = setup({ store, server: offline, now: () => now });
    await main.sync.attach();
    main.sync.tick(["eggs"], true, label);
    await run(FLUSH_DELAY_MS);
    main.sync.detach();

    now += HELD_MAX_AGE_MS + 1;
    const again = setup({ store, now: () => now });
    await again.sync.attach();
    expect(again.last().expired).toEqual([
      { list: "main", id: "eggs", what: "tick" },
    ]);
    await again.sync.flush({ withHeld: true });
    /* The 01list tick is neither sent nor dropped here. */
    expect(again.server.writes()).toEqual([]);
    expect([...(await store.readOutbox()).values()]).toMatchObject([
      { list: "01list", id: "milk", checked: true },
    ]);
  });

  it("a page going away doesn't wait for the lock another sender holds", async () => {
    const locks = fakeLocks();
    Object.defineProperty(navigator, "locks", {
      value: locks,
      configurable: true,
    });
    try {
      const { sync, server } = setup();
      await sync.attach();
      sync.tick(["eggs"], true, label);
      let release!: () => void;
      void locks.request(
        "recipe-shopping-outbox",
        () => new Promise<void>((resolve) => (release = resolve)),
      );
      sync.detach();
      await run(0);
      expect(server.writes()).toEqual([]);
      release();
      /* Unheld, the next send goes, inside the lock. */
      await sync.flush();
      expect(server.writes()).toHaveLength(1);
      expect(locks.taken).toContain("recipe-shopping-outbox");
    } finally {
      delete (navigator as { locks?: unknown }).locks;
    }
  });

  it("a refused POST drops the adds alone, named; the other changes still go", async () => {
    const server = fakeServer();
    server.answer((call) =>
      call.method === "POST"
        ? Response.json({ error: { message: "Too long" } }, { status: 422 })
        : Response.json({ items: [] }),
    );
    const { sync, store, last } = setup({ server });
    await sync.attach();
    sync.change({ kind: "add", id: "01new", text: "paper towels" }, label);
    sync.tick(["eggs"], true, label);
    await run(FLUSH_DELAY_MS);
    expect(server.writes().map((call) => [call.method, call.body])).toEqual([
      ["POST", { items: [{ id: "01new", text: "paper towels" }] }],
      ["PATCH", { check: ["eggs"] }],
    ]);
    expect((await store.readOutbox()).size).toBe(0);
    expect(last().notes.map(noteText)).toEqual([
      "add “paper towels” (Too long)",
    ]);
  });

  it("a 429, a 408, a 425 or a 200 that isn't the list is tried again, never dropped", async () => {
    for (const answer of [
      () => new Response("slow down", { status: 429 }),
      () => new Response("", { status: 408 }),
      () => new Response("", { status: 425 }),
      () => new Response("<html>a portal</html>", { status: 200 }),
    ]) {
      const server = fakeServer();
      server.answer(answer);
      const { sync, store, last } = setup({ server });
      await sync.attach();
      sync.tick(["eggs"], true, label);
      await run(FLUSH_DELAY_MS);
      expect(last().status).toBe("retrying");
      expect(last().notes).toEqual([]);
      expect((await store.readOutbox()).size).toBe(1);
      sync.detach();
    }
  });

  it("gives every call a timeout, and asks again while unreachable", async () => {
    const server = fakeServer();
    server.answer(() => "offline");
    const { sync, last } = setup({ server });
    await sync.attach();
    expect(await sync.probe()).toBe(false);
    expect(server.calls.every((call) => call.signal)).toBe(true);
    const asked = server.calls.length;
    server.answer(() => new Response("{}"));
    await run(REPROBE_MS);
    expect(server.calls.length).toBe(asked + 1);
    expect(last().reachable).toBe(true);
  });

  it("an answer on its way when the browser went offline doesn't say online", async () => {
    const server = fakeServer();
    const { sync, last } = setup({ server });
    await sync.attach();
    let arrive = () => {};
    server.answer(
      () =>
        /* Its body still coming in when the browser goes offline. */
        new Response(
          new ReadableStream({
            start(controller) {
              arrive = () => controller.close();
            },
          }),
        ),
    );
    const probe = sync.probe();
    await run(0);
    sync.markUnreachable();
    expect(last().status).toBe("offline");
    arrive();
    expect(await probe).toBe(false);
    expect(last().status).toBe("offline");

    /* The next look, sent since, does. */
    server.answer(() => new Response("{}"));
    await run(REPROBE_MS);
    expect(last().reachable).toBe(true);
  });

  it("a change saved from before the browser went offline is done, and the page stays offline", async () => {
    const server = fakeServer();
    const { sync, last, store } = setup({ server });
    await sync.attach();
    let arrive = () => {};
    server.answer(
      () =>
        new Response(
          new ReadableStream({
            start(controller) {
              arrive = () => {
                controller.enqueue(
                  new TextEncoder().encode(
                    JSON.stringify({ items: [{ id: "eggs", text: "eggs" }] }),
                  ),
                );
                controller.close();
              };
            },
          }),
        ),
    );
    sync.tick(["eggs"], true, label);
    await run(FLUSH_DELAY_MS);
    sync.markUnreachable();
    arrive();
    await run(0);
    expect((await store.readOutbox()).size).toBe(0);
    expect(last().status).toBe("offline");
  });

  it("two pages on one store keep each other's changes", async () => {
    const store = memoryShoppingStore();
    const offline = fakeServer();
    offline.answer(() => "offline");
    const a = setup({ store, server: offline });
    const b = setup({ store, server: offline });
    await a.sync.attach();
    await b.sync.attach();
    a.sync.tick(["eggs"], true, label);
    b.sync.tick(["milk"], true, label);
    await run(0);
    expect([...(await store.readOutbox()).values()].map((e) => e.id)).toEqual([
      "eggs",
      "milk",
    ]);
    await a.sync.refresh();
    expect(a.last().pending.size).toBe(2);
  });

  it("the page hidden: sends at once with keepalive, and asks the worker too", async () => {
    const { sync, server, background } = setup();
    await sync.attach();
    sync.tick(["eggs"], true, label);
    sync.flushNow();
    await run(0);
    expect(server.writes()[0].keepalive).toBe(true);
    expect(background).toHaveBeenCalled();
  });

  it("a page that went away is told nothing more, and one that came back is", async () => {
    const { sync, server, snapshots, last } = setup();
    server.answer(() => "offline");
    await sync.attach();
    /* The look for the editor is still out when the page goes. */
    const look = sync.probe();
    sync.detach();
    const told = snapshots.length;
    expect(await look).toBe(false);
    expect(snapshots).toHaveLength(told);
    await sync.attach();
    expect(last().reachable).toBe(false);
  });
});
