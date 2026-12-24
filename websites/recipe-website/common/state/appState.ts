/**
 * The app's stored state, framework-free: one store for what a person has
 * set or half done, kept in this browser so any page, view or window can read
 * it back. `kinds.ts` lists what it holds; `docs/app-state.md` says what goes
 * here, what belongs to the shell's session (which tabs, and where in each)
 * and what is still to move.
 *
 * An entry is about something ("this recipe's scale"), never about a page, so
 * it is the same wherever that thing is shown. Each is its own `localStorage`
 * key, `app-state:v1:<kind>:<about>`: two windows writing different things
 * never overwrite each other, and a long draft doesn't rewrite the rest. It
 * carries when it stops counting and whether it is somebody's, so clearing up
 * needs no list of kinds.
 *
 * Where storage is blocked or full, a value lasts as long as the document.
 */

const PREFIX = "app-state:v1:";
/** Who was last signed in here (a hash): `belongTo`. */
const OWNER = "app-state:owner";

export interface StateKind<T> {
  /** Part of the stored key: never reuse one for another shape. */
  name: string;
  /**
   * The stored value as this version reads it, or undefined if it can't:
   * another version of the app may have written it.
   */
  read: (value: unknown) => T | undefined;
  /** How long a value counts from when it was set; for good when absent. */
  forMs?: number;
  /** Cleared by signing out (D8); a device's own settings stay. */
  personal?: boolean;
  /** Where it was kept before it moved here, read until it is set again. */
  before?: (storage: Pick<Storage, "getItem">) => T | undefined;
}

/** Declares a kind, so its type is said once. */
export const defineState = <T>(kind: StateKind<T>): StateKind<T> => kind;

interface Entry {
  value: unknown;
  /** When it stops counting; null: never. */
  until: number | null;
  personal?: true;
}

function parseEntry(raw: string | null | undefined): Entry | undefined {
  try {
    const entry = JSON.parse(raw ?? "null") as Partial<Entry> | null;
    if (!entry || typeof entry !== "object" || !("value" in entry)) {
      return undefined;
    }
    if (entry.until !== null && typeof entry.until !== "number") {
      return undefined;
    }
    return entry as Entry;
  } catch {
    return undefined;
  }
}

const isOver = (entry: Entry) =>
  entry.until !== null && entry.until <= Date.now();

export type AppState = ReturnType<typeof createAppState>;

export function createAppState(storage: Storage | undefined) {
  const listeners = new Map<string, Set<() => void>>();
  /** What storage refused, for as long as the document lasts. */
  const unsaved = new Map<string, string | null>();
  /** The last read of each key: an unchanged entry is the same value. */
  const reads = new Map<
    string,
    { raw: string; until: number | null; value: unknown }
  >();

  const keyOf = (kind: Pick<StateKind<unknown>, "name">, about: string) =>
    `${PREFIX}${kind.name}:${about}`;
  const tell = (key: string) =>
    [...(listeners.get(key) ?? [])].forEach((listener) => listener());

  const readRaw = (key: string): string | null => {
    const mine = unsaved.get(key);
    if (mine !== undefined) return mine;
    try {
      return storage?.getItem(key) ?? null;
    } catch {
      return null;
    }
  };
  const writeRaw = (key: string, raw: string | null) => {
    try {
      if (!storage) throw new Error("No storage");
      if (raw === null) storage.removeItem(key);
      else storage.setItem(key, raw);
      unsaved.delete(key);
    } catch {
      unsaved.set(key, raw);
    }
  };
  const keys = (): string[] => {
    const all = new Set(unsaved.keys());
    try {
      for (const key of Object.keys(storage ?? {})) all.add(key);
    } catch {
      /* Blocked: what is in memory is all there is. */
    }
    return [...all].filter((key) => key.startsWith(PREFIX));
  };
  const drop = (gone: (entry: Entry | undefined) => boolean) => {
    for (const key of keys()) {
      if (!gone(parseEntry(readRaw(key)))) continue;
      writeRaw(key, null);
      tell(key);
    }
  };

  /* What is out of date goes when the app next opens. */
  drop((entry) => !entry || isOver(entry));

  const clearPersonal = () => drop((entry) => entry?.personal === true);

  return {
    /** The value kept, or undefined: none, out of date, or unreadable. */
    get<T>(kind: StateKind<T>, about = ""): T | undefined {
      const key = keyOf(kind, about);
      const raw = readRaw(key);
      if (raw === null) {
        try {
          return storage && kind.before?.(storage);
        } catch {
          return undefined;
        }
      }
      let last = reads.get(key);
      if (last?.raw !== raw) {
        const entry = parseEntry(raw);
        last = {
          raw,
          until: entry?.until ?? null,
          value: entry && kind.read(entry.value),
        };
        reads.set(key, last);
      }
      return last.until !== null && last.until <= Date.now()
        ? undefined
        : (last.value as T | undefined);
    },

    /** Keep `value` (anything JSON holds); undefined forgets it. */
    set<T>(kind: StateKind<T>, about: string, value: T | undefined): void {
      const key = keyOf(kind, about);
      const entry: Entry = {
        value,
        until: kind.forMs === undefined ? null : Date.now() + kind.forMs,
        ...(kind.personal ? { personal: true } : {}),
      };
      writeRaw(key, value === undefined ? null : JSON.stringify(entry));
      tell(key);
    },

    subscribe<T>(
      kind: StateKind<T>,
      about: string,
      listener: () => void,
    ): () => void {
      const key = keyOf(kind, about);
      const own = listeners.get(key) ?? new Set();
      listeners.set(key, own.add(listener));
      return () => {
        own.delete(listener);
        if (own.size === 0) listeners.delete(key);
      };
    },

    /** Another window changed `key`; null when it cleared everything. */
    changedElsewhere(key: string | null): void {
      if (key === null) {
        [...listeners.keys()].forEach(tell);
        return;
      }
      unsaved.delete(key);
      tell(key);
    },

    /** Signing out (D8): what is somebody's goes. */
    signedOut(): void {
      clearPersonal();
      writeRaw(OWNER, null);
    },

    /**
     * Who is signed in. Another person than the last finds nothing of
     * theirs; what a guest had here comes along. A sign-in that only ran
     * out is not a sign-out (Dc6): nothing is called, and it waits.
     */
    belongTo(person: string): void {
      const last = readRaw(OWNER);
      if (last === person) return;
      if (last !== null) clearPersonal();
      writeRaw(OWNER, person);
    },
  };
}

let shared: AppState | undefined;

/** The document's one store. */
export function appState(): AppState {
  if (shared) return shared;
  let storage: Storage | undefined;
  try {
    storage = typeof window === "undefined" ? undefined : window.localStorage;
  } catch {
    /* Blocked: in memory. */
  }
  const store = createAppState(storage);
  if (typeof window === "undefined") return store;
  window.addEventListener("storage", (event) => {
    if (event.storageArea === storage) store.changedElsewhere(event.key);
  });
  shared = store;
  return store;
}
