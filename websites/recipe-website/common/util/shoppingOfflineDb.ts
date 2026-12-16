/**
 * 64d: the shopping list on the device — IndexedDB `recipe-offline`, two
 * stores:
 *
 * - `outbox` (key `<list>|<field>|<item id>`): `ShoppingOutbox`'s ops,
 *   every list's, until the server confirms them.
 * - `lists` (key: the list id): the last list this device read — items,
 *   settings, layers and the rest of the page's state — with when it was
 *   read, so `/shopping` opened offline shows the list as it was last seen,
 *   with the outbox over it. Only the current list is kept (D6).
 *
 * **A write is journalled first.** IndexedDB commits asynchronously, and a
 * page that goes away (the app closed offline, Android killing it) can lose
 * a transaction it started. So each outbox write is appended to a
 * `localStorage` journal at once — synchronously — and taken out when its
 * transaction completes; whatever is left in the journal is replayed into
 * IndexedDB at the next load. Where IndexedDB does not open (a private
 * window), the outbox falls back to memory and says nothing.
 *
 * Browser only: every function here touches `indexedDB` or `localStorage`.
 */
import type { OutboxOp, OutboxStore } from "./shoppingOutbox";

const DB_NAME = "recipe-offline";
const DB_VERSION = 1;
const OUTBOX = "outbox";
const LISTS = "lists";
/** The journal of outbox writes not yet known to be in IndexedDB. */
export const OUTBOX_JOURNAL_KEY = "shopping-outbox-journal";
/** Tells other tabs the outbox changed (`BroadcastChannel`). */
const CHANNEL = "shopping-outbox";

interface JournalEntry {
  n: number;
  put: OutboxOp[];
  drop: string[];
}

let opening: Promise<IDBDatabase> | undefined;

function open(): Promise<IDBDatabase> {
  if (opening) return opening;
  opening = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(OUTBOX)) {
        db.createObjectStore(OUTBOX, { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains(LISTS)) {
        db.createObjectStore(LISTS, { keyPath: "id" });
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      /* Deleted from another tab (sign-out): open afresh next time. */
      db.onversionchange = () => {
        db.close();
        opening = undefined;
      };
      resolve(db);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("IndexedDB blocked"));
  });
  opening.catch(() => {
    opening = undefined;
  });
  return opening;
}

/** Run `work` in one transaction; resolves when it has committed. */
async function transact<T>(
  stores: string[],
  mode: IDBTransactionMode,
  work: (tx: IDBTransaction) => T,
): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    const holder: { result?: T } = {};
    tx.oncomplete = () => resolve(holder.result as T);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("aborted"));
    holder.result = work(tx);
  });
}

function requestValue<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// --- the journal ---------------------------------------------------------------

function readJournal(): JournalEntry[] {
  try {
    const parsed = JSON.parse(
      localStorage.getItem(OUTBOX_JOURNAL_KEY) ?? "[]",
    ) as unknown;
    return Array.isArray(parsed) ? (parsed as JournalEntry[]) : [];
  } catch {
    return [];
  }
}

function writeJournal(entries: JournalEntry[]): void {
  try {
    if (entries.length === 0) localStorage.removeItem(OUTBOX_JOURNAL_KEY);
    else localStorage.setItem(OUTBOX_JOURNAL_KEY, JSON.stringify(entries));
  } catch {
    /* No localStorage: IndexedDB alone. */
  }
}

function journal(put: readonly OutboxOp[], drop: readonly string[]): number {
  const entries = readJournal();
  const n = (entries.at(-1)?.n ?? 0) + 1;
  writeJournal([...entries, { n, put: [...put], drop: [...drop] }]);
  return n;
}

function unjournal(n: number): void {
  writeJournal(readJournal().filter((entry) => entry.n !== n));
}

function applyEntry(store: IDBObjectStore, entry: JournalEntry): void {
  for (const key of entry.drop) store.delete(key);
  for (const op of entry.put) store.put(op);
}

/** Whatever the journal still holds, into IndexedDB (a page died mid-write). */
async function replayJournal(): Promise<void> {
  const entries = readJournal();
  if (entries.length === 0) return;
  await transact([OUTBOX], "readwrite", (tx) => {
    const store = tx.objectStore(OUTBOX);
    for (const entry of entries) applyEntry(store, entry);
  });
  const done = new Set(entries.map((entry) => entry.n));
  writeJournal(readJournal().filter((entry) => !done.has(entry.n)));
}

// --- the outbox store ------------------------------------------------------------

