/**
 * A plan's make-ahead work on real days: which day to start each thaw,
 * marinade, soak and long chill (`prepSteps.ts`), counting back from the day
 * the dish is eaten.
 *
 * **The day a row is eaten** (`rowDays`) is only ever one the plan states:
 *
 * - a whole-day plan's `day`, from the group's date;
 * - else a day label ("Wed · dinner"), in the week from the plan's date;
 * - else the plan's own date, where one was set (`explicitShape`, or a date
 *   still ahead, as the homepage reads them);
 * - else the holiday it is filed under, on the occurrence it serves.
 *
 * A plan with none of these has no days, and nothing here guesses one.
 *
 * **Counting back** (`scheduleRow`): a wait of 8 hours or more, or overnight,
 * starts the day before; whole days count as days. Breakfast and lunch come
 * sooner, so shorter waits already need the day before. A chill the recipe
 * lets you start early ("up to 3 days", "or overnight") goes on the day
 * before too, since that is the easy day for it. Anything shorter belongs to
 * the day itself, and says how long. Waits run one after another, as the steps
 * are written, so a dough that chills a day and icing that sets a day start
 * two days ahead; meat is thawed before the day its marinade starts.
 *
 * Pure, and safe in the browser: no clock is read, "today" is passed in.
 */
import {
  explicitShape,
  planDay,
  planOccurrenceYear,
} from "../controller/homepagePlans";
import type { GroupItem } from "../controller/types";
import { addDays, dayKey, nextOccurrence, parseDayKey } from "./holidays";
import { hasPlanDays, isLeftoverRow } from "./planDayItems";
import { readLabel } from "./planPage";
import { formatSpan } from "./planTimes";
import type { PrepStep } from "./prepSteps";

