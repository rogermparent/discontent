/**
 * "Eat at" said out loud: the lines of the dinner clock's list
 * (`dinnerClock.ts`) as things to be told when their time comes, and what the
 * two answers do to the rest.
 *
 * The page hands a whole meal to the editor (`dinnerMeal`), and the editor
 * lays it out again with the same rules at each answer, so a phone with the app
 * closed and the open page never disagree. The rules stay the clock's own: a
 * time is never shortened, and nothing moves unless the cook says so. "10 min
 * late" moves the meal, and with it everything not started. "Started" moves
 * nothing; when it was late enough to matter, `lateness` says so.
 *
 * Pure, and safe in the browser.
 */
import {
  MINUTE,
  clockBlocks,
  heatWords,
  lateness,
  layMeal,
  shownStart,
  splitAhead,
  type ClockDish,
  type Lateness,
  type PlacedStep,
} from "./dinnerClock";
import type { ClockPart } from "./dinnerSteps";

/** When a step was started, and when it was due (ms): `DinnerPlan.started`. */
export type StartedSteps = Record<string, { at: number; due: number }>;

/** A meal on the clock, whole: enough to lay it out with the page closed. */
export interface DinnerMeal {
  /** What its state is kept by (`dinnerPlan`). */
  about: string;
  /** The plan's page. */
  url: string;
  /** Minutes past midnight, as the plan keeps it; it moves with `eat`. */
  at: number;
  /** The moment it is eaten, by the device's clock. */
  eat: number;
  dishes: ClockDish[];
  started: StartedSteps;
}

/** One thing to say, at its time. */
export interface DinnerCall {
  /** The same line keeps its key as the meal moves. */
  key: string;
  /** The steps "Started" ticks; none for the oven's dial. */
  steps: string[];
  /** When to say it: the time the list shows. */
  at: number;
  /** The dish, or the oven. */
  what: string;
  title: string;
  /** The step's own words. */
  text?: string;
}

const startedAt = (started: StartedSteps) =>
  Object.fromEntries(Object.entries(started).map(([key, { at }]) => [key, at]));

/** A part without what only the page shows: its timer, its wait's words. */
function bare({ kind, min, max, about, heat }: ClockPart): ClockPart {
  return {
    kind,
    min,
    ...(max === undefined ? {} : { max }),
    ...(about ? { about } : {}),
    ...(heat ? { heat } : {}),
  };
}

/** The dishes as they are kept: the day's own steps, what they are timed by. */
export function mealDishes(dishes: readonly ClockDish[]): ClockDish[] {
  return dishes.map((dish) => ({
    key: dish.key,
    name: dish.name,
    ...(dish.preheats ? { preheats: true } : {}),
    ...(dish.shift ? { shift: dish.shift } : {}),
    steps: splitAhead(dish).steps.map(
      ({ step, text, guess, parts, during, until }) => ({
        step,
        text,
        parts: parts.map(bare),
        ...(guess ? { guess } : {}),
        ...(during ? { during } : {}),
        ...(until ? { until } : {}),
      }),
    ),
  }));
}

function stepWords(steps: readonly PlacedStep[]): string {
  const first = steps[0].step.step;
  const last = steps.at(-1)!.step.step;
  return first === last ? `step ${first}` : `steps ${first} to ${last}`;
}

/** Everything still to start, soonest first. */
export function dinnerCalls(
  { dishes, eat, started }: DinnerMeal,
  now: number,
): DinnerCall[] {
  const { placed, dials } = layMeal(dishes, eat, now, startedAt(started));
  return [
    ...dials.map(({ key, start, heat, dish, change }) => ({
      key: `oven ${key}`,
      steps: [],
      at: shownStart({ start, about: true }),
      what: "The oven",
      title: `${change ? "Change the oven to" : "Turn the oven on to"} ${heatWords(heat)}`,
      text: `For ${dish.name}.`,
    })),
    ...clockBlocks(placed).map((block) => {
      const { dish, steps } = block;
      const first = steps[0].step === splitAhead(dish).steps[0];
      return {
        key: block.key,
        steps: steps.map(({ key }) => key),
        at: shownStart(block),
        what: dish.name,
        title: first
          ? `Start ${dish.name} now`
          : `${dish.name}: ${stepWords(steps)} now`,
        text: steps.map(({ step }) => step.text).join(" "),
      };
    }),
  ].sort((a, b) => a.at - b.at);
}

/** Dinner `minutes` later: everything not started goes with it. */
export function moveMeal<T extends DinnerMeal>(meal: T, minutes: number): T {
  return {
    ...meal,
    at: meal.at + minutes,
    eat: meal.eat + minutes * MINUTE,
  };
}

/** What "10 min late" adds, and adds again when that has gone by too. */
export const LATE_BY = 10;

/** The meal with `call` ten minutes late, or the tens it is late already. */
export function callLate<T extends DinnerMeal>(
  meal: T,
  call: DinnerCall,
  now: number,
): T {
  const gone = Math.max(0, now - call.at) / MINUTE;
  return moveMeal(meal, (Math.floor(gone / LATE_BY) + 1) * LATE_BY);
}

/**
 * The meal with these steps started, the first of them now. Steps already
 * ticked, or no longer there, change nothing.
 */
export function stepsStarted<T extends DinnerMeal>(
  meal: T,
  keys: readonly string[],
  now: number,
): T {
  const placed = layMeal(
    meal.dishes,
    meal.eat,
    now,
    startedAt(meal.started),
  ).placed.filter(({ key }) => keys.includes(key));
  if (placed.length === 0) return meal;
  const first = Math.min(...placed.map(({ start }) => start));
  const late = now - first;
  return {
    ...meal,
    started: {
      ...meal.started,
      ...Object.fromEntries(
        placed.map(({ key, start }) => [key, { at: start + late, due: start }]),
      ),
    },
  };
}

/** The same steps, started when they were due after all. */
export function startedOnTime<T extends DinnerMeal>(
  meal: T,
  keys: readonly string[],
): T {
  const started = { ...meal.started };
  for (const key of keys) {
    const { due } = started[key] ?? {};
    if (due !== undefined) started[key] = { at: due, due };
  }
  return { ...meal, started };
}

/** How far behind the meal is, by the clock's own reckoning. */
export function mealLateness(
  { dishes, eat, started }: DinnerMeal,
  now: number,
): Lateness {
  return lateness(dishes, eat, now, startedAt(started));
}
