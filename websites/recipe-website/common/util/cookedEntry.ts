/**
 * "Made it" (71f): one cooking of a recipe, as the editor's cooked log keeps
 * it. Types and words only — the log itself is read and written by the
 * editor's `controller/curation/cooked.ts`, and the static export never sees
 * it.
 */

import type { CookedBefore, LoggedTick } from "./planCooked";

export interface CookedEntry {
  /** The file's name: a lowercase ULID. */
  id: string;
  /** The recipe's slug; a rename rewrites it. */
  recipe: string;
  /** The recipe's name when it was cooked, for a recipe since deleted. */
  name: string;
  /** The day it was cooked, `YYYY-MM-DD`, as the cook's calendar had it. */
  date: string;
  /** What to do differently, or the same, next time. */
  note?: string;
  /**
   * The meal plan it was ticked off (72a), by slug, and that plan's row
   * (`tickKeys`). Together they are the plan's tick, on every device.
   */
  plan?: string;
  row?: string;
  /**
   * Only the tick made it: unticking takes it out again. Absent once the
   * cook logged it by hand or changed it, and then unticking keeps it.
   */
  ticked?: true;
}

/** The longest note kept. */
export const COOKED_NOTE_MAX = 1000;

/** The longest plan row key kept. */
export const COOKED_ROW_MAX = 500;

/** Whether `value` is a real calendar day, `YYYY-MM-DD`. */
export function isCookedDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const day = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(value);
}

/** Newest day first; on one day, the last one logged first. */
export function newestCookedFirst(a: CookedEntry, b: CookedEntry): number {
  if (a.date !== b.date) return a.date < b.date ? 1 : -1;
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

/** Today on this device's calendar, `YYYY-MM-DD`. */
export function localDay(now: Date = new Date()): string {
  const two = (part: number) => String(part).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

/** "Dec 12, 2026" — the same on the server and in the browser. */
export function cookedDayText(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

/** "Made once, on Dec 12, 2026" / "Made 3 times, last on Dec 12, 2026". */
export function cookedSummary(
  entries: readonly CookedEntry[],
): string | undefined {
  const [last] = entries;
  if (!last) return undefined;
  const day = cookedDayText(last.date);
  return entries.length === 1
    ? `Made once, on ${day}`
    : `Made ${entries.length} times, last on ${day}`;
}

/**
 * `cookedBefore` for `slugs`, from the whole log, newest first. A dish never
 * made has no key.
 */
export function cookedBefore(
  log: readonly CookedEntry[],
  slugs: Iterable<string>,
): Record<string, CookedBefore> {
  const wanted = new Set(slugs);
  const found: Record<string, CookedBefore> = {};
  for (const { recipe, date, note } of log) {
    if (!wanted.has(recipe)) continue;
    const before = found[recipe];
    if (!before)
      found[recipe] = { last: date, times: 1, ...(note ? { note } : {}) };
    else {
      before.times += 1;
      if (note && !before.note) before.note = note;
    }
  }
  return found;
}

/**
 * The ticks each of `plans` has in the log. `plans`: a plan's slug and the
 * slugs it was renamed from, so a renamed plan keeps its ticks.
 */
export function loggedTicks(
  log: readonly CookedEntry[],
  plans: ReadonlyArray<{ slug: string; formerSlugs?: readonly string[] }>,
): Record<string, LoggedTick[]> {
  const names = new Map(
    plans.flatMap(({ slug, formerSlugs = [] }) =>
      [...formerSlugs, slug].map((name) => [name, slug] as const),
    ),
  );
  const found: Record<string, LoggedTick[]> = {};
  for (const { recipe, plan, row } of log) {
    const slug = plan === undefined ? undefined : names.get(plan);
    if (slug === undefined || row === undefined) continue;
    (found[slug] ??= []).push({ recipe, row });
  }
  return found;
}
