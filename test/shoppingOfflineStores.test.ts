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
  bindKeptShoppingSession,
  bindShoppingSession,
  idbShoppingStore,
  readJournal,
  replayJournal,
  SHOPPING_DB,
  type JournalEntry,
  type JournalStorage,
  memoryShoppingStore,
  openShoppingDb,
  ownerSignedIn,
  SHOPPING_KEPT_FLAG,
  shoppingDbExists,
  withMemoryFallback,
  type ShoppingOfflineStore,
} from "recipe-website-common/util/shoppingOfflineDb";
import { OutboxSync } from "recipe-website-common/util/shoppingOutboxSync";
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

    /* A session's end keeps the outbox and its notes (the owner's, for
     * their next sign-in) and drops the kept list… */
    await store.clear({ outbox: false });
    expect((await store.readOutbox()).size).toBe(1);
    expect(await store.readNotes()).toHaveLength(1);
    expect(await store.readOwner()).toBe("a");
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

describe("a store that falls back to memory", () => {
  /** IndexedDB that works until `broken`, then refuses every call. */
  function breakable() {
    const { store } = pageStore();
    const state = { broken: false };
    const guarded = Object.fromEntries(
      Object.entries(store).map(([name, value]) => [
        name,
        typeof value === "function"
          ? (...args: unknown[]) =>
              state.broken
                ? Promise.reject(new Error("IndexedDB went away"))
                : (value as (...a: unknown[]) => unknown)(...args)
          : value,
      ]),
    ) as unknown as ShoppingOfflineStore;
    return { store: withMemoryFallback(guarded), state };
  }

  it("still sends after IndexedDB fails past the bind, as the same owner", async () => {
    const { store, state } = breakable();
    await bindShoppingSession(store, "a");
    state.broken = true;
    const calls: unknown[] = [];
    const sync = new OutboxSync({
      list: "main",
      store,
      owner: "a",
      fetch: (async (_url: unknown, init?: RequestInit) => {
        calls.push(JSON.parse(String(init?.body)));
        return Response.json(LIST);
      }) as typeof fetch,
      onItems: () => undefined,
      onChange: () => undefined,
    });
    sync.change({ kind: "add", id: "01new", text: "paper towels" }, label);
    await sync.flush();
    expect(store.persistent).toBe(false);
    /* Seeded with the owner and session the bind wrote. */
    expect(await store.readOwner()).toBe("a");
    expect(await ownerSignedIn(store)).toBe(true);
    expect(calls).toEqual([{ items: [{ id: "01new", text: "paper towels" }] }]);
    expect(sync.snapshot().status).not.toBe("signin");
  });
});

