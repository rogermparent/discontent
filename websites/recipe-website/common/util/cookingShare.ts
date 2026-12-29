/**
 * What two screens cooking together tell each other (`docs/cook-another-screen.md`):
 * the dishes on the go and the kitchen timers, as entries that each have a
 * key, and what becomes of one changed on both. Pure, and with no client
 * code in it: the editor's store and its alerts read it too.
 */
import type { CookingDish, CookProgress, RecipeScale } from "../state/kinds";
import type { KitchenTimer } from "./kitchenTimers";

export const SCREEN_KINDS = ["phone", "tablet", "computer"] as const;
export type ScreenKind = (typeof SCREEN_KINDS)[number];

/** A dish on the go, with all that is kept about it. One step or all steps is
 * each screen's own. */
export interface SharedDish {
  dish: CookingDish;
  progress?: Omit<CookProgress, "layout">;
  scale?: RecipeScale;
  /** "Out of it?": what is used instead today. */
  swaps?: Record<string, string>;
}

/** A timer: one that counts, or has ended, has `endsAt`; a paused one `leftMs`. */
export interface SharedTimer {
  id: string;
  label: string;
  text: string;
  seconds: number;
  recipe?: string;
  page?: string;
  endsAt?: number;
  leftMs?: number;
  /** While paused: since when. */
  since?: number;
}

export type SharedValue = SharedDish | SharedTimer;

export interface SharedEntry {
  /** `dish:<slug>` or `timer:<id>`. */
  key: string;
  /** Moves with each change; a change names the one it was made over. */
  rev: number;
  value: SharedValue;
}

/** The screens that cook together, and what is on the go. */
export interface SharedKitchen {
  id: string;
  /** Another screen has carried on in it, once at least. */
  shared: boolean;
  entries: SharedEntry[];
}

/** Cooking going on somewhere else, which this screen can carry on. */
export interface OtherKitchen extends SharedKitchen {
  /** The screen it was last touched on. */
  on: ScreenKind;
  /** When (the editor's clock). */
  at: number;
}

export interface CookingChange {
  key: string;
  /** The entry's `rev` as this screen knows it; 0 for none. */
  rev: number;
  /** Null: finished, cancelled, cleared. */
  value: SharedValue | null;
}

/** What a screen sends: `POST /api/cooking`. */
export interface CookingVisit {
  /** Whose cooking the screen has (`sessionKeyOf`). */
  owner: string;
  screen: {
    id: string;
    kind: ScreenKind;
    /** Its push subscription, for the timers' alerts. */
    endpoint?: string;
    /** Its alarms ring until stopped. */
    keepRinging?: boolean;
  };
  changes: CookingChange[];
  /** "Carry on here": the kitchen to join. */
  join?: string;
  /** "Cook apart". */
  leave?: boolean;
}

export interface CookingAnswer {
  /** The editor's clock. */
  now: number;
  /** Changes with everything a screen could read here. */
  version: string;
  kitchen: (SharedKitchen & { with: ScreenKind[] }) | null;
  others: OtherKitchen[];
}

/** How long cooking counts, as on each screen. */
export const COOKING_MS = 12 * 60 * 60_000;

export const dishEntryKey = (slug: string) => `dish:${slug}`;
export const timerEntryKey = (id: string) => `timer:${id}`;
export const isDishKey = (key: string) => key.startsWith("dish:");
export const entryAbout = (key: string) => key.slice(key.indexOf(":") + 1);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isTime = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0;

/** A timer as another screen, or another version of the app, wrote it. */
export function readSharedTimer(value: unknown): SharedTimer | undefined {
  if (!isRecord(value)) return undefined;
  const { id, label, text, seconds, recipe, page, endsAt, leftMs, since } =
    value;
  if (
    typeof id !== "string" ||
    typeof label !== "string" ||
    typeof text !== "string" ||
    !isTime(seconds) ||
    (recipe !== undefined && typeof recipe !== "string") ||
    (page !== undefined &&
      (typeof page !== "string" || !/^\/(?!\/)/.test(page)))
  ) {
    return undefined;
  }
  const timer = {
    id,
    label,
    text,
    seconds,
    ...(recipe ? { recipe } : {}),
    ...(page ? { page } : {}),
  };
  if (isTime(endsAt)) return { ...timer, endsAt };
  if (isTime(leftMs) && isTime(since)) return { ...timer, leftMs, since };
  return undefined;
}

export function toSharedTimer(timer: KitchenTimer): SharedTimer {
  const { id, label, text, seconds, recipe, page, status } = timer;
  const about = {
    id,
    label,
    text,
    seconds,
    ...(recipe ? { recipe } : {}),
    ...(page ? { page } : {}),
  };
  if (status === "paused") {
    return {
      ...about,
      leftMs: timer.remainingMs ?? 0,
      since: timer.since ?? 0,
    };
  }
  return {
    ...about,
    endsAt: (status === "done" ? timer.since : timer.endsAt) ?? 0,
  };
}

/**
 * A timer from another screen, as this one holds it. One that had ended by the
 * time it came is Done and quiet: a screen just carried on with doesn't start
 * to ring for it.
 */
export function fromSharedTimer(
  shared: SharedTimer,
  now: number,
): KitchenTimer {
  const { endsAt, leftMs, since, ...about } = shared;
  if (endsAt === undefined) {
    return { ...about, status: "paused", remainingMs: leftMs, since };
  }
  return endsAt > now
    ? { ...about, status: "running", endsAt }
    : { ...about, status: "done", remainingMs: 0, since: endsAt };
}

