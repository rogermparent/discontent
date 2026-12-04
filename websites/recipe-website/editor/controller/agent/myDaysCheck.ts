/**
 * Settings › My days (58e2, D8; Roger's "flexible, real-life plans"): the
 * days a whole-day plan starts from when its ask doesn't say — the meal
 * slots (custom ones too: "pre-workout"), how many people, daily targets
 * as wishes ("about 2,000 calories a day", "at least 120 g protein", "at
 * most 2,300 mg sodium") and (59c) whether they are musts, leftovers on or
 * off, how many days a leftover keeps, a cook budget, (59c) whether a
 * whole-day plan with no calorie target assumes about 2,000 kcal a day
 * (60a: and a one-meal plan its share), and (60a) how many meals one cook
 * feeds.
 *
 * Pure (the settings form imports it): the shape, the defaults — the
 * planner's own (D8, De5, De13) — and the check a saved value passes
 * (`parseMyDays`), on the server and in the browser alike.
 */
import { fold } from "recipe-website-common/util/fold";
import { readWish, WISH_TEXT_MAX } from "./wishes";

export interface MyDays {
  /** A day's meal slots, in a day's order. */
  slots: string[];
  /** How many people a plan feeds. */
  people: number;
  /**
   * Daily targets, each a wish's words; laid on a days plan for each
   * nutrient its ask doesn't name, as wishes "from My days" (`by:
   * "settings"`) — nice to have unless `targetsMust` (59c, Dc6).
   */
  targets: string[];
  /**
   * 59c (Dc6): My days' targets are musts (a miss is a shortfall), not nice
   * to have. Off by default — but a saved My days with targets and no flag
   * (saved before 59c, when they were musts) reads as on.
   */
  targetsMust: boolean;
  /**
   * 59c (Dc3): with no calorie target from the ask, the chips or these
   * targets, a whole-day plan aims for about 2,000 kcal a day a person
   * (nice to have, a chip marked "default") — and (60a, Da1) a plan of one
   * main meal that meal's share (600–800 kcal a dinner). Off: neither.
   */
  calorieDefault: boolean;
  /** De13: a dinner covers the next day's lunch, and so on. */
  leftovers: boolean;
  /** At most this many days after its cook a leftover is eaten. */
  leftoverDays: number;
  /** At most this many cooks a week (a plan of N days: N/7 of it, up). */
  cooksPerWeek?: number;
  /**
   * 60a (Da3, Roger's c01): the most meals one lunch or dinner cook feeds,
   * 2–4 — past two only when its recipe makes that many meals' servings.
   * 3 by default (59c's cap); a My days saved before 60a reads as 3.
   */
  mealsPerCook: number;
}

export const MY_DAYS_DEFAULTS: Readonly<MyDays> = Object.freeze({
  slots: ["breakfast", "lunch", "dinner", "snack"],
  people: 1,
  targets: [],
  targetsMust: false,
  calorieDefault: true,
  leftovers: true,
  leftoverDays: 4,
  mealsPerCook: 3,
});

export const MY_DAYS_SLOTS_MAX = 6;
/** A group item's `meal` is at most 24 characters (58e1, D10). */
export const MY_DAYS_SLOT_MAX = 24;
export const MY_DAYS_PEOPLE_MAX = 12;
export const MY_DAYS_TARGETS_MAX = 8;
export const MY_DAYS_LEFTOVER_DAYS_MAX = 7;
export const MY_DAYS_COOKS_MAX = 21;
/** 60a: the choices for how many meals one cook feeds (the planner's 2–4). */
export const MY_DAYS_MEALS_PER_COOK = [2, 3, 4] as const;

export class MyDaysError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MyDaysError";
  }
}

/** A meal's own word: "Breakfasts" is "breakfast", "supper" "dinner". */
const SLOT_WORDS: Readonly<Record<string, string>> = {
  breakfasts: "breakfast",
  brunches: "brunch",
  lunches: "lunch",
  dinners: "dinner",
  supper: "dinner",
  suppers: "dinner",
  snacks: "snack",
};

