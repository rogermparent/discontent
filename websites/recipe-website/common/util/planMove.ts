/**
 * Plans change: a dinner moved to the next night, two nights swapped, a dish
 * skipped, or something else cooked instead (docs/plan-changes.md).
 *
 * Each change takes a plan's rows as stored and gives back the rows to store,
 * or says why it can't be made. Nothing is written here, and the rows handed
 * in are never changed: keeping them is the Undo.
 *
 * - **A whole meal moves**, not one row of it: a dinner's sides go along.
 * - **Pushing** moves the later dinners along only as far as the first free
 *   night. **Swapping** changes two nights and no others.
 * - **Leftovers never come before their cook.** Moved along by the same days
 *   where their meal is free, else swapped with one that can take their place;
 *   when nothing fits, the change is refused and names them.
 * - **What a cook makes is not quietly rescaled** when fewer eat from it:
 *   `spare` says how much would be over.
 *
 * Pure, and safe in the browser.
 */
import type { GroupItem } from "../controller/types";
import { slotOf } from "./goesWith";
import {
  hasPlanDays,
  isLeftoverRow,
  PLAN_DAY_MAX,
  withoutDanglingFrom,
} from "./planDayItems";
import { readLabel, scaleNumber, tickKeys } from "./planPage";
import { planRoles } from "./planPool";
import { servingsScale } from "./servingsScale";
import {
  seededDraw,
  type SuggestBook,
  type SuggestEntry,
} from "./suggestPicker";

// --- when a row is eaten ---------------------------------------------------------

/** The day of the plan a row is eaten, and the meal. */
export interface PlanSlot {
  /** 1-based, from the plan's first day. */
  day: number;
  /** "Monday"; "day 2" where the plan names no weekday. */
  name: string;
  /** Lower case; "dinner" where the row says no meal. */
  meal: string;
}

const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];
/** A day's meals in order; any other is taken to be after them. */
const MEALS = ["breakfast", "brunch", "lunch", "dinner", "supper", "snack"];
/** A plan of weekday labels can't say more than one of each. */
const WEEK = 7;
const DAY_NUMBER = /^(\s*day\s*)(\d{1,2})\b/i;

const weekdayAt = (label: string | undefined): number => {
  const { day } = readLabel(label ?? "");
  return day ? WEEKDAYS.findIndex((name) => name.startsWith(day)) : -1;
};

const dayNumber = (label: string | undefined): number | undefined => {
  const n = Number(DAY_NUMBER.exec(label ?? "")?.[2]);
  return n >= 1 && n <= PLAN_DAY_MAX ? n : undefined;
};

function mealOf(item: GroupItem): string {
  if (item.meal?.trim()) return item.meal.trim().toLowerCase();
  const label = (item.label ?? "").toLowerCase();
  return (
    MEALS.find((meal) => new RegExp(`\\b${meal}\\b`).test(label)) ?? "dinner"
  );
}

/**
 * Each row's day and meal: a whole-day plan's `day`, else a weekday label
 * ("Wed · dinner"), else a "Day 2" label. `undefined` for a row that says none
 * of them. `start` (`YYYY-MM-DD`) is the plan's first day where it has one; a
 * week of labels without it starts at its first label.
 */
export function planSlots(
  items: readonly GroupItem[],
  start?: string,
): Array<PlanSlot | undefined> {
  const from = start ? new Date(`${start}T00:00:00Z`).getUTCDay() : NaN;
  const nameOf = (day: number, label?: string) => {
    const at = Number.isNaN(from) ? weekdayAt(label) : (from + day - 1) % WEEK;
    return at >= 0 ? WEEKDAYS[at] : `day ${day}`;
  };
  if (hasPlanDays(items)) {
    return items.map((item) =>
      typeof item.day === "number"
        ? {
            day: item.day,
            name: nameOf(item.day, item.label),
            meal: mealOf(item),
          }
        : undefined,
    );
  }
  const weekdays = items.map((item) => weekdayAt(item.label));
  const first = Number.isNaN(from) ? weekdays.find((at) => at >= 0) : from;
  if (weekdays.some((at) => at >= 0)) {
    return items.map((item, index) =>
      weekdays[index] < 0
        ? undefined
        : {
            day: ((weekdays[index] - first! + WEEK) % WEEK) + 1,
            name: WEEKDAYS[weekdays[index]],
            meal: mealOf(item),
          },
    );
  }
  return items.map((item) => {
    const day = dayNumber(item.label);
    return day === undefined
      ? undefined
      : { day, name: nameOf(day), meal: mealOf(item) };
  });
}

