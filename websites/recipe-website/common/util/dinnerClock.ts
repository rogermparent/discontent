/**
 * "Eat at" a time: one list for every dish of a meal, with when to start each
 * step, counted back from the table.
 *
 * `layOut` is the whole of it. Each dish is a chain of steps
 * (`dinnerSteps.ts`) that ends when it is eaten, or as long before or after as
 * the cook says. Steps are placed from the last to the first, each as late as
 * it can be, with one rule across the dishes: **one cook**. Work that needs
 * hands never overlaps other work that does, so it moves earlier, while an
 * oven, a simmer or a rest runs beside anything.
 *
 * What it never does:
 *
 * - **Shorten a time.** A range counts its longer end. Too little time left,
 *   or a late start, moves the meal (`lateness`), never a step.
 * - **Say an exact time it doesn't know.** Anything timed through a step that
 *   gives no time, an "about" or a thermometer is `about`, and shown rounded
 *   down to five minutes.
 *
 * Pure, and safe in the browser: no clock is read; `now` is passed in.
 */
import { daysBefore } from "./planCalendar";
import type { ClockPart, ClockStep, OvenHeat, PartKind } from "./dinnerSteps";
import type { PrepStep } from "./prepSteps";
import { formatOven } from "./planTimes";

export const MINUTE = 60_000;
/** Turning the oven on: said as "about", since the recipes don't. */
export const PREHEAT_MINUTES = 15;
/** How early a dish may be finished to free the oven. */
export const EARLY_MOST = 60;

/** A dish of the meal, as the clock takes it. */
export interface ClockDish {
  /** The plan row's own key: ticks and offsets are kept by it. */
  key: string;
  name: string;
  steps: readonly ClockStep[];
  /** Its steps say to heat the oven, so the clock says when. */
  preheats?: boolean;
  /** Minutes after the meal starts that it is eaten; negative is before. */
  shift?: number;
  /** Make-ahead waits it could do on the day are done on the day. */
  today?: boolean;
  /** "lunch": `daysBefore` counts sooner meals sooner. */
  meal?: string;
}

/** A step the cook has started, by `stepKey`. */
export type Started = Readonly<Record<string, number>>;

export const stepKey = (dish: string, step: number) => `${dish}/${step}`;

interface Segment {
  minutes: number;
  /** It needs the cook. */
  busy: boolean;
  about: boolean;
  part?: ClockPart;
}

function segments(step: ClockStep): Segment[] {
  const loose = (minutes: number): Segment[] =>
    minutes > 0 ? [{ minutes, busy: true, about: true }] : [];
  return [
    ...loose(step.guess?.before ?? 0),
    ...step.parts.map((part) => ({
      minutes: part.max ?? part.min,
      busy: part.kind === "hands",
      about: Boolean(part.about || step.until),
      part,
    })),
    ...loose(step.guess?.after ?? 0),
  ];
}

const minutesOf = (parts: readonly Segment[]) =>
  parts.reduce((sum, { minutes }) => sum + minutes, 0);

/** How long a step takes, start to end, in minutes. */
export function stepMinutes(step: ClockStep): number {
  return minutesOf(segments(step));
}

/** What a dish has to have done before the day, and what is left for it. */
export function splitAhead(dish: ClockDish): {
  ahead: ClockStep[];
  /** The waits that put them there, the last one first needed. */
  waits: PrepStep[];
  /** They fit on the day too, if the cook would rather. */
  easy: boolean;
  steps: ClockStep[];
} {
  let last = -1;
  let easy = true;
  const waits: PrepStep[] = [];
  dish.steps.forEach((step, index) => {
    for (const { prep } of step.parts) {
      if (!prep) continue;
      const days = daysBefore(prep, dish.meal);
      if (days.must === 0 && (days.easy === 0 || dish.today)) continue;
      if (days.must > 0) easy = false;
      waits.push(prep);
      last = index;
    }
  });
  return {
    ahead: dish.steps.slice(0, last + 1),
    waits,
    easy: last >= 0 && easy,
    steps: dish.steps.slice(last + 1),
  };
}

