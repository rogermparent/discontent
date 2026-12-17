/**
 * 65h: how many held changes wait on the person — the installed app's
 * icon badge and the homepage's "Waiting on you (3)" — without building
 * `/curator`'s "Waiting on you" list (65e's `curatorWaiting`), which reads
 * every conversation's whole review, your recipes beside the picks, and
 * each run's outcome.
 *
 * The same count as the list's `pending`, from what is cheap to read:
 * one `listJobs`, each recent conversation's held calls from the summary
 * the runs list already keeps per transcript size (`conversationHeld`), and
 * each run's review file, kept until its size or change time moves. A
 * conversation's rows are counted as the list makes them
 * (`pendingRows`): a call with no decision is waiting, a replace's "Save as
 * a new plan" is one row with its Replace (56c), and a plan planned again
 * shows its newer version alone while that one waits (58e2).
 *
 * A read only; nothing here is fetched or written.
 */
import { stat } from "node:fs/promises";
import { jobsDirectory } from "../jobs/location";
import { listJobs, reviewPath, type JobMeta } from "../jobs/store";
import {
  conversationHeads,
  conversationHeld,
  type HeldSummary,
} from "./curator";
import type { HeldReviewFile } from "./held";
import { readReviewFile } from "./reviewStore";
import { WAITING_RUNS_MAX } from "./waiting";

export interface CuratorWaitingCount {
  /** Held changes waiting, as `/api/agent/waiting` lists them (`pending`). */
  pending: number;
  /** Conversations holding at least one of them. */
  runs: number;
}

/** A run's review file as last read, and the stamp it was read at. */
interface CachedFile {
  stamp: string;
  file: HeldReviewFile;
}

interface CountCacheGlobal {
  __discontentWaitingCountFiles?: Map<string, CachedFile>;
}

/** At most this many review files are kept (a long-lived editor's store). */
const FILE_CACHE_MAX = 500;

/** A file's size and change time, or "-" when it isn't there. */
async function fileStamp(file: string): Promise<string> {
  try {
    const info = await stat(/*turbopackIgnore: true*/ file);
    return `${info.size}:${info.mtimeMs}`;
  } catch {
    return "-";
  }
}

/** Run `job`'s review file, read again only when it moved. */
async function reviewFile(dir: string, job: string): Promise<HeldReviewFile> {
  const cache = ((
    globalThis as CountCacheGlobal
  ).__discontentWaitingCountFiles ??= new Map());
  const key = `${dir}\0${job}`;
  const stamp = await fileStamp(reviewPath(dir, job));
  const known = cache.get(key);
  if (known && known.stamp === stamp) return known.file;
  const file =
    stamp === "-"
      ? ({ v: 1, calls: {} } as HeldReviewFile)
      : await readReviewFile(dir, job);
  if (cache.size >= FILE_CACHE_MAX) cache.clear();
  cache.set(key, { stamp, file });
  return file;
}

/**
 * The rows one conversation's held calls make in the waiting list
 * (`pendingRows` in `waiting.ts`, from the summary's fields): `decided`
 * says which calls have a decision — or are expired, their run pruned.
 */
export function waitingRows(
  held: readonly HeldSummary[],
  decided: (call: HeldSummary) => boolean,
): number {
  const pending = new Map(
    held.filter((call) => !decided(call)).map((call) => [call.id, call]),
  );
  /* The newest version of each plan (the last that names it wins, as the
   * review's `supersededBy` does). */
  const newer = new Map<string, string>();
  for (const call of held) {
    if (call.supersedes) newer.set(call.supersedes, call.id);
  }
  let rows = 0;
  for (const call of pending.values()) {
    if (call.alternativeTo && pending.has(call.alternativeTo)) continue;
    const next = newer.get(call.id);
    if (next && pending.has(next)) continue;
    rows += 1;
  }
  return rows;
}

/**
 * How many held changes wait across the recent conversations
 * (`WAITING_RUNS_MAX`, the list's reach) — `curatorWaiting`'s `pending`,
 * without reading the reviews it is built from.
 */
export async function curatorWaitingCount({
  dir = jobsDirectory(),
  jobs,
}: {
  dir?: string;
  /** Every job's record, when the caller has read them already. */
  jobs?: readonly JobMeta[];
} = {}): Promise<CuratorWaitingCount> {
  const all = jobs ?? (await listJobs(dir).catch((): JobMeta[] => []));
  const known = new Set(all.map((meta) => meta.id));
  const heads = conversationHeads(all, WAITING_RUNS_MAX);
  const counts = await Promise.all(
    heads.map(async (head) => {
      const held = await conversationHeld(dir, head.id);
      if (held.length === 0) return 0;
      const files = new Map(
        await Promise.all(
          [...new Set(held.map((call) => call.job))].map(
            async (job) =>
              [
                job,
                known.has(job)
                  ? await reviewFile(dir, job)
                  : /* Pruned: its undecided calls are expired (48b). */
                    undefined,
              ] as const,
          ),
        ),
      );
      return waitingRows(held, (call) => {
        const file = files.get(call.job);
        return !file || !!file.calls[call.id];
      });
    }),
  );
  return {
    pending: counts.reduce((sum, count) => sum + count, 0),
    runs: counts.filter((count) => count > 0).length,
  };
}