function mealRank(meal: string): number {
  const at = MEALS.indexOf(meal);
  return at < 0 ? MEALS.length : at;
}

// --- what a change gives back ------------------------------------------------------

/** The rows to store, and what a page needs to say and carry over. */
export interface PlanChange {
  ok: true;
  items: GroupItem[];
  /** The rows kept, by their old index, in the new order (as `PlanDraft`). */
  order: number[];
  /** Old indexes whose row now cooks something else: their ticks are off. */
  replaced: number[];
}

/** A row that is eaten on another day than it was. */
export interface MovedRow {
  /** Its old index. */
  row: number;
  from: number;
  to: number;
  /** What was asked for, a later meal along with it, or leftovers of one. */
  why: "asked" | "along" | "leftovers";
}

export interface MealMove extends PlanChange {
  moved: MovedRow[];
  /** The plan now runs one day longer, to this day. */
  extraDay?: number;
  /** Leftovers now eaten more than `LEFTOVER_DAYS` after they are cooked. */
  old: number[];
}

/** Why a meal can't move, and the rows (old indexes) that stop it. */
export interface MoveRefused {
  ok: false;
  why:
    /** The row, or the plan, says no day. */
    | "no-day"
    /** It would run past the last day the plan can hold. */
    | "no-room"
    /** These would be eaten before they are cooked. */
    | "before-cook";
  rows: number[];
}

/** Leftovers are eaten within this many days, as the planner plans them. */
export const LEFTOVER_DAYS = 4;

/** The planner's own notes on a row ("Leftovers from Sun"), never a person's. */
const LEFTOVERS_NOTE = /^Leftovers from (\w{3})$/;
const PORTIONS_NOTE = /^Cook \d+ portions$/;

function dropped<K extends keyof GroupItem>(
  item: GroupItem,
  ...keys: K[]
): GroupItem {
  const rest = { ...item };
  for (const key of keys) delete rest[key];
  return rest as GroupItem;
}

/** The word a label starts with, on another weekday: "Tues" → "Wed". */
function sameCase(written: string, name: string): string {
  const full = WEEKDAYS.some(
    (day) => day.toLowerCase() === written.toLowerCase(),
  );
  const word = full ? name : name.slice(0, 3);
  if (written === written.toLowerCase()) return word.toLowerCase();
  if (written === written.toUpperCase()) return word.toUpperCase();
  return word;
}

/** A label `by` days on: "Sun · Dinner" → "Mon · Dinner", "Day 2" → "Day 3". */
function shiftLabel(label: string, by: number): string {
  const at = weekdayAt(label);
  if (at >= 0) {
    const name = WEEKDAYS[(((at + by) % WEEK) + WEEK) % WEEK];
    return label.replace(/[a-z]+/i, (written) => sameCase(written, name));
  }
  return label.replace(
    DAY_NUMBER,
    (_, lead: string, n: string) => `${lead}${Number(n) + by}`,
  );
}

/** The cook each row eats from, by index. */
function cookOf(items: readonly GroupItem[]): Array<number | undefined> {
  const cooks = new Map(
    items.flatMap((item, index) =>
      item.cook === undefined ? [] : [[item.cook, index] as const],
    ),
  );
  return items.map((item) =>
    item.from === undefined ? undefined : cooks.get(item.from),
  );
}

