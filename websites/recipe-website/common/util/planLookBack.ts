/**
 * "How did it go?" (72b): a finished plan looked back on, dish by dish, and
 * the next plan started from the answers. Types, words and the working out;
 * the answers themselves are the cook's own, read and written by the editor's
 * `controller/curation/lookBack.ts`, and the static export never sees them.
 *
 * Pure, and safe in the browser: no clock is read, "today" is passed in.
 */
import Fraction from "fraction.js";
import {
  PLAN_AFTER_DAYS,
  explicitShape,
  planDay,
  planOccurrenceYear,
} from "../controller/homepagePlans";
import type { GroupItem } from "../controller/types";
import {
  addDays,
  dayKey,
  daysBetween,
  nextOccurrence,
  parseDayKey,
} from "./holidays";
import { rowDays, type PlanWhen } from "./planCalendar";
import {
  hasPlanDays,
  isLeftoverRow,
  withoutDanglingFrom,
} from "./planDayItems";
import { readLabel, tickKeys } from "./planPage";
import { parseScale } from "./scale";

/** Make it again as it was, make it differently, or leave it off. */
export type LookBackAnswer = "again" | "change" | "skip";
/** How much to make next time: there was too much, or too little. */
export type LookBackAmount = "less" | "more";

export const LOOK_BACK_ANSWERS = ["again", "change", "skip"] as const;
export const LOOK_BACK_AMOUNTS = ["less", "more"] as const;

/** One dish's answer, as it is kept. */
export interface LookBackDish {
  /** The plan's row (`tickKeys`). */
  row: string;
  recipe: string;
  answer: LookBackAnswer;
  /** With "change" only. */
  amount?: LookBackAmount;
}

/** One plan looked back on. */
export interface PlanLookBack {
  /** The plan's slug. */
  plan: string;
  /** The day it was answered, `YYYY-MM-DD`. */
  at: string;
  dishes: LookBackDish[];
}

/** One dish's answer as the form holds it: the note goes to the Made it log. */
export interface DishAnswer {
  answer?: LookBackAnswer;
  amount?: LookBackAmount;
  note?: string;
}

/** One dish's answer as it is sent: `was` is what the form was opened on, so
 * a save changes only what was changed on it. */
export interface SentAnswer extends DishAnswer {
  row: string;
  was?: DishAnswer;
}

/** How long after a plan is over its page asks by itself. */
export const LOOK_BACK_DAYS = 30;
/** And the homepage, for a holiday's plan. */
export const LOOK_BACK_HOME_DAYS = 14;

const FACTORS: Record<LookBackAmount, Fraction> = {
  less: new Fraction(1, 2),
  more: new Fraction(3, 2),
};

function shift(key: string, days: number): string {
  return dayKey(addDays(parseDayKey(key), days));
}

/**
 * The last day a plan is eaten, `YYYY-MM-DD`: what its rows' days say
 * (`rowDays`), `undefined` where they don't. A holiday that was already weeks
 * past when the plan was made is not the one it is for.
 */
export function planLastDay(
  when: PlanWhen,
  items: readonly GroupItem[],
): string | undefined {
  const last = rowDays(when, items)
    .filter((day) => day !== undefined)
    .sort()
    .at(-1);
  return last && last >= shift(planDay(when.date), -PLAN_AFTER_DAYS)
    ? last
    : undefined;
}

/** The day a plan was over: its own last day, else the last day a dish was
 * ticked off it. */
export function planOverDay(
  when: PlanWhen,
  items: readonly GroupItem[],
  lastTick?: string,
): string | undefined {
  return planLastDay(when, items) ?? lastTick;
}

/** Whether to ask on `today`: from the day after, for `days`. */
export function asksHowItWent(
  over: string | undefined,
  today: string,
  days: number = LOOK_BACK_DAYS,
): boolean {
  return over !== undefined && today > over && today <= shift(over, days);
}

/**
 * The look back on a plan, if it has one. A plan moved to another year keeps
 * its slug, so answers given before its `lastDay` are not about it. That is
 * `planLastDay`'s, never the day of a tick: a plan with no date can have a
 * dish ticked after the others were answered.
 */
export function lookBackOf(
  lookBacks: readonly PlanLookBack[],
  plan: { slug: string; formerSlugs?: readonly string[] },
  lastDay: string | undefined,
): PlanLookBack | undefined {
  const names = [plan.slug, ...(plan.formerSlugs ?? [])];
  return lookBacks
    .filter(
      ({ plan: name, at }) =>
        names.includes(name) && (lastDay === undefined || at >= lastDay),
    )
    .sort((a, b) => (a.at < b.at ? 1 : -1))[0];
}