/** Nutrients whose bound with no number is the label's daily value (De6). */
const DAILY_VALUED = new Set([
  "sodium",
  "fiber",
  "satFat",
  "addedSugar",
  "cholesterol",
  "protein",
  "fat",
  "carbs",
]);

/**
 * Why `text` is no daily target the planner can hold, or `undefined` when
 * it is one: a nutrient, and a bound — a number, or "low" / "high" for a
 * nutrient with a daily value ("low sodium" is at most 2,300 mg).
 */
export function targetProblem(text: string): string | undefined {
  const read = readWish(text);
  const value = read.value;
  if (read.about !== "nutrient" || !value?.nutrient) {
    return `“${text}” names no nutrient (calories, protein, sodium, fiber …).`;
  }
  if (value.op === "not" || value.op === "between") return undefined;
  if (value.amount !== undefined) return undefined;
  if (value.op === "is" || !DAILY_VALUED.has(value.nutrient)) {
    return `“${text}” says no amount: say how much (“at least 25 g fiber”).`;
  }
  return undefined;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

const whole = (
  value: unknown,
  name: string,
  min: number,
  max: number,
): number => {
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < min ||
    value > max
  ) {
    throw new MyDaysError(`${name} is a whole number from ${min} to ${max}.`);
  }
  return value;
};

/**
 * A My days value, checked (never trusted): every field optional, the
 * defaults filling what is left out. Throws `MyDaysError` naming the field
 * and why.
 */