/** "Leftovers from Sun", said of the day its cook is on now. */
function withLeftoverNotes(items: readonly GroupItem[]): GroupItem[] {
  const cooks = cookOf(items);
  return items.map((item, index) => {
    if (!item.note || !LEFTOVERS_NOTE.test(item.note)) return item;
    const cook = cooks[index];
    const day =
      cook === undefined ? undefined : readLabel(items[cook].label ?? "").day;
    return day ? { ...item, note: `Leftovers from ${day}` } : item;
  });
}

// --- moving a meal ----------------------------------------------------------------

type Days = Array<number | undefined>;

interface Board {
  items: readonly GroupItem[];
  slots: Array<PlanSlot | undefined>;
  cooks: Array<number | undefined>;
  /** The last day the plan has, and the last it could. */
  end: number;
  max: number;
}

function readBoard(items: readonly GroupItem[], start?: string): Board {
  const slots = planSlots(items, start);
  const byWeekday =
    !hasPlanDays(items) && items.some((item) => weekdayAt(item.label) >= 0);
  return {
    items,
    slots,
    cooks: cookOf(items),
    end: Math.max(0, ...slots.map((slot) => slot?.day ?? 0)),
    max: byWeekday ? WEEK : PLAN_DAY_MAX,
  };
}

/** The rows of one meal on one day. */
function rowsAt({ slots }: Board, days: Days, day: number, meal: string) {
  return slots.flatMap((slot, row) =>
    slot?.meal === meal && days[row] === day ? [row] : [],
  );
}

/** Rows eaten before the cook they eat from, that weren't already. */
function tooEarly({ slots, cooks }: Board, days: Days): number[] {
  return cooks.flatMap((cook, row) => {
    const mine = slots[row];
    const theirs = cook === undefined ? undefined : slots[cook];
    if (!mine || !theirs) return [];
    const early = (a: number, b: number) =>
      a < b || (a === b && mealRank(mine.meal) < mealRank(theirs.meal));
    return early(days[row]!, days[cook!]!) && !early(mine.day, theirs.day)
      ? [row]
      : [];
  });
}

/**
 * Moves the leftovers a change left before their cook, a meal at a time.
 * `fixed`: the rows the change itself moved, which stay where they were put.
 * Answers with the rows it could find no place for.
 */
function settleLeftovers(
  board: Board,
  days: Days,
  fixed: ReadonlySet<number>,
): number[] {
  const { slots, cooks, end } = board;
  for (;;) {
    const early = tooEarly(board, days);
    const row = early.find((each) => !fixed.has(each));
    if (row === undefined) return early;
    const { meal } = slots[row]!;
    const cook = cooks[row]!;
    const here = days[row]!;
    const along = here + days[cook]! - slots[cook]!.day;
    const later = Array.from(
      { length: Math.max(0, end - days[cook]! + 1) },
      (_, n) => days[cook]! + n,
    );
    const mine = rowsAt(board, days, here, meal);
    const placed = [along, ...later].some((to) => {
      if (to === here || to < 1 || to > end) return false;
      const theirs = rowsAt(board, days, to, meal);
      if ([...mine, ...theirs].some((each) => fixed.has(each))) return false;
      for (const each of mine) days[each] = to;
      for (const each of theirs) days[each] = here;
      const now = tooEarly(board, days);
      /* Only ever fewer than before, so this ends. */
      if (now.length < early.length && now.every((r) => early.includes(r))) {
        return true;
      }
      for (const each of mine) days[each] = here;
      for (const each of theirs) days[each] = to;
      return false;
    });
    if (!placed) return early;
  }
}

/** The new order: by day where the plan was, and by meal where it was. */
function orderOf({ slots }: Board, days: Days): number[] {
  const placed = slots.flatMap((slot, row) => (slot ? [row] : []));
  const rank = (row: number) => mealRank(slots[row]!.meal);
  const inOrder = (compare: (a: number, b: number) => number) =>
    placed.every((row, n) => n === 0 || compare(placed[n - 1], row) <= 0);
  const was = (a: number, b: number) => slots[a]!.day - slots[b]!.day;
  const now = (a: number, b: number) => days[a]! - days[b]!;
  const order = slots.map((_, row) => row);
  if (!inOrder(was)) return order;
  const byMeal = inOrder((a, b) => was(a, b) || rank(a) - rank(b));
  const sorted = [...placed].sort(
    (a, b) => now(a, b) || (byMeal ? rank(a) - rank(b) : 0) || a - b,
  );
  placed.forEach((at, n) => {
    order[at] = sorted[n];
  });
  return order;
}

