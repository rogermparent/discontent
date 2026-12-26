import { statSync } from "node:fs";
import { join, resolve } from "node:path";
import type { RootDatabase } from "lmdb";
import {
  environmentExists,
  openCachedEnvironment,
} from "../lmdb/environmentCache";
import {
  IndexConflictError,
  type BatchOptions,
  type IndexEntry,
  type IndexOp,
  type IndexStore,
  type Key,
  type KeyRange,
  type RangeOptions,
} from "./types";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Environment = RootDatabase<any, any>;

/**
 * One batch at a time per environment. lmdb-js folds callbacks queued together
 * into a single write transaction, where the second could not see that the
 * first had moved the stamp it expects.
 *
 * On `globalThis` because a Next server can hold this module more than once
 * (one per bundle) while the environments below it are the process's.
 */
const turns: Map<string, Promise<unknown>> = ((
  globalThis as unknown as Record<symbol, Map<string, Promise<unknown>>>
)[Symbol.for("@discontent/cms/lmdb-index-turns")] ??= new Map());

function inTurn<T>(path: string, run: () => Promise<T>): Promise<T> {
  const turn = (turns.get(path) ?? Promise.resolve()).then(run, run);
  const settled = turn
    .catch(() => undefined)
    .then(() => {
      if (turns.get(path) === settled) turns.delete(path);
    });
  turns.set(path, settled);
  return turn;
}

/**
 * The write our own reads see from here on, by LMDB's number for it: every
 * write transaction has one, whichever process made it.
 *
 * `getStats().lastTxnId` is the obvious place to ask, and is wrong here. A
 * commit moves that number a moment before it moves the one a reader starts
 * from, so a reader in between is told of a write and reads the state before
 * it, and an update computed from that undoes the write (seen, once in a few
 * hundred updates from four processes). A reader's own snapshot can't
 * disagree with itself, so a new one is started and its number is read from
 * LMDB's table of readers.
 */
function snapshotId(db: Environment): number {
  /* lmdb-js keeps one snapshot for a whole turn of the event loop. */
  db.resetReadTxn();
  db.doesExist(false);
  const ids = db
    .readerList()
    .split("\n")
    .map((line) => line.trim().split(/\s+/))
    .filter(([pid, , id]) => Number(pid) === process.pid && /^\d+$/.test(id))
    .map(([, , id]) => Number(id));
  if (ids.length === 0) throw new Error("LMDB lists no reader of this process");
  /* Older ones may still be held by a read in progress. */
  return Math.max(...ids);
}

/** In a write transaction, the write before it: nobody can add another now. */
function writeBefore(db: Environment): number {
  return db.getWriteTxnId() - 1;
}

/**
 * Which file the environment is, and a write to it. The file's identity covers
 * an index directory replaced whole, whose fresh environment starts counting
 * again; the birth time guards against a reused inode.
 */
function stampOf(path: string, write: number): string {
  const { dev, ino, birthtimeMs } = statSync(
    join(/*turbopackIgnore: true*/ path, "data.mdb"),
  );
  return `${dev}:${ino}:${birthtimeMs}:${write}`;
}

/**
 * The contract's bounds as LMDB's. It reads backwards from an inclusive top to
 * an exclusive bottom, the opposite of the contract, so both ends are put
 * right here. `start` is always named: left out, LMDB skips the keys that
 * begin with `null`.
 */
function boundsOf({ start, end, reverse, limit, offset }: RangeOptions) {
  return reverse
    ? {
        start: end,
        end: start,
        reverse: true,
        exclusiveStart: end !== undefined,
        inclusiveEnd: true,
        limit,
        offset,
      }
    : { start, end, limit, offset };
}

/**
 * The default and the reference: one LMDB environment per space, under the
 * content directory at the space's own name, which is where the engine has
 * always kept them.
 */
export function lmdbIndex(directory: string): IndexStore {
  const pathOf = (space: string) => resolve(directory, space);
  /** Opening creates, so a reader asks first (F30). */
  const existing = (space: string): Environment | undefined => {
    const path = pathOf(space);
    return environmentExists(path) ? openCachedEnvironment(path) : undefined;
  };

  return {
    kind: "lmdb",
    async has(space) {
      return environmentExists(pathOf(space));
    },
    async get<V>(space: string, key: Key) {
      return existing(space)?.get(key) as V | undefined;
    },
    async range<V, K extends Key>(space: string, options: RangeOptions = {}) {
      const db = existing(space);
      if (!db) return [];
      return [...db.getRange(boundsOf(options) as object)] as IndexEntry<
        V,
        K
      >[];
    },
    async keys<K extends Key>(space: string, options: RangeOptions = {}) {
      const db = existing(space);
      if (!db) return [];
      return [...db.getKeys(boundsOf(options) as object)] as K[];
    },
    async count(space, { start, end }: KeyRange = {}) {
      return existing(space)?.getCount({ start, end }) ?? 0;
    },
    async stamp(space) {
      const path = pathOf(space);
      try {
        const db = existing(space);
        return db ? stampOf(path, snapshotId(db)) : null;
      } catch (error) {
        /* Removed between the check and the read: absent. */
        if ((error as NodeJS.ErrnoException | null)?.code === "ENOENT") {
          return null;
        }
        throw error;
      }
    },
    batch(space: string, ops: IndexOp[], { clear, expect }: BatchOptions = {}) {
      const path = pathOf(space);
      return inTurn(path, async () => {
        const isNew = !environmentExists(path);
        const db: Environment = openCachedEnvironment(path);
        /*
         * A child transaction, because a plain one keeps what it wrote before
         * its callback threw. Nothing in the callback awaits: a write
         * transaction can't hold one.
         */
        const landed = await db.childTransaction(() => {
          if (expect !== undefined) {
            const write = writeBefore(db);
            const now = isNew && write === 0 ? null : stampOf(path, write);
            if (now !== expect) return false;
          }
          /* `clearSync` nests: here it is part of this transaction. */
          if (clear) db.clearSync();
          for (const op of ops) {
            if ("put" in op) db.putSync(op.put, op.value);
            else if ("remove" in op) db.removeSync(op.remove);
            else {
              const keys = [...db.getKeys(op.removeRange as object)];
              for (const key of keys) db.removeSync(key);
            }
          }
          return true;
        });
        if (!landed) throw new IndexConflictError(space);
      });
    },
  };
}
