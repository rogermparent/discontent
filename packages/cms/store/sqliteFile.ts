import { mkdirSync, statSync } from "node:fs";
import { dirname } from "node:path";
import type { DatabaseSync } from "node:sqlite";

/**
 * One SQLite file, opened when it is first needed and again if it is replaced.
 *
 * `node:sqlite` ships with Node, so this adds no dependency. Node 22 prints
 * one "experimental" warning for it.
 */
export interface SqliteFile {
  /** To read from, or `undefined` while there is no file: reading makes none. */
  read(): DatabaseSync | undefined;
  /**
   * Run `fn` as the only writer, in this process or any other: all it does
   * lands, or, if it throws or the process dies, none of it. It can't await,
   * so nothing in this process ever reads half of it.
   */
  write<T>(fn: (db: DatabaseSync) => T): Promise<T>;
  close(): void;
}

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** SQLITE_BUSY, whatever kind. */
const isBusy = (error: unknown) =>
  ((error as { errcode?: number } | null)?.errcode ?? 0) % 256 === 5;

export function sqliteFile(
  path: string,
  {
    schema,
    durable = true,
    timeoutMs = 30_000,
  }: {
    /** `CREATE … IF NOT EXISTS`. */
    schema: string;
    /** Whether a write is on the disk before it is over; a power cut can
     * otherwise take back the last ones, never leave half of one. */
    durable?: boolean;
    timeoutMs?: number;
  },
): SqliteFile {
  let current: { db: DatabaseSync; identity: string } | undefined;

  /** Which file is at `path`; the birth time guards against a reused inode. */
  const identityOf = () => {
    const found = statSync(/*turbopackIgnore: true*/ path, {
      throwIfNoEntry: false,
    });
    return found && `${found.dev}:${found.ino}:${found.birthtimeMs}`;
  };
  const close = () => {
    current?.db.close();
    current = undefined;
  };
  const open = (): DatabaseSync => {
    /* By name at run time: bundlers don't all know this module yet. */
    const { DatabaseSync } = process.getBuiltinModule("node:sqlite");
    const db = new DatabaseSync(path);
    try {
      db.exec("PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;");
      db.exec(`PRAGMA synchronous = ${durable ? "FULL" : "NORMAL"};`);
      db.exec(schema);
      current = { db, identity: identityOf()! };
      return db;
    } catch (error) {
      db.close();
      throw error;
    }
  };
  const read = () => {
    const identity = identityOf();
    if (current && current.identity === identity) return current.db;
    close();
    return identity ? open() : undefined;
  };

  return {
    read,
    async write(fn) {
      const deadline = Date.now() + timeoutMs;
      for (;;) {
        let db = read();
        if (!db) {
          mkdirSync(dirname(path), { recursive: true });
          db = open();
        }
        /*
         * Another process may be writing. Waiting for it happens between
         * tries: SQLite's own wait would stop everything else here too.
         */
        try {
          db.exec("PRAGMA busy_timeout = 0; BEGIN IMMEDIATE");
        } catch (error) {
          db.exec("PRAGMA busy_timeout = 5000");
          if (!isBusy(error) || Date.now() > deadline) throw error;
          await sleep(5 + Math.random() * 20);
          continue;
        }
        try {
          db.exec("PRAGMA busy_timeout = 5000");
          const value = fn(db);
          db.exec("COMMIT");
          return value;
        } catch (error) {
          /* A full disk, say, has rolled it back already. */
          if (db.isTransaction) db.exec("ROLLBACK");
          throw error;
        }
      }
    },
    close,
  };
}
