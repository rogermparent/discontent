/**
 * The whole-day planner (58e1, D8–D10): days of meal slots filled from a
 * pool of recipes, with cooks and portions, leftovers, components and
 * daily targets. Pure and deterministic: the same input, pool and seed
 * always plan the same days.
 *
 * **The model.** A plan has days; each day has meal slots (breakfast,
 * lunch, dinner, snack by default; the ask changes them). A **cook** is a
 * recipe made once, scaled to the portions it feeds. A **meal** eats
 * portions — of a cook made for it, or **from** an earlier cook
 * (leftovers, at most `leftoverDays` later). A **component** is a cook
 * whose portions go into other dishes: dishes that use it (their lines
 * name it, `PoolDish.uses`) eat a portion of it beside their own cook.
 *
 * **Portions.** Each meal eats `people` portions of each of its dishes. A
 * cook makes its own meal's portions plus every meal's that eats from it,
 * so a day's totals per person are one serving of each dish that day (and
 * of the component a dish uses).
 *
 * **The algorithm** (`planDays`):
 * 1. Place the fixed dishes (the ask named them, with a day or a slot when
 *    it said one) and the components (cooked on their day, with the dishes
 *    that use them on the next dinners in the leftovers window).
 * 2. Fill the dinners: a main, and a side when the main is light (under
 *    `LIGHT_MAIN_KCAL`, or with no counted nutrition).
 * 3. Push leftovers to later lunches (when asked, or when a cook budget
 *    needs it): day N's lunch eats day N−1's dinner, within the window; a
 *    cook budget also turns later dinners into leftovers of an earlier one.
 * 4. Fill breakfasts, lunches left and snacks from their pools.
 * 5. Local search: for a bounded number of iterations, try one move — a
 *    dish swapped for another of its slot's pool, two days' dinners
 *    swapped, a side added or taken off — and keep it when the score drops.
 *    The score is each day's normalised deviation from its targets (and
 *    each meal's from its limits), plus a repeat inside the no-repeat
 *    window, plus a cook over the budget.
 * 6. Scale each cook to the portions it feeds (`DaysCook.portions`).
 *
 * **Shortfalls** come back as words, never hidden (D9): a day under or
 * over a target, a slot with too few recipes (so some repeat), a dish
 * that uses the component missing, a slot nothing fills.
 *
 * Pure, and safe in the browser.
 */
import type { Nutrient } from "./nutritionBank";

/** What a target counts: 58a's label keys (added sugars included). */
export type PlanNutrient = Nutrient | "addedSugars";

/** Per person, per serving: the nutrients a dish brings. */
export type PlanNutrients = Partial<Record<PlanNutrient, number>>;

/** A daily target or a per-meal limit (D9), from a wish. */
export interface PlanTarget {
  /** The wish's id: `meets` is keyed by it. */
  id: string;
  /** The wish's words, for the shortfalls. */
  text: string;
  nutrient: PlanNutrient;
  min?: number;
  max?: number;
  /** A day's total, or each meal's. */
  per: "day" | "meal";
  /** A per-meal limit on one slot only ("breakfasts with ≥ 25 g protein"). */
  meal?: string;
}

/** A dish the ask named, placed as written. */
export interface PlanFixedDish {
  slug: string;
  day?: number;
  meal?: string;
}

/** A component: one big cook used in `dishes` dishes (itself as a main counting). */
export interface PlanComponent {
  slug: string;
  day?: number;
  meal?: string;
  dishes: number;
}

export interface DaysInput {
  /** How many days, 1–14. */
  days: number;
  /** The first day, YYYY-MM-DD. */
  start: string;
  /** Each day's slots, in a day's order. */
  slots: string[];
  /** Saturday's and Sunday's, when they differ ("brunch on weekends"). */
  weekendSlots?: string[];
  /** Portions each meal eats (D: 1 when the ask says none). */
  people: number;
  targets: PlanTarget[];
  fixed: PlanFixedDish[];
  components: PlanComponent[];
  /** Lunches eat the dinner before (D8's multi-day meals). */
  leftovers: boolean;
  /** At most this many days after its cook a leftover is eaten (4). */
  leftoverDays: number;
  /** At most this many cooks in the plan, when asked. */
  cookBudget?: number;
  /** No recipe cooked twice within this many days (leftovers aside). */
  noRepeatDays: number;
  seed: number;
  /** The local search's moves, at most (`PLAN_ITERATIONS`). */
  iterations?: number;
}

/** The roles a pool dish can fill. */
export type PlanRole = "breakfast" | "lunch" | "dinner" | "side" | "snack";

export interface PoolDish {
  slug: string;
  name: string;
  roles: PlanRole[];
  /** Per serving, unrounded (`recipeNutrition`'s `exact.perServing`). */
  per: PlanNutrients;
  /** In the target maths: coverage by weight at least `PLAN_COVERAGE_MIN`. */
  counted: boolean;
  /** Coverage by weight, 0–1. */
  coverage: number;
  /** Servings its recipe makes (for the scale). */
  servings: number;
  /** The component slugs its lines name or link. */
  uses?: string[];
}

