/**
 * The three adapters a flexible core stands on (a proof; nothing in an app
 * uses this directory yet, see `docs/flexible-core.md`).
 *
 * - `ContentStore` holds the truth: every record, who changed it and when.
 * - `IndexStore` holds what can be rebuilt from it: lists, tags, counts.
 * - `MediaStore` holds the large files records point at.
 *
 * Each is small on purpose. None of them can filter, join or sort by a field:
 * the core plans every list itself and asks only for keys in order, so an
 * adapter never decides what a site can do.
 */

/* ---------------------------------------------------------------- records */

/** Where a file-based store keeps one collection. Others may ignore it. */
export interface CollectionLayout {
  collection: string;
  /** Relative to the content directory, e.g. `recipes/data`. */
  directory: string;
  /**
   * `recipe.json` for a record with a folder of its own
   * (`recipes/data/<id>/recipe.json`). Without it a record is one file,
   * `cooked/<id>.json`, as the recipe site keeps its cooked log and its
   * shopping items.
   */
  filename?: string;
  /** Relative directory of the collection's uploads, e.g. `uploads/recipe`. */
  media: string;
}

export type RecordData = Record<string, unknown>;

export interface RecordChange {
  collection: string;
  id: string;
  kind: "put" | "delete";
}

export interface Author {
  name: string;
  email: string;
}

export interface WriteMeta {
  message: string;
  author?: Author;
}

export interface Revision {
  revision: string;
  message: string;
  author: string;
  /** Epoch milliseconds. */
  at: number;
}

/** What a store can do beyond the contract. Said, never quietly missing. */
export interface ContentCapabilities {
  /** `history` and `readAt` answer. */
  history: boolean;
  /** Files a person can open and edit by hand; `ContentTx.files` is there. */
  files: boolean;
  /** Reached over a network, so it can be shared by several machines live. */
  network: boolean;
}

/**
 * Reads and writes inside one transaction. Reads see its own writes; nobody
 * else sees any of them until `transact` returns.
 */
export interface ContentTx {
  read(collection: string, id: string): Promise<RecordData | undefined>;
  ids(collection: string): Promise<string[]>;
  put(collection: string, id: string, data: RecordData): Promise<void>;
  delete(collection: string, id: string): Promise<void>;
  /** The record and, in a file-based store, its uploads. */
  move(collection: string, from: string, to: string): Promise<void>;
  /** Only with `capabilities.files`: other files that join this write. */
  files?: {
    write(path: string, bytes: Uint8Array): Promise<void>;
    remove(path: string): Promise<void>;
  };
}

export interface TransactResult<T> {
  value: T;
  /** The revision before, `null` for an empty store. */
  from: string | null;
  /** The revision now; equal to `from` when nothing changed. */
  revision: string | null;
  changes: RecordChange[];
}

/**
 * The truth. What an adapter promises, checked by `conformance/content.ts`:
 *
 * 1. **All or nothing.** A `transact` whose callback throws, or whose process
 *    is killed at any point, leaves every record as it was.
 * 2. **One at a time.** Two `transact` calls, in one process or several,
 *    never interleave: the second reads what the first wrote.
 * 3. **One revision per write** that changed something, and none otherwise.
 * 4. **`changesSince` never guesses.** It names every record that differs
 *    between that revision and now, or answers `null` (rebuild everything).
 * 5. **What is stored comes back the same**, key order included, so moving
 *    out of a store and back leaves the files byte for byte as they were.
 */
export interface ContentStore {
  readonly kind: string;
  readonly capabilities: ContentCapabilities;
  revision(): Promise<string | null>;
  read(collection: string, id: string): Promise<RecordData | undefined>;
  /** Sorted. */
  ids(collection: string): Promise<string[]>;
  transact<T>(
    meta: WriteMeta,
    fn: (tx: ContentTx) => Promise<T>,
  ): Promise<TransactResult<T>>;
  changesSince(revision: string): Promise<RecordChange[] | null>;
  /** Newest first. */
  history(
    collection: string,
    id: string,
    options?: { limit?: number },
  ): Promise<Revision[]>;
  readAt(
    revision: string,
    collection: string,
    id: string,
  ): Promise<RecordData | undefined>;
  close(): Promise<void>;
}

/* ------------------------------------------------------------------ index */

export type KeyPart = string | number | boolean | null;
/**
 * Compared part by part; `encodeKey` is the order every adapter must give. A
 * tuple of one part is the same key as that part (`plainKey`).
 */
export type IndexKey = KeyPart | KeyPart[];

export interface IndexEntry<V = unknown> {
  key: IndexKey;
  value: V;
}

export interface RangeOptions {
  /** Inclusive, whichever direction is read. */
  start?: IndexKey;
  /** Exclusive. */
  end?: IndexKey;
  reverse?: boolean;
  limit?: number;
  offset?: number;
}

export type IndexOp =
  | { put: IndexKey; value: unknown }
  | { remove: IndexKey }
  /** Everything from `start` up to, not including, `end`. */
  | { removeRange: { start: IndexKey; end: IndexKey } };

export interface BatchOptions {
  /** Empty the space first, in the same step. */
  clear?: boolean;
  /**
   * Only if the space's stamp is still this one; `IndexConflictError`
   * otherwise. This is how the core reads, computes and then writes without
   * holding a database transaction open across an `await`, which LMDB cannot
   * do and a remote database should not.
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
 * Ordered keys, in named spaces (`recipes/index`, `recipes/pagination/by-date`).
 * Checked by `conformance/index.ts`:
 *
 * 1. Keys come back in `encodeKey` order.
 * 2. A batch lands whole or not at all, and a reader sees one or the other.
 * 3. A space's stamp changes with every batch, whichever process made it.
 * 4. Reading a space nobody has written answers "missing" and creates nothing.
 * 5. `exclusive` runs one at a time across every process using this index, and
 *    a holder that dies does not keep it. Bringing the index up to date spans
 *    several spaces, so it happens inside one.
 */
export interface IndexStore {
  readonly kind: string;
  has(space: string): Promise<boolean>;
  get<V = unknown>(space: string, key: IndexKey): Promise<V | undefined>;
  range<V = unknown>(
    space: string,
    options?: RangeOptions,
  ): Promise<IndexEntry<V>[]>;
  count(space: string): Promise<number>;
  stamp(space: string): Promise<string | null>;
  batch(space: string, ops: IndexOp[], options?: BatchOptions): Promise<void>;
  exclusive<T>(fn: () => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/* ------------------------------------------------------------------ media */

export interface MediaRef {
  collection: string;
  id: string;
  name: string;
}

/**
 * - `here`: the bytes can be read now.
 * - `elsewhere`: known, but another copy has to be fetched first.
 * - `missing`: nobody is known to have it.
 */
export type MediaState = "here" | "elsewhere" | "missing";

export interface MediaStore {
  readonly kind: string;
  /** True when the file joins the record's own write (and its history). */
  readonly insideContent: boolean;
  put(tx: ContentTx, ref: MediaRef, bytes: Uint8Array): Promise<void>;
  remove(tx: ContentTx, ref: MediaRef): Promise<void>;
  /** Follows a rename, for a store whose names include the record's id. */
  move(
    tx: ContentTx,
    collection: string,
    from: string,
    to: string,
  ): Promise<void>;
  state(ref: MediaRef): Promise<MediaState>;
  read(ref: MediaRef): Promise<Uint8Array | undefined>;
  /** Bring an `elsewhere` file here. */
  fetch(ref: MediaRef): Promise<void>;
  /** Free this copy's space; refused unless enough other copies are proven. */
  release(ref: MediaRef): Promise<void>;
}
