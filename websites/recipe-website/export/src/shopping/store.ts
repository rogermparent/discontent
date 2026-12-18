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
 *
 * Nothing leaves the device: there is no server behind the export. The
 * first write asks for persistent storage (`persist.ts`).
 */
import { ulid } from "@discontent/cms/util/ulid";
import {
  newBrowserList,
  parseBrowserList,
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

// --- IndexedDB ------------------------------------------------------------------

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(LISTS)) {
        request.result.createObjectStore(LISTS, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("IndexedDB blocked"));
  });
}

export function indexedDbBackend(db: IDBDatabase): ListBackend {
  return {
    kind: "indexeddb",
    readAll: () =>
      new Promise((resolve, reject) => {
        const request = db
          .transaction(LISTS, "readonly")
          .objectStore(LISTS)
          .getAll();
        request.onsuccess = () =>
          resolve(
            (request.result as unknown[]).flatMap((raw) => {
              const list = parseBrowserList(raw);
              return list ? [list] : [];
            }),
          );
        request.onerror = () => reject(request.error);
      }),
    update: (id, change) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(LISTS, "readwrite");
        const store = tx.objectStore(LISTS);
        let result: BrowserShoppingList | null = null;
        const get = store.get(id);
        get.onsuccess = () => {
          try {
            result = change(parseBrowserList(get.result));
          } catch (error) {
            tx.abort();
            reject(error);
            return;
          }
          if (result) store.put(result);
          else store.delete(id);
        };
        tx.oncomplete = () => resolve(result);
        tx.onerror = () => reject(tx.error);
      }),
  };
}

// --- localStorage, and memory ---------------------------------------------------

export function storageBackend(
  storage: Pick<Storage, "getItem" | "setItem">,
  kind: ListBackend["kind"] = "localstorage",
): ListBackend {
  const read = (): BrowserShoppingList[] => {
    try {
      const parsed = JSON.parse(storage.getItem(FALLBACK_KEY) ?? "[]");
      return Array.isArray(parsed)
        ? parsed.flatMap((raw) => {
            const list = parseBrowserList(raw);
            return list ? [list] : [];
          })
        : [];
    } catch {
      return [];
    }
  };
  return {
    kind,
    readAll: async () => read(),
    update: async (id, change) => {
      const lists = read();
      const at = lists.findIndex((list) => list.id === id);
      const result = change(at >= 0 ? lists[at] : null);
      const next = lists.filter((list) => list.id !== id);
      if (result) next.splice(at >= 0 ? at : next.length, 0, result);
      storage.setItem(FALLBACK_KEY, JSON.stringify(next));
      return result;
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
}

export class ListStore {
  private snapshot: ListsSnapshot = { ready: false, lists: orderLists([]) };
  private listeners = new Set<() => void>();
  private backend: Promise<ListBackend>;
  private channel: BroadcastChannel | undefined;

  constructor(backend: Promise<ListBackend>, channelName: string = CHANNEL) {
    this.backend = backend;
    if (typeof BroadcastChannel !== "undefined") {
      this.channel = new BroadcastChannel(channelName);
      this.channel.onmessage = () => void this.reload();
    }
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
    const lists = await backend.readAll().catch(() => []);
    this.snapshot = {
      ready: true,
      lists: orderLists(lists),
      backend: backend.kind,
    };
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
      throw new Error(
        "That list is gone — it was deleted, perhaps in another tab.",
      );
    });
  }

  close(): void {
    this.channel?.close();
  }
}

/** The best backend this browser has: IndexedDB, else localStorage, else memory. */
export async function openBackend(): Promise<ListBackend> {
  try {
    if (typeof indexedDB !== "undefined") {
      return indexedDbBackend(await openDb());
    }
  } catch {
    /* A private window, or blocked: the fallback. */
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
    shared = new ListStore(openBackend());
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
