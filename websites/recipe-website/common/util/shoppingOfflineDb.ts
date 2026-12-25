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
 * had not started or finished. So each change the person makes is written
 * to `localStorage` at once, synchronously (one key per change,
 * `recipe-shopping-journal:<name>`), and removed once its write is in
 * IndexedDB; what is left is replayed at the next load (`replayJournal`).
 * Each change goes into the outbox **at most once**: the write that applies
 * it records its name (`meta.journalApplied`) in the same transaction, and
 * any later write or replay of that name is skipped. Each entry carries its
 * owner (`sessionKeyOf`): another account's are dropped, never replayed or
 * sent, and signing out clears the journal with the outbox.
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
  /**
   * 69x: journal entries into the outbox, each at most once: in one
   * transaction with the outbox, the names applied are recorded and a name
   * recorded before is skipped. `pick` is read inside that transaction;
   * the record keeps only the names `present` (still in the journal).
   */
  applyJournal(
    pick: () => readonly JournalEntry[],
    present: (name: string) => boolean,
  ): Promise<JournalApplied>;
}

/** What `applyJournal` did. */
export interface JournalApplied {
  entries: Map<string, OutboxEntry>;
  /** Every name picked: applied now, or before (safe to unjournal). */
  done: string[];
  /** How many were applied now. */
  applied: number;
}

/**
 * The picked entries over `outbox`, each not in `applied` (which gains it).
 * One at a time, each in its own try: an entry that throws is dropped, and
 * the rest still apply (69x review).
 */
function applyPicked(
  outbox: Map<string, OutboxEntry>,
  applied: Set<string>,
  picked: readonly JournalEntry[],
): { outbox: Map<string, OutboxEntry>; done: string[]; count: number } {
  let next = outbox;
  const done: string[] = [];
  let count = 0;
  for (const entry of picked) {
    done.push(entry.n);
    if (applied.has(entry.n)) continue;
    applied.add(entry.n);
    try {
      next = applyChange(
        next,
        entry.list,
        entry.change,
        (id) => entry.labels[id] ?? id,
        entry.at,
      );
      count += 1;
    } catch {
      /* A bad entry: dropped, as if applied. */
    }
  }
  return { outbox: next, done, count };
}