/**
 * The day's steps still to start. Starting one says the ones before it are
 * done, ticked or not, except the step a "meanwhile" runs beside.
 */
function stepsLeft(dish: ClockDish, started: Started): ClockStep[] {
  const { steps } = splitAhead(dish);
  const has = (step: ClockStep) =>
    started[stepKey(dish.key, step.step)] !== undefined;
  const last = steps.findLastIndex(has);
  const beside = last > 0 && steps[last].during ? steps[last - 1] : undefined;
  return steps.filter(
    (step, index) => (index > last || step === beside) && !has(step),
  );
}

/** One timed stretch, on the clock. */
export interface PlacedPart {
  part: ClockPart;
  start: number;
  end: number;
}

/** One step, on the clock (ms). */
export interface PlacedStep {
  key: string;
  dish: ClockDish;
  step: ClockStep;
  start: number;
  end: number;
  /** When what follows it needs it done: the next step, or the meal. */
  due: number;
  /** Not to the minute: say "about". */
  about: boolean;
  parts: PlacedPart[];
}

interface Place {
  start: number;
  end: number;
  moved: boolean;
}

/** The latest place for `parts` that ends by `due` and leaves the cook free. */
function placeBy(
  parts: readonly Segment[],
  due: number,
  busy: readonly Place[],
  latest = Infinity,
): Place {
  const length = minutesOf(parts) * MINUTE;
  let start = Math.min(due - length, latest);
  let moved = false;
  for (;;) {
    let at = start;
    let clash: number | undefined;
    for (const { minutes, busy: hands } of parts) {
      const end = at + minutes * MINUTE;
      if (hands) {
        const over = busy.find((one) => at < one.end && end > one.start);
        /* Its end moves back to where that work starts. */
        if (over)
          clash = Math.min(clash ?? Infinity, start - (end - over.start));
      }
      at = end;
    }
    if (clash === undefined) return { start, end: start + length, moved };
    start = clash;
    moved = true;
  }
}

/**
 * Every step not started yet, placed for a meal at `eat` (ms), earliest
 * first. The dish whose next step can be latest is placed first, so what is
 * closest to the table keeps the place closest to the table.
 */
export function layOut(
  dishes: readonly ClockDish[],
  eat: number,
  started: Started = {},
): PlacedStep[] {
  const chains = dishes.map((dish) => ({
    dish,
    left: stepsLeft(dish, started),
    due: eat + (dish.shift ?? 0) * MINUTE,
    /* A "meanwhile" step: the one before it starts no later than it. */
    latest: Infinity,
    about: false,
  }));
  const busy: Place[] = [];
  const placed: PlacedStep[] = [];
  for (;;) {
    let chain: (typeof chains)[number] | undefined;
    for (const each of chains) {
      if (each.left.length > 0 && (!chain || each.due > chain.due)) {
        chain = each;
      }
    }
    if (!chain) break;
    const { dish, due } = chain;
    const step = chain.left.pop()!;
    const parts = segments(step);
    const place = placeBy(parts, due, busy, chain.latest);
    const about =
      chain.about || place.moved || parts.some((part) => part.about);
    let at = place.start;
    const own: PlacedPart[] = [];
    for (const { minutes, busy: hands, part } of parts) {
      const end = at + minutes * MINUTE;
      if (hands) busy.push({ start: at, end, moved: false });
      if (part) own.push({ part, start: at, end });
      at = end;
    }
    placed.push({
      key: stepKey(dish.key, step.step),
      dish,
      step,
      start: place.start,
      end: place.end,
      due,
      about,
      parts: own,
    });
    chain.about = about;
    if (step.during && chain.left.length > 0) {
      chain.latest = place.start;
    } else {
      chain.due = Math.min(place.start, chain.latest);
      chain.latest = Infinity;
    }
  }
  return placed.sort(byClock);
}

const FIVE = 5 * MINUTE;