export interface DaysDish {
  slug: string;
  name: string;
  /** Portions this meal eats (`people`). */
  portions: number;
  /** The cook id this dish makes, when it is cooked for this meal. */
  cook?: string;
  /** The cook id it eats from: leftovers (same slug) or a component. */
  from?: string;
  /** Main, side, or the slot's one dish. */
  part: "main" | "side" | "dish";
  /** Not counted in the totals (coverage under `PLAN_COVERAGE_MIN`). */
  uncounted?: true;
}

export interface DaysMeal {
  meal: string;
  dishes: DaysDish[];
}

export interface DaysDay {
  day: number;
  /** YYYY-MM-DD. */
  date: string;
  /** "Sun". */
  weekday: string;
  meals: DaysMeal[];
  /** Per person: one serving of each dish (and of a component used). */
  totals: PlanNutrients;
  /** Each daily target's id: met or not. */
  meets: Record<string, boolean>;
  /** Dishes left out of the totals (D: under 60% counted by weight). */
  uncounted: string[];
}

export interface DaysCook {
  id: string;
  slug: string;
  name: string;
  day: number;
  meal: string;
  /** Portions it makes: its meal's and every meal's that eats from it. */
  portions: number;
  /** How many meals eat it (its own included). */
  meals: number;
  /** Used as a component by other dishes. */
  component?: true;
}

export interface DaysPlan {
  days: DaysDay[];
  cooks: DaysCook[];
  shortfalls: string[];
  score: number;
}

/** A dish under this many kcal a serving is a light main: it gets a side. */
export const LIGHT_MAIN_KCAL = 450;
/** Coverage by weight a dish needs to count toward targets (D: 60%). */
export const PLAN_COVERAGE_MIN = 0.6;
/** "About 2,000 kcal" is between ±5% (D9). */
export const PLAN_ABOUT = 0.05;
/** The local search's moves. */
export const PLAN_ITERATIONS = 3000;
/** How many of a pool the greedy start scores for each slot. */
export const GREEDY_CANDIDATES = 40;
/** The most days a plan spans. */
export const PLAN_DAYS_MAX = 14;
/** The default slots (D8). */
export const DEFAULT_SLOTS = ["breakfast", "lunch", "dinner", "snack"];

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** The role a slot is filled from: a custom slot ("pre-workout") is a snack. */
export function slotRoles(slot: string): PlanRole[] {
  const name = slot.toLowerCase();
  if (name === "breakfast") return ["breakfast"];
  if (name === "brunch") return ["breakfast", "lunch"];
  if (name === "lunch") return ["lunch"];
  if (name === "dinner" || name === "supper") return ["dinner"];
  return ["snack"];
}

/** Day `n`'s date and weekday, from `start` (UTC, as the group's date is). */
export function dayDate(
  start: string,
  n: number,
): { date: string; weekday: string } {
  const base = Date.parse(`${start}T00:00:00Z`);
  const at = new Date(
    (Number.isFinite(base) ? base : 0) + (n - 1) * 86_400_000,
  );
  return {
    date: at.toISOString().slice(0, 10),
    weekday: WEEKDAYS[at.getUTCDay()],
  };
}