function finishMove(
  board: Board,
  days: Days,
  asked: readonly number[],
  along: readonly number[],
): MealMove | MoveRefused {
  const { items, slots, cooks, end } = board;
  const early = settleLeftovers(board, days, new Set([...asked, ...along]));
  if (early.length > 0) return { ok: false, why: "before-cook", rows: early };
  const moved = slots.flatMap((slot, row): MovedRow[] =>
    slot && days[row] !== slot.day
      ? [
          {
            row,
            from: slot.day,
            to: days[row]!,
            why: asked.includes(row)
              ? "asked"
              : along.includes(row)
                ? "along"
                : "leftovers",
          },
        ]
      : [],
  );
  const by = new Map(moved.map(({ row, from, to }) => [row, to - from]));
  const order = orderOf(board, days);
  const next = items.map((item, row): GroupItem => {
    const shift = by.get(row);
    if (shift === undefined) return item;
    return {
      ...item,
      ...(typeof item.day === "number" ? { day: item.day + shift } : {}),
      ...(item.label ? { label: shiftLabel(item.label, shift) } : {}),
    } as GroupItem;
  });
  const last = Math.max(...days.map((day) => day ?? 0));
  const age = (row: number, on: (row: number) => number | undefined) =>
    cooks[row] === undefined ? 0 : (on(row) ?? 0) - (on(cooks[row]!) ?? 0);
  return {
    ok: true,
    items: withLeftoverNotes(order.map((row) => next[row])),
    order,
    replaced: [],
    moved,
    ...(last > end ? { extraDay: last } : {}),
    old: items.flatMap((item, row) =>
      isLeftoverRow(item, items) &&
      age(row, (at) => days[at]) > LEFTOVER_DAYS &&
      age(row, (at) => slots[at]?.day) <= LEFTOVER_DAYS
        ? [row]
        : [],
    ),
  };
}

/**
 * "Tomorrow instead": the row's meal on the next day. A meal already there
 * goes to the day after, and so on to the first day with that meal free, which
 * may be one past the plan's end.
 */
export function pushMeal(
  items: readonly GroupItem[],
  row: number,
  start?: string,
): MealMove | MoveRefused {
  const board = readBoard(items, start);
  const slot = board.slots[row];
  if (!slot) return { ok: false, why: "no-day", rows: [row] };
  const days: Days = board.slots.map((each) => each?.day);
  const chain: number[][] = [];
  for (let day = slot.day; ; day++) {
    const rows = rowsAt(board, days, day, slot.meal);
    if (rows.length === 0) break;
    if (day + 1 > board.max) return { ok: false, why: "no-room", rows };
    chain.push(rows);
  }
  for (const each of chain.flat()) days[each] = days[each]! + 1;
  return finishMove(board, days, chain[0], chain.slice(1).flat());
}

/** The row's meal on day `to`, and that day's in its place. */
export function swapMeals(
  items: readonly GroupItem[],
  row: number,
  to: number,
  start?: string,
): MealMove | MoveRefused {
  const board = readBoard(items, start);
  const slot = board.slots[row];
  if (!slot) return { ok: false, why: "no-day", rows: [row] };
  if (!Number.isInteger(to) || to < 1 || to > board.max) {
    return { ok: false, why: "no-room", rows: [row] };
  }
  const days: Days = board.slots.map((each) => each?.day);
  const mine = rowsAt(board, days, slot.day, slot.meal);
  const theirs = to === slot.day ? [] : rowsAt(board, days, to, slot.meal);
  for (const each of mine) days[each] = to;
  for (const each of theirs) days[each] = slot.day;
  return finishMove(board, days, mine, theirs);
}