/** The rows that can be asked about: a recipe that was cooked for the plan. */
export function lookBackRows(
  items: readonly GroupItem[],
): Array<{ row: string; recipe: string; index: number }> {
  const keys = tickKeys(items);
  return items.flatMap((item, index) =>
    item.recipe && !isLeftoverRow(item, items)
      ? [{ row: keys[index], recipe: item.recipe, index }]
      : [],
  );
}

/** The scale next time: half of a dish there was too much of, or half again. */
export function nextScale(
  scale: string | undefined,
  amount: LookBackAmount,
): string | undefined {
  const next = (parseScale(scale) ?? new Fraction(1)).mul(FACTORS[amount]);
  return next.equals(1) ? undefined : next.toFraction(true);
}

/** Each row's answer. One about another recipe is not the row's. */
function answersByIndex(
  items: readonly GroupItem[],
  lookBack: PlanLookBack | undefined,
): Map<number, LookBackDish> {
  const answers = new Map(lookBack?.dishes.map((dish) => [dish.row, dish]));
  const found = new Map<number, LookBackDish>();
  for (const { row, recipe, index } of lookBackRows(items)) {
    const dish = answers.get(row);
    if (dish?.recipe === recipe) found.set(index, dish);
  }
  return found;
}

/**
 * The next plan's rows: this one's in their order, without the dishes skipped
 * (and the leftovers of them), at the amounts asked for.
 */
export function nextPlanItems(
  items: readonly GroupItem[],
  lookBack?: PlanLookBack,
): GroupItem[] {
  const answers = answersByIndex(items, lookBack);
  const gone = new Set<number>();
  for (const [index, { answer }] of answers) {
    if (answer !== "skip") continue;
    gone.add(index);
    const { cook, recipe } = items[index];
    if (cook === undefined) continue;
    items.forEach((item, at) => {
      if (item.from === cook && item.recipe === recipe) gone.add(at);
    });
  }
  return withoutDanglingFrom(
    items.flatMap((item, index) => {
      if (gone.has(index)) return [];
      const amount = answers.get(index)?.amount;
      if (!amount) return [item];
      const { scale, ...rest } = item;
      const next = nextScale(scale, amount);
      return [(next ? { ...rest, scale: next } : rest) as GroupItem];
    }),
  );
}

/** Changes named in the line; the rest are counted. */
const LINE_CHANGES = 3;

/**
 * "5 dishes, half the Mashed Potatoes, no Green Bean Casserole": what the next
 * plan starts with. `names`: each recipe's name by slug.
 */
export function nextPlanLine(
  items: readonly GroupItem[],
  lookBack: PlanLookBack | undefined,
  names: Readonly<Record<string, string>>,
): string {
  const next = nextPlanItems(items, lookBack);
  const count = next.filter((item) => !isLeftoverRow(item, next)).length;
  const nameOf = (slug: string) => names[slug] ?? slug;
  const answers = [...answersByIndex(items, lookBack).values()];
  const changes = [
    ...answers.flatMap(({ recipe, amount }) =>
      amount === "less"
        ? [`half the ${nameOf(recipe)}`]
        : amount === "more"
          ? [`more ${nameOf(recipe)}`]
          : [],
    ),
    ...answers.flatMap(({ recipe, answer }) =>
      answer === "skip" ? [`no ${nameOf(recipe)}`] : [],
    ),
  ];
  const more = changes.length - LINE_CHANGES;
  return [
    `${count} ${count === 1 ? "dish" : "dishes"}`,
    ...changes.slice(0, LINE_CHANGES),
    ...(more > 0
      ? [`and ${more} more ${more === 1 ? "change" : "changes"}`]
      : []),
  ].join(", ");
}

const YEAR = /\b(?:19|20)\d{2}\b/;

/**
 * The next plan's name: "Christmas 2026" → "Christmas 2027", "Christmas" →
 * "Christmas 2027". A second one in the same year is said to be.
 */
export function nextPlanName(name: string, year: number): string {
  const said = YEAR.exec(name)?.[0];
  if (!said) return `${name} ${year}`;
  return said === String(year)
    ? `${name} again`
    : name.replace(YEAR, String(year));
}

/**
 * The year the next plan for this one's holiday is for: the coming one, and
 * never the year this plan was for (a cookie day two weeks before Christmas).
 */