describe("shoppingDbExists", () => {
  it("asks indexedDB.databases(), and without it the flag the first open set", async () => {
    const factory = new IDBFactory();
    const flags = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => flags.get(key) ?? null,
      setItem: (key: string, value: string) => flags.set(key, value),
    });
    try {
      vi.stubGlobal("indexedDB", factory);
      expect(await shoppingDbExists()).toBe(false);
      await openShoppingDb(factory);
      expect(await shoppingDbExists()).toBe(true);
      /* No databases(): the flag answers. */
      vi.stubGlobal("indexedDB", { open: factory.open.bind(factory) });
      expect(await shoppingDbExists()).toBe(false);
      flags.set(SHOPPING_KEPT_FLAG, "1");
      expect(await shoppingDbExists()).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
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
  const calls: {
    method: string;
    url: string;
    body: unknown;
    owner: string | undefined;
  }[] = [];
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    const headers = init.headers as Record<string, string>;
    calls.push({
      method: String(init.method),
      url,
      body,
      owner: headers["x-shopping-owner"],
    });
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

  it("says whose outbox it is; another account's session (409 owner) keeps it all", async () => {
    const { store, sw } = await signedIn([{ kind: "check", ids: ["eggs"] }]);
    const { calls, fetch } = server(() =>
      Response.json({ error: { code: "owner" } }, { status: 409 }),
    );
    expect(await worker.replay({ store: sw, fetch })).toBe("owner");
    expect(calls.map((c) => c.owner)).toEqual(["a"]);
    expect((await store.readOutbox()).size).toBe(1);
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

/*
 * 69x (from PR #42): each change goes to a `localStorage` journal at once,
 * before IndexedDB has it, and is replayed at the next load — so a tick
 * made offline a moment before the app is swiped away is not lost.
 */
describe("the outbox journal (69x)", () => {
  /** `localStorage`, in memory. */
  function memoryStorage(): JournalStorage & { data: Map<string, string> } {
    const data = new Map<string, string>();
    return {
      data,
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => void data.set(key, value),
      removeItem: (key) => void data.delete(key),
    };
  }

  /** A store whose database never opens: a page that goes away first. */
  const neverOpens = () => idbShoppingStore(() => new Promise(() => undefined));

  function page(
    store: ShoppingOfflineStore,
    journal: JournalStorage,
    owner = "a",
    fetch: typeof globalThis.fetch = (async () =>
      Response.json(LIST)) as typeof globalThis.fetch,
  ) {
    return new OutboxSync({
      list: "main",
      store,
      owner,
      journal,
      fetch,
      onItems: () => undefined,
      onChange: () => undefined,
    });
  }

  function entry(owner: string | null, ids = ["eggs"]): JournalEntry {
    return {
      n: `old-${owner}`,
      owner,
      list: "main",
      change: { kind: "check", ids },
      labels: { eggs: "10 eggs" },
      at: Date.now(),
    };
  }

  it("journals a change synchronously, and takes it out once the store has it", async () => {
    const journal = memoryStorage();
    const { store } = pageStore();
    await bindShoppingSession(store, "a", journal);
    const sync = page(store, journal);
    sync.change({ kind: "check", ids: ["eggs"] }, label);
    /* No await yet: the journal has it already, with its owner. */
    expect(readJournal(journal)).toMatchObject([
      { owner: "a", list: "main", change: { kind: "check", ids: ["eggs"] } },
    ]);
    await sync.refresh();
    expect(readJournal(journal)).toEqual([]);
    expect([...(await store.readOutbox()).keys()]).toEqual(["main\neggs"]);
  });

  it("replays a change the page went away before writing, at the next load", async () => {
    const journal = memoryStorage();
    const factory = new IDBFactory();
    /* The tick, offline, and the app swiped away before IndexedDB opened. */
    page(neverOpens(), journal).change(
      { kind: "check", ids: ["eggs"] },
      () => "10 eggs",
    );
    expect(readJournal(journal)).toHaveLength(1);

    /* The next load: the page binds, attaches, and the tick is sent. */
    const store = idbShoppingStore(() => openShoppingDb(factory));
    await bindShoppingSession(store, "a", journal);
    const bodies: unknown[] = [];
    const sync = page(store, journal, "a", (async (
      _url: unknown,
      init?: RequestInit,
    ) => {
      bodies.push(JSON.parse(String(init?.body)));
      return Response.json(LIST);
    }) as typeof fetch);
    await sync.attach();
    expect(readJournal(journal)).toEqual([]);
    expect((await store.readOutbox()).get("main\neggs")).toMatchObject({
      checked: true,
      label: "10 eggs",
    });
    await sync.flush();
    expect(bodies).toEqual([{ check: ["eggs"] }]);
    expect((await store.readOutbox()).size).toBe(0);
  });

  it("drops another account's journal, never sending it", async () => {
    const journal = memoryStorage();
    journal.setItem(
      "recipe-shopping-journal",
      JSON.stringify([entry("b"), entry("a", ["milk"])]),
    );
    const { store } = pageStore();
    /* B's page: A's entry goes at the bind, B's own stays to replay. */
    await bindShoppingSession(store, "b", journal);
    expect(readJournal(journal).map((e) => e.owner)).toEqual(["b"]);

    /* A signs in on this device: B's goes, unsent. */
    await bindShoppingSession(store, "a", journal);
    expect(readJournal(journal)).toEqual([]);
    const fetch = vi.fn(async () => Response.json(LIST));
    const sync = page(store, journal, "a", fetch as typeof globalThis.fetch);
    await sync.attach();
    await sync.flush();
    expect(fetch).not.toHaveBeenCalled();
    expect((await store.readOutbox()).size).toBe(0);
  });

  it("replays only into a store bound to the entry's owner", async () => {
    const journal = memoryStorage();
    journal.setItem("recipe-shopping-journal", JSON.stringify([entry("a")]));
    const { store } = pageStore();
    await store.writeOwner("b");
    expect(await replayJournal(store, "a", journal)).toBe(0);
    /* Kept for A's own page, which binds first. */
    expect(readJournal(journal)).toHaveLength(1);
    await bindShoppingSession(store, "a", journal);
    expect(await replayJournal(store, "a", journal)).toBe(1);
    expect([...(await store.readOutbox()).keys()]).toEqual(["main\neggs"]);
    expect(readJournal(journal)).toEqual([]);
  });

  it("the registrar opens no database on a cold load, and replays a journal on any page", async () => {
    const factory = new IDBFactory();
    const journal = memoryStorage();
    vi.stubGlobal("indexedDB", factory);
    vi.stubGlobal("localStorage", journal);
    try {
      /* Nothing kept, nothing journalled: no database made. */
      await bindKeptShoppingSession("a");
      expect((await factory.databases()).map((db) => db.name)).not.toContain(
        SHOPPING_DB,
      );

      /* A journalled tick (its page never opened the database): replayed. */
      journal.setItem(
        "recipe-shopping-journal",
        JSON.stringify([entry("b"), entry("a")]),
      );
      await bindKeptShoppingSession("a");
      expect(readJournal(journal)).toEqual([]);
      const store = idbShoppingStore(() => openShoppingDb(factory));
      expect(await store.readOwner()).toBe("a");
      expect([...(await store.readOutbox()).keys()]).toEqual(["main\neggs"]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
