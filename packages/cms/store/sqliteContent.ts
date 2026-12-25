import type { DatabaseSync } from "node:sqlite";
import { openSqliteFile } from "./sqliteFile";
import type {
  ContentStore,
  ContentTx,
  RecordChange,
  RecordData,
  TransactResult,
  WriteMeta,
} from "./types";

/*
 * `change` keeps every version of every record, which is what git gives the
 * file store for free: history, any earlier version, and what changed since.
 */
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS record (
    collection TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL,
    PRIMARY KEY (collection, id)
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS revision (
    n INTEGER PRIMARY KEY AUTOINCREMENT, message TEXT NOT NULL,
    author TEXT NOT NULL, at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS change (
    collection TEXT NOT NULL, id TEXT NOT NULL, revision INTEGER NOT NULL,
    data TEXT, PRIMARY KEY (collection, id, revision)
  ) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS change_revision ON change (revision);
`;

const parse = (row: unknown): RecordData | undefined => {
  const data = (row as { data: string | null } | undefined)?.data;
  return data ? (JSON.parse(data) as RecordData) : undefined;
};

const headOf = (db: DatabaseSync): string | null => {
  const { n } = db.prepare("SELECT max(n) AS n FROM revision").get() as {
    n: number | null;
  };
  return n === null ? null : String(n);
};

const idsOf = (db: DatabaseSync, collection: string) =>
  (
    db
      .prepare("SELECT id FROM record WHERE collection = ? ORDER BY id")
      .all(collection) as { id: string }[]
  ).map(({ id }) => id);

const readOf = (db: DatabaseSync, collection: string, id: string) =>
  parse(
    db
      .prepare("SELECT data FROM record WHERE collection = ? AND id = ?")
      .get(collection, id),
  );

/** Records and their whole history in one SQLite file; no files, no git. */
export function sqliteContent({ file }: { file: string }): ContentStore {
  const db = openSqliteFile(file, SCHEMA);
  const { read } = db;

  return {
    kind: "sqlite",
    capabilities: { history: true, files: false, network: false },
    async revision() {
      return headOf(read);
    },
    async read(collection, id) {
      return readOf(read, collection, id);
    },
    async ids(collection) {
      return idsOf(read, collection);
    },
    transact<T>(
      meta: WriteMeta,
      fn: (tx: ContentTx) => Promise<T>,
    ): Promise<TransactResult<T>> {
      return db.write(async (writer) => {
        const from = headOf(writer);
        /** Each touched record as it was, to tell what really changed. */
        const before = new Map<string, [string, string, string | null]>();
        const textOf = (collection: string, id: string) =>
          (
            writer
              .prepare(
                "SELECT data FROM record WHERE collection = ? AND id = ?",
              )
              .get(collection, id) as { data: string } | undefined
          )?.data ?? null;
        const touch = (collection: string, id: string) => {
          const key = `${collection}\0${id}`;
          if (!before.has(key)) {
            before.set(key, [collection, id, textOf(collection, id)]);
          }
        };
        const set = (collection: string, id: string, data: string) => {
          touch(collection, id);
          writer
            .prepare(
              "INSERT OR REPLACE INTO record (collection, id, data) VALUES (?, ?, ?)",
            )
            .run(collection, id, data);
        };
        const unset = (collection: string, id: string) => {
          touch(collection, id);
          writer
            .prepare("DELETE FROM record WHERE collection = ? AND id = ?")
            .run(collection, id);
        };
        const value = await fn({
          read: async (collection, id) => readOf(writer, collection, id),
          ids: async (collection) => idsOf(writer, collection),
          put: async (collection, id, data) =>
            set(collection, id, JSON.stringify(data)),
          delete: async (collection, id) => unset(collection, id),
          move: async (collection, oldId, newId) => {
            const data = textOf(collection, oldId);
            if (data === null) return;
            unset(collection, oldId);
            set(collection, newId, data);
          },
        });
        const changes: RecordChange[] = [];
        const rows: [string, string, string | null][] = [];
        for (const [collection, id, old] of before.values()) {
          const now = textOf(collection, id);
          if (now === old) continue;
          rows.push([collection, id, now]);
          changes.push({
            collection,
            id,
            kind: now === null ? "delete" : "put",
          });
        }
        if (rows.length === 0) return { value, from, revision: from, changes };
        const { lastInsertRowid } = writer
          .prepare(
            "INSERT INTO revision (message, author, at) VALUES (?, ?, ?)",
          )
          .run(meta.message, meta.author?.name ?? "", Date.now());
        const add = writer.prepare(
          "INSERT INTO change (collection, id, revision, data) VALUES (?, ?, ?, ?)",
        );
        for (const [collection, id, now] of rows) {
          add.run(collection, id, lastInsertRowid, now);
        }
        return { value, from, revision: String(lastInsertRowid), changes };
      });
    },
    async changesSince(revision) {
      const n = Number(revision);
      const head = Number(headOf(read) ?? 0);
      if (!Number.isInteger(n) || n < 1 || n > head) return null;
      const rows = read
        .prepare(
          `SELECT DISTINCT c.collection, c.id, r.id IS NULL AS gone
           FROM change c LEFT JOIN record r
             ON r.collection = c.collection AND r.id = c.id
           WHERE c.revision > ? ORDER BY c.collection, c.id`,
        )
        .all(n) as { collection: string; id: string; gone: number }[];
      return rows.map(({ collection, id, gone }) => ({
        collection,
        id,
        kind: gone ? ("delete" as const) : ("put" as const),
      }));
    },
    async history(collection, id, { limit = 50 } = {}) {
      return (
        read
          .prepare(
            `SELECT v.n, v.message, v.author, v.at FROM change c
             JOIN revision v ON v.n = c.revision
             WHERE c.collection = ? AND c.id = ? ORDER BY v.n DESC LIMIT ?`,
          )
          .all(collection, id, limit) as {
          n: number;
          message: string;
          author: string;
          at: number;
        }[]
      ).map(({ n, ...rest }) => ({ revision: String(n), ...rest }));
    },
    async readAt(revision, collection, id) {
      return parse(
        read
          .prepare(
            `SELECT data FROM change WHERE collection = ? AND id = ?
             AND revision <= ? ORDER BY revision DESC LIMIT 1`,
          )
          .get(collection, id, Number(revision)),
      );
    },
    async close() {
      db.close();
    },
  };
}
