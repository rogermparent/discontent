import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { decodeKey, encodeKey } from "./keys";
import { sqliteFile } from "./sqliteFile";
import {
  IndexConflictError,
  type IndexEntry,
  type IndexStore,
  type Key,
  type KeyRange,
  type RangeOptions,
} from "./types";

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS entry (
    space TEXT NOT NULL, key BLOB NOT NULL, value TEXT NOT NULL,
    PRIMARY KEY (space, key)
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS space (
    name TEXT PRIMARY KEY, stamp TEXT NOT NULL
  ) WITHOUT ROWID;
`;

/** `FROM entry WHERE …` for a range, and what goes in it. */
function within(space: string, { start, end }: KeyRange) {
  const where = ["space = ?"];
  const values: (string | Uint8Array)[] = [space];
  if (start !== undefined) {
    where.push("key >= ?");
    values.push(encodeKey(start));
  }
  if (end !== undefined) {
    where.push("key < ?");
    values.push(encodeKey(end));
  }
  return { from: `FROM entry WHERE ${where.join(" AND ")}`, values };
}

function stampIn(db: DatabaseSync, space: string): string | null {
  const row = db.prepare("SELECT stamp FROM space WHERE name = ?").get(space);
  return row ? (row as { stamp: string }).stamp : null;
}

/**
 * Every list in one SQLite file, its keys as `encodeKey`'s bytes, which SQLite
 * sorts as they are. Values are kept as JSON, which is what a record can hold.
 *
 * The file can be deleted while nothing runs: a reindex makes it again.
 */
export function sqliteIndex({ file }: { file: string }): IndexStore {
  const lists = sqliteFile(file, { schema: SCHEMA, durable: false });

  const select = (columns: string, space: string, options: RangeOptions) => {
    const { from, values } = within(space, options);
    const order = options.reverse ? "DESC" : "ASC";
    return (
      lists
        .read()
        ?.prepare(
          `SELECT ${columns} ${from} ORDER BY key ${order} LIMIT ? OFFSET ?`,
        )
        .all(...values, options.limit ?? -1, options.offset ?? 0) ?? []
    );
  };

  return {
    kind: "sqlite",
    async has(space) {
      const db = lists.read();
      return db !== undefined && stampIn(db, space) !== null;
    },
    async get<V>(space: string, key: Key) {
      const row = lists
        .read()
        ?.prepare("SELECT value FROM entry WHERE space = ? AND key = ?")
        .get(space, encodeKey(key));
      return row && (JSON.parse((row as { value: string }).value) as V);
    },
    async range<V, K extends Key>(space: string, options: RangeOptions = {}) {
      const rows = select("key, value", space, options) as unknown as {
        key: Uint8Array;
        value: string;
      }[];
      return rows.map(({ key, value }): IndexEntry<V, K> => ({
        key: decodeKey(key) as K,
        value: JSON.parse(value) as V,
      }));
    },
    async keys<K extends Key>(space: string, options: RangeOptions = {}) {
      const rows = select("key", space, options) as unknown as {
        key: Uint8Array;
      }[];
      return rows.map(({ key }) => decodeKey(key) as K);
    },
    async count(space, range = {}) {
      const { from, values } = within(space, range);
      const row = lists
        .read()
        ?.prepare(`SELECT count(*) AS n ${from}`)
        .get(...values);
      return row ? (row as { n: number }).n : 0;
    },
    async stamp(space) {
      const db = lists.read();
      return db ? stampIn(db, space) : null;
    },
    async batch(space, ops, { clear, expect } = {}) {
      await lists.write((db) => {
        if (expect !== undefined && stampIn(db, space) !== expect) {
          throw new IndexConflictError(space);
        }
        if (clear) db.prepare("DELETE FROM entry WHERE space = ?").run(space);
        const put = db.prepare(
          "INSERT OR REPLACE INTO entry (space, key, value) VALUES (?, ?, ?)",
        );
        const remove = db.prepare(
          "DELETE FROM entry WHERE space = ? AND key = ?",
        );
        for (const op of ops) {
          if ("put" in op) {
            put.run(space, encodeKey(op.put), JSON.stringify(op.value));
          } else if ("remove" in op) remove.run(space, encodeKey(op.remove));
          else {
            const { from, values } = within(space, op.removeRange);
            db.prepare(`DELETE ${from}`).run(...values);
          }
        }
        /* Random, so a file put back from a copy never repeats a stamp. */
        db.prepare(
          "INSERT OR REPLACE INTO space (name, stamp) VALUES (?, ?)",
        ).run(space, randomUUID());
      });
    },
  };
}
