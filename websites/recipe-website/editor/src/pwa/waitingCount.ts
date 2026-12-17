"use client";

import { useSyncExternalStore } from "react";

/**
 * 65h: how many held changes wait on the person, in the browser — the
 * installed app's icon badge (the Badging API) and the homepage's "Waiting
 * on you (3)" read it. One count per tab, from `GET /api/agent/waiting/count`
 * (cheap: it never builds `/curator`'s list), or from `/curator`'s own read
 * of that list when it has one (`publishWaitingCount`).
 */

/** The count's endpoint (read scope). */
export const WAITING_COUNT_URL = "/api/agent/waiting/count";

/** The badge asks again this often while the app is in view, no more. */
export const BADGE_POLL_MS = 5 * 60_000;

/** A focus or a show within this long of the last read reads nothing. */
export const BADGE_REFRESH_GAP_MS = 30_000;

/** Sent on `window` when a curator decision was made (`postReview`). */
export const CURATOR_DECIDED_EVENT = "curator-decided";

let count: number | undefined;
let readAt = 0;
let inflight: Promise<number | undefined> | null = null;
const listeners = new Set<() => void>();

function notify() {
  for (const listener of listeners) listener();
}

type BadgingNavigator = Navigator & {
  setAppBadge?: (contents?: number) => Promise<void>;
  clearAppBadge?: () => Promise<void>;
};

/** Whether this browser has the Badging API (an installed app, mostly). */
export function badgeSupported(): boolean {
  return (
    typeof navigator !== "undefined" &&
    typeof (navigator as BadgingNavigator).setAppBadge === "function"
  );
}

/** The icon badge set to `n`, cleared at 0; nothing without the API. */
export function applyBadge(n: number): void {
  if (!badgeSupported()) return;
  const nav = navigator as BadgingNavigator;
  const done =
    n > 0
      ? nav.setAppBadge!(n)
      : nav.clearAppBadge
        ? nav.clearAppBadge()
        : nav.setAppBadge!(0);
  /* Refused (not installed, a permission): the badge is a nicety. */
  void done.catch(() => {});
}

/** A count read elsewhere (the waiting list), or `undefined` signed out. */
export function publishWaitingCount(next: number | undefined): void {
  count = next;
  readAt = Date.now();
  applyBadge(next ?? 0);
  notify();
}

/**
 * Read the count again, unless it was read within `BADGE_REFRESH_GAP_MS`
 * (`force` reads anyway); one read at a time. A guest's 401 clears the
 * badge; a failed read leaves the last count as it was.
 */
export function refreshWaitingCount({
  force = false,
}: { force?: boolean } = {}): Promise<number | undefined> {
  if (inflight) return inflight;
  if (
    !force &&
    count !== undefined &&
    Date.now() - readAt < BADGE_REFRESH_GAP_MS
  ) {
    return Promise.resolve(count);
  }
  inflight = fetch(WAITING_COUNT_URL, { cache: "no-store" })
    .then(async (response) => {
      if (response.status === 401 || response.status === 403) {
        publishWaitingCount(undefined);
        return undefined;
      }
      if (!response.ok) return count;
      const body = (await response.json().catch(() => undefined)) as
        { pending?: unknown } | undefined;
      if (typeof body?.pending !== "number") return count;
      publishWaitingCount(body.pending);
      return body.pending;
    })
    .catch(() => count)
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

/** Tell this tab's badge a decision was made (it reads the count again). */
export function curatorDecided(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(CURATOR_DECIDED_EVENT));
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The count as this tab last read it, or `undefined` before the first. */
export function useWaitingCount(): number | undefined {
  return useSyncExternalStore(
    subscribe,
    () => count,
    () => undefined,
  );
}
