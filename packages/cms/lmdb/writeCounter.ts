import { fstatSync, openSync, readSync, writeSync } from "node:fs";
import { join } from "node:path";
import { ABORT, type RootDatabase } from "lmdb";

/*
 * LMDB keeps the number of the last write in two places: in the data file, with
 * the write itself, and in the lock file, where every process looks to see
 * which write is the newest. Opening an environment reads the number from the
 * data file and, a moment later, copies it to the lock file, with no lock held
 * (`mdb_env_open2` in lmdb 3.5.12). A write another process commits in that
 * moment is put back out of sight: readers see the state before it, and the
 * next write starts from there, takes its number and replaces it.
 *
 * The data file is still right, so the lock file can be mended. It takes two
 * places: the process that opened looks right after opening, and a writer looks
 * again once it holds LMDB's write lock, when nobody can add a write, before it
 * changes anything.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Environment = RootDatabase<any, any>;

/** The lock file starts with a magic number and its format; the count follows. */
const MAGIC = 0xbeefc0de;
const COUNTER = 8;

/**
 * Lock files opened to be mended, by device and inode, and never closed. LMDB
 * holds this process's place in that file with a POSIX lock, and closing any
 * handle to a file drops every such lock the process has on it: others would
 * then take this one for dead, and give away its readers and its write lock.
 * Mending is rare enough that a handle kept costs nothing.
 */
const lockFiles: Map<string, number> = ((
  globalThis as unknown as Record<symbol, Map<string, number>>
)[Symbol.for("@discontent/cms/lmdb-lock-files")] ??= new Map());

function lockFile(path: string): number {
  const opened = openSync(
    join(/*turbopackIgnore: true*/ path, "lock.mdb"),
    "r+",
  );
  const { dev, ino } = fstatSync(opened);
  const kept = lockFiles.get(`${dev}:${ino}`);
  if (kept !== undefined) return kept;
  lockFiles.set(`${dev}:${ino}`, opened);
  return opened;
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
export function snapshotId(db: Environment): number {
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
export function writeBefore(db: Environment): number {
  return db.getWriteTxnId() - 1;
}

/** The newest write in the data file itself. */
function newestWrite(db: Environment): number {
  return (db.getStats() as { lastTxnId: number }).lastTxnId;
}

/**
 * In a write transaction, before it changes anything: whether it started from
 * an older write than the newest. If so the counter is mended and the
 * transaction has to be given up, because what it sees is out of date: see
 * `forgetOldPages`.
 */
export function mendCounter(path: string, db: Environment): boolean {
  const startedFrom = writeBefore(db);
  const newest = newestWrite(db);
  if (startedFrom >= newest) return false;
  const file = lockFile(path);
  const bytes = Buffer.alloc(COUNTER + 8);
  readSync(file, bytes, 0, bytes.length, 0);
  if (bytes.readUInt32LE(0) !== MAGIC) {
    throw new Error(`Unknown kind of LMDB lock file at ${path}`);
  }
  /* Unless another process that opened it has put it right meanwhile. */
  if (Number(bytes.readBigUInt64LE(COUNTER)) < newest) {
    bytes.writeBigUInt64LE(BigInt(newest), COUNTER);
    writeSync(file, bytes, COUNTER, 8, COUNTER);
  }
  return true;
}

/**
 * After a transaction given up by `mendCounter`. LMDB remembers which pages
 * were free for the last transaction this process made, and goes by its number
 * to tell whether that still holds; the one given up had the number of the
 * write it missed. An aborted transaction makes LMDB forget them. A precaution:
 * no damage was seen without it, but its source doesn't rule it out.
 */
export function forgetOldPages(path: string, db: Environment): void {
  db.transactionSync(() => {
    mendCounter(path, db);
    return ABORT;
  });
}

/** Right after opening: put back what the opening itself may have undone. */
export function mendAfterOpening(path: string, db: Environment): void {
  /* In this order a write landing between the two only looks like trouble. */
  if (snapshotId(db) >= newestWrite(db)) return;
  forgetOldPages(path, db);
  /* The snapshot just looked at is the old one, and is kept for this turn. */
  db.resetReadTxn();
}
