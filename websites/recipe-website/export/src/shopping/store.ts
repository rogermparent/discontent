/**
 * 66d2: the reader site's shopping lists, kept in this browser.
 *
 * - **IndexedDB** `recipe-shopping`, store `lists` (one record per list, key
 *   its id), each change one `readwrite` transaction that reads the record,
 *   applies a pure change from `browserShoppingLists.ts` and writes it back
 *   — so two tabs changing one list never lose each other's change.
 * - **localStorage** (`recipe-shopping-lists`, every list as one JSON array)
 *   where IndexedDB does not open: a private window, an old browser.
 * - **Other tabs** hear of a change on a `BroadcastChannel` (and, on the
 *   fallback, the `storage` event) and read the store again.
 * - **Records** carry `v` (`BROWSER_LIST_VERSION`) and keep fields this code
 *   does not know; one of a newer version, or one it cannot read, is never
 *   written over (66d2 review).
 * - **The connection** is opened again once when the browser closed it (an
 *   iOS app back from the background), and closed when another tab
 *   upgrades the database. A failed read keeps the lists last read.
 *
 * Nothing leaves the device: there is no server behind the export. The
 * first write asks for persistent storage (`persist.ts`).
 */
import { ulid } from "@discontent/cms/util/ulid";
import {
  BrowserListError,
  deletableRecord,
  newBrowserList,
  parseBrowserList,
  storableList,
  type BrowserShoppingList,
} from "recipe-website-common/util/browserShoppingLists";
import {
  MAIN_SHOPPING_LIST,
  MAIN_SHOPPING_LIST_NAME,
} from "recipe-website-common/util/shoppingLists";
import { requestPersistentStorage } from "../pwa/persist";

const DB_NAME = "recipe-shopping";
const DB_VERSION = 1;
const LISTS = "lists";
export const FALLBACK_KEY = "recipe-shopping-lists";
const CHANNEL = "recipe-shopping-lists";

/** A change: the list as it is (`null`: not stored yet) → as it should be. */
export type ListChange = (
  current: BrowserShoppingList | null,
) => BrowserShoppingList | null;

/** Where the lists are kept. */
export interface ListBackend {
  kind: "indexeddb" | "localstorage" | "memory";
  readAll(): Promise<BrowserShoppingList[]>;
  /** Apply `change` to one list atomically; answers what was stored. */
  update(id: string, change: ListChange): Promise<BrowserShoppingList | null>;
}

/**
 * One list's change over its stored record `raw` (`undefined`: none):
 * what to store (`null`: delete) and the list the change made. The rules
 * are `storableList`'s — a newer or unreadable record is never replaced.
 */
function applyChange(
  raw: unknown,
  change: ListChange,
): { store: Record<string, unknown> | null; list: BrowserShoppingList | null } {
  const list = change(raw === undefined ? null : parseBrowserList(raw));
  if (!list) {
    deletableRecord(raw);
    return { store: null, list: null };
  }
  return { store: storableList(list, raw), list };
}

/** Parse what a store holds, skipping what is not a list. */
function parseAll(raws: readonly unknown[]): BrowserShoppingList[] {
  return raws.flatMap((raw) => {
    const list = parseBrowserList(raw);
    return list ? [list] : [];
  });
}

// --- IndexedDB ------------------------------------------------------------------

/** How long `open` may take before the fallback (an old Safari never answers). */
const OPEN_TIMEOUT_MS = 4000;

/**
 * Open the database. `onblocked` (another tab holds an older version open)
 * waits for it rather than falling back; a request that never answers at
 * all falls back after OPEN_TIMEOUT_MS.
 */
function openDb(timeoutMs = OPEN_TIMEOUT_MS): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    let late = false;
    let timer: ReturnType<typeof setTimeout> | undefined = setTimeout(() => {
      late = true;
      reject(new Error("IndexedDB did not open"));
    }, timeoutMs);
    const settle = () => {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
    };
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(LISTS)) {
        request.result.createObjectStore(LISTS, { keyPath: "id" });
      }
    };
    request.onsuccess = () => {
      settle();
      /* Too late: the page went on with the fallback. */
      if (late) request.result.close();
      else resolve(request.result);
    };
    request.onerror = () => {
      settle();
      reject(request.error);
    };
    /* Waiting on another tab, which is answering: no time-out. */
    request.onblocked = settle;
  });
}

function isClosedError(error: unknown): boolean {
  return (
    error instanceof DOMException &&
    (error.name === "InvalidStateError" || error.name === "UnknownError")
  );
}

