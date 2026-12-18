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
 * Whether a plan's date was set rather than stamped (66a, Da1). A group
 * carries one date, and one written without a date gets the moment it was
 * saved — which is no plan for that day. So a date counts as **explicit**
 * when it is ahead of `now` (a saved-now stamp never is), when it falls on
 * a day's start in UTC (the curator writes a plan's day as `YYYY-MM-DD`,
 * which is midnight UTC; a stamp lands there one millisecond in 86.4
 * million), or when the plan has whole days (`day` rows, 58e1).
 */
export function explicitDate(
  date: number,
  now: number,
  items: ReadonlyArray<{ day?: number }> = [],
): boolean {
  if (!Number.isFinite(date)) return false;
  return (
    date > now ||
    date % 86_400_000 === 0 ||
    items.some((item) => typeof item.day === "number")
  );
}

/**
 * The explicit-date test the server can make without a clock (66a review):
 * a date on a day's start in UTC — the curator's `YYYY-MM-DD`, a whole-day
 * plan's day one. Which of them are still to come is the browser's call
 * (`upcomingPlans`, on the reader's day): the server's own clock never
 * decides, so the static export and a frozen test clock read alike.
 */
export function explicitShape(date: number): boolean {
  return Number.isFinite(date) && date % 86_400_000 === 0;
}

/** How many dated candidates the server reads at most (66a, Da2). */
export const DATED_CANDIDATES = 48;

/**
 * The dated plans the page may place (66a review): every meal plan whose
 * date has the explicit shape — undated groups (a save's stamp) never take
 * a place — the `limit` latest of them, returned oldest first. `rows` is
 * the group index, newest date first, read past its head page; the
 * browser drops the ones over and keeps the soonest.
 */
export function datedCandidates<
  T extends { slug: string; date: number; kind?: string },
>(rows: Iterable<T>, limit: number = DATED_CANDIDATES): T[] {
  const kept: T[] = [];
  for (const row of rows) {
    if (row.kind !== "meal-plan" || !explicitShape(row.date)) continue;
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
  /** `YYYY-MM-DD`. */
  start: string;
  /** `YYYY-MM-DD`, the start's or later. */
  end: string;
  holidays: string[];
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
): UpcomingPlan[] {
  return plans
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