// --- skipping, and cooking something else -------------------------------------------

/** A cook that now makes more than is eaten. */
export interface SpareCook {
  /** Its row in the new list. */
  row: number;
  /** Portions it makes at its scale, and those still eaten. */
  makes: number;
  eaten: number;
}

export interface DishChange extends PlanChange {
  /** Rows (old indexes) that ate the dish as leftovers. */
  leftovers: number[];
  /** Rows (old indexes) that cook with it, like the chili in a chili mac. */
  uses: number[];
  spare?: SpareCook;
}

/** Portions the cook at `at` is for: its own, and all that eat from it. */
function portionsFrom(items: readonly GroupItem[], at: number): number {
  const total = (row: number, seen: ReadonlySet<number>): number => {
    const { cook, portions = 0 } = items[row];
    if (cook === undefined || seen.has(row)) return portions;
    const next = new Set(seen).add(row);
    return items.reduce(
      (sum, item, each) => (item.from === cook ? sum + total(each, next) : sum),
      portions,
    );
  };
  return total(at, new Set());
}

/** The first cook that feeds fewer than it did, among rows kept. */
function spareOf(
  before: readonly GroupItem[],
  after: readonly GroupItem[],
  order: readonly number[],
  changed: ReadonlySet<number>,
): SpareCook | undefined {
  for (const [row, old] of order.entries()) {
    if (after[row].cook === undefined || changed.has(old)) continue;
    /* A leftover that took over a skipped cook makes what that one did. */
    const was = before.findIndex(({ cook }) => cook === after[row].cook);
    const makes = was < 0 ? 0 : portionsFrom(before, was);
    const eaten = portionsFrom(after, row);
    if (eaten < makes) return { row, makes, eaten };
  }
  return undefined;
}

/** The rows that eat from `row`'s cook, by whether it is the same dish. */
function eatersOf(items: readonly GroupItem[], row: number) {
  const { cook, recipe } = items[row];
  const eaters =
    cook === undefined
      ? []
      : items.flatMap((item, at) => (item.from === cook ? [at] : []));
  return {
    leftovers: eaters.filter((at) => items[at].recipe === recipe),
    uses: eaters.filter((at) => items[at].recipe !== recipe),
  };
}

/**
 * "Skip it": the dish off the plan, its day left open. When later meals eat
 * its leftovers, `leftovers` says what becomes of them: `"skip"` takes them off
 * too, `"cook"` cooks the dish on the first of those days instead.
 */
export function skipDish(
  items: readonly GroupItem[],
  row: number,
  {
    leftovers: then = "skip",
    start,
  }: { leftovers?: "skip" | "cook"; start?: string } = {},
): DishChange {
  const { leftovers, uses } = eatersOf(items, row);
  const skipped = items[row];
  const slots = planSlots(items, start);
  const whenOf = (at: number) =>
    (slots[at]?.day ?? 0) * (MEALS.length + 1) +
    mealRank(slots[at]?.meal ?? "");
  const cook =
    then === "cook"
      ? [...leftovers].sort((a, b) => whenOf(a) - whenOf(b) || a - b)[0]
      : undefined;
  const gone = new Set([row, ...(cook === undefined ? leftovers : [])]);
  const order = items.flatMap((_, at) => (gone.has(at) ? [] : [at]));
  const next = withLeftoverNotes(
    withoutDanglingFrom(
      order.map((at) => {
        const item = items[at];
        if (at === cook) {
          return {
            ...dropped(item, "from", "note", "scale"),
            ...(item.note && !LEFTOVERS_NOTE.test(item.note)
              ? { note: item.note }
              : {}),
            cook: skipped.cook,
            ...(skipped.scale ? { scale: skipped.scale } : {}),
            /* The chili mac's leftovers were made with the chili too. */
            ...(skipped.from ? { from: skipped.from } : {}),
          } as GroupItem;
        }
        /* It cooked with a dish that is now made only after it. */
        return cook !== undefined &&
          uses.includes(at) &&
          whenOf(at) < whenOf(cook)
          ? dropped(item, "from")
          : item;
      }),
    ),
  );
  const spare = spareOf(items, next, order, new Set());
  return {
    ok: true,
    items: next,
    order,
    replaced: cook === undefined ? [] : [cook],
    leftovers,
    uses,
    ...(spare ? { spare } : {}),
  };
}