/** The browser's outbox store. */
export const indexedDbOutboxStore: OutboxStore = {
  async load(list) {
    await replayJournal();
    const all = await transact([OUTBOX], "readonly", (tx) =>
      requestValue(tx.objectStore(OUTBOX).getAll()),
    );
    return ((await all) as OutboxOp[]).filter((op) => op.list === list);
  },
  async write(put, drop) {
    /* Journalled synchronously, before the first await. */
    const n = journal(put, drop);
    await transact([OUTBOX], "readwrite", (tx) =>
      applyEntry(tx.objectStore(OUTBOX), { n, put: [...put], drop: [...drop] }),
    );
    unjournal(n);
  },
  async settle(sent) {
    await transact([OUTBOX], "readwrite", (tx) => {
      const store = tx.objectStore(OUTBOX);
      for (const op of sent) {
        const read = store.get(op.key);
        read.onsuccess = () => {
          if ((read.result as OutboxOp | undefined)?.seq === op.seq) {
            store.delete(op.key);
          }
        };
      }
    });
    /* A journalled put of a settled op must not bring it back on replay. */
    const settled = new Map(sent.map((op) => [op.key, op.seq]));
    const entries = readJournal().map((entry) => ({
      ...entry,
      put: entry.put.filter((op) => settled.get(op.key) !== op.seq),
    }));
    writeJournal(
      entries.filter((entry) => entry.put.length > 0 || entry.drop.length > 0),
    );
  },
};

/** Every op on this device, every list's (D8: sign-out waits for them). */
export async function readAllOutboxOps(): Promise<OutboxOp[]> {
  try {
    await replayJournal();
    return (await transact([OUTBOX], "readonly", (tx) =>
      requestValue(tx.objectStore(OUTBOX).getAll()),
    ).then((value) => value)) as OutboxOp[];
  } catch {
    return [];
  }
}

/** The other tabs, told when this one wrote the outbox. */
export function outboxChannel():
  { post(): void; listen(callback: () => void): () => void } | undefined {
  if (typeof BroadcastChannel === "undefined") return undefined;
  const channel = new BroadcastChannel(CHANNEL);
  return {
    post: () => channel.postMessage("changed"),
    listen: (callback) => {
      const handler = () => callback();
      channel.addEventListener("message", handler);
      return () => channel.removeEventListener("message", handler);
    },
  };
}

// --- the list on the device --------------------------------------------------------

export interface ListSnapshot<T> {
  id: string;
  /** When this device kept it (its own clock, ms): for a person, not a rule. */
  savedAt: number;
  /**
   * The newest page's `servedAt` this device had shown (the server's clock):
   * a page no newer than this is an old copy, and this list is newer.
   */
  pageServedAt: number;
  state: T;
}

/**
 * Whether the kept list is newer than a page's own (its `servedAt`): the page
 * is no newer than the newest page the device has shown, so it is an old copy
 * the worker served from its cache. Both are the server's clock.
 */
export function keptListIsNewer(
  pageServedAt: number | undefined,
  kept: { pageServedAt: number } | undefined,
): boolean {
  return (
    kept !== undefined &&
    pageServedAt !== undefined &&
    pageServedAt <= kept.pageServedAt
  );
}

export async function readListSnapshot<T>(
  id: string,
): Promise<ListSnapshot<T> | undefined> {
  try {
    const value = await transact([LISTS], "readonly", (tx) =>
      requestValue(tx.objectStore(LISTS).get(id)),
    );
    return (await value) as ListSnapshot<T> | undefined;
  } catch {
    return undefined;
  }
}

/** Keep this list as last read; only the current list is kept (D6). */
export async function saveListSnapshot<T>(
  snapshot: ListSnapshot<T>,
): Promise<void> {
  try {
    await transact([LISTS], "readwrite", (tx) => {
      const store = tx.objectStore(LISTS);
      store.clear();
      store.put(snapshot);
    });
  } catch {
    /* No IndexedDB: the list is the page's alone. */
  }
}

/** D8: signing out clears the list and the outbox from the device. */
export async function clearOfflineData(): Promise<void> {
  writeJournal([]);
  try {
    const db = await open();
    db.close();
  } catch {
    /* Nothing to close. */
  }
  opening = undefined;
  await new Promise<void>((resolve) => {
    try {
      const request = indexedDB.deleteDatabase(DB_NAME);
      request.onsuccess = () => resolve();
      request.onerror = () => resolve();
      request.onblocked = () => resolve();
    } catch {
      resolve();
    }
  });
}
