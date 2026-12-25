import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import {
  acquireLock,
  processIdentity,
  releaseLock,
  startLockHeartbeat,
  type LockRecord,
} from "../git/fileLock";
import { ulid } from "../util/ulid";

const queues = new Map<string, Promise<unknown>>();

/** One holder at a time, in this process and any other on this machine. */
export function withIndexLock<T>(
  path: string,
  fn: () => Promise<T>,
  { timeoutMs = 60_000, staleMs = 60_000 } = {},
): Promise<T> {
  const run = async () => {
    await mkdir(dirname(path), { recursive: true });
    const id = ulid();
    await acquireLock(path, { id, ...processIdentity() } as LockRecord, {
      idKey: "id",
      deadline: Date.now() + timeoutMs,
      staleMs,
    });
    const stop = startLockHeartbeat(path, "id", id, 10_000);
    try {
      return await fn();
    } finally {
      stop();
      await releaseLock(path, "id", id);
    }
  };
  const turn = (queues.get(path) ?? Promise.resolve()).then(run, run);
  queues.set(
    path,
    turn.catch(() => undefined),
  );
  return turn;
}
