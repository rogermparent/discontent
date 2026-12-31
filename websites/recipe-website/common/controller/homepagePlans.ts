import {
  COMING_UP_WINDOW_DAYS,
  addDays,
  daysBetween,
  dayKey,
  nextOccurrence,
  parseDayKey,
  type CalendarDay,
} from "../util/holidays";

/**
 * The plans on the homepage (66a, Roger 2026-12-18): "For each holiday,
 * show all plans tagged with that holiday made in the latest year (e.g. all
 * 2026 Christmas tagged or all 2025 if no Christmas tag in 2026) and plans
 * that have an explicit date show up in order along with holiday groups".
 * 67a (Roger's a09): a holiday's plans by usefulness instead — this
 * occurrence's year first, a later year's marked, then the past
 * (`holidayPlanYears`).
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
 * How long before a holiday a plan made for it may be dated and still be
 * that occurrence's (67a): the homepage's window, in which the holiday shows.
 */
export const PLAN_LEAD_DAYS = COMING_UP_WINDOW_DAYS;

/**
 * How long after a holiday a plan saved for it — what was cooked, or a
 * New Year's Eve plan saved in the evening west of UTC — is still that
 * occurrence's (67a review).
 */
export const PLAN_AFTER_DAYS = 14;

/**
 * The year of the occurrence a plan serves (67a, the New Year edge), read
 * from its `date`'s day in UTC (Da5):
 *
 * - **just after** a holiday — on its day or up to `PLAN_AFTER_DAYS`
 *   later — that occurrence's year: a Christmas plan saved on 2 January
 *   2026 is Christmas 2025's, and a New Year's Eve plan saved at 8 pm in
 *   New York on 31 December 2026 (1 January in UTC) is 2026's;
 * - else **in the run-up** to an occurrence at most `PLAN_LEAD_DAYS`
 *   ahead, that occurrence's year: a New Year's plan saved on 20 December
 *   2026 is New Year's 2027's;
 * - else the day's own year.
 *
 * Clock-free: a property of the plan and its holiday's rule.
 */
export function planOccurrenceYear(date: number, rule: string): number {
  const day = parseDayKey(planDay(date));
  const back = nextOccurrence(rule, addDays(day, -PLAN_AFTER_DAYS));
  if (back && daysBetween(back, day) >= 0) return back.year;
  const next = nextOccurrence(rule, day);
  return next && daysBetween(day, next) <= PLAN_LEAD_DAYS
    ? next.year
    : day.year;
}

const newestFirst = <T extends { date: number; slug: string }>(a: T, b: T) =>
  b.date - a.date || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0);

/**
 * The newest plan of each occurrence year (`planOccurrenceYear`), newest
 * year first: the plans that may lead a holiday's list on some day, so the
 * server reads their lines (the pictures) without knowing the reader's day.
 * With `fromYear` (67a review: reads stay bounded as years pile up), only
 * the highest year and those at `fromYear` or later.
 */
export function yearLeads<T extends { date: number; slug: string }>(
  rows: readonly T[],
  rule: string,
  fromYear?: number,
): T[] {
  const lead = new Map<number, T>();
  for (const row of [...rows].sort(newestFirst)) {
    const year = planOccurrenceYear(row.date, rule);
    if (!lead.has(year)) lead.set(year, row);
  }
  return [...lead.entries()]
    .sort(([a], [b]) => b - a)
    .filter(
      ([year], index) =>
        index === 0 || fromYear === undefined || year >= fromYear,
    )
    .map(([, row]) => row);
}

/**
 * Which of a holiday's plans may lead Next up on `today` or a day after it
 * (the static export is read for a while after its build): any for the next
 * occurrence's year or a later one, and, when there is none for that year,
 * the latest earlier year's. The server draws the larger pictures for these
 * plans' recipes alone; which one leads is the browser's call.
 */
export function mayLead<T extends { date: number; slug: string }>(
  rows: readonly T[],
  rule: string,
  today: CalendarDay,
): Set<string> {
  const year = nextOccurrence(rule, today)?.year ?? today.year;
  const yearOf = rows.map((row) => planOccurrenceYear(row.date, rule));
  const from = yearOf.includes(year)
    ? year
    : Math.max(...yearOf.filter((y) => y < year), -Infinity);
  return new Set(
    rows.filter((_, index) => yearOf[index] >= from).map((row) => row.slug),
  );
}

/**
 * A holiday's plans on the reader's day (67a, Roger's a09: "show this year
 * top priority, future indicated next to catch possible mistakes, then
 * past"), by the occurrence year each serves (`planOccurrenceYear`):
 *
 * - `year`: the year of the holiday's next occurrence on `today` (the
 *   browser's day) — 2027 for New Year's on 18 December 2026;
 * - `current`: that year's plans;
 * - `later`: plans of a later year, to be marked (a mistyped year);
 * - `past` / `pastYear`: the latest earlier year's plans only.
 *
 * Each list is newest first, except that `first` (the dated plans filed
 * under the holiday, soonest first) lead the list they fall in.
 */
export function holidayPlanYears<T extends { date: number; slug: string }>(
  rows: readonly T[],
  rule: string,
  today: CalendarDay,
  first: readonly string[] = [],
): {
  year: number;
  current: T[];
  later: T[];
  past: T[];
  pastYear?: number;
} {
  const year = nextOccurrence(rule, today)?.year ?? today.year;
  const rank = (row: T) => {
    const at = first.indexOf(row.slug);
    return at < 0 ? first.length : at;
  };
  const sorted = [...rows].sort(
    (a, b) => rank(a) - rank(b) || newestFirst(a, b),
  );
  const yearOf = new Map(
    sorted.map((row) => [row.slug, planOccurrenceYear(row.date, rule)]),
  );
  const earlier = sorted
    .map((row) => yearOf.get(row.slug)!)
    .filter((y) => y < year);
  const pastYear = earlier.length > 0 ? Math.max(...earlier) : undefined;
  return {
    year,
    current: sorted.filter((row) => yearOf.get(row.slug) === year),
    later: sorted.filter((row) => yearOf.get(row.slug)! > year),
    past: sorted.filter((row) => yearOf.get(row.slug) === pastYear),
    ...(pastYear !== undefined ? { pastYear } : {}),
  };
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
