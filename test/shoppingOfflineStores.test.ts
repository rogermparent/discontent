// @vitest-environment node
//
// 64d (69d review): the shopping outbox's stores over a real IndexedDB
// (fake-indexeddb) — the page's (`shoppingOfflineDb.ts`) and the worker's
// (`sw-shopping.js`), one database between them — and the worker's
// Background Sync replay: who it sends for, and what each answer does.
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it, vi } from "vitest";
import {
  bindShoppingSession,
  idbShoppingStore,
  memoryShoppingStore,
  openShoppingDb,
  ownerSignedIn,
  type ShoppingOfflineStore,
} from "recipe-website-common/util/shoppingOfflineDb";
import {
  applyChange,
  CHANGE_MAX_AGE_MS,
  type OutboxChange,
  type OutboxEntry,
} from "recipe-website-common/util/shoppingOutbox";

const label = (id: string) => id;

/** A fresh database, and the page's store over it. */
function pageStore(factory = new IDBFactory()) {
  return { factory, store: idbShoppingStore(() => openShoppingDb(factory)) };
}

async function put(
  store: ShoppingOfflineStore,
  changes: OutboxChange[],
  at = Date.now(),
  list = "main",
) {
  await store.updateOutbox((entries) =>
    changes.reduce(
      (next, change, i) => applyChange(next, list, change, label, at + i),
      entries,
    ),
  );
}

describe.each([
  ["memory", () => memoryShoppingStore()],
  ["IndexedDB", () => pageStore().store],
])("the %s store", (_name, make) => {
  it("keeps the outbox, the notes, the kept list, the owner and the session", async () => {
    const store = make();
    await put(store, [{ kind: "check", ids: ["eggs"] }]);
    expect([...(await store.readOutbox()).keys()]).toEqual(["main\neggs"]);
    await store.addNotes([
      {
        at: 1,
        list: "main",
        label: "eggs",
        change: "tick",
        reason: "removed",
      },
    ]);
    expect(await store.readNotes()).toHaveLength(1);
    await store.writeSnapshot({ list: "main", at: 5, state: { items: [] } });
    expect((await store.readSnapshot("main"))?.at).toBe(5);
    await store.writeOwner("a");
    await store.writeSession("a");
    expect(await ownerSignedIn(store)).toBe(true);

    /* Signing out keeps the outbox (sent at the next sign-in)… */
    await store.clear({ outbox: false });
    expect((await store.readOutbox()).size).toBe(1);
    expect(await store.readSnapshot("main")).toBeUndefined();
    /* …and a sign-out that chose to lose it drops it all. */
    await store.clear({ outbox: true });
    expect((await store.readOutbox()).size).toBe(0);
    expect(await store.readOwner()).toBeUndefined();
  });

  it("is bound to one account: another's outbox goes, a guest page sends nothing", async () => {
    const store = make();
    await bindShoppingSession(store, "a");
    await put(store, [{ kind: "add", id: "01a", text: "paper towels" }]);
    expect(await ownerSignedIn(store)).toBe(true);

    /* Signed out (A's session over): A's outbox stays, but isn't sent. */
    await bindShoppingSession(store, null);
    expect(await store.readSession()).toBe("guest");
    expect(await ownerSignedIn(store)).toBe(false);
    expect((await store.readOutbox()).size).toBe(1);

    /* A again: sent. */
    await bindShoppingSession(store, "a");
    expect(await ownerSignedIn(store)).toBe(true);

    /* B signs in on this device: A's outbox is dropped, B owns it now. */
    await bindShoppingSession(store, "b");
    expect((await store.readOutbox()).size).toBe(0);
    expect(await store.readOwner()).toBe("b");
    expect(await ownerSignedIn(store)).toBe(true);
  });
});

/* The worker's copy, in a sandbox with this IndexedDB and Web Locks. */
type Replay = (options: {
  store: unknown;
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  now?: () => number;
  locks?: { request(name: string, fn: () => Promise<unknown>): unknown };
  announce?: () => void;
}) => Promise<string>;

function loadWorker(): {
  idbStore(factory: IDBFactory): unknown;
  replay: Replay;
} {
  const source = readFileSync(
    path.resolve(
      __dirname,
      "../websites/recipe-website/editor/public/sw-shopping.js",
    ),
    "utf8",
  );
  const sandbox = {
    self: {} as Record<string, unknown>,
    AbortSignal,
    BroadcastChannel: undefined,
  };
  vm.runInNewContext(source, sandbox);
  return sandbox.self.swShopping as ReturnType<typeof loadWorker>;
}

const worker = loadWorker();

function server(answer: (method: string, body: unknown) => Response) {
  const calls: { method: string; url: string; body: unknown }[] = [];
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    calls.push({ method: String(init.method), url, body });
    return answer(String(init.method), body);
  });
  return { calls, fetch };
}

const LIST = { items: [] };

/** A database A owns and is signed in to, with `changes` waiting. */
async function signedIn(changes: OutboxChange[], at?: number) {
  const { factory, store } = pageStore();
  await bindShoppingSession(store, "a");
  await put(store, changes, at);
  return { factory, store, sw: worker.idbStore(factory) };
}

