/**
 * Where a site's lists live, as the engine sees it: ordered keys in named
 * spaces, and nothing else. LMDB is the default and the reference
 * (`lmdbIndex.ts`); `indexes.ts` says which one a content directory uses.
 *
 * Small on purpose. It can't filter, join or sort by a field: the engine
 * plans every list itself and asks only for keys in order, so an adapter
 * never decides what a site can do. Everything in one can be rebuilt from the
 * content, which stays the truth.
 */

export type KeyPart = string | number | boolean | null;
/**
 * Compared part by part, in the order `encodeKey` gives (`keys.ts`). A tuple
 * is one level deep. A tuple of one part is the same key as that part.
 *
 * The type allows more (a tuple of tuples) so that `Key[]` is a `Key`, as it
 * is in `lmdb`; no adapter has to store one.
 */
export type Key = KeyPart | Key[];

export interface IndexEntry<V = unknown, K extends Key = Key> {
  key: K;
  value: V;
}

/** `start` is included and `end` is not, whichever direction is read. */
export interface KeyRange {
  start?: Key;
  end?: Key;
}

export interface RangeOptions extends KeyRange {
  reverse?: boolean;
  limit?: number;
  offset?: number;
}

export type IndexOp =
  | { put: Key; value: unknown }
  | { remove: Key }
  | { removeRange: Required<KeyRange> };

export interface BatchOptions {
  /** Empty the space first, in the same step. */
  clear?: boolean;
  /**
   * Only if the space's stamp is still this one; `IndexConflictError`
   * otherwise. This is how the engine reads, computes and then writes without
   * holding a transaction open across an `await`, which LMDB can't do and a
   * database across a network shouldn't (`updateSpace` in `indexes.ts`).
   */
  expect?: string | null;
}

export class IndexConflictError extends Error {
  constructor(readonly space: string) {
    super(`The index "${space}" was written by something else meanwhile.`);
    this.name = "IndexConflictError";
  }
}

/**
 * What every adapter promises, checked by `test/indexStores.test.ts`:
 *
 * 1. Keys come back in `encodeKey` order.
 * 2. A batch lands whole or not at all, and a reader sees one or the other.
 * 3. A space's stamp changes with every batch, whichever process made it, and
 *    what is read after a stamp is at least as new as that stamp.
 * 4. Reading a space nobody has written answers "missing" and creates nothing
 *    (F30): an unbuilt index must not come to look like a built, empty one.
 *
 * A space is named by where its LMDB environment is, relative to the content
 * directory: `recipes/index`, `recipes/pagination/by-date`.
 */
export interface IndexStore {
  readonly kind: string;
  has(space: string): Promise<boolean>;
  get<V = unknown>(space: string, key: Key): Promise<V | undefined>;
  range<V = unknown, K extends Key = Key>(
    space: string,
    options?: RangeOptions,
  ): Promise<IndexEntry<V, K>[]>;
  /** `range`'s keys, without reading a value. */
  keys<K extends Key = Key>(
    space: string,
    options?: RangeOptions,
  ): Promise<K[]>;
  count(space: string, range?: KeyRange): Promise<number>;
  /** `null` for a space nobody has written. */
  stamp(space: string): Promise<string | null>;
  batch(space: string, ops: IndexOp[], options?: BatchOptions): Promise<void>;
}

/** A record to store, as JSON text, or to remove (`null`). */
export interface RecordChange {
  space: string;
  id: string;
  data: string | null;
}

export interface RecordsLanding {
  /** What a commit would say. */
  message: string;
  author?: { name: string; email: string; at?: number };
  /**
   * Only if this is still the revision; `RecordsConflictError` otherwise.
   * `null` is a store nothing was ever written to.
   */
  expect?: string | null;
}

export class RecordsConflictError extends Error {
  constructor() {
    super("The records were written by something else meanwhile.");
    this.name = "RecordsConflictError";
  }
}

/**
 * Where a site's records live when they are not files in git: the default,
 * which needs none of this (`content/filesystem.ts`). `records.ts` says what a
 * content directory uses.
 *
 * What every adapter promises, checked by `test/recordStores.test.ts`:
 *
 * 1. `apply` lands whole or not at all, even if the process is killed, and a
 *    reader sees one or the other.
 * 2. An `apply` that changed something makes one new revision. One that
 *    changed nothing makes none, and answers the revision there is.
 * 3. A record comes back as the text that was stored, so moving out of a
 *    store and back changes nothing in it.
 * 4. Reading a store nobody has written answers "missing" and creates nothing.
 *
 * There is no transaction to hold open: the engine keeps a save's changes to
 * itself until the save is ready to land (`git/journal.ts`) and sends them at
 * once. So an adapter for a database across a network is the same few calls.
 *
 * A record is named by its type's `dataDirectory` and its slug, which is where
 * its file would be. Uploads stay files, in the content directory.
 */
export interface RecordStore {
  readonly kind: string;
  /**
   * A folder on this machine for the write lock and for what a save that dies
   * half way needs to be taken back. Every process that writes this content
   * here must name the same one.
   */
  readonly directory: string;
  /** Changes with every `apply` that did something; `null` before the first. */
  revision(): Promise<string | null>;
  read(space: string, id: string): Promise<string | undefined>;
  /** Sorted. */
  ids(space: string): Promise<string[]>;
  /** The revision after it. */
  apply(
    changes: RecordChange[],
    landing: RecordsLanding,
  ): Promise<string | null>;
}
