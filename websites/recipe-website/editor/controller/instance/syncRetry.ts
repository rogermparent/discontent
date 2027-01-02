/**
 * Asking again after a sync that did not get there, until one does.
 *
 * Before this, a sync that could not reach the other editor was not tried
 * again: a change saved while the link was down waited for the next save, or
 * for an editor to restart. Waking from sleep is neither.
 *
 * Both sides keep one of these: the workstation one for each mirror, a mirror
 * one for its workstation. After an attempt the caller says how it ended:
 *
 * - `arrived()`: both sides hold the same commits. Nothing more to ask.
 * - `again()`: it may work by itself next time (out of reach, busy, a commit
 *   landed in between). Asked again after `SYNC_RETRY_DELAYS_MS[n]`, then
 *   every quarter of an hour for as long as it takes. There is no last try:
 *   the change that waits has no one else to send it.
 * - `slowly()`: a person has to do something, and may do it in a way that
 *   moves no HEAD (throwing away a stray file). Asked every quarter of an hour.
 * - `never()`: asking again cannot help. That is a conflict: a person settles
 *   it, which makes a commit, and a commit asks.
 *
 * `woke()` starts the waits from the shortest again. A timer made before a
 * sleep does not count the time asleep, and a network just back often needs a
 * few seconds more.
 */
import { outsideQueue } from "../jobs/queue";

export const SYNC_RETRY_DELAYS_MS: readonly number[] = [
  15_000,
  30_000,
  60_000,
  2 * 60_000,
  5 * 60_000,
  10 * 60_000,
  15 * 60_000,
];

/** The waits, or a test server's own shorter ones. */
export function syncRetryDelays(
  env: NodeJS.ProcessEnv = process.env,
): readonly number[] {
  const own = env.TEST_MODE ? env.RECIPE_TEST_SYNC_RETRY_MS : undefined;
  const delays = (own ?? "").split(",").filter(Boolean).map(Number);
  return delays.length > 0 && delays.every((ms) => ms > 0)
    ? delays
    : SYNC_RETRY_DELAYS_MS;
}

export interface SyncRetry {
  arrived(): void;
  again(): void;
  slowly(): void;
  never(): void;
  woke(): void;
  dispose(): void;
  /** When it asks next (epoch ms), while it is waiting to. */
  readonly nextAt: number | undefined;
}

export function createSyncRetry(
  ask: () => void,
  delaysMs: readonly number[] = syncRetryDelays(),
): SyncRetry {
  let tries = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let nextAt: number | undefined;
  let disposed = false;

  function stop(): void {
    if (timer) clearTimeout(timer);
    timer = undefined;
    nextAt = undefined;
  }

  function wait(ms: number): void {
    stop();
    if (disposed) return;
    nextAt = Date.now() + ms;
    /*
     * Scheduled from inside the sync's job, in the repository's line: the
     * timer starts outside it, so the next sync waits in line like any other.
     */
    timer = outsideQueue(() =>
      setTimeout(() => {
        stop();
        ask();
      }, ms),
    );
    (timer as { unref?: () => void }).unref?.();
  }

  return {
    arrived() {
      tries = 0;
      stop();
    },
    again() {
      wait(delaysMs[Math.min(tries, delaysMs.length - 1)]);
      tries += 1;
    },
    slowly() {
      wait(delaysMs[delaysMs.length - 1]);
    },
    never() {
      tries = 0;
      stop();
    },
    woke() {
      tries = 0;
    },
    dispose() {
      disposed = true;
      stop();
    },
    get nextAt() {
      return nextAt;
    },
  };
}

/* --- waking up ------------------------------------------------------------ */

export const WAKE_CHECK_MS = 15_000;
/** Longer than a rebuild holds a small computer's only thread. */
export const WAKE_GAP_MS = 60_000;

/**
 * Call `onWake` when this process finds it has not run for a while: the
 * computer slept, or the whole process was held. Told by the clock on the
 * wall, which goes on meanwhile, so it needs nothing from the system. A clock
 * put forward looks the same and costs one sync that finds nothing to do.
 */
export function watchForWake(
  onWake: (asleepMs: number) => void,
  {
    checkMs = WAKE_CHECK_MS,
    gapMs = WAKE_GAP_MS,
  }: { checkMs?: number; gapMs?: number } = {},
): () => void {
  let last = Date.now();
  const timer = setInterval(() => {
    const now = Date.now();
    const missed = now - last - checkMs;
    last = now;
    if (missed >= gapMs) onWake(missed);
  }, checkMs);
  timer.unref?.();
  return () => clearInterval(timer);
}

/** The wake watch's times, or a test server's own shorter ones. */
export function wakeTimes(env: NodeJS.ProcessEnv = process.env): {
  checkMs?: number;
  gapMs?: number;
} {
  const own = env.TEST_MODE ? Number(env.RECIPE_TEST_WAKE_MS) : 0;
  return own > 0 ? { checkMs: own, gapMs: own * 4 } : {};
}