export function nextHolidayYear(
  { date, rule }: PlanWhen,
  today: string,
): number | undefined {
  if (!rule) return undefined;
  const coming = nextOccurrence(rule, parseDayKey(today));
  return coming && Math.max(coming.year, planOccurrenceYear(date, rule) + 1);
}

/** The holiday's day in `year`, `YYYY-MM-DD`. */
export function holidayDayIn(
  rule: string | undefined,
  year: number,
): string | undefined {
  const day = rule && nextOccurrence(rule, { year, month: 1, day: 1 });
  return day ? dayKey(day) : undefined;
}

/** "Sun-dried" is no Sunday. */
const HYPHENED = /^\s*[a-z]+[-‐-—][a-z]/i;
const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

/** A weekday as it was written, `by` days on: "Tues" → "Wed". */
function laterWeekday(written: string, by: number): string {
  const at = WEEKDAYS.findIndex(
    (day) =>
      day.slice(0, 3).toLowerCase() === written.slice(0, 3).toLowerCase(),
  );
  if (at < 0) return written;
  const day = WEEKDAYS[(((at + by) % 7) + 7) % 7];
  const word = written.length === WEEKDAYS[at].length ? day : day.slice(0, 3);
  if (written === written.toLowerCase()) return word.toLowerCase();
  return written === written.toUpperCase() ? word.toUpperCase() : word;
}

/** A row's weekday words, `by` days on: "Thu · dinner" → "Fri · dinner",
 * "Mon 14 · lunch" → "Tue 15 · lunch", and the planner's "Leftovers from
 * Sun". `day`: the day it was eaten, where the plan says. */
function rowMoved(item: GroupItem, day: string | undefined, by: number) {
  let { label, note } = item;
  if (label && readLabel(label).day && !HYPHENED.test(label)) {
    label = label.replace(/[a-z]+/i, (written) => laterWeekday(written, by));
    const date = day && Number(day.slice(8));
    label = label.replace(
      /^(\s*[a-z]+\.?\s+)(\d{1,2})\b/i,
      (all, word: string, n: string) =>
        date === Number(n) ? `${word}${Number(shift(day!, by).slice(8))}` : all,
    );
  }
  note = note?.replace(
    /^(Leftovers from )([A-Z][a-z]{2})$/,
    (_, lead: string, written: string) => `${lead}${laterWeekday(written, by)}`,
  );
  return {
    ...item,
    ...(label === undefined ? {} : { label }),
    ...(note === undefined ? {} : { note }),
  };
}

/**
 * A holiday's plan moved to `year`: it starts as many days from the holiday as
 * it did, so a plan from the 23rd still has its Christmas dinner on the 25th,
 * and its rows' weekdays are the new year's. One dated nowhere near the
 * holiday, or not at all, starts on the day itself (a week by day labels, so
 * that the week ends with it). `undefined` with no holiday to move to.
 */
export function planInYear(
  when: PlanWhen,
  items: readonly GroupItem[],
  year: number,
): { date: number; items: GroupItem[] } | undefined {
  const { date, rule } = when;
  const to = holidayDayIn(rule, year);
  const held = rule && holidayDayIn(rule, planOccurrenceYear(date, rule));
  if (!to || !held) return undefined;
  const apart = (day: string) =>
    daysBetween(parseDayKey(held), parseDayKey(day));
  const dated = hasPlanDays(items) || explicitShape(date);
  let from = dated ? planDay(date) : held;
  const first = items
    .map(({ label }) => readLabel(label ?? "").day)
    .find(Boolean);
  if (!dated && first) {
    while (!weekdayOf(from).startsWith(first)) from = shift(from, -1);
  }
  const days = rowDays({ date: Date.parse(from) }, items);
  const last =
    days
      .filter((day) => day !== undefined)
      .sort()
      .at(-1) ?? from;
  const near =
    apart(last) >= -PLAN_AFTER_DAYS && apart(from) <= PLAN_AFTER_DAYS;
  const start = shift(to, near ? apart(from) : 0);
  const by = daysBetween(parseDayKey(from), parseDayKey(start));
  return {
    date: Date.parse(start),
    items: items.map((item, index) => rowMoved(item, days[index], by)),
  };
}

function weekdayOf(day: string): string {
  return WEEKDAYS[new Date(day).getUTCDay()];
}

/** `/group/new` filled in from a plan, for a year. */
export function nextPlanHref(slug: string, year: number): string {
  return `/group/new?${new URLSearchParams({ from: slug, year: String(year) })}`;
}

/** A plan's page with the questions open. */
export function lookBackHref(slug: string): string {
  return `/group/${slug}?look-back=1`;
}
