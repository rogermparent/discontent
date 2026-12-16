// 64d: the shopping list's outbox — one queue for every change the page can
// make offline, kept on the device until the server confirms it, replayed
// with each change's own time so the newer change wins.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  applyOps,
  couldntApplyText,
  MemoryOutboxStore,
  opKey,
  outboxChangesFor,
  queueOps,
  typedLines,
  ShoppingOutbox,
  type OutboxOp,
  type OutboxSnapshot,
} from "recipe-website-common/util/shoppingOutbox";
import { FLUSH_DELAY_MS } from "recipe-website-common/util/shoppingTickQueue";
import { keptListIsNewer } from "recipe-website-common/util/shoppingOfflineDb";
import type { ShoppingItem } from "recipe-website-common/util/shoppingTypes";

interface Call {
  method: string;
  body: {
    items?: { id: string; text: string; at: number }[];
    ops?: { kind: string; id: string; at: number; store?: string | null }[];
    sentAt: number;
  };
  keepalive: boolean;
  resolve(response: Response): void;
  reject(error: unknown): void;
}

/** A `fetch` whose answers the test hands out one at a time. */
function fakeFetch() {
  const calls: Call[] = [];
  const fetch = vi.fn(
    (_url: unknown, init?: RequestInit) =>
      new Promise<Response>((resolve, reject) => {
        calls.push({
          method: String(init?.method),
          body: JSON.parse(String(init?.body)),
          keepalive: Boolean(init?.keepalive),
          resolve,
          reject,
        });
      }),
  );
  return { fetch: fetch as unknown as typeof globalThis.fetch, calls };
}

const answer = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), { status });
const ok = (items: ShoppingItem[] = [], extra: Record<string, unknown> = {}) =>
  answer({ items, ...extra });

let clock = 1_000_000_000;

function setup({
  store = new MemoryOutboxStore(),
  hold = false,
  online = true,
  labels = new Map<string, string>(),
  legacy,
}: {
  store?: MemoryOutboxStore;
  hold?: boolean;
  online?: boolean;
  labels?: Map<string, string>;
  legacy?: { ticks: Map<string, boolean>; times: Map<string, number> };
} = {}) {
  const { fetch, calls } = fakeFetch();
  const snapshots: OutboxSnapshot[] = [];
  const items: ShoppingItem[][] = [];
  let cleared = false;
  const outbox = new ShoppingOutbox({
    list: "main",
    url: "/api/shopping",
    fetch,
    store,
    hold,
    now: () => clock,
    online: () => online,
    labelOf: (id) => labels.get(id),
    onItems: (next) => items.push(next.items),
    onChange: (snapshot) => snapshots.push(snapshot),
    ...(legacy
      ? {
          legacy: () => legacy,
          clearLegacy: () => {
            cleared = true;
          },
        }
      : {}),
  });
  const last = () => snapshots.at(-1) ?? outbox.snapshot();
  return {
    outbox,
    calls,
    store,
    items,
    last,
    wasCleared: () => cleared,
  };
}

/** Let resolved promises run their continuations. */
const settled = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  clock = 1_000_000_000;
});
afterEach(() => {
  vi.useRealTimers();
});

const op = (
  kind: OutboxOp["kind"],
  id: string,
  seq: number,
  extra: Partial<OutboxOp> = {},
): OutboxOp => ({
  key: opKey("main", kind, id),
  list: "main",
  kind,
  id,
  at: seq,
  seq,
  ...extra,
});

