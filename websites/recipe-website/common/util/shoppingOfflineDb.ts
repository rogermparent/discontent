/**
 * 64d: the shopping list on this device — IndexedDB `recipe-shopping`:
 *
 * - `outbox` — the changes not yet confirmed (`shoppingOutbox.ts`), one
 *   record per item, keyed `list\nid`;
 * - `lists` — the last list the editor answered, keyed by list id: only the
 *   main list (D6), stamped with when (`at`, the server's clock) so a page
 *   can tell whether it is older than what this device last heard;
 * - `meta` — `notes` (changes that couldn't apply, D3), `owner` (whose
 *   outbox this is: a hash of the user's id, `sessionKeyOf`) and `session`
 *   (who the last page here was for: that hash, or `guest`). Only when the
 *   two are the same does anything send the outbox (69d review): the worker
 *   replays with whatever cookie the browser has.
 *
 * The service worker's Background Sync (`public/sw-shopping.js`) opens the
 * same database with the same names; change them together.
 *
 * Where IndexedDB does not open (a private window that refuses it, a very
 * old browser), a store in memory stands in: the list works, and what is
 * queued lives as long as the page.
 *
 * **A change is journalled first** (69x, from PR #42). IndexedDB commits
 * asynchronously, and a page that goes away — the installed app swiped
 * away offline a moment after a tick, Android killing it — loses a write it
 * had not started or finished. So each change the person makes is appended
 * to a `localStorage` journal at once, synchronously, and taken out when its
 * write is in the store; what is left is replayed into the store at the next
 * load (`replayJournal`). Each entry carries its owner (`sessionKeyOf`): one
 * from another account is dropped, never replayed or sent, and signing out
 * clears the journal with the outbox.
 */
import type { OutboxChange, OutboxEntry, OutboxNote } from "./shoppingOutbox";
import { applyChange, mergeNotes } from "./shoppingOutbox";

export const SHOPPING_DB = "recipe-shopping";
export const SHOPPING_DB_VERSION = 1;
/** Tabs and the worker say "the outbox or a list changed" here. */
export const SHOPPING_CHANNEL = "recipe-shopping";
/** The Background Sync tag the page registers and the worker answers. */
export const SHOPPING_SYNC_TAG = "shopping-outbox";
/** The Web Lock every sender holds (pages and the worker). */
export const SHOPPING_OUTBOX_LOCK = "recipe-shopping-outbox";
/** `meta.session` for a page rendered for no one. */
export const GUEST_SESSION = "guest";

export interface ShoppingSnapshot<State = unknown> {
  list: string;
  /** When the server answered this state (its clock, ms). */
  at: number;
  state: State;
}

export interface ShoppingOfflineStore {
  /** False for the in-memory stand-in. */
  readonly persistent: boolean;
  readOutbox(): Promise<Map<string, OutboxEntry>>;
  /** Read, change and write the outbox in one transaction. */
  updateOutbox(
    change: (entries: Map<string, OutboxEntry>) => Map<string, OutboxEntry>,
  ): Promise<Map<string, OutboxEntry>>;
  readNotes(): Promise<OutboxNote[]>;
  addNotes(notes: readonly OutboxNote[]): Promise<OutboxNote[]>;
  clearNotes(): Promise<void>;
  readSnapshot<State>(
    list: string,
  ): Promise<ShoppingSnapshot<State> | undefined>;
  writeSnapshot(snapshot: ShoppingSnapshot): Promise<void>;
  readOwner(): Promise<string | undefined>;
  writeOwner(owner: string): Promise<void>;
  readSession(): Promise<string | undefined>;
  writeSession(session: string): Promise<void>;
  /**
   * Everything (`outbox: true`: a sign-out that chose to, or another
   * account's), or only the kept lists — the outbox and its notes are the
   * owner's, kept for their next sign-in (69d review).
   */
  clear(options: { outbox: boolean }): Promise<void>;
}

/** In memory: tests, and where IndexedDB will not open. */
export function memoryShoppingStore(): ShoppingOfflineStore {
  let outbox = new Map<string, OutboxEntry>();
  let notes: OutboxNote[] = [];
  const lists = new Map<string, ShoppingSnapshot>();
  let owner: string | undefined;
  let session: string | undefined;
  return {
    persistent: false,
    readOutbox: async () => new Map(outbox),
    updateOutbox: async (change) => {
      outbox = new Map(change(new Map(outbox)));
      return new Map(outbox);
    },
    readNotes: async () => [...notes],
    addNotes: async (added) => {
      notes = mergeNotes(notes, added);
      return [...notes];
    },
    clearNotes: async () => {
      notes = [];
    },
    readSnapshot: async <State>(list: string) =>
      lists.get(list) as ShoppingSnapshot<State> | undefined,
    writeSnapshot: async (snapshot) => {
      lists.set(snapshot.list, snapshot);
    },
    readOwner: async () => owner,
    writeOwner: async (value) => {
      owner = value;
    },
    readSession: async () => session,
    writeSession: async (value) => {
      session = value;
    },
    clear: async ({ outbox: all }) => {
      if (all) {
        outbox = new Map();
        owner = undefined;
        session = undefined;
        notes = [];
      }
      lists.clear();
    },
  };
}