/** In memory: tests, and where IndexedDB will not open. */
export function memoryShoppingStore(): ShoppingOfflineStore {
  let outbox = new Map<string, OutboxEntry>();
  let notes: OutboxNote[] = [];
  const lists = new Map<string, ShoppingSnapshot>();
  let owner: string | undefined;
  let session: string | undefined;
  let applied = new Set<string>();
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
        applied = new Set();
      }
      lists.clear();
    },
    applyJournal: async (pick, present) => {
      const result = applyPicked(new Map(outbox), applied, pick());
      outbox = result.outbox;
      applied = new Set([...applied].filter(present));
      return {
        entries: new Map(outbox),
        done: result.done,
        applied: result.count,
      };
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
    applyJournal: async (pick, present) => {
      const tx = (await database()).transaction(
        ["outbox", "meta"],
        "readwrite",
      );
      const outbox = tx.objectStore("outbox");
      const meta = tx.objectStore("meta");
      /* Read, pick, apply and record with no await between: one transaction. */
      const result = await new Promise<JournalApplied>((resolve, reject) => {
        const rows = outbox.getAll();
        rows.onerror = () => reject(rows.error);
        rows.onsuccess = () => {
          const mark = meta.get(JOURNAL_APPLIED);
          mark.onerror = () => reject(mark.error);
          mark.onsuccess = () => {
            const before = new Map(
              (rows.result as OutboxEntry[]).map((row) => [row.key, row]),
            );
            const applied = new Set<string>(
              Array.isArray(mark.result) ? (mark.result as string[]) : [],
            );
            let picked: readonly JournalEntry[] = [];
            try {
              picked = pick();
            } catch {
              /* Nothing to pick. */
            }
            const made = applyPicked(new Map(before), applied, picked);
            for (const key of before.keys()) {
              if (!made.outbox.has(key)) outbox.delete(key);
            }
            for (const [key, entry] of made.outbox) {
              if (before.get(key) !== entry) outbox.put(entry);
            }
            meta.put([...applied].filter(present), JOURNAL_APPLIED);
            resolve({
              entries: made.outbox,
              done: made.done,
              applied: made.count,
            });
          };
        };
      });
      await done(tx);
      return result;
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
    applyJournal: fall((s) => s.applyJournal),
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
  "getItem" | "setItem" | "removeItem" | "key" | "length"
>;

/**
 * Each entry's `localStorage` key is this and its name: one key per change,
 * so two tabs never overwrite each other's (no read-modify-write).
 */
export const SHOPPING_JOURNAL_PREFIX = "recipe-shopping-journal:";
/** Past this many entries, or bytes, a change is not journalled (L5). */
export const JOURNAL_MAX_ENTRIES = 500;
export const JOURNAL_MAX_BYTES = 256 * 1024;
/** `meta`'s record of the journal names already in the outbox. */
const JOURNAL_APPLIED = "journalApplied";

/** One change the person made, not yet known to be in the store. */
export interface JournalEntry {
  /** This entry's own name: when, the page's id and a counter. */
  n: string;
  /** Whose change (`sessionKeyOf`). */
  owner: string;
  /** The list it was made on. */
  list: string;
  change: OutboxChange;
  /** The items' lines as the page showed them, for a "couldn't apply" note. */
  labels: Record<string, string>;
  /** When it was made (this device's clock): `applyChange`'s `now`. */
  at: number;
}

/** This page's name, and its count, for its entries' names. */
const JOURNAL_PAGE = Math.random().toString(36).slice(2, 10);
let journalCount = 0;

/** A fresh entry name; names sort in the order this page made them. */
export function journalName(): string {
  journalCount += 1;
  return `${JOURNAL_PAGE}-${journalCount.toString(36).padStart(8, "0")}`;
}

/**
 * The names this page journalled and is still writing itself: every replay
 * here (the page's, the registrar's, sign-out's) leaves them alone.
 */
const liveJournal = new Set<string>();

/** This page's `localStorage`, where there is one. */
export function pageJournal(): JournalStorage | undefined {
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

const CHANGE_KINDS = new Set(["check", "uncheck", "need", "unneed", "remove"]);

function isStrings(value: unknown): boolean {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every((v) => typeof v === "string")
  );
}

/** An entry as written (L1): anything else is dropped unread. */
function validEntry(value: unknown, name: string): value is JournalEntry {
  if (typeof value !== "object" || value === null) return false;
  const e = value as Record<string, unknown>;
  if (e.n !== name || typeof e.owner !== "string" || !e.owner) return false;
  if (typeof e.list !== "string" || !e.list) return false;
  if (typeof e.at !== "number" || !Number.isFinite(e.at)) return false;
  if (!isStrings(e.labels)) return false;
  const c = e.change as Record<string, unknown> | null;
  if (typeof c !== "object" || c === null) return false;
  if (c.kind === "add") {
    return typeof c.id === "string" && !!c.id && typeof c.text === "string";
  }
  if (c.kind === "stock" || c.kind === "unstock") {
    return (
      Array.isArray(c.items) && c.items.every((i) => typeof i === "string")
    );
  }
  if (!CHANGE_KINDS.has(c.kind as string)) return false;
  if (!Array.isArray(c.ids) || !c.ids.every((id) => typeof id === "string")) {
    return false;
  }
  if (c.held !== undefined && typeof c.held !== "boolean") return false;
  if (
    c.times !== undefined &&
    (typeof c.times !== "object" ||
      c.times === null ||
      !Object.values(c.times).every((t) => typeof t === "number"))
  ) {
    return false;
  }
  return true;
}

function journalKeys(storage: JournalStorage): string[] {
  const keys: string[] = [];
  try {
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key?.startsWith(SHOPPING_JOURNAL_PREFIX)) keys.push(key);
    }
  } catch {
    /* Refused: no journal. */
  }
  return keys;
}

function remove(storage: JournalStorage, key: string): void {
  try {
    storage.removeItem(key);
  } catch {
    /* Refused: it stays, and a replay skips it once applied. */
  }
}

/** One entry by name, if it is still journalled (and well formed). */
export function readJournalEntry(
  storage: JournalStorage,
  name: string,
): JournalEntry | undefined {
  const key = SHOPPING_JOURNAL_PREFIX + name;
  let raw: string | null = null;
  try {
    raw = storage.getItem(key);
  } catch {
    return undefined;
  }
  if (raw === null) return undefined;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (validEntry(parsed, name)) return parsed;
  } catch {
    /* Not JSON: dropped below. */
  }
  remove(storage, key);
  return undefined;
}

/** Every entry, in the order made; a malformed one is dropped (L1). */
export function readJournal(storage: JournalStorage): JournalEntry[] {
  const entries: JournalEntry[] = [];
  for (const key of journalKeys(storage)) {
    const entry = readJournalEntry(
      storage,
      key.slice(SHOPPING_JOURNAL_PREFIX.length),
    );
    if (entry) entries.push(entry);
  }
  return entries.sort((a, b) =>
    a.at !== b.at ? a.at - b.at : a.n < b.n ? -1 : a.n > b.n ? 1 : 0,
  );
}

