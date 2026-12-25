/**
 * "Ready by" for one recipe: every step on real days, counted back from when
 * it should be done, overnight waits included.
 *
 * It is the dinner clock's layout (`dinnerClock.ts`) for one dish, with one
 * difference: a plan leaves what is done before the day to Make ahead, and a
 * recipe on its own has nowhere else to say it, so here nothing is left off.
 *
 * What it never does:
 *
 * - **Shorten a wait.** Too little time moves the ready time, never a step.
 * - **Lengthen one by its own idea.** A start in the middle of the night can
 *   be moved by a longer wait only as far as the step itself allows it: its
 *   range's high end, "or overnight", "at least", or how long it keeps
 *   (`otherWaits`). It is an offer, and off until it is taken.
 *
 * Pure, and safe in the browser: no clock is read; `now` is passed in. The
 * steps are read on the server (`readyByRead.ts`).
 */
import {
  cookPicks,
  hasChoices,
  pathKey,
  type Choices,
  type Picks,
} from "./alternatives";
import {
  MINUTE,
  clockBlocks,
  layOut,
  lateness,
  ovenDials,
  ovenStretches,
  stepKey,
  type ClockBlock,
  type ClockDish,
  type Lateness,
  type OvenDial,
  type PlacedStep,
} from "./dinnerClock";
import type { ClockPart, ClockStep } from "./dinnerSteps";
import { parseDayKey } from "./holidays";
import type { PrepStep } from "./prepSteps";

/** A recipe as "Ready by" takes it, on one path through its alternatives. */
export interface ReadyRecipe {
  steps: ClockStep[];
  preheats?: true;
  /** Some steps give no time, and nor does the recipe. */
  noTimes?: true;
  /** The oven's time is for one batch. */
  perBatch?: true;
  /** Minutes: the recipe's own total, where its steps add up to far less. */
  says?: number;
  /** Steps whose long wait is in the fridge. */
  cold?: number[];
  /** What may be frozen: to move to the fridge before the first step. */
  thaw?: PrepStep[];
  /** Where a thaw's days come from. */
  usda?: { name: string; href: string };
  /** Waits it mentions that aren't in the list, in its own words. */
  also?: Array<{ text: string; step?: number }>;
}

/** By path (`readyPath`): one entry, `""`, without alternatives. */
export type ReadyRecipes = Record<string, ReadyRecipe>;

export const readyPath = (choices: Choices, picks?: Picks): string =>
  hasChoices(choices) ? pathKey(choices, cookPicks(choices, picks)) : "";

const DISH = "recipe";
/** A step's key in what is kept, by its number on the page. */
export const readyKey = (step: number) => stepKey(DISH, step);

const HOUR = 60;
const DAY = 24 * HOUR;
/** What "overnight" is taken to mean: never less than the first. */
const OVERNIGHT = { from: 8 * HOUR, to: 12 * HOUR } as const;

/**
 * How else a wait may be done, in minutes, by the step's own words: from the
 * first number to the second, longer than `min` each. "1 hour, or overnight"
 * is one or the other, so four hours is neither; "at least 4 hours" is
 * anything from four. "At least" with no upper end is only as good as
 * overnight, and only for what keeps in the cold, dries or soaks: a dough
 * left out or meat in a marinade can go too long.
 */
export function otherWaits(
  prep: PrepStep,
  min: number,
): Array<{ from: number; to: number }> {
  if (prep.kind === "thaw" || prep.kind === "ahead") return [];
  const open =
    prep.atLeast &&
    !prep.meat &&
    (prep.kind === "chill" ||
      prep.kind === "freeze" ||
      prep.kind === "set" ||
      prep.kind === "soak");
  const upTo = Math.max(
    prep.max ?? 0,
    open ? OVERNIGHT.to : 0,
    (prep.keeps ?? 0) * DAY,
  );
  return [
    { from: min, to: upTo },
    ...(prep.overnight ? [OVERNIGHT] : []),
  ].filter(({ from, to }) => to > Math.max(from, min));
}

/** Minutes added to a wait, by `step/part`. */
export type Longer = Readonly<Record<string, number>>;
const partKey = (step: number, part: number) => `${step}/${part}`;
export const addedTo = (longer: Longer, step: number, part: number) =>
  longer[partKey(step, part)] ?? 0;

/**
 * The dish the layout takes: its long waits as plain ones, so that none is
 * left for the day before, and "overnight" said as "about".
 */
