"use client";

import {
  timerKey,
  type HeardTimer,
} from "recipe-website-common/util/kitchenTimers";

/*
 * The page's side of a timer's notification on this device: closing one the
 * page now rings (or was stopped on it), and what was answered on one while
 * the page was closed or asleep. `public/sw-push.js` is the other side: it
 * writes `HEARD_CACHE` and tells the open windows ("timer-heard").
 */

/** Kept apart from the worker's own caches: ids and times, one per timer. */
const HEARD_CACHE = "timer-heard-v1";

/** A timer's notification tag: `controller/push/timers.ts`'s `timerMessage`. */
export function timerTag(page: string, timer: string): string {
  return `timer:${page.split(/[?#]/)[0]}:${timer}`;
}

/** What the worker says, or kept, of an answered timer; undefined if not one. */
export function heardTimer(value: unknown): HeardTimer | undefined {
  const heard = value as
    | {
        timer?: unknown;
        url?: unknown;
        run?: unknown;
        was?: unknown;
        gone?: unknown;
        next?: unknown;
      }
    | undefined;
  if (
    typeof heard?.timer !== "string" ||
    typeof heard.url !== "string" ||
    typeof heard.run !== "string"
  ) {
    return undefined;
  }
  return {
    id: timerKey(heard.url.split(/[?#]/)[0], heard.timer),
    run: heard.run,
    ...(Array.isArray(heard.was)
      ? { was: heard.was.filter((run) => typeof run === "string") }
      : {}),
    gone: heard.gone === true,
    /* A run is when it ends (`timerRun`). */
    ...(typeof heard.next === "string" && /^\d{1,16}$/.test(heard.next)
      ? { next: heard.next }
      : {}),
  };
}

/** Every timer answered on its notification that is still kept. */
export async function readHeardTimers(): Promise<HeardTimer[]> {
  try {
    if (typeof caches === "undefined" || !(await caches.has(HEARD_CACHE))) {
      return [];
    }
    const cache = await caches.open(HEARD_CACHE);
    const kept = await Promise.all(
      (await cache.keys()).map(async (key) =>
        heardTimer(await (await cache.match(key))?.json()),
      ),
    );
    return kept.filter((heard) => heard !== undefined);
  } catch {
    return [];
  }
}

/**
 * Close this device's timer notifications `which` picks, by tag; `counting`
 * is the note of one that hasn't rung yet.
 */
export async function closeTimerNotifications(
  which: (tag: string, counting: boolean) => boolean,
): Promise<void> {
  try {
    const registration = await navigator.serviceWorker?.getRegistration("/");
    for (const shown of (await registration?.getNotifications()) ?? []) {
      if (!shown.tag.startsWith("timer:")) continue;
      const data = shown.data as { counting?: unknown } | null;
      if (which(shown.tag, data?.counting === true)) shown.close();
    }
  } catch {
    /* No worker, or none to close. */
  }
}