describe("sw-shopping.js replay", () => {
  it("sends the outbox through the page's own database, then empties it", async () => {
    const { store, sw } = await signedIn([
      { kind: "add", id: "01new", text: "paper towels" },
      { kind: "check", ids: ["eggs"] },
      { kind: "check", ids: ["milk"], held: true },
    ]);
    const { calls, fetch } = server(() => Response.json(LIST));
    const announce = vi.fn();
    expect(await worker.replay({ store: sw, fetch, announce })).toBe("ok");
    expect(calls.map((c) => [c.method, c.body])).toEqual([
      ["POST", { items: [{ id: "01new", text: "paper towels" }] }],
      ["PATCH", { check: ["eggs"] }],
    ]);
    /* The held tick waits for Done shopping. */
    expect([...(await store.readOutbox()).keys()]).toEqual(["main\nmilk"]);
    expect(announce).toHaveBeenCalled();
  });

  it("sends nothing for an outbox that isn't the signed-in account's", async () => {
    const { store, sw } = await signedIn([{ kind: "check", ids: ["eggs"] }]);
    await bindShoppingSession(store, null);
    const { calls, fetch } = server(() => Response.json(LIST));
    expect(await worker.replay({ store: sw, fetch })).toBe("owner");
    /* B signed in since: A's outbox was dropped, nothing to send. */
    await bindShoppingSession(store, "b");
    expect(await worker.replay({ store: sw, fetch })).toBe("ok");
    expect(calls).toEqual([]);
  });

  it("signed out (401) stops and keeps the outbox", async () => {
    const { store, sw } = await signedIn([{ kind: "check", ids: ["eggs"] }]);
    const { fetch } = server(() => new Response("", { status: 401 }));
    expect(await worker.replay({ store: sw, fetch })).toBe("signin");
    expect((await store.readOutbox()).size).toBe(1);
  });

  it("a 503, a 429 or a 200 that isn't the list fails the sync, to be tried again, keeping it all", async () => {
    for (const answer of [
      () => new Response("", { status: 503 }),
      () => new Response("", { status: 429 }),
      () => new Response("<html></html>", { status: 200 }),
    ]) {
      const { store, sw } = await signedIn([{ kind: "check", ids: ["eggs"] }]);
      const { fetch } = server(answer);
      await expect(worker.replay({ store: sw, fetch })).rejects.toThrow();
      expect((await store.readOutbox()).size).toBe(1);
    }
  });

  it("a refused POST drops the adds alone, named; the PATCH still goes", async () => {
    const { store, sw } = await signedIn([
      { kind: "add", id: "01new", text: "paper towels" },
      { kind: "check", ids: ["eggs"] },
    ]);
    const { calls, fetch } = server((method) =>
      method === "POST"
        ? Response.json({ error: { message: "Too long" } }, { status: 422 })
        : Response.json(LIST),
    );
    expect(await worker.replay({ store: sw, fetch })).toBe("ok");
    expect(calls.map((c) => c.method)).toEqual(["POST", "PATCH"]);
    expect(calls[1].body).toEqual({ check: ["eggs"] });
    expect((await store.readOutbox()).size).toBe(0);
    expect(await store.readNotes()).toMatchObject([
      { change: "add", reason: "refused", message: "Too long" },
    ]);
  });

  it("leaves a tick over a week old for the page to drop and name", async () => {
    const old = Date.now() - CHANGE_MAX_AGE_MS - 60_000;
    const { store, sw } = await signedIn(
      [{ kind: "check", ids: ["eggs"] }],
      old,
    );
    const { calls, fetch } = server(() => Response.json(LIST));
    expect(await worker.replay({ store: sw, fetch })).toBe("ok");
    expect(calls).toEqual([]);
    expect((await store.readOutbox()).size).toBe(1);
  });

  it("holds the outbox's lock while it sends", async () => {
    const { sw } = await signedIn([{ kind: "check", ids: ["eggs"] }]);
    const held: string[] = [];
    const locks = {
      request: (name: string, fn: () => Promise<unknown>) => {
        held.push(name);
        return fn();
      },
    };
    const { fetch } = server(() => Response.json(LIST));
    expect(await worker.replay({ store: sw, fetch, locks })).toBe("ok");
    expect(held).toEqual(["recipe-shopping-outbox"]);
  });

  it("reads what the page wrote, and the page reads what it settled", async () => {
    const { store, sw } = await signedIn([{ kind: "check", ids: ["eggs"] }]);
    const read = (await (
      sw as { readOutbox(): Promise<Map<string, OutboxEntry>> }
    ).readOutbox()) as Map<string, OutboxEntry>;
    expect([...read.values()].map((entry) => entry.id)).toEqual(["eggs"]);
    const { fetch } = server(() =>
      Response.json({ items: [], unknown: ["eggs"] }),
    );
    await worker.replay({ store: sw, fetch });
    expect((await store.readOutbox()).size).toBe(0);
    expect(await store.readNotes()).toMatchObject([
      { label: "eggs", reason: "removed" },
    ]);
  });
});