function dishOf({ steps, preheats }: ReadyRecipe, longer: Longer): ClockDish {
  return {
    key: DISH,
    name: "",
    ...(preheats ? { preheats } : {}),
    steps: steps.map((step) => ({
      ...step,
      parts: step.parts.map(({ prep, ...part }, index): ClockPart => {
        const more = addedTo(longer, step.step, index);
        return {
          ...part,
          ...(more ? { min: part.min + more, about: true as const } : {}),
          ...(prep && (prep.min === undefined || prep.kind === "ahead")
            ? { about: true as const }
            : {}),
        };
      }),
    })),
  };
}

// --- the night --------------------------------------------------------------------

/** Nobody plans to be up from 11 PM to 6 AM. */
const NIGHT_FROM = 23;
const NIGHT_TO = 6;
/** Ready at 2 AM is a late evening; ready at 4 is an early morning. */
const STAYS_UP_TO = 3;

function atNight(ms: number): boolean {
  const hour = new Date(ms).getHours();
  return hour >= NIGHT_FROM || hour < NIGHT_TO;
}

/**
 * When a step first needs somebody at night, or nothing: its start, its work,
 * and taking food off the heat. A wait on its own needs nobody.
 */
function upAt({ step, start, end, parts }: PlacedStep): number | undefined {
  const spans: Array<[number, number]> = [
    [start, start + (step.guess?.before ?? 0) * MINUTE],
    ...parts.flatMap(({ part, start: from, end: to }): [number, number][] =>
      part.kind === "hands"
        ? [[from, to]]
        : part.kind === "wait"
          ? [[from, from]]
          : [
              [from, from],
              [to, to],
            ],
    ),
    [end - (step.guess?.after ?? 0) * MINUTE, end],
  ];
  if (!step.guess?.after) spans.pop();
  for (const [from, to] of spans) {
    if (atNight(from)) return from;
    /* Work that ends as the clock strikes is over. */
    if (to > from && atNight(to - 1)) return to - 1;
  }
  return undefined;
}

/**
 * From when being up is no news: a ready time late in the evening or past
 * midnight says the cook is staying up for it.
 */
function awakeFrom(ready: number): number {
  const date = new Date(ready);
  const hour = date.getHours();
  if (hour >= STAYS_UP_TO && hour < NIGHT_FROM) return ready;
  const evening = hour < STAYS_UP_TO ? -1 : 0;
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate() + evening,
    NIGHT_FROM,
  ).getTime();
}

interface Night {
  /** The first time somebody has to be up, and for which step. */
  at: number;
  step: number;
}

function nights(placed: readonly PlacedStep[], ready: number): Night[] {
  const awake = awakeFrom(ready);
  return placed.flatMap((one) => {
    const at = upAt(one);
    return at === undefined || at >= awake ? [] : [{ at, step: one.step.step }];
  });
}

const HALF_HOUR = 30;

/** What may be added to a wait, least first: a day more at most. */
function added(prep: PrepStep, min: number): number[] {
  const out = new Set<number>();
  for (const { from, to } of otherWaits(prep, min)) {
    for (let all = Math.max(from, min); all <= to; all += HALF_HOUR) {
      if (all > min && all - min <= DAY) out.add(all - min);
    }
  }
  return [...out].sort((a, b) => a - b);
}

/** As late as its first step may be and still be started. */
const GRACE = 3 * MINUTE;

/**
 * The waits to lengthen for the fewest steps at night, by as little as does
 * it, starting no sooner than now. None when no longer wait helps.
 */
export function longerWaits(
  recipe: ReadyRecipe,
  ready: number,
  now: number,
  started: Readonly<Record<string, number>> = {},
): Longer {
  const place = (longer: Longer) =>
    layOut([dishOf(recipe, longer)], ready, started);
  let best: Longer = {};
  let fewest = nights(place(best), ready).length;
  const open = new Map(
    recipe.steps.flatMap((step) =>
      started[readyKey(step.step)] !== undefined
        ? []
        : step.parts.flatMap(({ prep, min }, index): [string, number[]][] => {
            const more = prep ? added(prep, min) : [];
            return more.length > 0 ? [[partKey(step.step, index), more]] : [];
          }),
    ),
  );
  while (fewest > 0 && open.size > 0) {
    let found: { key: string; more: number; count: number } | undefined;
    for (const [key, each] of open) {
      for (const more of each) {
        const placed = place({ ...best, [key]: more });
        if (placed[0].start < now - GRACE) break;
        const count = nights(placed, ready).length;
        if (
          count < (found?.count ?? fewest) ||
          (found && count === found.count && more < found.more)
        ) {
          found = { key, more, count };
        }
      }
    }
    if (!found) break;
    best = { ...best, [found.key]: found.more };
    fewest = found.count;
    open.delete(found.key);
  }
  return best;
}

