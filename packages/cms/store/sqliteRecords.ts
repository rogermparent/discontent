import type { DatabaseSync } from "node:sqlite";
import { dirname, join } from "node:path";
import { sqliteFile } from "./sqliteFile";
import { RecordsConflictError, type RecordStore } from "./types";

/*
 * `change` keeps every version of every record, which is what git gives the
 * ones in files: who changed what, when, and what it was before.
 */
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS record (
    space TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL,
    PRIMARY KEY (space, id)
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS revision (
    n INTEGER PRIMARY KEY AUTOINCREMENT, message TEXT NOT NULL,
    author TEXT, email TEXT, at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS change (
    space TEXT NOT NULL, id TEXT NOT NULL, revision INTEGER NOT NULL,
    data TEXT, PRIMARY KEY (space, id, revision)
  ) WITHOUT ROWID;
`;

/** One version of a record, as it was from that save on. */
export interface RecordVersion {
  revision: string;
  message: string;
  author: { name: string; email: string } | null;
  at: number;
  /** `null` where the save removed it. */
  data: string | null;
}

export interface SqliteRecords extends RecordStore {
  /** Every version of a record, newest first. */
  versions(space: string, id: string): Promise<RecordVersion[]>;
}

const textOf = (db: DatabaseSync, space: string, id: string) =>
  (
    db
      .prepare("SELECT data FROM record WHERE space = ? AND id = ?")
      .get(space, id) as { data: string } | undefined
  )?.data;

const headOf = (db: DatabaseSync) => {
  const { n } = db.prepare("SELECT max(n) AS n FROM revision").get() as {
    n: number | null;
  };
  return n === null ? null : String(n);
};

/** Records and their history in one SQLite file, with no git. */
export function sqliteRecords({
  file,
  directory = join(/*turbopackIgnore: true*/ dirname(file), ".discontent"),
}: {
  file: string;
  directory?: string;
}): SqliteRecords {
  const records = sqliteFile(file, { schema: SCHEMA });
  return {
    kind: "sqlite",
    directory,
    async revision() {
      const db = records.read();
      return db ? headOf(db) : null;
    },
    async read(space, id) {
      const db = records.read();
      return db && textOf(db, space, id);
    },
    async ids(space) {
      const rows = records
        .read()
        ?.prepare("SELECT id FROM record WHERE space = ? ORDER BY id")
        .all(space);
      return (rows ?? []).map((row) => (row as { id: string }).id);
    },
    apply(changes, { message, author, expect }) {
      return records.write((db) => {
        const head = headOf(db);
        if (expect !== undefined && expect !== head) {
          throw new RecordsConflictError();
        }
        const real = changes.filter(
          ({ space, id, data }) => (textOf(db, space, id) ?? null) !== data,
        );
        if (real.length === 0) return head;
        const { lastInsertRowid } = db
          .prepare(
            "INSERT INTO revision (message, author, email, at) VALUES (?, ?, ?, ?)",
          )
          .run(
            message,
            author?.name ?? null,
            author?.email ?? null,
            author?.at ?? Date.now(),
          );
        const put = db.prepare(
          "INSERT OR REPLACE INTO record (space, id, data) VALUES (?, ?, ?)",
        );
        const remove = db.prepare(
          "DELETE FROM record WHERE space = ? AND id = ?",
        );
        const note = db.prepare(
          "INSERT INTO change (space, id, revision, data) VALUES (?, ?, ?, ?)",
        );
        for (const { space, id, data } of real) {
          if (data === null) remove.run(space, id);
          else put.run(space, id, data);
          note.run(space, id, lastInsertRowid, data);
        }
        return String(lastInsertRowid);
      });
    },
    async versions(space, id) {
      const rows = (records
        .read()
        ?.prepare(
          `SELECT v.n, v.message, v.author, v.email, v.at, c.data
           FROM change c JOIN revision v ON v.n = c.revision
           WHERE c.space = ? AND c.id = ? ORDER BY v.n DESC`,
        )
        .all(space, id) ?? []) as unknown as {
        n: number;
        message: string;
        author: string | null;
        email: string | null;
        at: number;
        data: string | null;
      }[];
      return rows.map(({ n, message, author, email, at, data }) => ({
        revision: String(n),
        message,
        author: author === null ? null : { name: author, email: email ?? "" },
        at,
        data,
      }));
    },
  };
}