export function parseMyDays(input: unknown): MyDays {
  if (!isObject(input)) throw new MyDaysError("My days is an object.");
  const known = new Set([
    "slots",
    "people",
    "targets",
    "targetsMust",
    "calorieDefault",
    "leftovers",
    "leftoverDays",
    "cooksPerWeek",
    "mealsPerCook",
  ]);
  for (const key of Object.keys(input)) {
    if (!known.has(key)) throw new MyDaysError(`Unknown setting “${key}”.`);
  }
  let slots = [...MY_DAYS_DEFAULTS.slots];
  if (input.slots !== undefined) {
    if (!Array.isArray(input.slots)) {
      throw new MyDaysError("Meals is a list of meal names.");
    }
    const seen = new Set<string>();
    slots = [];
    for (const raw of input.slots) {
      if (typeof raw !== "string") {
        throw new MyDaysError("Each meal is a name.");
      }
      const name = fold(raw).replace(/\s+/g, " ").trim();
      if (!name) continue;
      if (name.length > MY_DAYS_SLOT_MAX) {
        throw new MyDaysError(
          `“${raw.trim()}” is over ${MY_DAYS_SLOT_MAX} characters.`,
        );
      }
      if (!/^[a-z][a-z0-9' -]*$/.test(name)) {
        throw new MyDaysError(
          `“${raw.trim()}”: a meal's name is letters, digits, spaces, ' and -.`,
        );
      }
      const slot = SLOT_WORDS[name] ?? name;
      if (seen.has(slot)) continue;
      seen.add(slot);
      slots.push(slot);
    }
    if (slots.length === 0) throw new MyDaysError("Name at least one meal.");
    if (slots.length > MY_DAYS_SLOTS_MAX) {
      throw new MyDaysError(`At most ${MY_DAYS_SLOTS_MAX} meals a day.`);
    }
  }
  const people =
    input.people === undefined
      ? MY_DAYS_DEFAULTS.people
      : whole(input.people, "People", 1, MY_DAYS_PEOPLE_MAX);
  let targets: string[] = [];
  if (input.targets !== undefined) {
    if (!Array.isArray(input.targets)) {
      throw new MyDaysError("Daily targets is a list of wishes.");
    }
    const seen = new Set<string>();
    for (const raw of input.targets) {
      if (typeof raw !== "string") {
        throw new MyDaysError("Each daily target is words.");
      }
      if (/[\u0000-\u001f\u007f]/.test(raw)) {
        throw new MyDaysError("A daily target has a control character.");
      }
      const text = raw.replace(/\s+/g, " ").trim();
      if (!text) continue;
      if (text.length > WISH_TEXT_MAX) {
        throw new MyDaysError(
          `“${text.slice(0, 30)}…” is over ${WISH_TEXT_MAX} characters.`,
        );
      }
      const problem = targetProblem(text);
      if (problem) throw new MyDaysError(problem);
      const key = fold(text);
      if (seen.has(key)) continue;
      seen.add(key);
      targets.push(text);
    }
    if (targets.length > MY_DAYS_TARGETS_MAX) {
      throw new MyDaysError(
        `At most ${MY_DAYS_TARGETS_MAX} daily targets (a plan takes 12 wishes in all).`,
      );
    }
  } else targets = [...MY_DAYS_DEFAULTS.targets];
  const onOff = (value: unknown, name: string, fallback: boolean): boolean => {
    if (value === undefined) return fallback;
    if (typeof value !== "boolean") {
      throw new MyDaysError(`${name} is on or off (true or false).`);
    }
    return value;
  };
  /* 59c review 8: My days saved before 59c held its targets as musts and
   * has no flag — read as must, as it was; the flag is off (nice to have)
   * only for targets saved with it. */
  const targetsMust = onOff(
    input.targetsMust,
    "Targets as musts",
    input.targetsMust === undefined && targets.length > 0
      ? true
      : MY_DAYS_DEFAULTS.targetsMust,
  );
  const calorieDefault = onOff(
    input.calorieDefault,
    "About 2,000 kcal by default",
    MY_DAYS_DEFAULTS.calorieDefault,
  );
  if (input.leftovers !== undefined && typeof input.leftovers !== "boolean") {
    throw new MyDaysError("Leftovers is on or off (true or false).");
  }
  const leftovers =
    input.leftovers === undefined
      ? MY_DAYS_DEFAULTS.leftovers
      : (input.leftovers as boolean);
  const leftoverDays =
    input.leftoverDays === undefined
      ? MY_DAYS_DEFAULTS.leftoverDays
      : whole(
          input.leftoverDays,
          "Leftovers keep for",
          1,
          MY_DAYS_LEFTOVER_DAYS_MAX,
        );
  const cooksPerWeek =
    input.cooksPerWeek === undefined || input.cooksPerWeek === null
      ? undefined
      : whole(input.cooksPerWeek, "Cooks a week", 1, MY_DAYS_COOKS_MAX);
  /* 60a: a My days saved before 60a has none — the planner's own 3. */
  const mealsPerCook =
    input.mealsPerCook === undefined
      ? MY_DAYS_DEFAULTS.mealsPerCook
      : whole(
          input.mealsPerCook,
          "Meals one cook feeds",
          MY_DAYS_MEALS_PER_COOK[0],
          MY_DAYS_MEALS_PER_COOK[MY_DAYS_MEALS_PER_COOK.length - 1],
        );
  return {
    slots,
    people,
    targets,
    targetsMust,
    calorieDefault,
    leftovers,
    leftoverDays,
    ...(cooksPerWeek !== undefined ? { cooksPerWeek } : {}),
    mealsPerCook,
  };
}

/** A plan of `days` days' share of a weekly cook budget, rounded up. */
export function cookBudgetFor(
  myDays: Pick<MyDays, "cooksPerWeek">,
  days: number,
): number | undefined {
  return myDays.cooksPerWeek === undefined
    ? undefined
    : Math.max(1, Math.ceil((myDays.cooksPerWeek * days) / 7));
}

/** Whether `value` is the defaults (nothing of yours). */
export function isDefaultMyDays(value: MyDays): boolean {
  return (
    JSON.stringify(value) ===
    JSON.stringify(parseMyDays({ ...MY_DAYS_DEFAULTS }))
  );
}
