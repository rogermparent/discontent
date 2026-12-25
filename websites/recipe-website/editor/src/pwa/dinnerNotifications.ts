"use client";

import type {
  DinnerMeal,
  StartedSteps,
} from "recipe-website-common/util/dinnerCalls";

/*
 * The page's side of "Start Rice Pilaf now" on this device: closing the ones
 * the page has dealt with, and what was answered on one while the page was
 * closed. `public/sw-push.js` is the other side: it writes `DINNER_CACHE` and
 * tells the open windows ("dinner-heard").
 */

const DINNER_CACHE = "dinner-heard-v1";
/** An answer from another day's dinner says nothing about this one. */
const HEARD_FOR_MS = 12 * 60 * 60 * 1000;

/** A meal as an answer left it: `AnsweredDinner` in `controller/push/dinners.ts`. */
export type HeardDinner = Pick<DinnerMeal, "about" | "at" | "eat" | "started">;

export function heardDinner(value: unknown): HeardDinner | undefined {
  const { about, at, eat, started } = (value ?? {}) as Record<string, unknown>;
  return typeof about === "string" &&
    typeof at === "number" &&
    typeof eat === "number" &&
    started &&
    typeof started === "object"
    ? { about, at, eat, started: started as StartedSteps }
    : undefined;
}

/** What was answered since the page last looked; each is told once. */
export async function takeHeardDinners(): Promise<HeardDinner[]> {
  try {
    if (typeof caches === "undefined" || !(await caches.has(DINNER_CACHE))) {
      return [];
    }
    const cache = await caches.open(DINNER_CACHE);
    const out: HeardDinner[] = [];
    for (const key of await cache.keys()) {
      const kept = (await (await cache.match(key))?.json()) as
        { at?: number; dinner?: unknown } | undefined;
      await cache.delete(key);
      const heard = heardDinner(kept?.dinner);
      if (heard && Date.now() - (kept?.at ?? 0) < HEARD_FOR_MS) out.push(heard);
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Close this device's notifications of a meal that no longer hold: its time
 * changed or was cleared, their steps are started, or, with the plan on the
 * screen, they only say what it shows.
 */
export async function closeDinnerNotifications(
  about: string,
  meal: DinnerMeal | undefined,
): Promise<void> {
  try {
    const registration = await navigator.serviceWorker?.getRegistration("/");
    for (const shown of (await registration?.getNotifications()) ?? []) {
      const data = shown.data as {
        quiet?: boolean;
        dinner?: { about: string; eat: number; steps: string[] };
      } | null;
      if (data?.dinner?.about !== about) continue;
      const { eat, steps } = data.dinner;
      if (
        !meal ||
        meal.eat !== eat ||
        (data.quiet
          ? document.visibilityState === "visible"
          : steps.length > 0 && steps.every((step) => meal.started[step]))
      ) {
        shown.close();
      }
    }
  } catch {
    /* No worker, or none to close. */
  }
}