/** A recipe's servings, as `yieldReading` counts them. */
export interface DishYield {
  servings?: number;
  /** Counted pieces ("36 cookies"), which are made whole. */
  pieces?: boolean;
}

/**
 * "Something else": another recipe in the dish's place, on its day. It is
 * scaled for the same people (`servingsScale`): the portions the plan gives,
 * else the old dish's servings at its scale. Later meals that ate the old
 * dish's leftovers eat the new one's; a dish that cooked with it is named in
 * `uses`, and stands by itself.
 */
export function replaceDish(
  items: readonly GroupItem[],
  row: number,
  recipe: string,
  { was, now }: { was?: DishYield; now?: DishYield } = {},
): DishChange {
  const { leftovers, uses } = eatersOf(items, row);
  const old = items[row];
  const eaten =
    portionsFrom(
      items.map((item, at) =>
        uses.includes(at) ? dropped(item, "from") : item,
      ),
      row,
    ) || (was?.servings ? was.servings * scaleNumber(old.scale) : undefined);
  const scale = servingsScale(eaten, now?.servings, { pieces: now?.pieces });
  const next = items.map((item, at): GroupItem => {
    if (at === row) {
      /* It is cooked now, whatever it was before. */
      const rest = dropped(item, "variation", "scale", "from", "note");
      const { note } = item;
      /* The planner's own notes go, unless it still cooks as many portions. */
      const stays =
        note &&
        !LEFTOVERS_NOTE.test(note) &&
        (leftovers.length > 0 || !PORTIONS_NOTE.test(note));
      return {
        ...rest,
        recipe,
        ...(stays ? { note } : {}),
        ...(scale ? { scale } : {}),
      } as GroupItem;
    }
    if (leftovers.includes(at)) {
      return { ...dropped(item, "variation"), recipe } as GroupItem;
    }
    return uses.includes(at) ? dropped(item, "from") : item;
  });
  const order = items.map((_, at) => at);
  const spare = spareOf(items, next, order, new Set([row]));
  return {
    ok: true,
    items: next,
    order,
    replaced: [row, ...leftovers],
    leftovers,
    uses,
    ...(spare ? { spare } : {}),
  };
}

// --- ticks ----------------------------------------------------------------------

/**
 * What each row's tick is called after a change (`tickKeys`), by what it was:
 * `undefined` where the row is gone or cooks something else. A second batch of
 * one recipe is told apart by its place in the list, so moving a day can
 * rename it.
 */
export function tickRenames(
  items: readonly GroupItem[],
  change: PlanChange,
): Map<string, string | undefined> {
  const before = tickKeys(items);
  const after = tickKeys(change.items);
  const now = new Map(change.order.map((old, at) => [old, after[at]]));
  for (const row of change.replaced) now.delete(row);
  return new Map(before.map((key, row) => [key, now.get(row)]));
}

/** A plan's ticks after a change; one that is no row's is left as it is. */
export function carryTicks(
  ticks: readonly string[],
  items: readonly GroupItem[],
  change: PlanChange,
): string[] {
  const renames = tickRenames(items, change);
  return ticks.flatMap((key) => {
    const now = renames.has(key) ? renames.get(key) : key;
    return now === undefined ? [] : [now];
  });
}

// --- what to cook instead -----------------------------------------------------------

export interface InsteadPick {
  slug: string;
  name: string;
  minutes?: number;
  /** Had lately: offered only because too little else fits. */
  lately?: true;
}