describe("queueOps and applyOps", () => {
  it("keeps one op per item and field: a later tick replaces an earlier one", () => {
    const first = queueOps(new Map(), [op("check", "a", 1)]);
    const ops = new Map(first.put.map((each) => [each.key, each]));
    const second = queueOps(ops, [op("uncheck", "a", 2), op("need", "a", 3)]);
    expect(second.put.map((each) => each.kind)).toEqual(["uncheck", "need"]);
    expect(second.drop).toEqual([]);
  });

  it("a removal drops the item's other ops, a queued add included, and later ops for it are ignored", () => {
    const ops = new Map(
      [op("add", "a", 1, { text: "eggs" }), op("check", "a", 2)].map((each) => [
        each.key,
        each,
      ]),
    );
    const removed = queueOps(ops, [op("remove", "a", 3)]);
    expect(removed.put.map((each) => each.kind)).toEqual(["remove"]);
    expect(removed.drop.sort()).toEqual(
      [opKey("main", "add", "a"), opKey("main", "check", "a")].sort(),
    );
    const after = new Map([[removed.put[0].key, removed.put[0]]]);
    expect(queueOps(after, [op("check", "a", 4)]).put).toEqual([]);
  });

  it("shows the list with the ops over it: ticks, flags, stores, removals, typed lines in order", () => {
    const items: ShoppingItem[] = [
      { id: "a", text: "eggs" },
      { id: "b", text: "milk", checked: true, store: "co-op" },
      { id: "c", text: "flour" },
    ];
    const shown = applyOps(items, [
      op("check", "a", 1),
      op("uncheck", "b", 2),
      op("store", "b", 3, { store: null }),
      op("need", "a", 4),
      op("remove", "c", 5),
      op("add", "z", 7, { text: "limes" }),
      op("add", "y", 6, { text: "salt" }),
      op("check", "y", 8),
    ]);
    expect(shown).toEqual([
      { id: "a", text: "eggs", checked: true, need: true },
      { id: "b", text: "milk" },
      { id: "y", text: "salt", manual: true, checked: true },
      { id: "z", text: "limes", manual: true },
    ]);
  });

  it("carries offline only what D1 allows: removals, flags, stores and typed lines", () => {
    expect(outboxChangesFor({ remove: ["a", "b"] })).toEqual([
      { kind: "remove", id: "a" },
      { kind: "remove", id: "b" },
    ]);
    expect(outboxChangesFor({ unneed: ["a"] })).toEqual([
      { kind: "unneed", id: "a" },
    ]);
    expect(outboxChangesFor({ set: { ids: ["a"], store: null } })).toEqual([
      { kind: "store", id: "a", store: null },
    ]);
    /* A source, names or a mix stay server actions (online only). */
    expect(outboxChangesFor({ removeSource: { for: "x" } })).toBeUndefined();
    expect(outboxChangesFor({ names: ["eggs"] })).toBeUndefined();
    expect(outboxChangesFor({ need: ["a"], remove: ["b"] })).toBeUndefined();
    expect(typedLines({ items: ["eggs", "milk"] })).toEqual(["eggs", "milk"]);
    expect(typedLines({ recipe: "pancakes" })).toBeUndefined();
    expect(typedLines({ items: ["eggs"], list: "x" })).toBeUndefined();
  });

  it("shows the kept list over a page no newer than the newest seen (the server's clock)", () => {
    const kept = { pageServedAt: 5_000 };
    /* The worker's old copy, or the very page last seen: the kept list. */
    expect(keptListIsNewer(4_000, kept)).toBe(true);
    expect(keptListIsNewer(5_000, kept)).toBe(true);
    /* A page rendered since: the server's list. */
    expect(keptListIsNewer(5_001, kept)).toBe(false);
    expect(keptListIsNewer(undefined, kept)).toBe(false);
    expect(keptListIsNewer(4_000, undefined)).toBe(false);
  });

  it("words the couldn't-apply note", () => {
    expect(
      couldntApplyText([
        { id: "a", label: "milk", reason: "newer" },
        { id: "b", label: "flour", reason: "gone" },
      ]),
    ).toBe(
      "Couldn't apply 2 changes made on this device: milk (changed later on another device); flour (no longer on the list).",
    );
  });
});