/**
 * IndexedDB, with the connection opened again once when the browser has
 * closed it (an iOS app back from the background) — and closed, with the
 * other tabs told, when another tab upgrades the database.
 */
export function indexedDbBackend(
  first: IDBDatabase,
  {
    open = openDb,
    onVersionChange,
  }: {
    open?: () => Promise<IDBDatabase>;
    onVersionChange?: () => void;
  } = {},
): ListBackend {
  let connection: Promise<IDBDatabase> | undefined;
  const adopt = (db: IDBDatabase) => {
    db.onversionchange = () => {
      db.close();
      connection = undefined;
      onVersionChange?.();
    };
    db.onclose = () => {
      connection = undefined;
    };
    return db;
  };
  connection = Promise.resolve(adopt(first));
  const database = () => (connection ??= open().then(adopt));

  /** Run `work` on the connection, opening it again once if it was closed. */
  const run = async <T>(work: (db: IDBDatabase) => Promise<T>): Promise<T> => {
    try {
      return await work(await database());
    } catch (error) {
      if (!isClosedError(error)) throw error;
      connection = undefined;
      return work(await database());
    }
  };

  return {
    kind: "indexeddb",
    readAll: () =>
      run(
        (db) =>
          new Promise<BrowserShoppingList[]>((resolve, reject) => {
            const tx = db.transaction(LISTS, "readonly");
            const request = tx.objectStore(LISTS).getAll();
            request.onsuccess = () =>
              resolve(parseAll(request.result as unknown[]));
            request.onerror = () => reject(request.error);
            tx.onabort = () =>
              reject(tx.error ?? new Error("The read was stopped."));
          }),
      ),
    update: (id, change) =>
      run(
        (db) =>
          new Promise<BrowserShoppingList | null>((resolve, reject) => {
            const tx = db.transaction(LISTS, "readwrite");
            const store = tx.objectStore(LISTS);
            let result: BrowserShoppingList | null = null;
            let refused: unknown;
            const get = store.get(id);
            get.onsuccess = () => {
              try {
                const next = applyChange(get.result, change);
                result = next.list;
                if (next.store) store.put(next.store);
                else if (get.result !== undefined) store.delete(id);
              } catch (error) {
                refused = error;
                tx.abort();
              }
            };
            tx.oncomplete = () => resolve(result);
            tx.onerror = (event) => {
              event.preventDefault();
              reject(
                (event.target as IDBRequest | null)?.error ??
                  tx.error ??
                  new Error("Couldn't save to this browser's storage."),
              );
            };
            tx.onabort = () =>
              reject(
                refused ??
                  tx.error ??
                  new Error("The change was stopped; nothing was saved."),
              );
          }),
      ),
  };
}

// --- localStorage, and memory ---------------------------------------------------

export function storageBackend(
  storage: Pick<Storage, "getItem" | "setItem">,
  kind: ListBackend["kind"] = "localstorage",
): ListBackend {
  /* Every record as stored: one it can't read is kept as it is. */
  const readRaw = (): unknown[] => {
    const text = storage.getItem(FALLBACK_KEY);
    if (text === null) return [];
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = undefined;
    }
    if (!Array.isArray(parsed)) {
      throw new BrowserListError("This browser's saved lists can't be read.");
    }
    return parsed;
  };
  const idOf = (raw: unknown) =>
    typeof raw === "object" && raw !== null
      ? (raw as { id?: unknown }).id
      : undefined;
  return {
    kind,
    readAll: async () => parseAll(readRaw()),
    update: async (id, change) => {
      const raws = readRaw();
      const at = raws.findIndex((raw) => idOf(raw) === id);
      const next = applyChange(at >= 0 ? raws[at] : undefined, change);
      const rest = raws.filter((_, index) => index !== at);
      if (next.store) rest.splice(at >= 0 ? at : rest.length, 0, next.store);
      storage.setItem(FALLBACK_KEY, JSON.stringify(rest));
      return next.list;
    },
  };
}

function memoryStorage(): Pick<Storage, "getItem" | "setItem"> {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, value),
  };
}

// --- the store ------------------------------------------------------------------

/** The main list before anything is written: shown empty, stored on first write. */
function virtualMain(): BrowserShoppingList {
  return {
    id: MAIN_SHOPPING_LIST,
    name: MAIN_SHOPPING_LIST_NAME,
    created: new Date(0).toISOString(),
    updated: 0,
    items: [],
  };
}