/** A seeded PRNG (mulberry32): the same seed, the same plan. */
function prng(seed: number): () => number {
  let state = seed >>> 0 || 0x9e3779b9;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function shuffled<T>(list: readonly T[], random: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const thousands = (value: number) => Math.round(value).toLocaleString("en-US");

/** "1,610 kcal", "92 g protein", "2,450 mg sodium". */
export function amountWords(nutrient: PlanNutrient, value: number): string {
  const unit =
    nutrient === "kcal"
      ? "kcal"
      : ["cholesterol", "sodium", "potassium", "calcium", "iron"].includes(
            nutrient,
          )
        ? "mg"
        : "g";
  const name: Record<PlanNutrient, string> = {
    kcal: "",
    fat: "fat",
    satFat: "saturated fat",
    cholesterol: "cholesterol",
    sodium: "sodium",
    carbs: "carbohydrate",
    fiber: "fiber",
    sugars: "sugars",
    addedSugars: "added sugars",
    protein: "protein",
    potassium: "potassium",
    calcium: "calcium",
    iron: "iron",
  };
  const shown =
    nutrient === "iron"
      ? String(Math.round(value * 10) / 10)
      : thousands(value);
  return `${shown} ${unit}${name[nutrient] ? ` ${name[nutrient]}` : ""}`;
}

/* ------------------------------------------------------------------ */
/* The state                                                            */
/* ------------------------------------------------------------------ */

/** What a slot's main (or its one dish) is. */
type Entry =
  | { kind: "cook"; slug: string; fixed?: boolean }
  /** Eats the main of slot `of` (leftovers). */
  | { kind: "leftover"; of: number }
  /** Cooks `slug` and eats a portion of slot `of`'s main (a component). */
  | { kind: "user"; slug: string; of: number };

interface Slot {
  day: number;
  meal: string;
  roles: PlanRole[];
  main?: Entry;
  /** A dinner's side: a cook. */
  side?: string;
  /** The ask placed this slot's main; never moved. */
  fixed?: boolean;
  /** The main is a component's cook. */
  component?: boolean;
}

interface Built {
  slots: Slot[];
  byDay: number[][];
}

function emptySlots(input: DaysInput): Built {
  const slots: Slot[] = [];
  const byDay: number[][] = [];
  for (let day = 1; day <= input.days; day++) {
    const { weekday } = dayDate(input.start, day);
    const names =
      input.weekendSlots && (weekday === "Sat" || weekday === "Sun")
        ? input.weekendSlots
        : input.slots;
    byDay.push([]);
    for (const meal of names) {
      byDay[day - 1].push(slots.length);
      slots.push({ day, meal, roles: slotRoles(meal) });
    }
  }
  return { slots, byDay };
}

/* ------------------------------------------------------------------ */
/* Scoring                                                              */
/* ------------------------------------------------------------------ */

interface Ctx {
  input: DaysInput;
  pool: Map<string, PoolDish>;
  slots: Slot[];
  byDay: number[][];
  /** Each counted dish's targets' nutrients, in `input.targets` order. */
  vectors: Map<string, number[]>;
}

/** The slug a slot's main serves (following a leftover to its cook). */
function mainSlug(ctx: Ctx, index: number, depth = 0): string | undefined {
  const entry = ctx.slots[index].main;
  if (!entry || depth > ctx.slots.length) return undefined;
  if (entry.kind === "leftover") return mainSlug(ctx, entry.of, depth + 1);
  return entry.slug;
}

function add(into: PlanNutrients, from: PlanNutrients | undefined): void {
  if (!from) return;
  for (const [key, value] of Object.entries(from) as [PlanNutrient, number][]) {
    into[key] = (into[key] ?? 0) + value;
  }
}

/** One slot's nutrients per person, and the uncounted dishes in it. */
function slotNutrients(
  ctx: Ctx,
  index: number,
): { totals: PlanNutrients; uncounted: string[] } {
  const totals: PlanNutrients = {};
  const uncounted: string[] = [];
  const count = (slug: string | undefined) => {
    if (!slug) return;
    const dish = ctx.pool.get(slug);
    if (!dish || !dish.counted) {
      uncounted.push(slug);
      return;
    }
    add(totals, dish.per);
  };
  const slot = ctx.slots[index];
  count(mainSlug(ctx, index));
  if (slot.main?.kind === "user") count(mainSlug(ctx, slot.main.of));
  count(slot.side);
  return { totals, uncounted };
}

function dayNutrients(
  ctx: Ctx,
  day: number,
): { totals: PlanNutrients; uncounted: string[] } {
  const totals: PlanNutrients = {};
  const uncounted: string[] = [];
  for (const index of ctx.byDay[day - 1]) {
    const one = slotNutrients(ctx, index);
    add(totals, one.totals);
    uncounted.push(...one.uncounted);
  }
  return { totals, uncounted };
}

/** How far `value` is outside the target, as a share of its bound (0 inside). */
function deviation(target: PlanTarget, value: number): number {
  if (target.min !== undefined && value < target.min) {
    return (target.min - value) / Math.max(target.min, 1);
  }
  if (target.max !== undefined && value > target.max) {
    return (value - target.max) / Math.max(target.max, 1);
  }
  return 0;
}

/** The cooks: each slot's cooked main and side, with how many meals eat each. */
function cookSlugs(ctx: Ctx): { slug: string; day: number }[] {
  const out: { slug: string; day: number }[] = [];
  for (const slot of ctx.slots) {
    if (slot.main && slot.main.kind !== "leftover") {
      out.push({ slug: slot.main.slug, day: slot.day });
    }
    if (slot.side) out.push({ slug: slot.side, day: slot.day });
  }
  return out;
}

/**
 * The score (lower is better), on vectors of the targets' nutrients only:
 * each day's deviation from its targets (×10), each meal's from its limits,
 * a recipe cooked again inside the no-repeat window, cooks over the
 * budget, and (where there are targets) a little for each dish nothing
 * counts.
 */
function score(ctx: Ctx): number {
  const { input, slots } = ctx;
  const width = input.targets.length;
  let total = 0;
  const slotVec = (index: number): { v: number[]; uncounted: number } => {
    const v = new Array<number>(width).fill(0);
    let uncounted = 0;
    const count = (slug: string | undefined) => {
      if (!slug) return;
      const vec = ctx.vectors.get(slug);
      if (!vec) {
        uncounted++;
        return;
      }
      for (let k = 0; k < width; k++) v[k] += vec[k];
    };
    const slot = slots[index];
    count(mainSlug(ctx, index));
    if (slot.main?.kind === "user") count(mainSlug(ctx, slot.main.of));
    count(slot.side);
    return { v, uncounted };
  };
  if (width > 0) {
    for (const indexes of ctx.byDay) {
      const day = new Array<number>(width).fill(0);
      for (const index of indexes) {
        const { v, uncounted } = slotVec(index);
        total += 0.05 * uncounted;
        for (let k = 0; k < width; k++) {
          day[k] += v[k];
          const target = input.targets[k];
          if (
            target.per === "meal" &&
            slots[index].main &&
            (!target.meal || target.meal === slots[index].meal)
          ) {
            total += deviation(target, v[k]);
          }
        }
      }
      for (let k = 0; k < width; k++) {
        const target = input.targets[k];
        if (target.per === "day") total += 10 * deviation(target, day[k]);
      }
    }
  }
  /* Repeats inside the window: a cooked recipe again within noRepeatDays. */
  const lastDay = new Map<string, number[]>();
  let cooks = 0;
  const cooked = (slug: string, day: number) => {
    cooks++;
    const days = lastDay.get(slug);
    if (!days) {
      lastDay.set(slug, [day]);
      return;
    }
    for (const other of days) {
      if (Math.abs(day - other) < input.noRepeatDays) total += 1;
    }
    days.push(day);
  };
  for (const slot of slots) {
    if (slot.main && slot.main.kind !== "leftover") {
      cooked(slot.main.slug, slot.day);
    }
    if (slot.side) cooked(slot.side, slot.day);
  }
  if (input.cookBudget !== undefined && cooks > input.cookBudget) {
    total += 0.5 * (cooks - input.cookBudget);
  }
  return total;
}

/* ------------------------------------------------------------------ */
/* Pools                                                                */
/* ------------------------------------------------------------------ */

/** The pool for a role: counted dishes first when there are targets. */
function rolePool(
  input: DaysInput,
  pool: readonly PoolDish[],
  role: PlanRole,
): PoolDish[] {
  const all = pool.filter((dish) => dish.roles.includes(role));
  if (input.targets.length === 0) return all;
  const counted = all.filter((dish) => dish.counted);
  return counted.length > 0 ? counted : all;
}

/* ------------------------------------------------------------------ */
/* The planner                                                          */
/* ------------------------------------------------------------------ */

/** Plan the days (see the module note). */
export function planDays(
  input: DaysInput,
  poolList: readonly PoolDish[],
): DaysPlan {
  const random = prng(input.seed);
  const days = Math.max(1, Math.min(PLAN_DAYS_MAX, Math.floor(input.days)));
  const people = Math.max(1, input.people);
  const plan: DaysInput = { ...input, days, people };
  const sortedPool = [...poolList].sort((a, b) =>
    a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0,
  );
  const pool = new Map(sortedPool.map((dish) => [dish.slug, dish]));
  const { slots, byDay } = emptySlots(plan);
  const vectors = new Map<string, number[]>();
  for (const dish of sortedPool) {
    if (!dish.counted) continue;
    vectors.set(
      dish.slug,
      plan.targets.map((target) => dish.per[target.nutrient] ?? 0),
    );
  }
  const ctx: Ctx = { input: plan, pool, slots, byDay, vectors };
  const shortfalls: string[] = [];
  const window = Math.max(0, plan.leftoverDays);

  /* A dish that uses a component is placed only as its user (step 1a),
   * never on its own: a chili dog without the chili. */
  const componentSlugs = new Set(plan.components.map((each) => each.slug));
  const free = sortedPool.filter(
    (dish) =>
      !(dish.uses ?? []).some((slug) => componentSlugs.has(slug)) &&
      !componentSlugs.has(dish.slug),
  );
  const pools: Record<PlanRole, PoolDish[]> = {
    breakfast: shuffled(rolePool(plan, free, "breakfast"), random),
    lunch: shuffled(rolePool(plan, free, "lunch"), random),
    dinner: shuffled(rolePool(plan, free, "dinner"), random),
    side: shuffled(rolePool(plan, free, "side"), random),
    snack: shuffled(rolePool(plan, free, "snack"), random),
  };
  const slotPool = (slot: Slot): PoolDish[] => {
    const seen = new Set<string>();
    const out: PoolDish[] = [];
    for (const role of slot.roles) {
      for (const dish of pools[role]) {
        if (seen.has(dish.slug)) continue;
        seen.add(dish.slug);
        out.push(dish);
      }
    }
    return out;
  };
  const isDinner = (slot: Slot) => slot.roles.includes("dinner");
  const firstSlot = (day: number | undefined, meal: string | undefined) => {
    const candidates = slots
      .map((slot, index) => ({ slot, index }))
      .filter(
        ({ slot }) =>
          !slot.main &&
          (day === undefined || slot.day === day) &&
          (meal === undefined
            ? isDinner(slot)
            : slot.meal.toLowerCase() === meal.toLowerCase()),
      );
    return candidates[0]?.index;
  };
  const nameOf = (slug: string) => pool.get(slug)?.name ?? slug;

  /* 1a. The components: their cook, then the dishes that use them. */
  for (const component of plan.components) {
    const at =
      firstSlot(component.day, component.meal) ??
      firstSlot(component.day, undefined) ??
      firstSlot(undefined, undefined);
    if (at === undefined) {
      shortfalls.push(`No free meal to cook ${nameOf(component.slug)} in.`);
      continue;
    }
    slots[at].main = { kind: "cook", slug: component.slug, fixed: true };
    slots[at].fixed = true;
    slots[at].component = true;
    const cookDay = slots[at].day;
    const later = slots
      .map((slot, index) => ({ slot, index }))
      .filter(
        ({ slot }) =>
          !slot.main &&
          isDinner(slot) &&
          slot.day > cookDay &&
          slot.day - cookDay <= window,
      );
    const users = shuffled(
      sortedPool.filter(
        (dish) =>
          dish.slug !== component.slug &&
          (dish.uses ?? []).includes(component.slug),
      ),
      random,
    );
    const wanted = Math.max(0, component.dishes - 1);
    let placed = 0;
    for (const { index } of later) {
      if (placed >= wanted) break;
      const user = users[placed];
      if (user) {
        slots[index].main = { kind: "user", slug: user.slug, of: at };
      } else {
        /* As a main again, with a different side (Roger's "a main with
         * different sides"). */
        slots[index].main = { kind: "leftover", of: at };
      }
      slots[index].fixed = true;
      placed++;
    }
    if (users.length < wanted) {
      shortfalls.push(
        users.length === 0
          ? `None of your recipes use ${nameOf(component.slug)}, so it comes back as a main with a different side.`
          : `Only ${users.length} of your recipes ${users.length === 1 ? "uses" : "use"} ${nameOf(component.slug)}, so it also comes back as a main with a different side.`,
      );
    }
    if (placed < wanted) {
      shortfalls.push(
        `Only ${placed + 1} dinner${placed === 0 ? "" : "s"} within ${window} days of cooking ${nameOf(component.slug)}, so it is in ${placed + 1} dish${placed === 0 ? "" : "es"}, not ${component.dishes}.`,
      );
    }
  }

  /* 1b. The fixed dishes. */
  for (const fixed of plan.fixed) {
    const at =
      firstSlot(fixed.day, fixed.meal) ?? firstSlot(undefined, fixed.meal);
    if (at === undefined) {
      shortfalls.push(`No free meal for ${nameOf(fixed.slug)}.`);
      continue;
    }
    slots[at].main = { kind: "cook", slug: fixed.slug, fixed: true };
    slots[at].fixed = true;
  }

  /* 2–4. Dinners, then leftovers, then the rest: the first of each pool not
   * used yet (else the least used), so the greedy start has variety. */
  const used = new Map<string, number>();
  for (const slot of slots) {
    if (slot.main && slot.main.kind !== "leftover") {
      used.set(slot.main.slug, (used.get(slot.main.slug) ?? 0) + 1);
    }
  }
  /**
   * The best of `list` for slot \`index\`'s main or side: each of the first
   * \`GREEDY_CANDIDATES\` tried in place and scored, the lowest kept (a tie
   * to the least used, then the pool's seeded order).
   */
  const pick = (
    index: number,
    list: readonly PoolDish[],
    part: "main" | "side",
  ): string | undefined => {
    if (list.length === 0) return undefined;
    const slot = slots[index];
    const before = part === "main" ? slot.main : slot.side;
    const unused = list.filter((dish) => !used.has(dish.slug));
    const tried = [
      ...unused,
      ...list.filter((dish) => used.has(dish.slug)),
    ].slice(0, GREEDY_CANDIDATES);
    let best: { slug: string; score: number; used: number } | undefined;
    for (const dish of tried) {
      if (part === "main") slot.main = { kind: "cook", slug: dish.slug };
      else slot.side = dish.slug;
      const now = score(ctx);
      const times = used.get(dish.slug) ?? 0;
      if (
        !best ||
        now < best.score - 1e-9 ||
        (Math.abs(now - best.score) <= 1e-9 && times < best.used)
      ) {
        best = { slug: dish.slug, score: now, used: times };
      }
    }
    if (part === "main") slot.main = before as Entry | undefined;
    else slot.side = before as string | undefined;
    used.set(best!.slug, (used.get(best!.slug) ?? 0) + 1);
    return best!.slug;
  };
  const lightMain = (slug: string | undefined) => {
    const dish = slug ? pool.get(slug) : undefined;
    return !dish?.counted || (dish.per.kcal ?? 0) < LIGHT_MAIN_KCAL;
  };
  const dinners = slots
    .map((slot, index) => ({ slot, index }))
    .filter(({ slot }) => isDinner(slot));
  for (const { slot, index } of dinners) {
    if (!slot.main) {
      const slug = pick(index, slotPool(slot), "main");
      if (slug) slot.main = { kind: "cook", slug };
    }
    const main = mainSlug(ctx, index);
    if (main && !slot.side && lightMain(main)) {
      const side = pick(
        index,
        pools.side.filter((dish) => dish.slug !== main),
        "side",
      );
      if (side) slot.side = side;
    }
  }

  /* 3. Leftovers: a cook budget turns later dinners into an earlier one's. */
  if (plan.cookBudget !== undefined) {
    const free = dinners.filter(({ slot }) => !slot.fixed);
    let cooks = cookSlugs(ctx).length;
    for (let k = free.length - 1; k >= 0 && cooks > plan.cookBudget; k--) {
      const { slot, index: at } = free[k];
      /* A dinner others already eat from stays a cook. */
      if (
        slots.some(
          (other) => other.main?.kind === "leftover" && other.main.of === at,
        )
      ) {
        continue;
      }
      const earlier = dinners.find(
        ({ slot: other, index }) =>
          other.day < slot.day &&
          slot.day - other.day <= window &&
          other.main?.kind === "cook" &&
          !dinners.some(
            ({ slot: third }) =>
              third.main?.kind === "leftover" && third.main.of === index,
          ),
      );
      if (!earlier) continue;
      cooks -= 1 + (slot.side ? 1 : 0);
      slot.main = { kind: "leftover", of: earlier.index };
      slot.side = undefined;
    }
  }
  const lunches = slots
    .map((slot, index) => ({ slot, index }))
    .filter(({ slot }) => slot.meal.toLowerCase() === "lunch");
  if (plan.leftovers || plan.cookBudget !== undefined) {
    for (const { slot } of lunches) {
      if (slot.main) continue;
      const before = dinners
        .filter(
          ({ slot: dinner }) =>
            dinner.day < slot.day &&
            slot.day - dinner.day <= window &&
            dinner.main !== undefined,
        )
        .at(-1);
      if (before) slot.main = { kind: "leftover", of: before.index };
    }
  }
  for (const [index, slot] of slots.entries()) {
    if (slot.main) continue;
    const list = slotPool(slot);
    const slug = pick(index, list, "main");
    if (slug) slot.main = { kind: "cook", slug };
    else {
      shortfalls.push(
        `No ${slot.meal} recipes to choose from, so ${dayDate(plan.start, slot.day).weekday}'s ${slot.meal} is empty.`,
      );
    }
  }

  /* 5. Local search: one move at a time, kept when the score drops — and,
   * early on, sometimes when it rises a little (a cooling schedule, seeded),
   * so the search can leave a plateau; the best plan seen is the result. */
  const snapshot = () =>
    slots.map((slot) => ({ main: slot.main, side: slot.side }));
  const restore = (saved: ReturnType<typeof snapshot>) => {
    saved.forEach((state, index) => {
      slots[index].main = state.main;
      slots[index].side = state.side;
    });
  };
  let current = score(ctx);
  let best = current;
  let bestState = snapshot();
  const movable = slots
    .map((slot, index) => ({ slot, index }))
    .filter(({ slot }) => slot.main?.kind === "cook" && !slot.fixed);
  const iterations = Math.max(0, plan.iterations ?? PLAN_ITERATIONS);
  const accept = (now: number, step: number): boolean => {
    if (now <= current) return true;
    const heat = 0.3 * (1 - step / Math.max(1, iterations));
    return heat > 0 && random() < Math.exp(-(now - current) / heat);
  };
  for (let step = 0; step < iterations && best > 0; step++) {
    const move = random();
    let undo: () => void;
    if (move < 0.55 && movable.length > 0) {
      /* Swap one dish for another of its pool. */
      const { slot } = movable[Math.floor(random() * movable.length)];
      const list = slotPool(slot);
      if (list.length < 2 || slot.main?.kind !== "cook") continue;
      const next = list[Math.floor(random() * list.length)].slug;
      const before = slot.main;
      if (next === before.slug) continue;
      slot.main = { kind: "cook", slug: next };
      undo = () => {
        slot.main = before;
      };
    } else if (move < 0.75 && movable.length > 1) {
      /* Two meals that share a role swap their dishes (leftovers follow). */
      const a = movable[Math.floor(random() * movable.length)].slot;
      const b = movable[Math.floor(random() * movable.length)].slot;
      if (a === b || !a.roles.some((role) => b.roles.includes(role))) continue;
      [a.main, b.main] = [b.main, a.main];
      undo = () => {
        [a.main, b.main] = [b.main, a.main];
      };
    } else {
      /* A side on or off, or another side. */
      if (dinners.length === 0 || pools.side.length === 0) continue;
      const { slot, index } = dinners[Math.floor(random() * dinners.length)];
      if (slot.main?.kind === "leftover" && !slot.fixed) continue;
      const before = slot.side;
      const main = mainSlug(ctx, index);
      const options = pools.side.filter((dish) => dish.slug !== main);
      slot.side =
        random() < 0.3 || options.length === 0
          ? undefined
          : options[Math.floor(random() * options.length)].slug;
      if (slot.side === before) continue;
      undo = () => {
        slot.side = before;
      };
    }
    const now = score(ctx);
    if (accept(now, step)) {
      current = now;
      if (now < best - 1e-9) {
        best = now;
        bestState = snapshot();
      }
    } else {
      undo();
    }
  }
  restore(bestState);

  /* A component eaten again as a main gets a side of its own. */
  for (const { slot } of dinners) {
    if (
      slot.main?.kind === "leftover" &&
      slot.fixed &&
      !slot.side &&
      pools.side.length > 0
    ) {
      const main = mainSlug(ctx, slots.indexOf(slot));
      const taken = new Set(
        dinners.flatMap(({ slot: other }) => (other.side ? [other.side] : [])),
      );
      const side =
        pools.side.find(
          (dish) => dish.slug !== main && !taken.has(dish.slug),
        ) ?? pools.side.find((dish) => dish.slug !== main);
      if (side) slot.side = side.slug;
    }
  }
  best = score(ctx);

  return render(ctx, best, shortfalls, pools);
}

/* ------------------------------------------------------------------ */
/* The result                                                           */
/* ------------------------------------------------------------------ */

function render(
  ctx: Ctx,
  finalScore: number,
  shortfalls: string[],
  pools: Record<PlanRole, PoolDish[]>,
): DaysPlan {
  const { input, slots, pool } = ctx;
  const people = input.people;
  const nameOf = (slug: string) => pool.get(slug)?.name ?? slug;

  /* Cook ids, in the plan's order: "c1", "c2", … */
  const cookIds = new Map<string, string>();
  const cooks: DaysCook[] = [];
  const cookOf = (index: number, part: "main" | "side"): DaysCook => {
    const key = `${index}:${part}`;
    const known = cookIds.get(key);
    if (known) return cooks.find((cook) => cook.id === known)!;
    const slot = slots[index];
    const entry = slot.main;
    const slug =
      part === "side"
        ? slot.side!
        : entry && entry.kind !== "leftover"
          ? entry.slug
          : "";
    const cook: DaysCook = {
      id: `c${cooks.length + 1}`,
      slug,
      name: nameOf(slug),
      day: slot.day,
      meal: slot.meal,
      portions: 0,
      meals: 0,
      ...(part === "main" && slot.component ? { component: true } : {}),
    };
    cookIds.set(key, cook.id);
    cooks.push(cook);
    return cook;
  };
  /* The cook a slot's main eats: its own, or its leftover's. */
  const mainCook = (index: number, depth = 0): DaysCook | undefined => {
    const entry = slots[index].main;
    if (!entry || depth > slots.length) return undefined;
    if (entry.kind === "leftover") return mainCook(entry.of, depth + 1);
    return cookOf(index, "main");
  };

  const days: DaysDay[] = [];
  for (let day = 1; day <= input.days; day++) {
    const { date, weekday } = dayDate(input.start, day);
    const meals: DaysMeal[] = [];
    for (const index of ctx.byDay[day - 1]) {
      const slot = slots[index];
      const dishes: DaysDish[] = [];
      const counted = (slug: string) => pool.get(slug)?.counted !== false;
      const entry = slot.main;
      if (entry) {
        const part = slot.roles.includes("dinner") ? "main" : "dish";
        if (entry.kind === "leftover") {
          const cook = mainCook(index)!;
          cook.portions += people;
          cook.meals += 1;
          dishes.push({
            slug: cook.slug,
            name: cook.name,
            portions: people,
            from: cook.id,
            part,
            ...(counted(cook.slug) ? {} : { uncounted: true as const }),
          });
        } else {
          const cook = cookOf(index, "main");
          cook.portions += people;
          cook.meals += 1;
          const dish: DaysDish = {
            slug: entry.slug,
            name: nameOf(entry.slug),
            portions: people,
            cook: cook.id,
            part,
            ...(counted(entry.slug) ? {} : { uncounted: true as const }),
          };
          if (entry.kind === "user") {
            const component = mainCook(entry.of);
            if (component) {
              component.portions += people;
              dish.from = component.id;
            }
          }
          dishes.push(dish);
        }
      }
      if (slot.side) {
        const cook = cookOf(index, "side");
        cook.portions += people;
        cook.meals += 1;
        dishes.push({
          slug: slot.side,
          name: nameOf(slot.side),
          portions: people,
          cook: cook.id,
          part: "side",
          ...(counted(slot.side) ? {} : { uncounted: true as const }),
        });
      }
      meals.push({ meal: slot.meal, dishes });
    }
    const { totals, uncounted } = dayNutrients(ctx, day);
    const meets: Record<string, boolean> = {};
    for (const target of input.targets) {
      if (target.per !== "day") continue;
      meets[target.id] = deviation(target, totals[target.nutrient] ?? 0) === 0;
    }
    days.push({
      day,
      date,
      weekday,
      meals,
      totals: roundTotals(totals),
      meets,
      uncounted: [...new Set(uncounted)],
    });
  }

  /* Shortfalls: each day's targets, then thin pools. */
  for (const day of days) {
    const exact = dayNutrients(ctx, day.day).totals;
    for (const target of input.targets) {
      if (target.per !== "day" || day.meets[target.id]) continue;
      const value = exact[target.nutrient] ?? 0;
      const under = target.min !== undefined && value < target.min;
      const bound = under ? target.min! : target.max!;
      shortfalls.push(
        `${day.weekday}: ${amountWords(target.nutrient, value)}, ${under ? "under" : "over"} the ${amountWords(target.nutrient, bound)} ${under ? "floor" : "ceiling"} (${target.text}).`,
      );
    }
    if (day.uncounted.length > 0 && input.targets.length > 0) {
      shortfalls.push(
        `${day.weekday}: ${day.uncounted.map(nameOf).join(", ")} ${day.uncounted.length === 1 ? "isn't" : "aren't"} counted (under ${Math.round(PLAN_COVERAGE_MIN * 100)}% of ${day.uncounted.length === 1 ? "its" : "their"} ingredients weighed), so the day's totals leave ${day.uncounted.length === 1 ? "it" : "them"} out.`,
      );
    }
  }
  for (const target of input.targets) {
    if (target.per !== "meal" || !target.meal) continue;
    const roles = slotRoles(target.meal);
    const list = pools[roles[0]];
    const meeting = list.filter(
      (dish) => deviation(target, dish.per[target.nutrient] ?? 0) === 0,
    );
    const needed = slots.filter((slot) => slot.meal === target.meal).length;
    if (meeting.length < needed) {
      const repeated = slots
        .filter(
          (slot) => slot.meal === target.meal && slot.main?.kind === "cook",
        )
        .map((slot) => (slot.main as { slug: string }).slug)
        .filter((slug, i, all) => all.indexOf(slug) !== i);
      shortfalls.push(
        `Only ${meeting.length} ${target.meal}${meeting.length === 1 ? "" : "s"} meet ${target.text}${repeated.length > 0 ? `, so ${[...new Set(repeated)].map(nameOf).join(" and ")} repeat${repeated.length === 1 ? "s" : ""}` : ""}.`,
      );
    }
  }
  /* A slot's pool smaller than its slots: some repeat. */
  const repeatsByMeal = new Map<string, Set<string>>();
  const seen = new Map<string, number>();
  for (const slot of slots) {
    if (slot.main?.kind !== "cook") continue;
    const key = slot.main.slug;
    const before = seen.get(key);
    if (before !== undefined && slot.day - before < input.noRepeatDays) {
      const set = repeatsByMeal.get(slot.meal) ?? new Set<string>();
      set.add(key);
      repeatsByMeal.set(slot.meal, set);
    }
    seen.set(key, slot.day);
  }
  const slotsOf = (meal: string) =>
    slots.filter((slot) => slot.meal === meal).length;
  for (const [meal, slugs] of repeatsByMeal) {
    const roles = slotRoles(meal);
    const size = new Set(
      roles.flatMap((role) => pools[role].map((d) => d.slug)),
    ).size;
    const names = [...slugs].map(nameOf).join(", ");
    const come = slugs.size === 1 ? "comes" : "come";
    shortfalls.push(
      size < slotsOf(meal)
        ? `Only ${size} ${meal} recipe${size === 1 ? "" : "s"} to choose from${input.targets.length > 0 ? " that can be counted" : ""}, so ${names} ${come} back.`
        : `${names} ${come} back within ${input.noRepeatDays} days: ${slugs.size === 1 ? "it fits" : "they fit"} the targets better than the other ${meal} recipes.`,
    );
  }
  return {
    days,
    cooks,
    shortfalls: [...new Set(shortfalls)],
    score: Math.round(finalScore * 1000) / 1000,
  };
}

function roundTotals(totals: PlanNutrients): PlanNutrients {
  const out: PlanNutrients = {};
  for (const [key, value] of Object.entries(totals) as [
    PlanNutrient,
    number,
  ][]) {
    out[key] =
      key === "kcal"
        ? Math.round(value / 10) * 10
        : key === "iron"
          ? Math.round(value * 10) / 10
          : Math.round(value);
  }
  return out;
}
