import { encodeKey, plainKey } from "./keys";
import {
  IndexConflictError,
  type IndexEntry,
  type IndexKey,
  type IndexStore,
  type RangeOptions,
} from "./types";

interface Space {
  /** Sorted by `bytes`. */
  rows: { bytes: Uint8Array; key: IndexKey; json: string }[];
  stamp: number;
}

/** The first row at or after `bytes`. */
function seek(rows: Space["rows"], bytes: Uint8Array): number {
  let low = 0;
  let high = rows.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (Buffer.compare(rows[middle].bytes, bytes) < 0) low = middle + 1;
    else high = middle;
  }
  return low;
}

/**
 * An index in memory: for tests, a one-off script, or a host with no disk of
 * its own, which rebuilds it from the content when it starts.
 */
export function memoryIndex(): IndexStore {
  const spaces = new Map<string, Space>();
  let tail: Promise<unknown> = Promise.resolve();
  const bounds = (space: Space, { start, end }: RangeOptions) => [
    start === undefined ? 0 : seek(space.rows, encodeKey(start)),
    end === undefined ? space.rows.length : seek(space.rows, encodeKey(end)),
  ];
  return {
    kind: "memory",
    async has(name) {
      return spaces.has(name);
    },
    async get<V>(name: string, key: IndexKey) {
      const space = spaces.get(name);
      if (!space) return undefined;
      const bytes = encodeKey(key);
      const row = space.rows[seek(space.rows, bytes)];
      return row && Buffer.compare(row.bytes, bytes) === 0
        ? (JSON.parse(row.json) as V)
        : undefined;
    },
    async range<V>(name: string, options: RangeOptions = {}) {
      const space = spaces.get(name);
      if (!space) return [];
      const [from, to] = bounds(space, options);
      const rows = space.rows.slice(from, Math.max(from, to));
      if (options.reverse) rows.reverse();
      const offset = options.offset ?? 0;
      return rows
        .slice(offset, offset + (options.limit ?? rows.length))
        .map(({ key, json }): IndexEntry<V> => ({
          key,
          value: JSON.parse(json),
        }));
    },
    async count(name) {
      return spaces.get(name)?.rows.length ?? 0;
    },
    async stamp(name) {
      const space = spaces.get(name);
      return space ? String(space.stamp) : null;
    },
    async batch(name, ops, { clear, expect } = {}) {
      const current = spaces.get(name);
      if (
        expect !== undefined &&
        expect !== (current ? String(current.stamp) : null)
      ) {
        throw new IndexConflictError(name);
      }
      /* Built aside and swapped in, so a bad key changes nothing. */
      const next: Space = {
        rows: clear || !current ? [] : [...current.rows],
        stamp: (current?.stamp ?? 0) + 1,
      };
      for (const op of ops) {
        if ("removeRange" in op) {
          const [from, to] = bounds(next, op.removeRange);
          next.rows.splice(from, Math.max(0, to - from));
          continue;
        }
        const key = "put" in op ? op.put : op.remove;
        const bytes = encodeKey(key);
        const at = seek(next.rows, bytes);
        const found =
          next.rows[at] !== undefined &&
          Buffer.compare(next.rows[at].bytes, bytes) === 0;
        if ("put" in op) {
          const row = {
            bytes,
            key: plainKey(key),
            json: JSON.stringify(op.value),
          };
          next.rows.splice(at, found ? 1 : 0, row);
        } else if (found) next.rows.splice(at, 1);
      }
      spaces.set(name, next);
    },
    exclusive(fn) {
      const turn = tail.then(fn, fn);
      tail = turn.catch(() => undefined);
      return turn;
    },
    async close() {
      spaces.clear();
    },
  };
}