/** The time a step shows: to the minute, or for an "about" the five before. */
export function shownStart({
  start,
  about,
}: Pick<PlacedStep, "start" | "about">) {
  return about ? Math.floor(start / FIVE) * FIVE : start;
}

function byClock(a: PlacedStep, b: PlacedStep): number {
  return (
    shownStart(a) - shownStart(b) ||
    a.start - b.start ||
    a.dish.key.localeCompare(b.dish.key) ||
    a.step.step - b.step.step
  );
}

/** Steps done one after the other by hand, as one line of the list. */
export interface ClockBlock {
  key: string;
  dish: ClockDish;
  steps: PlacedStep[];
  start: number;
  end: number;
  about: boolean;
}

/**
 * The list's lines: a dish's steps that follow each other with nothing to wait
 * for between them, and no other dish's step in between, are one line to start.
 */
export function clockBlocks(placed: readonly PlacedStep[]): ClockBlock[] {
  const out: ClockBlock[] = [];
  for (const step of placed) {
    const last = out.at(-1);
    const before = last?.steps.at(-1);
    if (
      last &&
      before &&
      last.dish === step.dish &&
      before.parts.every(({ part }) => part.kind === "hands") &&
      !step.step.during &&
      step.start - before.end < MINUTE
    ) {
      last.steps.push(step);
      last.end = Math.max(last.end, step.end);
      continue;
    }
    const { key, dish, start, end, about } = step;
    out.push({ key, dish, steps: [step], start, end, about });
  }
  return out;
}

// --- running late ---------------------------------------------------------------

export interface Lateness {
  /** Minutes the meal is behind; 0 when it is on time. */
  minutes: number;
  /** The meal's earliest time with nothing shortened, to five minutes. */
  eat: number;
  /** The dish that sets it. */
  dish?: ClockDish;
}

/** Behind by less than this is not worth moving a meal for. */
const GRACE = 3 * MINUTE;

/** How far behind a meal at `eat` is, and because of which dish. */
function behind(
  dishes: readonly ClockDish[],
  eat: number,
  now: number,
  started: Started,
): { by: number; dish?: ClockDish } {
  const placed = layOut(dishes, eat, started);
  let worst: { by: number; dish?: ClockDish } = { by: 0 };
  const see = (by: number, dish: ClockDish) => {
    if (by > worst.by) worst = { by, dish };
  };
  for (const one of placed) see(now - one.start, one.dish);
  for (const dish of dishes) {
    const ready = eat + (dish.shift ?? 0) * MINUTE;
    const own = placed.filter((one) => one.dish === dish);
    for (const step of splitAhead(dish).steps) {
      const at = started[stepKey(dish.key, step.step)];
      if (at === undefined) continue;
      /* What waits for it: the next step not begun that isn't "meanwhile". */
      const next = own.find(
        (one) => one.step.step > step.step && !one.step.during,
      );
      see(at + stepMinutes(step) * MINUTE - (next?.start ?? ready), dish);
    }
  }
  return worst;
}

/**
 * Whether a meal at `eat` can still be made from `now`, and if not, when it
 * can: every time kept whole, everything not started moved later together.
 */
export function lateness(
  dishes: readonly ClockDish[],
  eat: number,
  now: number,
  started: Started = {},
): Lateness {
  let at = eat;
  const first = behind(dishes, at, now, started);
  if (first.by <= GRACE) return { minutes: 0, eat };
  /* Moving the meal can reorder the cook's work, so look again. */
  for (let tries = 0, more = first; more.by > 0 && tries < 20; tries++) {
    at += more.by;
    more = behind(dishes, at, now, started);
  }
  at = Math.ceil(at / FIVE) * FIVE;
  return {
    minutes: Math.ceil((at - eat) / MINUTE),
    eat: at,
    ...(first.dish ? { dish: first.dish } : {}),
  };
}

// --- the oven ---------------------------------------------------------------------