function promised<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("aborted"));
  });
}

/** The database, made on first open (the worker's `sw-shopping.js` too). */
export function openShoppingDb(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(SHOPPING_DB, SHOPPING_DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("outbox")) {
        db.createObjectStore("outbox", { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains("lists")) {
        db.createObjectStore("lists", { keyPath: "list" });
      }
      if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("IndexedDB blocked"));
  });
}

/** The store over IndexedDB. Each call is its own transaction. */
export function idbShoppingStore(
  open: () => Promise<IDBDatabase>,
): ShoppingOfflineStore {
  let db: Promise<IDBDatabase> | undefined;
  const database = () => {
    db ??= open().then((opened) => {
      /* Another tab or the worker upgrading: let it, open again next call. */
      opened.onversionchange = () => {
        opened.close();
        db = undefined;
      };
      return opened;
    });
    return db;
  };
  const readAll = async (
    tx: IDBTransaction,
  ): Promise<Map<string, OutboxEntry>> => {
    const rows = (await promised(
      tx.objectStore("outbox").getAll(),
    )) as OutboxEntry[];
    return new Map(rows.map((row) => [row.key, row]));
  };
  const meta = async <T>(key: string): Promise<T | undefined> => {
    const tx = (await database()).transaction("meta", "readonly");
    return (await promised(tx.objectStore("meta").get(key))) as T | undefined;
  };
  return {
    persistent: true,
    readOutbox: async () =>
      readAll((await database()).transaction("outbox", "readonly")),
    updateOutbox: async (change) => {
      const tx = (await database()).transaction("outbox", "readwrite");
      const store = tx.objectStore("outbox");
      /*
       * Inside the transaction, with no await between the read and the
       * writes, so another tab or the worker can't write in between.
       */
      const result = await new Promise<Map<string, OutboxEntry>>(
        (resolve, reject) => {
          const read = store.getAll();
          read.onerror = () => reject(read.error);
          read.onsuccess = () => {
            const before = new Map(
              (read.result as OutboxEntry[]).map((row) => [row.key, row]),
            );
            let after: Map<string, OutboxEntry>;
            try {
              after = change(new Map(before));
            } catch (error) {
              tx.abort();
              reject(error);
              return;
            }
            for (const key of before.keys()) {
              if (!after.has(key)) store.delete(key);
            }
            for (const [key, entry] of after) {
              if (before.get(key) !== entry) store.put(entry);
            }
            resolve(after);
          };
        },
      );
      await done(tx);
      return result;
    },
    readNotes: async () => (await meta<OutboxNote[]>("notes")) ?? [],
    addNotes: async (added) => {
      const tx = (await database()).transaction("meta", "readwrite");
      const store = tx.objectStore("meta");
      const before = ((await promised(store.get("notes"))) ??
        []) as OutboxNote[];
      const next = mergeNotes(before, added);
      store.put(next, "notes");
      await done(tx);
      return next;
    },
    clearNotes: async () => {
      const tx = (await database()).transaction("meta", "readwrite");
      tx.objectStore("meta").delete("notes");
      await done(tx);
    },
    readSnapshot: async <State>(list: string) => {
      const tx = (await database()).transaction("lists", "readonly");
      return (await promised(tx.objectStore("lists").get(list))) as
        ShoppingSnapshot<State> | undefined;
    },
    writeSnapshot: async (snapshot) => {
      const tx = (await database()).transaction("lists", "readwrite");
      tx.objectStore("lists").put(snapshot);
      await done(tx);
    },
    readOwner: () => meta<string>("owner"),
    writeOwner: async (owner) => {
      const tx = (await database()).transaction("meta", "readwrite");
      tx.objectStore("meta").put(owner, "owner");
      await done(tx);
    },
    readSession: () => meta<string>("session"),
    writeSession: async (session) => {
      const tx = (await database()).transaction("meta", "readwrite");
      tx.objectStore("meta").put(session, "session");
      await done(tx);
    },
    clear: async ({ outbox }) => {
      const names = outbox ? ["outbox", "lists", "meta"] : ["lists"];
      const tx = (await database()).transaction(names, "readwrite");
      tx.objectStore("lists").clear();
      if (outbox) {
        tx.objectStore("outbox").clear();
        tx.objectStore("meta").clear();
      }
      await done(tx);
    },
  };
}