/** The next half hour it can be ready at with nobody up at night. */
function laterReady(
  recipe: ReadyRecipe,
  ready: number,
  now: number,
  started: Readonly<Record<string, number>>,
): number | undefined {
  const step = HALF_HOUR * MINUTE;
  const first = Math.floor(ready / step) * step;
  const dish = dishOf(recipe, {});
  for (let tries = 1; tries <= 48; tries++) {
    const at = first + tries * step;
    if (atNight(at)) continue;
    const placed = layOut([dish], at, started);
    if (placed.length === 0) return undefined;
    if (placed[0].start >= now - GRACE && nights(placed, at).length === 0) {
      return at;
    }
  }
  return undefined;
}

// --- the whole of it ----------------------------------------------------------------

/** What is kept for a recipe (`state/kinds.ts`). */
export interface ReadyPlan {
  /** When it should be ready (ms). */
  ready: number;
  /** The longer wait was taken. */
  longer?: true;
  /** By `readyKey`: when a step was started, and when it was due (ms). */
  started?: Record<string, { at: number; due: number }>;
}

export interface ReadyList {
  /** The steps not started yet, earliest first. */
  placed: PlacedStep[];
  dials: OvenDial[];
  started: Record<string, number>;
  /** How far behind the ready time is, every wait kept whole. */
  late: Lateness;
  /** Somebody has to be up at night, as the list stands. */
  night?: Night;
  /** What is lengthened in the list now. */
  longer: Longer;
  /** The longer wait on offer, and what it comes to. */
  offer?: { longer: Longer; start: number; night?: Night };
  /** A later ready time with nobody up at night, when no wait does that. */
  later?: number;
}

export function readyList(
  recipe: ReadyRecipe,
  plan: ReadyPlan,
  now: number,
): ReadyList {
  const { ready } = plan;
  const started = Object.fromEntries(
    Object.entries(plan.started ?? {}).map(([key, { at }]) => [key, at]),
  );
  const plain = dishOf(recipe, {});
  const late = lateness([plain], ready, now, started);
  const could = longerWaits(recipe, ready, now, started);
  const longer = plan.longer ? could : {};
  const dish = dishOf(recipe, longer);
  const placed = layOut([dish], ready, started);
  const [night] = nights(placed, ready);
  const list: ReadyList = {
    placed,
    dials: ovenDials(ovenStretches(placed, [dish], started)).filter(
      ({ key }) => started[key] === undefined,
    ),
    started,
    late,
    longer,
    ...(night ? { night } : {}),
  };
  if (!night || late.minutes > 0) return list;
  if (!plan.longer && Object.keys(could).length > 0) {
    const other = layOut([dishOf(recipe, could)], ready, started);
    const [left] = nights(other, ready);
    list.offer = {
      longer: could,
      start: other[0].start,
      ...(left ? { night: left } : {}),
    };
    if (!left) return list;
  }
  const later = laterReady(recipe, ready, now, started);
  if (later !== undefined) list.later = later;
  return list;
}

/**
 * The list's lines. Work by hand that follows on is one line to start, as in
 * the dinner clock; a wait or a bake always has a line, and a time, of its
 * own.
 */
export function readyBlocks(placed: readonly PlacedStep[]): ClockBlock[] {
  return clockBlocks(placed).flatMap((block) => {
    const last = block.steps.at(-1)!;
    if (
      block.steps.length === 1 ||
      last.parts.every(({ part }) => part.kind === "hands")
    ) {
      return [block];
    }
    const steps = block.steps.slice(0, -1);
    return [
      { ...block, steps, end: steps.at(-1)!.end },
      {
        key: last.key,
        dish: last.dish,
        steps: [last],
        start: last.start,
        end: last.end,
        about: last.about,
      },
    ];
  });
}

// --- the time picked ----------------------------------------------------------------

/** `minutes` past midnight on `day` (`YYYY-MM-DD`), on the reader's clock. */
export function onDay(day: string, minutes: number): number {
  const { year, month, day: date } = parseDayKey(day);
  return new Date(year, month - 1, date, 0, minutes).getTime();
}

/** The next time the clock says `minutes` past midnight. */
export function nextAt(minutes: number, now: number): number {
  const today = new Date(now);
  const at = (ahead: number) =>
    new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate() + ahead,
      0,
      minutes,
    ).getTime();
  return at(0) > now ? at(0) : at(1);
}
