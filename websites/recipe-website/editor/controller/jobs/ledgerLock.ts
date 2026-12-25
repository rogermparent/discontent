/**
 * A lock for the small ledgers kept beside the jobs (the Claude spend, the
 * curator's track record): held across processes while one is read, changed
 * and written, since the editor, the CLI and the MCP server share the
 * directory.
 */
import { mkdir } from "node:fs/promises";
import path from "node:path";
import {
  acquireLock,
  processIdentity,
  releaseLock,
  type LockRecord,
} from "@discontent/cms/git/fileLock";
import { ulid } from "@discontent/cms/util/ulid";

const LOCK_ID = "ledgerId";
/** A write takes milliseconds; this is a crashed holder's. */
const LOCK_STALE_MS = 30_000;

export async function withLedgerLock<T>(
  dir: string,
  { file, op, waitMs }: { file: string; op: string; waitMs: number },
  fn: () => Promise<T>,
): Promise<T> {
  await mkdir(dir, { recursive: true });
  const at = path.join(dir, file);
  const id = ulid();
  const record: LockRecord & Record<string, unknown> = {
    ...processIdentity(),
    [LOCK_ID]: id,
    op,
  };
  await acquireLock(at, record, {
    idKey: LOCK_ID,
    deadline: Date.now() + waitMs,
    staleMs: LOCK_STALE_MS,
  });
  try {
    return await fn();
  } finally {
    await releaseLock(at, LOCK_ID, id).catch(() => undefined);
  }
}