/**
 * Wraps `store` so the first failure (IndexedDB refused, quota) moves every
 * later call to a store in memory: the page goes on. The memory store starts
 * with the owner and session last read or written (69d review), so a page
 * bound before the failure still sends.
 */
export function withMemoryFallback(
  store: ShoppingOfflineStore,
): ShoppingOfflineStore {
  let current = store;
  let owner: string | undefined;
  let session: string | undefined;
  const fallBack = async () => {
    const memory = memoryShoppingStore();
    if (owner !== undefined) await memory.writeOwner(owner);
    if (session !== undefined) await memory.writeSession(session);
    current = memory;
  };
  const fall =
    <A extends unknown[], R>(
      pick: (s: ShoppingOfflineStore) => (...args: A) => Promise<R>,
    ) =>
    async (...args: A): Promise<R> => {
      try {
        return await pick(current)(...args);
      } catch (error) {
        if (!current.persistent) throw error;
        await fallBack();
        return pick(current)(...args);
      }
    };
  const remember =
    <A extends unknown[], R>(
      call: (...args: A) => Promise<R>,
      seen: (args: A, result: R) => void,
    ) =>
    async (...args: A): Promise<R> => {
      const result = await call(...args);
      seen(args, result);
      return result;
    };
  return {
    get persistent() {
      return current.persistent;
    },
    readOutbox: fall((s) => s.readOutbox),
    updateOutbox: fall((s) => s.updateOutbox),
    readNotes: fall((s) => s.readNotes),
    addNotes: fall((s) => s.addNotes),
    clearNotes: fall((s) => s.clearNotes),
    readSnapshot: fall(
      (s) => s.readSnapshot,
    ) as ShoppingOfflineStore["readSnapshot"],
    writeSnapshot: fall((s) => s.writeSnapshot),
    readOwner: remember(
      fall((s) => s.readOwner),
      (_args, value) => {
        owner = value;
      },
    ),
    writeOwner: remember(
      fall((s) => s.writeOwner),
      ([value]) => {
        owner = value;
      },
    ),
    readSession: remember(
      fall((s) => s.readSession),
      (_args, value) => {
        session = value;
      },
    ),
    writeSession: remember(
      fall((s) => s.writeSession),
      ([value]) => {
        session = value;
      },
    ),
    clear: remember(
      fall((s) => s.clear),
      ([options]) => {
        if (options.outbox) owner = session = undefined;
      },
    ),
  };
}

/**
 * Every load (the registrar, `ServiceWorker.tsx`; `/shopping` too): who this
 * page is for. Signed in as someone other than the outbox's owner, the
 * outbox is another account's and goes; then this account owns it. A guest
 * page owns nothing: the outbox stays for its owner's next sign-in, but
 * nothing sends it meanwhile (`session` is not the owner).
 */
export async function bindShoppingSession(
  store: ShoppingOfflineStore,
  key: string | null | undefined,
  journal: JournalStorage | undefined = pageJournal(),
): Promise<void> {
  /* Under the senders' lock: never mid-send of the outbox it may drop. */
  await withOutboxLock(async () => {
    try {
      if (key) {
        /* 69x: another account's journalled changes go with its outbox. */
        if (journal) dropOthersJournal(journal, key);
        const owner = await store.readOwner();
        if (owner !== undefined && owner !== key) {
          await store.clear({ outbox: true });
        }
        if (owner !== key) await store.writeOwner(key);
      }
      await store.writeSession(key || GUEST_SESSION);
    } catch {
      /* The store failed: nothing is kept to send anyway. */
    }
  });
}

/**
 * `run` holding the outbox's lock (Web Locks: one sender at a time across
 * this browser's tabs and its worker); without Web Locks, as it is. With
 * `ifAvailable`, `undefined` at once when another holds it.
 */
export function withOutboxLock<T>(
  run: () => Promise<T>,
  { ifAvailable = false }: { ifAvailable?: boolean } = {},
): Promise<T | undefined> {
  const locks =
    typeof navigator === "undefined"
      ? undefined
      : (navigator as Navigator & { locks?: LockManager }).locks;
  if (!locks) return run();
  if (!ifAvailable) {
    return locks.request(SHOPPING_OUTBOX_LOCK, run) as Promise<T>;
  }
  return locks.request(SHOPPING_OUTBOX_LOCK, { ifAvailable: true }, (lock) =>
    lock ? run() : undefined,
  ) as Promise<T | undefined>;
}