/** A dish in the oven. */
export interface OvenStretch {
  dish: ClockDish;
  key: string;
  start: number;
  end: number;
  heat?: OvenHeat;
  about: boolean;
}

/** Two dishes in one oven that can't share it, or that nobody can tell. */
export interface OvenClash {
  a: OvenStretch;
  b: OvenStretch;
  /** "heat": they differ. "unknown": a step doesn't say its heat. */
  why: "heat" | "unknown";
}

function fahrenheit({ degrees, unit }: Exclude<OvenHeat, "broil">): number {
  return unit === "F" ? degrees : (degrees * 9) / 5 + 32;
}

/** One dial setting? 180°C and 350°F are; 350°F and 375°F are not. */
export function sameHeat(a: OvenHeat, b: OvenHeat): boolean {
  if (a === "broil" || b === "broil") return a === b;
  return Math.abs(fahrenheit(a) - fahrenheit(b)) < (a.unit === b.unit ? 1 : 12);
}

export function heatWords(heat: OvenHeat): string {
  return heat === "broil" ? "the broiler" : formatOven(heat);
}

/** Every stretch in the oven, those already started included. */
export function ovenStretches(
  placed: readonly PlacedStep[],
  dishes: readonly ClockDish[] = [],
  started: Started = {},
): OvenStretch[] {
  const out: OvenStretch[] = placed.flatMap(({ dish, key, about, parts }) =>
    parts
      .filter(({ part }) => part.kind === "oven")
      .map(({ part, start, end }) => ({
        dish,
        key,
        start,
        end,
        about,
        ...(part.heat ? { heat: part.heat } : {}),
      })),
  );
  for (const dish of dishes) {
    for (const step of splitAhead(dish).steps) {
      const key = stepKey(dish.key, step.step);
      let at = started[key];
      if (at === undefined) continue;
      for (const { minutes, part } of segments(step)) {
        const end = at + minutes * MINUTE;
        if (part?.kind === "oven") {
          out.push({
            dish,
            key,
            start: at,
            end,
            about: true,
            ...(part.heat ? { heat: part.heat } : {}),
          });
        }
        at = end;
      }
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

/** The pairs of dishes that want one oven two ways; each pair once. */
export function ovenClashes(stretches: readonly OvenStretch[]): OvenClash[] {
  const out = new Map<string, OvenClash>();
  stretches.forEach((a, i) => {
    for (const b of stretches.slice(i + 1)) {
      if (a.dish === b.dish || b.start >= a.end || a.start >= b.end) continue;
      if (a.heat && b.heat && sameHeat(a.heat, b.heat)) continue;
      const pair = [a.dish.key, b.dish.key].sort().join(" ");
      const why = a.heat && b.heat ? "heat" : "unknown";
      const had = out.get(pair);
      if (!had || (had.why === "unknown" && why === "heat")) {
        out.set(pair, { a, b, why });
      }
    }
  });
  return [...out.values()];
}

/**
 * The smallest change that ends a clash: one of the two finished earlier, by
 * an hour at most, since a hot dish shouldn't stand about for longer. Only one
 * that leaves fewer clashes than there were and still can be started.
 */
export function clashFix(
  clash: OvenClash,
  dishes: readonly ClockDish[],
  eat: number,
  now: number,
  started: Started = {},
): { dish: ClockDish; shift: number } | undefined {
  const count = (each: readonly ClockDish[]) =>
    ovenClashes(ovenStretches(layOut(each, eat, started), each, started))
      .length;
  const had = count(dishes);
  const { a, b } = clash;
  const tries = [
    { one: a, by: a.end - b.start },
    { one: b, by: b.end - a.start },
  ]
    .filter(({ one }) => started[one.key] === undefined)
    .flatMap(({ one, by }) => {
      const first = Math.ceil(by / FIVE) * 5;
      /* A nudge more, where the cook's other work moved into the gap. */
      return [first, first + 5, first + 10].map((early) => ({
        dish: one.dish,
        shift: (one.dish.shift ?? 0) - early,
        early,
      }));
    })
    .filter(({ shift, early }) => early > 0 && shift >= -EARLY_MOST)
    .sort((x, y) => x.early - y.early);
  for (const { dish, shift } of tries) {
    const moved = dishes.map((each) =>
      each.key === dish.key ? { ...each, shift } : each,
    );
    if (count(moved) >= had) continue;
    if (lateness(moved, eat, now, started).minutes > 0) continue;
    return { dish, shift };
  }
  return undefined;
}

/** "Oven to 325°F": when to turn the dial, for whom. */
export interface OvenDial {
  /** The step that goes in: once it is started, the oven is on. */
  key: string;
  start: number;
  heat: OvenHeat;
  dish: ClockDish;
  /** It is on already, at another heat. */
  change: boolean;
}

/**
 * When to turn the oven on or to another heat, for the dishes whose steps say
 * to: about a quarter of an hour before the food goes in, but not while
 * something else is in it at its own heat.
 */
export function ovenDials(stretches: readonly OvenStretch[]): OvenDial[] {
  const out: OvenDial[] = [];
  stretches.forEach((one, index) => {
    if (!one.heat || one.heat === "broil" || !one.dish.preheats) return;
    const before = stretches.slice(0, index);
    const last = before.reduce<OvenStretch | undefined>(
      (latest, each) => (!latest || each.end > latest.end ? each : latest),
      undefined,
    );
    const early = one.start - PREHEAT_MINUTES * MINUTE;
    const warm = last !== undefined && last.end >= early;
    if (warm && last.heat && sameHeat(last.heat, one.heat)) return;
    out.push({
      key: one.key,
      start: warm ? Math.min(one.start, Math.max(early, last.end)) : early,
      heat: one.heat,
      dish: one.dish,
      change: warm,
    });
  });
  return out;
}

// --- the meal ---------------------------------------------------------------------

/** A meal laid out: every step still to start, the oven, and its dial. */
export function layMeal(
  dishes: readonly ClockDish[],
  eat: number,
  now: number,
  started: Started = {},
): { placed: PlacedStep[]; stretches: OvenStretch[]; dials: OvenDial[] } {
  const placed = layOut(dishes, eat, started);
  const stretches = ovenStretches(placed, dishes, started).filter(
    ({ end }) => end > now,
  );
  return {
    placed,
    stretches,
    dials: ovenDials(stretches).filter(({ key }) => started[key] === undefined),
  };
}

const DAY = 24 * 60 * MINUTE;

/**
 * The moment a meal at `minutes` past midnight is: on its own day where the
 * plan states one that isn't over, else the next time the clock says it, a
 * meal up to six hours gone still being today's (dinner can run late).
 */
export function mealMoment(minutes: number, now: number, day?: string): number {
  const on = (date: Date) =>
    new Date(
      date.getFullYear(),
      date.getMonth(),
      date.getDate(),
      0,
      minutes,
    ).getTime();
  if (day) {
    const [year, month, date] = day.split("-").map(Number);
    const at = on(new Date(year, month - 1, date));
    if (at > now - DAY / 4) return at;
  }
  const today = on(new Date(now));
  return today > now - DAY / 4 ? today : on(new Date(now + DAY));
}

/** "18:30" ↔ 1110. */
export function readClock(value: string): number | undefined {
  const match = /^(\d{1,2}):(\d{2})/.exec(value);
  if (!match) return undefined;
  const minutes = Number(match[1]) * 60 + Number(match[2]);
  return minutes < 24 * 60 ? minutes : undefined;
}

export function writeClock(minutes: number): string {
  const day = ((minutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(day / 60)).padStart(2, "0")}:${String(day % 60).padStart(2, "0")}`;
}

/** The kind of a whole step: what it is mostly for, for its label. */
export function stepKind(step: ClockStep): PartKind {
  const order: PartKind[] = ["oven", "stove", "wait"];
  return (
    order.find((kind) => step.parts.some((part) => part.kind === kind)) ??
    "hands"
  );
}
