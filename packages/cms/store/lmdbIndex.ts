import { join } from "node:path";
import type { Key, RootDatabase } from "lmdb";
import {
  environmentExists,
  openCachedEnvironment,
} from "../lmdb/environmentCache";
import { withIndexLock } from "./indexLock";
import {
  IndexConflictError,
  type BatchOptions,
  type IndexEntry,
  type IndexKey,
  type IndexOp,
  type IndexStore,
  type RangeOptions,
} from "./types";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Env = RootDatabase<any, Key>;

/**
 * The reference index: one LMDB environment per space, in the directories the
 * engine already uses, holding exactly the bytes it already writes. A site
 * moving over opens the index it has.
 */
export function lmdbIndex({
  directory,
  locate = (space) => join(directory, space),
  lockFile = join(directory, ".discontent-index.lock"),
}: {
  directory: string;
  /** Where a space lives, when not under `directory` by its own name. */
  locate?: (space: string) => string;
  lockFile?: string;
}): IndexStore {
  /** Opening creates, so a reader asks first. */
  const existing = (space: string): Env | undefined =>
    environmentExists(locate(space))
      ? openCachedEnvironment(locate(space))
      : undefined;
  const stampOf = (db: Env) =>
    String((db.getStats() as { lastTxnId?: number }).lastTxnId ?? 0);

  /*
   * One batch at a time per space. lmdb-js folds callbacks queued together
   * into a single write transaction, where the second could not see that the
   * first had moved the stamp it expects.
   */
  const tails = new Map<string, Promise<unknown>>();
  function inTurn<T>(space: string, run: () => Promise<T>): Promise<T> {
    const turn = (tails.get(space) ?? Promise.resolve()).then(run, run);
    tails.set(
      space,
      turn.catch(() => undefined),
    );
    return turn;
  }

  return {
    kind: "lmdb",
    async has(space) {
      return existing(space) !== undefined;
    },
    async get<V>(space: string, key: IndexKey) {
      return existing(space)?.get(key as Key) as V | undefined;
    },
    async range<V>(space: string, options: RangeOptions = {}) {
      const db = existing(space);
      if (!db) return [];
      const { start, end, reverse = false, limit, offset } = options;
      if (!reverse) {
        return [
          ...db.getRange({ start, end, limit, offset } as object),
        ] as IndexEntry<V>[];
      }
      /*
       * LMDB reads backwards from an inclusive top to an exclusive bottom, the
       * opposite of the contract, so both ends are put right here.
       */
      return [
        ...db.getRange({
          start: end,
          end: start,
          reverse: true,
          exclusiveStart: end !== undefined,
          inclusiveEnd: true,
          limit,
          offset,
        } as object),
      ] as IndexEntry<V>[];
    },
    async count(space) {
      /* `start: undefined` or it skips keys that begin with `null`. */
      return existing(space)?.getCount({ start: undefined }) ?? 0;
    },
    async stamp(space) {
      const db = existing(space);
      return db ? stampOf(db) : null;
    },
    batch(space: string, ops: IndexOp[], { clear, expect }: BatchOptions = {}) {
      return inTurn(space, async () => {
        const isNew = !environmentExists(locate(space));
        const db: Env = openCachedEnvironment(locate(space));
        /*
         * A child transaction, because a plain one keeps what it wrote before
         * its callback threw.
         */
        const ok = await db.childTransaction(() => {
          /* Inside the write transaction: nobody else can move it now. */
          if (expect !== undefined) {
            const now = isNew && stampOf(db) === "0" ? null : stampOf(db);
            if (now !== expect) return false;
          }
          if (clear) db.clearSync();
          for (const op of ops) {
            if ("put" in op) db.putSync(op.put as Key, op.value);
            else if ("remove" in op) db.removeSync(op.remove as Key);
            else {
              const keys = [...db.getKeys(op.removeRange as object)];
              for (const key of keys) db.removeSync(key);
            }
          }
          return true;
        });
        if (!ok) throw new IndexConflictError(space);
      });
    },
    exclusive: (fn) => withIndexLock(lockFile, fn),
    async close() {
      /* Environments are the process's (`closeCachedEnvironments`), not ours. */
    },
  };
}
