/**
 * Which import and curator alerts have been seen, on any device, so the
 * others close theirs. A browser lets no push close a notification without
 * showing one, so a device hears of it with its next alert
 * (`PushMessage.seen`) or when the app is opened on it
 * (`src/pwa/seenAlerts.ts`), never at once.
 *
 * Seen is `{tag, at}`: every alert of that tag sent at `at` or before, by this
 * editor's clock, which also stamped the alert. The curator's one tag comes
 * round again, so a later count is not one already seen; with nothing left
 * waiting, wherever that was dealt with, every count so far is.
 *
 * Kept in `<settings>/push/seen.json`: tags and times, nothing of what they
 * said.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { curatorWaitingCount } from "../agent/waitingCount";
import { pushDirectory, withPushLock, writePrivateJson } from "./store";

export interface SeenAlert {
  tag: string;
  at: number;
}

export const CURATOR_TAG = "curator-waiting";
/** A push has room for about 4 KB: the newest this many are kept and sent. */
export const SEEN_MAX = 20;
const TAG = /^(?:curator-waiting|import:[\w-]{1,64})$/;

/** The alerts in a request or on disk that are well formed, `SEEN_MAX` at most. */
export function parseSeen(value: unknown): SeenAlert[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(
      (one): one is SeenAlert =>
        !!one &&
        typeof one.tag === "string" &&
        TAG.test(one.tag) &&
        Number.isFinite(one.at),
    )
    .slice(0, SEEN_MAX)
    .map(({ tag, at }) => ({ tag, at }));
}

function seenFile(): string {
  return path.join(pushDirectory(), "seen.json");
}

async function readSeen(): Promise<SeenAlert[]> {
  try {
    const text = await readFile(/*turbopackIgnore: true*/ seenFile(), "utf8");
    return parseSeen((JSON.parse(text) as { seen?: unknown }).seen);
  } catch {
    return [];
  }
}

/** Keep that these were seen: one time for each tag, its latest. */
export async function markSeen(
  alerts: readonly SeenAlert[],
  now: number = Date.now(),
): Promise<void> {
  if (alerts.length === 0) return;
  await withPushLock(pushDirectory(), "seen", async () => {
    const latest = new Map<string, number>();
    for (const { tag, at } of [...(await readSeen()), ...alerts]) {
      latest.set(tag, Math.max(latest.get(tag) ?? 0, Math.min(at, now)));
    }
    const seen = [...latest]
      .map(([tag, at]) => ({ tag, at }))
      .sort((a, b) => b.at - a.at)
      .slice(0, SEEN_MAX);
    await writePrivateJson(seenFile(), { v: 1, seen });
  });
}

/** What every device may close. `dir`: the jobs directory. */
export async function seenAlerts(
  dir?: string,
  now: number = Date.now(),
): Promise<SeenAlert[]> {
  const seen = await readSeen();
  const waiting = await curatorWaitingCount(dir ? { dir } : {}).catch(
    () => undefined,
  );
  return waiting?.pending === 0
    ? [
        { tag: CURATOR_TAG, at: now },
        ...seen.filter(({ tag }) => tag !== CURATOR_TAG),
      ]
    : seen;
}
