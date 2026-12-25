import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { DatabaseSync } from "node:sqlite";

/**
 * One SQLite file, opened twice: a connection that writes and one that reads,
 * so a read never sees a write that is still under way.
 *
 * `node:sqlite` ships with Node, so this adapter adds no dependency; Node 22
 * still prints one "experimental" warning for it.
 */
export interface SqliteFile {
  read: DatabaseSync;
  /** Runs `fn` as the only writer, in this process and any other. */
  write<T>(fn: (db: DatabaseSync) => T | Promise<T>): Promise<T>;
  close(): void;
}

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

const isBusy = (error: unknown) =>
  (error as { errcode?: number } | null)?.errcode === 5;

export function openSqliteFile(
  path: string,
  schema: string,
  { timeoutMs = 30_000 }: { timeoutMs?: number } = {},
): SqliteFile {
  mkdirSync(dirname(path), { recursive: true });
  /* By name at run time: bundlers do not all know this module yet. */
  const { DatabaseSync } = process.getBuiltinModule("node:sqlite");
  const open = () => {
    const db = new DatabaseSync(path);
    db.exec("PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;");
    db.exec("PRAGMA synchronous = FULL;");
    return db;
  };
  const writer = open();
  writer.exec(schema);
  const read = open();

  let tail: Promise<unknown> = Promise.resolve();
  return {
    read,
    write(fn) {
      const run = async () => {
        /*
         * Waiting for another process happens between tries, not inside
         * SQLite, whose own wait would stop this whole process.
         */
        const deadline = Date.now() + timeoutMs;
        writer.exec("PRAGMA busy_timeout = 0;");
        for (;;) {
          try {
            writer.exec("BEGIN IMMEDIATE");
            break;
          } catch (error) {
            if (!isBusy(error) || Date.now() > deadline) throw error;
            await sleep(5 + Math.random() * 20);
          }
        }
        try {
          const value = await fn(writer);
          writer.exec("COMMIT");
          return value;
        } catch (error) {
          writer.exec("ROLLBACK");
          throw error;
        }
      };
      const turn = tail.then(run, run);
      tail = turn.catch(() => undefined);
      return turn;
    },
    close() {
      read.close();
      writer.close();
    },
  };
}