describe("ShoppingOutbox", () => {
  it("batches ticks into one PATCH of ops with their times, after the quiet spell", async () => {
    const { outbox, calls, store, last } = setup();
    await outbox.attach();
    outbox.tick(["a"], true);
    clock += 500;
    outbox.tick(["b", "a"], false);
    expect(last().pending).toEqual(
      new Map([
        ["a", false],
        ["b", false],
      ]),
    );
    await outbox.persisted();
    expect(store.ops.size).toBe(2);
    await vi.advanceTimersByTimeAsync(FLUSH_DELAY_MS);
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe("PATCH");
    expect(calls[0].body.ops).toEqual([
      { kind: "uncheck", id: "b", at: clock },
      { kind: "uncheck", id: "a", at: clock },
    ]);
    expect(calls[0].body.sentAt).toBe(clock);
    calls[0].resolve(ok([{ id: "a", text: "eggs" }]));
    await settled();
    await outbox.persisted();
    expect(store.ops.size).toBe(0);
    expect(last().status).toBe("idle");
  });

  it("sends a typed line at once as a POST with its own id, before the PATCH of the rest", async () => {
    const { outbox, calls, items } = setup();
    await outbox.attach();
    outbox.queue([
      { kind: "add", id: "01kcnew0000000000000000001", text: "limes" },
      { kind: "need", id: "b" },
    ]);
    await settled();
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe("POST");
    expect(calls[0].body.items).toEqual([
      { id: "01kcnew0000000000000000001", text: "limes", at: clock },
    ]);
    calls[0].resolve(ok([{ id: "01kcnew0000000000000000001", text: "limes" }]));
    await settled();
    expect(calls[1].method).toBe("PATCH");
    expect(calls[1].body.ops).toEqual([{ kind: "need", id: "b", at: clock }]);
    calls[1].resolve(ok([]));
    await settled();
    expect(items).toHaveLength(2);
    expect(outbox.size).toBe(0);
  });

  it("keeps everything offline, says so, and a later page sends it with the original times", async () => {
    const store = new MemoryOutboxStore();
    const first = setup({ store, online: false });
    await first.outbox.attach();
    const madeAt = clock;
    first.outbox.queue([
      { kind: "add", id: "01kcnew0000000000000000002", text: "masa" },
      { kind: "remove", id: "c" },
    ]);
    await settled();
    first.calls[0].reject(new TypeError("Failed to fetch"));
    await settled();
    expect(first.last().status).toBe("offline");
    /* The app is closed: the page goes away, and the keepalive fails too. */
    first.outbox.detach();
    await settled();
    first.calls.at(-1)!.reject(new TypeError("Failed to fetch"));
    await settled();
    await first.outbox.persisted();
    expect(store.ops.size).toBe(2);

    /* An hour later, back online: a new page reads the store. */
    clock += 3_600_000;
    const second = setup({ store });
    await second.outbox.attach();
    expect(second.last().ops.map((each) => each.kind)).toEqual([
      "add",
      "remove",
    ]);
    await vi.advanceTimersByTimeAsync(FLUSH_DELAY_MS);
    expect(second.calls[0].body).toEqual({
      items: [{ id: "01kcnew0000000000000000002", text: "masa", at: madeAt }],
      sentAt: clock,
    });
    second.calls[0].resolve(ok([]));
    await settled();
    expect(second.calls[1].body.ops).toEqual([
      { kind: "remove", id: "c", at: madeAt },
    ]);
    second.calls[1].resolve(ok([]));
    await settled();
    await second.outbox.persisted();
    expect(store.ops.size).toBe(0);
  });

  it("keeps a change made while its batch was in flight", async () => {
    const { outbox, calls, store, last } = setup();
    await outbox.attach();
    outbox.tick(["a"], true);
    await vi.advanceTimersByTimeAsync(FLUSH_DELAY_MS);
    clock += 10;
    outbox.tick(["a"], false);
    calls[0].resolve(ok([{ id: "a", text: "eggs", checked: true }]));
    await settled();
    expect(last().pending).toEqual(new Map([["a", false]]));
    await outbox.persisted();
    expect([...store.ops.values()].map((each) => each.kind)).toEqual([
      "uncheck",
    ]);
  });

  it("names what the server would not apply — older, gone, removed since — and never retries it", async () => {
    const labels = new Map([
      ["m", "milk"],
      ["g", "gone thing"],
    ]);
    const { outbox, calls, last } = setup({ labels });
    await outbox.attach();
    outbox.queue([
      { kind: "add", id: "01kcnew0000000000000000003", text: "tortillas" },
      { kind: "uncheck", id: "m" },
      { kind: "check", id: "g" },
      { kind: "remove", id: "r" },
    ]);
    await settled();
    calls[0].resolve(
      ok([], { removedSince: ["01kcnew0000000000000000003"], changed: false }),
    );
    await settled();
    calls[1].resolve(
      ok([{ id: "m", text: "milk", checked: true }], {
        skipped: ["m"],
        /* `r` was already gone: a removal of a removed item is no news. */
        unknown: ["g", "r"],
      }),
    );
    await settled();
    expect(last().notes).toEqual([
      {
        id: "01kcnew0000000000000000003",
        label: "tortillas",
        reason: "removed",
      },
      { id: "m", label: "milk", reason: "newer" },
      { id: "g", label: "gone thing", reason: "gone" },
    ]);
    expect(outbox.size).toBe(0);
    outbox.dismissNotes();
    expect(last().notes).toEqual([]);
  });

  it("retries a busy 503 with backoff, and drops nothing", async () => {
    const { outbox, calls, last } = setup();
    await outbox.attach();
    outbox.tick(["a"], true);
    await vi.advanceTimersByTimeAsync(FLUSH_DELAY_MS);
    calls[0].resolve(answer({ error: { code: "busy" } }, 503));
    await settled();
    expect(last().status).toBe("retrying");
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toHaveLength(2);
    calls[1].resolve(ok([]));
    await settled();
    expect(last().status).toBe("idle");
  });

  it("signed out keeps the changes and says sign in; they go once it answers again", async () => {
    const { outbox, calls, last } = setup();
    await outbox.attach();
    outbox.tick(["a"], true);
    await vi.advanceTimersByTimeAsync(FLUSH_DELAY_MS);
    calls[0].resolve(answer({ error: { code: "unauthenticated" } }, 401));
    await settled();
    expect(last().status).toBe("signed-out");
    expect(last().error).toMatch(/sign in/);
    expect(outbox.size).toBe(1);
    /* A later tick does not lose the state, and sends both. */
    outbox.tick(["b"], true);
    expect(last().status).toBe("signed-out");
    void outbox.flush();
    await settled();
    calls.at(-1)!.resolve(ok([]));
    await settled();
    expect(last().status).toBe("idle");
    expect(outbox.size).toBe(0);
  });

  it("a malformed request can never apply: dropped and named, not retried", async () => {
    const { outbox, calls, last } = setup({ labels: new Map([["a", "eggs"]]) });
    await outbox.attach();
    outbox.queue([{ kind: "store", id: "a", store: "gone-store" }]);
    await settled();
    calls[0].resolve(
      answer({ error: { code: "validation", message: "Bad store" } }, 400),
    );
    await settled();
    expect(outbox.size).toBe(0);
    expect(last().notes).toEqual([
      { id: "a", label: "eggs", reason: "refused" },
    ]);
    expect(last().error).toBe("Bad store");
  });

  it("sends with keepalive when the page goes away, and keeps the copy until answered", async () => {
    const { outbox, calls, store } = setup();
    await outbox.attach();
    outbox.tick(["a"], true);
    outbox.detach();
    expect(calls).toHaveLength(1);
    expect(calls[0].keepalive).toBe(true);
    await outbox.persisted();
    expect(store.ops.size).toBe(1);
    calls[0].resolve(ok([]));
    await settled();
    await outbox.persisted();
    expect(store.ops.size).toBe(0);
  });

  it("takes up ticks kept under the old localStorage keys, with their times", async () => {
    const legacy = {
      ticks: new Map([
        ["a", true],
        ["b", false],
      ]),
      times: new Map([["a", clock - 60_000]]),
    };
    const { outbox, calls, wasCleared } = setup({ legacy });
    await outbox.attach();
    expect(wasCleared()).toBe(true);
    await vi.advanceTimersByTimeAsync(FLUSH_DELAY_MS);
    expect(calls[0].body.ops).toEqual([
      { kind: "check", id: "a", at: clock - 60_000 },
      { kind: "uncheck", id: "b", at: clock },
    ]);
  });

  it("forgets the ops of items a server action removed", async () => {
    const { outbox } = setup();
    await outbox.attach();
    outbox.tick(["a", "b"], true);
    outbox.forget(["a"]);
    expect([...outbox.snapshot().pending.keys()]).toEqual(["b"]);
  });
});