/** Main ingredients worth not having twice in a week. */
const FAMILIES = [
  "seafood",
  "beans",
  "chicken",
  "beef",
  "pork",
  "turkey",
  "tofu",
  "eggs",
  "pasta",
];

/** The part a recipe plays in a meal. */
function partOf(entry: SuggestEntry, meal: string): string | undefined {
  const { food, dish, dinner, tags, recipe } = entry;
  if (!food) return "drink";
  if (!dish) return "sauce";
  if (/breakfast|brunch/.test(meal)) {
    if (planRoles(recipe.tags).includes("breakfast")) return "breakfast";
  }
  if (tags.has("dessert")) return "dessert";
  const beside = slotOf(entry);
  if (beside) return beside;
  if (dinner) return "dinner";
  return ["breakfast", "bread", "snack", "salad", "side"].find((tag) =>
    tags.has(tag),
  );
}

/** Near enough in time: this many minutes, or a quarter of a long one's. */
const NEAR_MINUTES = 15;

/**
 * Up to three of the cook's recipes for the row's place: the same part of the
 * meal, taking no longer than about as long, not on the plan already, and not
 * had lately (`recent`, 1 just cooked fading toward 0) while others fit. A
 * vegetarian dish is replaced by one when the plan's dinners all are, and fish is
 * not offered for a cook that later meals eat from.
 */
export function insteadOf(
  book: SuggestBook,
  items: readonly GroupItem[],
  row: number,
  {
    seed,
    recent = new Map(),
    leaveOut = new Set(),
    count = 3,
  }: {
    seed: number;
    recent?: ReadonlyMap<string, number>;
    /** Offered already. */
    leaveOut?: ReadonlySet<string>;
    count?: number;
  },
): InsteadPick[] {
  const entries = new Map(book.map((entry) => [entry.recipe.slug, entry]));
  const slug = items[row].recipe;
  const old = slug === undefined ? undefined : entries.get(slug);
  if (!old) return [];
  const meal = mealOf(items[row]);
  const part = partOf(old, meal);
  if (!part) return [];
  const planned = items.flatMap(({ recipe }) => {
    const entry = recipe === undefined ? undefined : entries.get(recipe);
    return entry ? [entry] : [];
  });
  const noMeat = ({ tags }: SuggestEntry) =>
    tags.has("vegetarian") || tags.has("vegan");
  const vegetarian =
    noMeat(old) && planned.filter(({ dinner }) => dinner).every(noMeat);
  const others = new Set(
    planned
      .filter(({ recipe }) => recipe.slug !== slug)
      .flatMap(({ kinds }) => kinds),
  );
  const keeps = eatersOf(items, row).leftovers.length > 0;
  const onPlan = new Set(planned.map(({ recipe }) => recipe.slug));
  const near = old.minutes && Math.max(NEAR_MINUTES, old.minutes / 4);

  return book
    .flatMap((entry) => {
      const { recipe, minutes, tags, kinds } = entry;
      if (onPlan.has(recipe.slug) || leaveOut.has(recipe.slug)) return [];
      if (partOf(entry, meal) !== part) return [];
      if (vegetarian && !noMeat(entry)) return [];
      if (keeps && tags.has("seafood")) return [];
      const longer = minutes && old.minutes ? minutes - old.minutes : 0;
      if (near && longer > near) return [];
      const had = recent.get(recipe.slug) ?? 0;
      /* The draw (under 1) orders what is otherwise as good. */
      const cost =
        10 * had +
        (near && !minutes ? 2 : near && -longer > near ? 1 : 0) +
        (FAMILIES.some((kind) => kinds.includes(kind) && others.has(kind))
          ? 1
          : 0) -
        seededDraw(seed, recipe.slug);
      return [{ recipe, minutes, had, cost }];
    })
    .sort((a, b) => a.cost - b.cost)
    .slice(0, count)
    .map(({ recipe, minutes, had }) => ({
      slug: recipe.slug,
      name: recipe.name,
      ...(minutes ? { minutes } : {}),
      ...(had > 0 ? { lately: true as const } : {}),
    }));
}