// --- the journal (69x) ------------------------------------------------------

/** Where the journal lives: `localStorage` in a page, a stand-in in tests. */
export type JournalStorage = Pick<
  Storage,
  "getItem" | "setItem" | "removeItem"
>;

/** The `localStorage` key of the journal. */
export const SHOPPING_JOURNAL_KEY = "recipe-shopping-journal";

/** One change the person made, not yet known to be in the store. */
export interface JournalEntry {
  /** This entry's own name: the page's id and a counter. */
  n: string;
  /** Whose change (`sessionKeyOf`); null from a page that names no owner. */
  owner: string | null;
  /** The list it was made on. */
  list: string;
  change: OutboxChange;
  /** The items' lines as the page showed them, for a "couldn't apply" note. */
  labels: Record<string, string>;
  /** When it was made (this device's clock): `applyChange`'s `now`. */
  at: number;
}

/** This page's `localStorage`, where there is one. */
export function pageJournal(): JournalStorage | undefined {
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

export function readJournal(storage: JournalStorage): JournalEntry[] {
  try {
    const parsed = JSON.parse(
      storage.getItem(SHOPPING_JOURNAL_KEY) ?? "[]",
    ) as unknown;
    return Array.isArray(parsed) ? (parsed as JournalEntry[]) : [];
  } catch {
    return [];
  }
}

function writeJournal(
  storage: JournalStorage,
  entries: readonly JournalEntry[],
): void {
  try {
    if (entries.length === 0) storage.removeItem(SHOPPING_JOURNAL_KEY);
    else storage.setItem(SHOPPING_JOURNAL_KEY, JSON.stringify(entries));
  } catch {
    /* Full or refused: the store alone, as before the journal. */
  }
}

/** Append `entry`, synchronously. */
export function journalChange(
  storage: JournalStorage,
  entry: JournalEntry,
): void {
  writeJournal(storage, [...readJournal(storage), entry]);
}

/** Take the named entries out: their writes are in the store. */
export function unjournal(
  storage: JournalStorage,
  names: Iterable<string>,
): void {
  const gone = new Set(names);
  if (gone.size === 0) return;
  const entries = readJournal(storage);
  const left = entries.filter((entry) => !gone.has(entry.n));
  if (left.length !== entries.length) writeJournal(storage, left);
}

/** Every entry not `owner`'s dropped: another account's are never sent. */
export function dropOthersJournal(
  storage: JournalStorage,
  owner: string | null,
): void {
  const entries = readJournal(storage);
  const mine = entries.filter((entry) => entry.owner === owner);
  if (mine.length !== entries.length) writeJournal(storage, mine);
}

/** Signing out (or another account's outbox dropped): the journal goes. */
export function clearJournal(storage: JournalStorage | undefined): void {
  if (storage) writeJournal(storage, []);
}

/**
 * What the journal still holds for `owner`, into the store — a page went
 * away before its write — in the order made, in one transaction; then out
 * of the journal. Another account's entries are dropped, never applied.
 * `skip` names entries a live page here is still writing itself. Only into
 * a store bound to `owner` (an unbound or another account's store keeps
 * them for the owner's own page). The number applied.
 *
 * Each change is the absolute state it sets (`applyChange`), so one applied
 * twice — another tab's write landing beside its replay — sends the same.
 */
export async function replayJournal(
  store: ShoppingOfflineStore,
  owner: string | null,
  storage: JournalStorage,
  skip: ReadonlySet<string> = new Set(),
): Promise<number> {
  dropOthersJournal(storage, owner);
  const entries = readJournal(storage).filter((entry) => !skip.has(entry.n));
  if (entries.length === 0) return 0;
  if (owner !== null && store.persistent) {
    if ((await store.readOwner()) !== owner) return 0;
  }
  await store.updateOutbox((outbox) =>
    entries.reduce(
      (next, entry) =>
        applyChange(
          next,
          entry.list,
          entry.change,
          (id) => entry.labels[id] ?? id,
          entry.at,
        ),
      outbox,
    ),
  );
  unjournal(
    storage,
    entries.map((entry) => entry.n),
  );
  return entries.length;
}

/**
 * Set once this browser has opened the shopping database: the answer to
 * "was a list ever kept here?" where `indexedDB.databases()` is missing.
 */
export const SHOPPING_KEPT_FLAG = "recipe-shopping-kept";

function markKept(): void {
  try {
    if (localStorage.getItem(SHOPPING_KEPT_FLAG) !== "1") {
      localStorage.setItem(SHOPPING_KEPT_FLAG, "1");
    }
  } catch {
    /* No storage: `databases()` answers where it can. */
  }
}

/**
 * Whether this browser has the shopping database already — without opening
 * it, which would create it: a page that never kept a list stores nothing
 * (`search-cold-load.spec.ts`). Without `indexedDB.databases()`, the flag
 * the first open set.
 */
export async function shoppingDbExists(): Promise<boolean> {
  try {
    if (typeof indexedDB === "undefined") return false;
    if (indexedDB.databases) {
      const names = await indexedDB.databases();
      return names.some((db) => db.name === SHOPPING_DB);
    }
  } catch {
    /* Refused: the flag says. */
  }
  try {
    return localStorage.getItem(SHOPPING_KEPT_FLAG) === "1";
  } catch {
    return false;
  }
}

/**
 * The registrar's per-load binding (`bindShoppingSession`), only where a
 * list was ever kept: with no database there is no outbox to guard, and
 * `/shopping` binds the one it makes. Bound to the outbox's own account,
 * it replays the account's journalled changes (69x) and, with changes
 * waiting, asks the worker to send them.
 */
export async function bindKeptShoppingSession(
  key: string | null | undefined,
): Promise<void> {
  /*
   * 69x: a change journalled by a page that went away before writing it is
   * reason enough to open the database (which that page may never have
   * made); another account's is dropped first, unopened.
   */
  const journal = pageJournal();
  if (key && journal) dropOthersJournal(journal, key);
  const journalled =
    key && journal
      ? readJournal(journal).filter((entry) => entry.owner === key).length
      : 0;
  if (journalled === 0 && !(await shoppingDbExists())) return;
  const store = shoppingStore();
  await bindShoppingSession(store, key, journal);
  try {
    if (key && journal && journalled > 0) {
      await withOutboxLock(() => replayJournal(store, key, journal));
    }
    if ((await ownerSignedIn(store)) && (await store.readOutbox()).size > 0) {
      await requestShoppingSync();
    }
  } catch {
    /* The page's own replay sends it when `/shopping` is open. */
  }
}

/** Whether the outbox may be sent now: its owner is who's signed in. */
export async function ownerSignedIn(
  store: ShoppingOfflineStore,
): Promise<boolean> {
  try {
    const [owner, session] = await Promise.all([
      store.readOwner(),
      store.readSession(),
    ]);
    return owner !== undefined && owner === session;
  } catch {
    return false;
  }
}

let shared: ShoppingOfflineStore | undefined;

/** This browser's store: IndexedDB where it opens, else memory. */
export function shoppingStore(): ShoppingOfflineStore {
  if (shared) return shared;
  const factory =
    typeof indexedDB === "undefined" ? undefined : (indexedDB as IDBFactory);
  shared = factory
    ? withMemoryFallback(
        idbShoppingStore(() =>
          openShoppingDb(factory).then((db) => {
            markKept();
            return db;
          }),
        ),
      )
    : memoryShoppingStore();
  return shared;
}

/** This page's name on the channel, so it never reads its own word. */
const PAGE_ID = Math.random().toString(36).slice(2);

/** A word on the channel from another tab or the worker (not this page). */
export function fromElsewhere(data: unknown): boolean {
  return (
    typeof data === "object" &&
    data !== null &&
    (data as { type?: unknown }).type === "changed" &&
    (data as { from?: unknown }).from !== PAGE_ID
  );
}

/** Tell the other tabs (and pages, from the worker) that something changed. */
export function announceShoppingChange(): void {
  try {
    const channel = new BroadcastChannel(SHOPPING_CHANNEL);
    channel.postMessage({ type: "changed", from: PAGE_ID });
    channel.close();
  } catch {
    /* No BroadcastChannel: the other tab reads again when it is shown. */
  }
}

/**
 * Ask the worker to send the outbox when the device is next online, page or
 * no page (Background Sync, Chrome and Edge). Elsewhere a no-op: the page's
 * own replay (on load, `online`, shown again) is what sends it.
 */
export async function requestShoppingSync(): Promise<boolean> {
  try {
    const container = navigator.serviceWorker;
    if (!container?.controller) return false;
    const reg = (await container.ready) as ServiceWorkerRegistration & {
      sync?: { register(tag: string): Promise<void> };
    };
    if (!reg.sync) return false;
    await reg.sync.register(SHOPPING_SYNC_TAG);
    return true;
  } catch {
    return false;
  }
}