/** Two screens' clocks, and the way there, part the ends of one timer by less. */
const SAME_END_MS = 2_000;

const near = (a: number | undefined, b: number | undefined) =>
  a === undefined || b === undefined ? a === b : Math.abs(a - b) < SAME_END_MS;

const same = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((each, i) => same(each, b[i]));
  }
  if (!isRecord(a) || !isRecord(b)) return false;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((key) =>
    same(a[key], b[key]),
  );
};

const isTimer = (value: SharedValue): value is SharedTimer => "id" in value;

/** Whether two values say one thing. When a dish was last touched is no
 * change of it, or each screen's look at it would be news to the other. */
export function sameShared(
  a: SharedValue | undefined,
  b: SharedValue | undefined,
): boolean {
  if (!a || !b) return a === b;
  if (isTimer(a) || isTimer(b)) {
    return (
      isTimer(a) &&
      isTimer(b) &&
      a.label === b.label &&
      near(a.endsAt, b.endsAt) &&
      near(a.leftMs, b.leftMs)
    );
  }
  return (
    same({ ...a.dish, at: 0 }, { ...b.dish, at: 0 }) &&
    same(a.scale, b.scale) &&
    same(a.swaps ?? {}, b.swaps ?? {}) &&
    same(a.progress?.step, b.progress?.step) &&
    sameTicks(a.progress?.done, b.progress?.done) &&
    sameTicks(a.progress?.gathered, b.progress?.gathered)
  );
}

function sameTicks(a: string[] = [], b: string[] = []): boolean {
  return a.length === b.length && a.every((tick) => b.includes(tick));
}

/** Theirs, with what was ticked and unticked here since `base`. */
function mergeTicks(
  base: string[] = [],
  mine: string[] = [],
  theirs: string[] = [],
): string[] {
  const added = mine.filter((tick) => !base.includes(tick));
  return [
    ...theirs.filter((tick) => mine.includes(tick) || !base.includes(tick)),
    ...added.filter((tick) => !theirs.includes(tick)),
  ];
}

/**
 * One entry changed here and on another screen since `base`: the ticks of
 * both, and of everything else what was changed here. A dish finished on one
 * stays finished, unless it was cooked on here meanwhile. A timer is as it was
 * last left here.
 */
export function mergeShared(
  base: SharedValue | undefined,
  mine: SharedValue | undefined,
  theirs: SharedValue | undefined,
): SharedValue | undefined {
  if (!mine || !theirs) {
    return mine && sameShared(base, mine) ? undefined : mine;
  }
  if (isTimer(mine) || isTimer(theirs)) return mine;
  const from = base && !isTimer(base) ? base : undefined;
  const pick = <T>(was: T | undefined, here: T, there: T): T =>
    same(was, here) ? there : here;
  const step = pick(
    from?.progress?.step,
    mine.progress?.step,
    theirs.progress?.step,
  );
  const scale = pick(from?.scale, mine.scale, theirs.scale);
  const swaps = pick(from?.swaps, mine.swaps, theirs.swaps);
  /* On another of the recipe's alternatives here: those ticks are not theirs. */
  if (mine.dish.about !== theirs.dish.about) {
    return from && from.dish.about === mine.dish.about ? theirs : mine;
  }
  const done = mergeTicks(
    from?.progress?.done,
    mine.progress?.done,
    theirs.progress?.done,
  );
  const gathered = mergeTicks(
    from?.progress?.gathered,
    mine.progress?.gathered,
    theirs.progress?.gathered,
  );
  return {
    dish: {
      ...theirs.dish,
      query: pick(from?.dish.query, mine.dish.query, theirs.dish.query),
      step: pick(from?.dish.step, mine.dish.step, theirs.dish.step),
      started: pick(from?.dish.started, mine.dish.started, theirs.dish.started),
      at: Math.max(mine.dish.at, theirs.dish.at),
    },
    ...(done.length || gathered.length || step !== undefined
      ? {
          progress: { done, gathered, ...(step === undefined ? {} : { step }) },
        }
      : {}),
    ...(scale ? { scale } : {}),
    ...(swaps ? { swaps } : {}),
  };
}

/** The times in a value, moved to another clock. */
export function shiftShared<T extends SharedValue>(value: T, ms: number): T {
  if (ms === 0) return value;
  if (isTimer(value)) {
    return {
      ...value,
      ...(value.endsAt === undefined ? {} : { endsAt: value.endsAt + ms }),
      ...(value.since === undefined ? {} : { since: value.since + ms }),
    };
  }
  return { ...value, dish: { ...value.dish, at: value.dish.at + ms } };
}

/** An alarm nobody stopped rings this long (`RING_MS`). */
const STILL_RINGING_MS = 10 * 60_000;
/** Cooking untouched for longer is not offered on another screen. */
export const OFFER_MS = 4 * 60 * 60_000;

/** Whether there is something to carry on: a dish begun, or a timer going. */
export function worthCarryingOn(
  kitchen: Pick<OtherKitchen, "entries" | "at">,
  now: number,
): boolean {
  const going = kitchen.entries.some(
    ({ value }) =>
      isTimer(value) &&
      (value.endsAt === undefined
        ? now - (value.since ?? 0) < OFFER_MS
        : value.endsAt > now - STILL_RINGING_MS),
  );
  return (
    going ||
    (now - kitchen.at < OFFER_MS &&
      kitchen.entries.some(
        ({ value }) => !isTimer(value) && value.dish.started,
      ))
  );
}