/** The main list first (always there), then the others newest first. */
export function orderLists(
  lists: readonly BrowserShoppingList[],
): BrowserShoppingList[] {
  const main = lists.find((list) => list.id === MAIN_SHOPPING_LIST);
  const others = lists
    .filter((list) => list.id !== MAIN_SHOPPING_LIST)
    .sort(
      (a, b) => b.created.localeCompare(a.created) || b.id.localeCompare(a.id),
    );
  return [main ?? virtualMain(), ...others];
}

export interface ListsSnapshot {
  /** False until the store has been read once. */
  ready: boolean;
  lists: BrowserShoppingList[];
  backend?: ListBackend["kind"];
  /**
   * The last read failed: the lists shown are the last ones read (none
   * before the first), never an empty main list in their place.
   */
  error?: string;
}

function readError(error: unknown): string {
  return error instanceof Error && error.message
    ? `Couldn't read your lists: ${error.message}`
    : "Couldn't read your lists from this browser's storage.";
}

export class ListStore {
  private snapshot: ListsSnapshot = { ready: false, lists: orderLists([]) };
  private listeners = new Set<() => void>();
  private backend: Promise<ListBackend>;
  private channel: BroadcastChannel | undefined;

  constructor(
    backend:
      Promise<ListBackend> | ((store: ListStore) => Promise<ListBackend>),
    channelName: string = CHANNEL,
  ) {
    if (typeof BroadcastChannel !== "undefined") {
      this.channel = new BroadcastChannel(channelName);
      this.channel.onmessage = () => void this.reload();
    }
    this.backend = typeof backend === "function" ? backend(this) : backend;
    void this.reload();
  }

  /** Tell the other tabs to read again (and read again here). */
  announce(): void {
    this.channel?.postMessage({ reload: true });
    void this.reload();
  }

  getSnapshot = (): ListsSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  async reload(): Promise<ListsSnapshot> {
    const backend = await this.backend;
    try {
      const lists = await backend.readAll();
      this.snapshot = {
        ready: true,
        lists: orderLists(lists),
        backend: backend.kind,
      };
    } catch (error) {
      /* What was read before stays; a first read that fails shows nothing. */
      this.snapshot = {
        ...this.snapshot,
        backend: backend.kind,
        error: readError(error),
      };
    }
    for (const listener of this.listeners) listener();
    return this.snapshot;
  }

  /** Apply `change` to list `id`, tell the other tabs, and read again. */
  async change(
    id: string,
    change: ListChange,
  ): Promise<BrowserShoppingList | null> {
    const backend = await this.backend;
    const result = await backend.update(id, change);
    void requestPersistentStorage();
    this.channel?.postMessage({ list: id });
    await this.reload();
    return result;
  }

  /** A list that has to exist: the main list is made on its first write. */
  async changeList(
    id: string,
    change: (list: BrowserShoppingList) => BrowserShoppingList | null,
    now: number = Date.now(),
  ): Promise<BrowserShoppingList | null> {
    return this.change(id, (current) => {
      if (current) return change(current);
      if (id === MAIN_SHOPPING_LIST) {
        return change(newBrowserList(MAIN_SHOPPING_LIST, "", now));
      }
      throw new BrowserListError(
        "That list is gone — it was deleted, perhaps in another tab.",
      );
    });
  }

  close(): void {
    this.channel?.close();
  }
}

/** The best backend this browser has: IndexedDB, else localStorage, else memory. */
export async function openBackend(
  onVersionChange?: () => void,
): Promise<ListBackend> {
  try {
    if (typeof indexedDB !== "undefined") {
      return indexedDbBackend(await openDb(), { onVersionChange });
    }
  } catch {
    /* A private window, or one that never answers: the fallback. */
  }
  try {
    const probe = "__recipe-shopping-probe__";
    localStorage.setItem(probe, "1");
    localStorage.removeItem(probe);
    return storageBackend(localStorage);
  } catch {
    return storageBackend(memoryStorage(), "memory");
  }
}

let shared: ListStore | undefined;

/** This page's store, opened on first use (browser only). */
export function listStore(): ListStore {
  if (!shared) {
    shared = new ListStore((store) =>
      /* Another tab upgraded the database: this one closed it; all read again. */
      openBackend(() => store.announce()),
    );
    /* The fallback's other tabs: the `storage` event. */
    window.addEventListener("storage", (event) => {
      if (event.key === FALLBACK_KEY) void shared?.reload();
    });
  }
  return shared;
}

/** A new list's id: a lowercase ULID, as 50d's saved lists are. */
export function newListId(): string {
  return ulid().toLowerCase();
}

/** A new item's id: a lowercase ULID, as the editor mints them. */
export function newItemId(): string {
  return ulid().toLowerCase();
}