/** What says when a plan is eaten. */
export interface PlanWhen {
  /** The group's `date`, ms. */
  date: number;
  /** The rule of the holiday it is filed under (`PlanHoliday.rule`). */
  rule?: string;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** A day `n` days after `key`, as a key. */
function shift(key: string, n: number): string {
  return dayKey(addDays(parseDayKey(key), n));
}

function weekday(key: string): string {
  return WEEKDAYS[new Date(`${key}T00:00:00Z`).getUTCDay()];
}

/**
 * The day each row is eaten, `YYYY-MM-DD`, or `undefined` where the plan
 * doesn't say (see the module note). `now` (ms) lets a date set by hand to a
 * time of day count while it is ahead; without it only a plain day does.
 */
export function rowDays(
  when: PlanWhen,
  items: readonly GroupItem[],
  now?: number,
): Array<string | undefined> {
  const start = planDay(when.date);
  if (hasPlanDays(items)) {
    return items.map((item) =>
      typeof item.day === "number" ? shift(start, item.day - 1) : undefined,
    );
  }
  const set =
    explicitShape(when.date) || (now !== undefined && when.date > now);
  const occurrence =
    !set && when.rule
      ? nextOccurrence(when.rule, {
          year: planOccurrenceYear(when.date, when.rule),
          month: 1,
          day: 1,
        })
      : undefined;
  const base = set ? start : occurrence ? dayKey(occurrence) : undefined;
  if (!base) return items.map(() => undefined);
  const labels = items.map((item) => readLabel(item.label ?? "").day);
  /* A week by labels: a row without one doesn't say its day. */
  const week = labels.some(Boolean);
  return labels.map((label) => {
    if (!week) return base;
    if (!label || !set) return undefined;
    for (let n = 0; n < 7; n++) {
      if (weekday(shift(base, n)) === label) return shift(base, n);
    }
    return undefined;
  });
}

const HOUR = 60;
const DAY = 24 * HOUR;

/**
 * The plan's first day, where it says one: a whole-day plan's own, else the
 * earliest day a row names. What `planSlots` counts from.
 */
export function planStart(
  when: PlanWhen,
  items: readonly GroupItem[],
  now?: number,
): string | undefined {
  return hasPlanDays(items)
    ? planDay(when.date)
    : rowDays(when, items, now)
        .flatMap((date) => date ?? [])
        .sort()[0];
}

/** How long a wait may be and still fit on the day, by the meal. */
function fitsTheDay(meal: string | undefined): number {
  if (/\b(?:breakfast|brunch)\b/i.test(meal ?? "")) return 2 * HOUR;
  if (/\blunch\b/i.test(meal ?? "")) return 4 * HOUR;
  return 8 * HOUR;
}

/** One step's days before the dish is needed: at the latest, and the easy one. */
export function daysBefore(
  step: PrepStep,
  meal?: string,
): { must: number; easy: number } {
  if (step.kind === "thaw") {
    const days = step.days ?? 1;
    return { must: days, easy: days };
  }
  const { min } = step;
  let must = 0;
  if (min === undefined) must = 1;
  else if (min >= DAY) must = Math.ceil(min / DAY);
  else if (min >= fitsTheDay(meal)) must = 1;
  const early = step.overnight || (step.keeps ?? 0) >= 1;
  return { must, easy: must === 0 && early ? 1 : must };
}

/** One thing to start, on its day. */
export interface PrepTask {
  /** Its tick, the same on the plan and the homepage. */
  key: string;
  /** The day to start it, `YYYY-MM-DD`. */
  start: string;
  /** The day the dish is eaten. */
  eat: string;
  recipe: { slug: string; name: string };
  step: PrepStep;
  /** It still fits on the day it is eaten. */
  easy?: true;
}

/** One recipe row's tasks, in the order they start. */
export function scheduleRow({
  eat,
  meal,
  recipe,
  prep,
}: {
  eat: string;
  meal?: string;
  recipe: { slug: string; name: string };
  prep: readonly PrepStep[];
}): PrepTask[] {
  const waits = prep.filter((step) => step.kind !== "thaw");
  const tasks: PrepTask[] = [];
  const add = (step: PrepStep, ahead: number, easy: boolean) =>
    tasks.push({
      key: `${eat}|${recipe.slug}|${step.kind}:${step.what ?? step.step ?? ""}`,
      start: shift(eat, -ahead),
      eat,
      recipe,
      step,
      ...(easy ? { easy: true as const } : {}),
    });
  let after = 0;
  /* The day the meat has to be soft by, counted back like the rest. */
  let meat = 0;
  for (const step of [...waits].reverse()) {
    const { must, easy } = daysBefore(step, meal);
    add(step, after + easy, easy > must);
    if (step.meat) meat = Math.max(meat, after + easy);
    after += must;
  }
  for (const step of prep) {
    if (step.kind === "thaw") add(step, meat + daysBefore(step).must, false);
  }
  return tasks.sort((a, b) => a.start.localeCompare(b.start));
}

/** A plan's row as the calendar reads it. */
export interface PrepRow {
  item: GroupItem;
  recipe?: { slug: string; name: string; prep?: readonly PrepStep[] };
}

/**
 * Every task of a plan, earliest first; the same recipe twice for one day is
 * said once. A leftover row was cooked already, and a sub-plan's rows are on
 * its own page.
 */
export function planPrep(
  when: PlanWhen,
  rows: readonly PrepRow[],
  now?: number,
): PrepTask[] {
  const items = rows.map(({ item }) => item);
  const days = rowDays(when, items, now);
  const tasks = new Map<string, PrepTask>();
  rows.forEach(({ item, recipe }, index) => {
    const eat = days[index];
    if (!eat || !recipe?.prep?.length || isLeftoverRow(item, items)) return;
    for (const task of scheduleRow({
      eat,
      meal: item.meal ?? item.label,
      recipe: { slug: recipe.slug, name: recipe.name },
      prep: recipe.prep,
    })) {
      if (!tasks.has(task.key)) tasks.set(task.key, task);
    }
  });
  return [...tasks.values()].sort(
    (a, b) => a.start.localeCompare(b.start) || a.eat.localeCompare(b.eat),
  );
}

/** Tasks cut into their days, in order. */
export function prepByDay(
  tasks: readonly PrepTask[],
): Array<{ day: string; tasks: PrepTask[] }> {
  const days: Array<{ day: string; tasks: PrepTask[] }> = [];
  for (const task of tasks) {
    const last = days.at(-1);
    if (last?.day === task.start) last.tasks.push(task);
    else days.push({ day: task.start, tasks: [task] });
  }
  return days;
}

// --- the words ------------------------------------------------------------------

/** "1 day", "2 days", "2–3 days" for whole days, else as `formatSpan`. */
function spanWords(min: number, max?: number): string {
  if (min >= 2 * DAY && min % DAY === 0 && (max ?? min) % DAY === 0) {
    const top = (max ?? min) / DAY;
    return max === undefined || max === min
      ? `${top} days`
      : `${min / DAY}–${top} days`;
  }
  return formatSpan({ min, max });
}

/** "at least 4 h, or overnight", "overnight", "4–24 h". */
function waitWords({ min, max, atLeast, overnight }: PrepStep): string {
  if (min === undefined) return "overnight";
  const span = `${atLeast ? "at least " : ""}${spanWords(min, max)}`;
  return overnight ? `${span}, or overnight` : span;
}

const VERBS: Record<
  Exclude<PrepStep["kind"], "thaw" | "set" | "ahead">,
  string
> = {
  marinate: "Marinate",
  soak: "Soak",
  chill: "Chill",
  rest: "Let it rest",
  freeze: "Freeze",
};

/**
 * What to do: "Chill at least 3 h (keeps 3 days)", "Marinate 4–24 h",
 * "If frozen, move the chicken thighs to the fridge". A thaw is always in the
 * fridge.
 */
export function prepWords(step: PrepStep): string {
  if (step.kind === "thaw") {
    return step.ifFrozen
      ? `If frozen, move the ${step.what} to the fridge`
      : `Move the ${step.what} from the freezer to the fridge`;
  }
  if (step.kind === "ahead") {
    const days = Math.round((step.min ?? DAY) / DAY);
    return days > 1 ? `Start it, ${days} days ahead` : "Start it, a day ahead";
  }
  if (step.kind === "set") {
    const what = step.what ?? "icing";
    return `Add the ${what}: it sets in ${waitWords(step)}`;
  }
  const keeps = step.keeps
    ? ` (keeps ${step.keeps} ${step.keeps === 1 ? "day" : "days"})`
    : "";
  return `${VERBS[step.kind]} ${waitWords(step)}${keeps}`;
}

/** Under it: where it comes from. "step 2", "about 4 days for 14 lb". */
export function prepNote(step: PrepStep): string | undefined {
  if (step.kind === "thaw") {
    const days = step.days ?? 1;
    const about = `about ${days === 1 ? "a day" : `${days} days`}`;
    const size = step.pounds ? ` for ${step.pounds} lb` : "";
    if (step.step) return `${about}${size}, step ${step.step}`;
    return `${about}${size}`;
  }
  return step.step ? `step ${step.step}` : undefined;
}

/** Does a list hold a thaw whose days are the USDA's? Then its page says so. */
export function citesUsda(tasks: readonly PrepTask[]): boolean {
  return tasks.some(({ step }) => step.usda);
}