describe("ShoppingOutbox holding ticks for Done shopping (38d, D4)", () => {
  it("holds ticks but still sends other changes; Done shopping sends the ticks", async () => {
    const { outbox, calls, last } = setup({ hold: true });
    await outbox.attach();
    outbox.tick(["a"], true);
    expect(last().status).toBe("held");
    outbox.queue([{ kind: "need", id: "b" }]);
    await vi.advanceTimersByTimeAsync(FLUSH_DELAY_MS * 4);
    expect(calls).toHaveLength(1);
    expect(calls[0].body.ops).toEqual([{ kind: "need", id: "b", at: clock }]);
    calls[0].resolve(ok([]));
    await settled();
    expect(last().status).toBe("held");

    const done = outbox.done();
    await settled();
    expect(calls[1].body.ops).toEqual([{ kind: "check", id: "a", at: clock }]);
    calls[1].resolve(ok([]));
    expect(await done).toEqual({ ok: true, sent: 1 });
    expect(last().status).toBe("idle");
  });

  it("keeps held ticks across a reload, and says so when Done shopping fails", async () => {
    const store = new MemoryOutboxStore();
    const first = setup({ store, hold: true });
    await first.outbox.attach();
    first.outbox.tick(["a"], true);
    first.outbox.detach();
    await first.outbox.persisted();
    expect(first.calls).toHaveLength(0);

    clock += 5 * 3_600_000;
    const second = setup({ store, hold: true });
    await second.outbox.attach();
    expect(second.last().pending).toEqual(new Map([["a", true]]));
    const done = second.outbox.done();
    await settled();
    second.calls[0].reject(new TypeError("Failed to fetch"));
    expect(await done).toEqual({ ok: false, sent: 0 });
    expect(second.last().error).toMatch(/press Done shopping to try again/);
    await second.outbox.persisted();
    expect(store.ops.size).toBe(1);
  });

  it("drops a tick held over a week and names it (39-D3)", async () => {
    const store = new MemoryOutboxStore();
    const first = setup({ store, hold: true });
    await first.outbox.attach();
    first.outbox.tick(["old"], true);
    clock += 6 * 24 * 3_600_000;
    first.outbox.tick(["recent"], true);
    first.outbox.detach();
    await first.outbox.persisted();

    clock += 2 * 24 * 3_600_000;
    const second = setup({ store, hold: true });
    await second.outbox.attach();
    expect(second.last().expired).toEqual(["old"]);
    expect([...second.last().pending.keys()]).toEqual(["recent"]);
  });

  it("the switch going off sends what was held", async () => {
    const { outbox, calls } = setup({ hold: true });
    await outbox.attach();
    outbox.tick(["a"], true);
    outbox.setHold(false);
    await vi.advanceTimersByTimeAsync(FLUSH_DELAY_MS);
    expect(calls[0].body.ops).toEqual([{ kind: "check", id: "a", at: clock }]);
  });
});