/** Whether `name` is still journalled. */
function journalled(storage: JournalStorage): (name: string) => boolean {
  return (name) => {
    try {
      return storage.getItem(SHOPPING_JOURNAL_PREFIX + name) !== null;
    } catch {
      return false;
    }
  };
}

/**
 * `entry` into the journal, synchronously, as one key of its own; it is
 * this page's (live) until `unjournal` or `journalWritten`. False — and
 * nothing journalled — past `JOURNAL_MAX_ENTRIES` or `JOURNAL_MAX_BYTES`
 * (L5), or when storage refuses.
 */
export function journalChange(
  storage: JournalStorage,
  entry: JournalEntry,
): boolean {
  const key = SHOPPING_JOURNAL_PREFIX + entry.n;
  const value = JSON.stringify(entry);
  const keys = journalKeys(storage);
  if (keys.length >= JOURNAL_MAX_ENTRIES) return false;
  let bytes = key.length + value.length;
  try {
    for (const other of keys) {
      bytes += other.length + (storage.getItem(other)?.length ?? 0);
    }
    if (bytes > JOURNAL_MAX_BYTES) return false;
    storage.setItem(key, value);
  } catch {
    return false;
  }
  liveJournal.add(entry.n);
  return true;
}

/** The named entries out of the journal: their changes are in IndexedDB. */
export function unjournal(
  storage: JournalStorage,
  names: Iterable<string>,
): void {
  for (const name of names) {
    remove(storage, SHOPPING_JOURNAL_PREFIX + name);
    liveJournal.delete(name);
  }
}

/** Every entry not `owner`'s dropped: another account's are never sent. */
export function dropOthersJournal(
  storage: JournalStorage,
  owner: string,
): void {
  for (const entry of readJournal(storage)) {
    if (entry.owner !== owner) {
      remove(storage, SHOPPING_JOURNAL_PREFIX + entry.n);
      liveJournal.delete(entry.n);
    }
  }
}

/** Signing out: the journal goes, every entry. */
export function clearJournal(storage: JournalStorage | undefined): void {
  if (!storage) return;
  for (const key of journalKeys(storage)) remove(storage, key);
  liveJournal.clear();
}

/** `owner`'s entries no page here is still writing. */
export function waitingJournal(
  storage: JournalStorage,
  owner: string,
): JournalEntry[] {
  return readJournal(storage).filter(
    (entry) => entry.owner === owner && !liveJournal.has(entry.n),
  );
}

/**
 * The page's own write of a change it journalled: applied unless another
 * tab's replay already did (it is then gone from the journal, or recorded
 * as applied). Out of the journal only once the write is in IndexedDB (L2);
 * either way no longer this page's to write.
 */
export async function writeJournalled(
  store: ShoppingOfflineStore,
  storage: JournalStorage,
  name: string,
): Promise<Map<string, OutboxEntry>> {
  try {
    const { entries } = await store.applyJournal(() => {
      const entry = readJournalEntry(storage, name);
      return entry ? [entry] : [];
    }, journalled(storage));
    if (store.persistent) unjournal(storage, [name]);
    return entries;
  } finally {
    liveJournal.delete(name);
  }
}

/**
 * What a page that went away journalled and never wrote, into the store:
 * `owner`'s entries alone (another account's are dropped first), picked
 * inside the store's transaction, each at most once. Only into a store
 * bound to `owner`; a page that doesn't send (`sends: false`: the
 * registrar, sign-out) replays only into IndexedDB (L2), and entries leave
 * the journal only once IndexedDB has them. No owner, nothing done (L4).
 * The number applied now.
 */
export async function replayJournal(
  store: ShoppingOfflineStore,
  owner: string | null,
  storage: JournalStorage,
  { sends = true }: { sends?: boolean } = {},
): Promise<number> {
  if (!owner) return 0;
  dropOthersJournal(storage, owner);
  if (waitingJournal(storage, owner).length === 0) return 0;
  if (!store.persistent && !sends) return 0;
  if (store.persistent && (await store.readOwner()) !== owner) return 0;
  const { done, applied } = await store.applyJournal(
    () => waitingJournal(storage, owner),
    journalled(storage),
  );
  if (store.persistent) unjournal(storage, done);
  return applied;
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
  const waiting = key && journal ? waitingJournal(journal, key).length : 0;
  if (waiting === 0 && !(await shoppingDbExists())) return;
  const store = shoppingStore();
  await bindShoppingSession(store, key, journal);
  try {
    if (key && journal && waiting > 0) {
      const applied = await withOutboxLock(() =>
        replayJournal(store, key, journal, { sends: false }),
      );
      /* An open `/shopping` elsewhere shows what came back. */
      if (applied) announceShoppingChange();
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
