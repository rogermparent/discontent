import { encodeKey, plainKey } from "./keys";
import { openSqliteFile } from "./sqliteFile";
import {
  IndexConflictError,
  type IndexEntry,
  type IndexKey,
  type IndexStore,
  type RangeOptions,
} from "./types";

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS entry (
    space TEXT NOT NULL, sort BLOB NOT NULL, key TEXT NOT NULL,
    value TEXT NOT NULL, PRIMARY KEY (space, sort)
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS stamp (
    space TEXT PRIMARY KEY, n INTEGER NOT NULL
  ) WITHOUT ROWID;
`;

/** Every space in one SQLite file, sorted by `encodeKey`'s bytes. */
export function sqliteIndex({ file }: { file: string }): IndexStore {
  const db = openSqliteFile(file, SCHEMA);
  /* A second file whose only use is its lock, which dies with its holder. */
  const lock = openSqliteFile(`${file}-lock`, "");
  const { read } = db;
  const getOne = read.prepare(
    "SELECT value FROM entry WHERE space = ? AND sort = ?",
  );
  const getStamp = read.prepare("SELECT n FROM stamp WHERE space = ?");
  const countAll = read.prepare(
    "SELECT count(*) AS n FROM entry WHERE space = ?",
  );
  const stampOf = (row: unknown) =>
    row ? String((row as { n: number }).n) : null;

  return {
    kind: "sqlite",
    async has(space) {
      return getStamp.get(space) !== undefined;
    },
    async get<V>(space: string, key: IndexKey) {
      const row = getOne.get(space, encodeKey(key)) as
        { value: string } | undefined;
      return row ? (JSON.parse(row.value) as V) : undefined;
    },
    async range<V>(space: string, options: RangeOptions = {}) {
      const { start, end, reverse, limit, offset } = options;
      const where = ["space = ?"];
      const values: (string | number | Uint8Array)[] = [space];
      if (start !== undefined) {
        where.push("sort >= ?");
        values.push(encodeKey(start));
      }
      if (end !== undefined) {
        where.push("sort < ?");
        values.push(encodeKey(end));
      }
      values.push(limit ?? -1, offset ?? 0);
      const rows = read
        .prepare(
          `SELECT key, value FROM entry WHERE ${where.join(" AND ")}
           ORDER BY sort ${reverse ? "DESC" : "ASC"} LIMIT ? OFFSET ?`,
        )
        .all(...values) as { key: string; value: string }[];
      return rows.map(({ key, value }): IndexEntry<V> => ({
        key: JSON.parse(key) as IndexKey,
        value: JSON.parse(value) as V,
      }));
    },
    async count(space) {
      return (countAll.get(space) as { n: number }).n;
    },
    async stamp(space) {
      return stampOf(getStamp.get(space));
    },
    async batch(space, ops, { clear, expect } = {}) {
      await db.write((writer) => {
        const now = stampOf(
          writer.prepare("SELECT n FROM stamp WHERE space = ?").get(space),
        );
        if (expect !== undefined && now !== expect) {
          throw new IndexConflictError(space);
        }
        if (clear) {
          writer.prepare("DELETE FROM entry WHERE space = ?").run(space);
        }
        const put = writer.prepare(
          "INSERT OR REPLACE INTO entry (space, sort, key, value) VALUES (?, ?, ?, ?)",
        );
        const remove = writer.prepare(
          "DELETE FROM entry WHERE space = ? AND sort = ?",
        );
        const removeRange = writer.prepare(
          "DELETE FROM entry WHERE space = ? AND sort >= ? AND sort < ?",
        );
        for (const op of ops) {
          if ("put" in op) {
            put.run(
              space,
              encodeKey(op.put),
              JSON.stringify(plainKey(op.put)),
              JSON.stringify(op.value),
            );
          } else if ("remove" in op) remove.run(space, encodeKey(op.remove));
          else {
            const { start, end } = op.removeRange;
            removeRange.run(space, encodeKey(start), encodeKey(end));
          }
        }
        writer
          .prepare(
            `INSERT INTO stamp (space, n) VALUES (?, 1)
             ON CONFLICT (space) DO UPDATE SET n = n + 1`,
          )
          .run(space);
      });
    },
    exclusive: (fn) => lock.write(fn),
    async close() {
      lock.close();
      db.close();
    },
  };
}
