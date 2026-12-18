import {
  COMING_UP_WINDOW_DAYS,
  addDays,
  daysBetween,
  dayKey,
  parseDayKey,
  type CalendarDay,
} from "../util/holidays";

/**
 * The plans on the homepage (66a, Roger 2026-12-18): "For each holiday,
 * show all plans tagged with that holiday made in the latest year (e.g. all
 * 2026 Christmas tagged or all 2025 if no Christmas tag in 2026) and plans
 * that have an explicit date show up in order along with holiday groups".
 *
 * Pure and dependency-light: the server picks each holiday's plans and the
 * dated candidates, the browser (`homepageDay`) places them on its own day.
 *
 * **A plan's year and day are its group's `date`** — the one date a group
 * carries (the form's "Date (UTC)", the curator's plan day; a group written
 * without one gets the moment it was made), read in UTC as the plan page's
 * `planStart` reads it.
 */

/** Standalone dated plans the page shows at most (66a, Da2). */
export const PLAN_LIMIT = 4;
/**
 * How far back a plan's start may be and still run into today: a whole-day
 * plan's `day` is at most 31 (58e1), so one that began longer ago is over.
 */
export const PLAN_LOOKBACK_DAYS = 31;

/** A plan's year: its `date`'s, in UTC. */
export function planYear(date: number): number {
  return new Date(Number.isFinite(date) ? date : 0).getUTCFullYear();
}

/** A plan's day, `YYYY-MM-DD`: its `date`'s, in UTC (`planStart`). */
export function planDay(date: number): string {
  return new Date(Number.isFinite(date) ? date : 0).toISOString().slice(0, 10);
}

/**
 * A holiday's plans (Roger's rule): those of the latest year any of them is
 * in, newest first. `year` is that year; none when `rows` is empty.
 */
export function latestYearPlans<T extends { date: number; slug: string }>(
  rows: readonly T[],
): { year?: number; plans: T[] } {
  if (rows.length === 0) return { plans: [] };
  const year = Math.max(...rows.map((row) => planYear(row.date)));
  const plans = rows
    .filter((row) => planYear(row.date) === year)
    .sort(
      (a, b) =>
        b.date - a.date || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0),
    );
  return { year, plans };
}

/**
 * The days a plan covers: its date, through its last `day` row's date when
 * it is a whole-day plan (58e1: `day` is 1-based from the group's date).
 */
export function planSpan(
  date: number,
  items: ReadonlyArray<{ day?: number }>,
): { start: string; end: string } {
  const start = planDay(date);
  const last = Math.max(
    1,
    ...items.flatMap((item) =>
      typeof item.day === "number" && Number.isFinite(item.day)
        ? [Math.min(Math.floor(item.day), PLAN_LOOKBACK_DAYS)]
        : [],
    ),
  );
  return { start, end: dayKey(addDays(parseDayKey(start), last - 1)) };
}

/**
 * A day's start in UTC (66a review): the shape of the curator's
 * `YYYY-MM-DD` and a whole-day plan's day one. Read on the server, with no
 * clock; what it means today is the browser's call (`datedEntry`).
 */
export function explicitShape(date: number): boolean {
  return Number.isFinite(date) && date % 86_400_000 === 0;
}

/** How many dated candidates the server reads at most (66a, Da2). */
export const DATED_CANDIDATES = 48;

/**
 * The plans the page may place by date (66a review): the `limit`
 * latest-dated meal plans, of any shape, returned oldest first. `rows` is
 * the group index, newest date first, read past its head page. Which are
 * dated entries is the browser's call, at render time (`datedEntry`): no
 * server clock decides, so the static export and a frozen test clock
 * read alike.
 */
export function datedCandidates<
  T extends { slug: string; date: number; kind?: string },
>(rows: Iterable<T>, limit: number = DATED_CANDIDATES): T[] {
  const kept: T[] = [];
  for (const row of rows) {
    if (row.kind !== "meal-plan") continue;
    kept.push(row);
    if (kept.length >= limit) break;
  }
  return kept.sort(
    (a, b) =>
      a.date - b.date || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0),
  );
}

/**
 * A dated plan as the day reads it: its span, and the holidays it is filed
 * under (each a dated holiday whose subtree carries the plan).
 */
export interface DayPlan {
  slug: string;
  /** The group's `date`, ms. */
  date: number;
  /** `explicitShape(date)`: a day's start in UTC. */
  shape?: boolean;
  /** It has whole-day rows (`day`, 58e1). */
  wholeDay?: boolean;
  /** `YYYY-MM-DD`. */
  start: string;
  /** `YYYY-MM-DD`, the start's or later. */
  end: string;
  holidays: string[];
}

/**
 * Whether a plan is a dated entry at render time (66a review): its date is
 * after `now` — a hand-set date ahead (an undated save's date is its save
 * moment, past by the time any page renders) — or it has the day shape or
 * whole days and its last day (`end`) is not over on `today`. Without
 * `now` (the server's first render) only the second test applies.
 */
export function datedEntry(
  plan: Pick<DayPlan, "date" | "shape" | "wholeDay" | "end">,
  now: number | undefined,
  today: CalendarDay,
): boolean {
  if (now !== undefined && plan.date > now) return true;
  return (
    (plan.shape === true || plan.wholeDay === true) && plan.end >= dayKey(today)
  );
}

/** A dated plan on the reader's day: days to its start, and whether it is on. */
export type UpcomingPlan = DayPlan & {
  /** Days from today to the start; 0 while it runs. */
  days: number;
  /** It began before today and runs into it. */
  running: boolean;
};

/**
 * The dated plans still to come or running on `today`, soonest first: a
 * plan whose last day is past drops off, as a past holiday does, and one
 * that starts beyond the holidays' window (`COMING_UP_WINDOW_DAYS`) waits.
 */
export function upcomingPlans(
  plans: readonly DayPlan[],
  today: CalendarDay,
  windowDays: number = COMING_UP_WINDOW_DAYS,
  now?: number,
): UpcomingPlan[] {
  return plans
    .filter((plan) => datedEntry(plan, now, today))
    .flatMap((plan): UpcomingPlan[] => {
      const toStart = daysBetween(today, parseDayKey(plan.start));
      const toEnd = daysBetween(today, parseDayKey(plan.end));
      if (toEnd < 0 || toStart > windowDays) return [];
      return [{ ...plan, days: Math.max(0, toStart), running: toStart < 0 }];
    })
    .sort(
      (a, b) =>
        a.days - b.days ||
        a.start.localeCompare(b.start) ||
        a.slug.localeCompare(b.slug),
    );
}
