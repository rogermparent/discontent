/**
 * "Made it" (71f): one cooking of a recipe, as the editor's cooked log keeps
 * it. Types and words only — the log itself is read and written by the
 * editor's `controller/curation/cooked.ts`, and the static export never sees
 * it.
 */

import type { KeptChange } from "./awayChanges";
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
  /** The cook's photo of it (72c): a file's name under `cooked/photos/`. */
  photo?: string;
  /**
   * The day the note was put into the recipe, or said to be: it is no longer
   * for next time. Changing the note takes it off.
   */
  applied?: string;
  /** How long it took, start to finish, as the cook said. */
  minutes?: number;
}

/** A photo's name: a lowercase ULID, so a new photo is a new address. */
export const COOKED_PHOTO = /^[0-9a-hjkmnp-tv-z]{26}\.webp$/;

/** Where the signed-in editor serves a photo, whole or as its small square. */
export function cookedPhotoHref(photo: string, small = false): string {
  return `/made/photo/${photo}${small ? "?small=1" : ""}`;
}

/** The longest note kept. */
export const COOKED_NOTE_MAX = 1000;

/** The longest time kept: two days. */
export const COOKED_MINUTES_MAX = 2 * 24 * 60;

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

/** The Made it log once what waits on a device is made, newest first. */
export function withCookedChanges(
  log: readonly CookedEntry[],
  waiting: readonly Pick<KeptChange, "id" | "change">[],
): CookedEntry[] {
  const now = new Map(log.map((entry) => [entry.id, entry]));
  for (const { id, change } of waiting) {
    if (change.kind === "made") {
      const { recipe, name, date, note, minutes } = change;
      now.set(id, {
        id,
        recipe,
        name,
        date,
        ...(note ? { note } : {}),
        ...(minutes ? { minutes } : {}),
      });
    } else if (change.kind === "diary") {
      const current = now.get(change.entry);
      if (!current) continue;
      if (change.remove) {
        now.delete(change.entry);
        continue;
      }
      const { note: _note, minutes: took, ...rest } = current;
      void _note;
      const minutes = change.minutes === undefined ? took : change.minutes;
      now.set(change.entry, {
        ...rest,
        date: change.date,
        ...(change.note ? { note: change.note } : {}),
        ...(minutes ? { minutes } : {}),
      });
    }
  }
  return [...now.values()].sort(newestCookedFirst);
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

/** Times back that count: how long a dish takes changes with the cook. */
const LATEST_TIMES = 5;

/**
 * How long a dish takes this cook: the middle of the last five times it was
 * kept. Undefined when it never was.
 */
export function cookedMinutes(
  entries: readonly CookedEntry[],
): { minutes: number; times: number } | undefined {
  const latest = entries
    .flatMap(({ minutes }) => minutes ?? [])
    .slice(0, LATEST_TIMES)
    .sort((a, b) => a - b);
  if (latest.length === 0) return undefined;
  const half = latest.length >> 1;
  const middle =
    latest.length % 2 === 1
      ? latest[half]
      : Math.round((latest[half - 1] + latest[half]) / 10) * 5;
  return { minutes: middle, times: latest.length };
}

/** The newest entry with a note, newest first: applied, it asks no more. */
export function newestNoted<T extends Pick<CookedEntry, "note">>(
  entries: readonly T[],
): (T & { note: string }) | undefined {
  return entries.find((entry): entry is T & { note: string } =>
    Boolean(entry.note),
  );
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
  /* The newest note is the one that counts, in the recipe by now or not. */
  const noted = new Set<string>();
  for (const { recipe, date, note: said, applied } of log) {
    if (!wanted.has(recipe)) continue;
    const note = said && !applied && !noted.has(recipe) ? said : undefined;
    if (said) noted.add(recipe);
    const before = found[recipe];
    if (!before)
      found[recipe] = { last: date, times: 1, ...(note ? { note } : {}) };
    else {
      before.times += 1;
      if (note) before.note = note;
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

/** One cooking in the diary: how many times the dish had been made by then. */
export interface DiaryEntry extends CookedEntry {
  times: number;
}

/** A month of the diary, `YYYY-MM`, and how much was cooked in it. */
export interface DiaryMonth {
  month: string;
  count: number;
}

/**
 * The kitchen diary (72c): the whole log, newest first, cut into months. The
 * month asked for, else the newest with something in it.
 */
export function kitchenDiary(
  log: readonly CookedEntry[],
  asked?: string,
): { months: DiaryMonth[]; month?: string; entries: DiaryEntry[] } {
  const counts = new Map<string, number>();
  const made = new Map<string, number>();
  const all: DiaryEntry[] = [];
  for (const entry of [...log].reverse()) {
    const times = (made.get(entry.recipe) ?? 0) + 1;
    made.set(entry.recipe, times);
    all.push({ ...entry, times });
  }
  all.reverse();
  for (const { date } of all) {
    const month = date.slice(0, 7);
    counts.set(month, (counts.get(month) ?? 0) + 1);
  }
  const months = [...counts].map(([month, count]) => ({ month, count }));
  const month = months.some((each) => each.month === asked)
    ? asked
    : months[0]?.month;
  return {
    months,
    ...(month ? { month } : {}),
    entries: all.filter(({ date }) => date.slice(0, 7) === month),
  };
}

/** "December", or "December 2025" outside `year`. */
export function diaryMonthText(month: string, year?: string): string {
  return new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "long",
    ...(month.slice(0, 4) === year ? {} : { year: "numeric" }),
  });
}

/** "Fri, Dec 25" — the diary's days, under their month. */
export function diaryDayText(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

/** "first time", "made 3 times". */
export function diaryTimesText(times: number): string {
  return times === 1 ? "first time" : `made ${times} times`;
}
