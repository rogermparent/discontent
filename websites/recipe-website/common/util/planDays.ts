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
 *    `LIGHT_MAIN_KCAL`, or with no counted nutrition) — and (65c, f06) a
 *    light main may take a starch beside its side (`PoolDish.starch`:
 *    rice, potatoes, bread, pasta), kept when it scores better, so a light
 *    main fills the plate instead of being cooked bigger. Never beside a
 *    main that isn't light or is a starch itself, and one starch a meal
 *    (a side that is one takes no starch beside it). Not added to a kept
 *    (pinned) meal.
 * 3. Push leftovers (De13: on unless the ask says "no leftovers"): a cook
 *    budget turns later dinners into an earlier one's; then (59c, Dc1) each
 *    lunch and dinner, in the plan's order, may eat any earlier lunch's or
 *    dinner's cook — a dinner the next lunch, or a later dinner, a lunch a
 *    later lunch — inside the window counted from that cook's day, while
 *    the cook has room (`capOf`) and its dish fits the meal: the
 *    one that scores best, or none when cooking scores better.
 * 4. Fill breakfasts, lunches left and snacks from their pools; then a
 *    batch-friendly breakfast or snack (`PoolDish.batch`) covers the same
 *    meal on the next days, min(servings ÷ people, `BATCH_DAYS_MAX`) in all.
 * 5. Local search: for a bounded number of iterations, try one move — a
 *    dish swapped for another of its slot's pool, two meals' dishes
 *    swapped, a side added, changed or taken off, a meal switched between
 *    cooked and leftovers, a leftover meal moved to another cook (59c) —
 *    and keep it when the score drops (early on a small rise too, seeded).
 *    The score (`score`): each day's normalised deviation from its targets
 *    ×10 plus `MISS_COST` a must target missed at all (a nice one: the
 *    deviation alone, 59c), each meal's from its limits, `COOK_COST` a main
 *    cooked, `REPEAT_COST` the same dish (`sameDish`) cooked twice inside
 *    the no-repeat window and `SAME_DAY_COST` eaten twice in a day, a cook
 *    feeding more meals than it keeps for, cooks over the budget — and
 *    (59c) `NICE_MISS_COST` a dish eaten that misses a nice-to-have wish,
 *    `EGG_DINNER_COST` an egg dish as a dinner, and a leftover's
 *    `LEFTOVER_SAME_MEAL_COST` (the same meal again) and
 *    `LEFTOVER_AGE_COST` (each day past the next).
 *    Then (59c) a polish: each meal tried with every dish of its pool's
 *    first `GREEDY_CANDIDATES` and every cook it may eat, and each dinner's
 *    side added, swapped or taken off, the best kept, for up to
 *    `POLISH_ROUNDS` rounds.
 * 6. A second cook of the same dish inside the window becomes leftovers of
 *    the first (while it has room), then each cook is scaled to the
 *    portions it feeds.
 * 7. (59c) Steps 1–6 run again from a new greedy start on a derived seed
 *    (`restartSeed`), up to `PLAN_RESTARTS` runs, and the lowest score is
 *    kept; after `PLAN_RESTARTS_MIN` runs a clean plan stops the rest.
 *
 * **Kind-of-dish wishes** (63f, `DaysInput.kinds`): "fish twice", "a bean
 * or lentil dinner", "lots of greens" — a quota (at least N of its meals
 * are of the kind) or a weight (every meal is asked to be), counted on each
 * meal's main (or its side, for a vegetable kind) by `PoolDish.kinds`. The
 * score costs each meal short (`KIND_SHORT_COST` 12 a must, `KIND_NICE_SHORT_COST`
 * a nice quota, `KIND_WEIGHT_COST` a nice weight); the greedy start and the
 * polish also try the dishes of a wished kind past their first
 * `GREEDY_CANDIDATES`; and each wish comes back counted (`DaysPlan.kinds`:
 * "fish: 2 of 2 dinners"), a short one as a shortfall (must) or a wish not
 * met (nice). A quota counts different dishes cooked — never a pot eaten
 * again, nor one recipe cooked twice — so "fish twice" with one fish recipe
 * is said short, not met by a repeat. A dish that keeps poorly (`PoolDish.fresh`: fish and seafood)
 * is cooked for one meal, never as leftovers.
 *
 * **Foods to use up** (R15, `PlanKindWish.food`; `planUseUp.ts` reads the
 * words and the shelf): each food is a quota of one dish that uses it, at any
 * meal, main or side, so a dish that uses two is worth two. What keeps costs
 * less than what goes off. Its report names the dishes; a named food (a must)
 * that nothing uses is a shortfall.
 *
 * **A cook's scale is capped** (65c, f06): a lunch or dinner cook feeds at
 * most `COOK_SCALE_MAX` times its recipe's servings per eater in meals
 * (a recipe for 1 feeds two people one meal, never ×4 for two meals); one
 * meal is always allowed, however many eat. A cook budget lifts it, as it
 * lifts every cap, and a servings count guessed from calories
 * (`PoolDish.servingsEstimate`) is not held to.
 *
 * **What was had lately** (72a): a dish cooked or planned in the last three
 * weeks (`PoolDish.recent`, weighed by how long ago) costs up to
 * `RECENT_COST` cooked as a lunch or a dinner and `RECENT_SIDE_COST` as a
 * side, so a week is new while the pool has other dishes. Never a dish the
 * ask named or a kept meal, nor a breakfast or a snack, which people repeat.
 *
 * **Shortfalls** come back as words, never hidden (D9): a day under or
 * over a target, a slot with too few recipes (so some repeat), a dish
 * that uses the component missing, a slot nothing fills.
 *
 * **A follow-up's rerun** (58e2): `pinned` meals (kept from the earlier
 * plan) are placed before step 1 and never moved — a kept leftover eats
 * whatever is cooked at its meal now, so "swap Tuesday's dinner" carries
 * Wednesday's lunch along; `exclude` keeps a swapped dish out; `only`
 * limits a meal to a list (the judge's "vegetarian" for that meal); `skip`
 * leaves a meal out on its day.
 *
 * **Your usual week** (`usual`, `usualWeek.ts`): what a dinner is on its
 * weekday. A night **out** cooks nothing and its day still counts, held only
 * to a target's ceiling (what is eaten out is not known). A **leftovers**
 * night eats an earlier cook, at `USUAL_MISS_COST` when it doesn't. A
 * **dish** night is planned from its own list, whatever those recipes' roles
 * (a pizza, a soup), and freely when nothing on the list is left. The ask
 * wins: a dish it placed, a kept meal or a meal's own list sets the night
 * aside, and a dish named with no day goes to a free night first. Each night
 * comes back said (`DaysPlan.usual`).
 *
 * Pure, and safe in the browser.
 */
import { amountWords, type PlanNutrient } from "./planAmounts";
import { dishWords, sameDish } from "./dishNames";
import { COUNTED_COVERAGE_MIN } from "./servings";

export { SAME_DISH_JACCARD, dishWords, sameDish } from "./dishNames";

export { amountWords, type PlanNutrient };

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
  /**
   * 59c (Dc4): must (absent) — a miss costs `MISS_COST` on top of its
   * deviation and is a shortfall; nice — the deviation alone is weighed,
   * and a miss is said as a wish not met (`DaysPlan.unmet`).
   */
  kind?: "must" | "nice";
  /**
   * 60a review: the planner's own default (59c's 2,000 kcal, 60a's share of
   * a one-meal plan), no one's ask: a plan whose every target is one says
   * an uncounted dish as a wish not met, never a shortfall.
   */
  by?: "default";
}

/** 59c: a nice-to-have wish a pool dish may miss (`PoolDish.misses`). */
export interface PlanNiceWish {
  id: string;
  text: string;
}

/**
 * 63f: a kind-of-dish wish over the plan's meals ("fish twice", "a bean or
 * lentil dinner", "lots of greens"; `planKinds.ts` reads the words). With a
 * `count`, a quota: at least that many **different dishes of the kind are
 * cooked** at its meals — a pot eaten again is one, and so is one recipe
 * cooked twice (`sameDish`). With none, a weight: every one of its meals is
 * asked to be of the kind. Its meals are the `meal` named (`kindWishCovers`:
 * a breakfast wish covers brunch), else the lunches and dinners (eggs: the
 * breakfasts too). A meal is of the kind when its main is (`PoolDish.kinds`)
 * — or, for `part: "any"`, its side; for `part: "all"` (vegetarian), its
 * main and its side both.
 */
export interface PlanKindWish {
  /** The wish's id. */
  id: string;
  /** The wish's words, for the report. */
  text: string;
  /** The kind as said ("fish", "bean or lentil", "greens"). */
  label: string;
  /** The kinds a dish may be (any of them). */
  kinds: string[];
  count?: number;
  /** "Once or twice": this many more than `count` are hoped for (weighed as nice). */
  more?: number;
  meal?: string;
  part: "main" | "any" | "all";
  /**
   * R15: a food to use up, not a kind of dish: a quota of one dish that uses
   * it, at any meal. `weight` scales its cost (a food that keeps is worth
   * less), `wish` is the wish it came from. Its report lists the dishes, and
   * says nothing among the shortfalls.
   */
  food?: { wish: string; weight: number };
  /** Must (absent): a miss costs `KIND_SHORT_COST` a meal and is a shortfall; nice: weighed. */
  kind?: "must" | "nice";
}

/** 63f: is the meal `meal` ("Dinner", "brunch") one of kind wish `wish`'s? */
export function kindWishCovers(
  wish: Pick<PlanKindWish, "meal" | "kinds" | "food">,
  meal: string,
): boolean {
  if (wish.food) return true;
  const name = meal.toLowerCase();
  const roles = slotRoles(meal);
  if (wish.meal) {
    return name === wish.meal || roles.includes(wish.meal as PlanRole);
  }
  const main = name === "lunch" || roles.includes("dinner");
  /* "Eggs twice" may be a breakfast. */
  return main || (wish.kinds.includes("eggs") && roles.includes("breakfast"));
}

/** 63f: how a kind wish came out, for the answer ("fish: 2 of 2 dinners"). */
export interface PlanKindReport {
  id: string;
  text: string;
  label: string;
  /**
   * A quota: the different dishes of the kind cooked at its meals. A
   * weight: its meals that are of the kind.
   */
  met: number;
  /** The meals that count (a follow-up keeps them, and frees others). */
  cells: PlanCell[];
  /** A quota's number (held to the meals there are); absent for a weight. */
  wanted?: number;
  /** How many meals it is over. */
  of: number;
  /** "dinner", or "meal" when it is over lunches and dinners. */
  meal: string;
  /** Where it is met ("Mon", "Thu lunch"; "Mon 14" past a week). */
  where: string[];
  kind: "must" | "nice";
  /** Met: a quota reached; a weight on at least half its meals (a must: all). */
  ok: boolean;
  /**
   * R15: a food to use up: every dish cooked that uses it, and how many
   * dishes the plan could have chosen that do.
   */
  food?: {
    wish: string;
    dishes: { slug: string; name: string; where: string }[];
    fitting: number;
  };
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

/** One meal of a plan: its day (1-based) and slot. */
export interface PlanCell {
  day: number;
  meal: string;
}

/**
 * 58e2: a meal kept from an earlier plan (a follow-up reruns the plan with
 * every meal it doesn't touch pinned), placed as it was and never moved:
 * a cook of `cook` (a component's when `component`), leftovers of the
 * meal at `leftoverOf` — whatever is cooked there now — or `user`, a dish
 * cooked that eats a portion of the component cooked at `of`.
 */
export interface PlanPin extends PlanCell {
  main:
    | { cook: string; component?: true }
    | { leftoverOf: PlanCell }
    | { user: string; of: PlanCell };
  side?: string;
  /** 65c: a light main's starch, beside its side. */
  starch?: string;
}

/** 58e2: a meal whose dishes come only from `slugs` ("make Thursday vegetarian"). */
export interface PlanOnly extends PlanCell {
  slugs: string[];
}

/** A usual night (`usualWeek.ts`): what a meal is on its weekday. */
export interface PlanUsualNight extends PlanCell {
  /** The line as written ("tacos"). */
  text: string;
  /** Eaten out, an earlier cook again, or one of `slugs`. */
  is: "out" | "leftovers" | "dish";
  slugs?: string[];
}

/** How a usual night came out (`usualReportLine` says it). */
export interface PlanUsualReport extends PlanCell {
  weekday: string;
  text: string;
  /** Eaten out; met; set aside for what the ask said; or not met. */
  how: "out" | "met" | "asked" | "short";
  /** What is eaten, by name. */
  dish?: string;
  /** Why it is not met, a sentence. */
  why?: string;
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
  /**
   * Leftovers (D8's multi-day meals; De13: on unless the ask says "no
   * leftovers"): a lunch or dinner may eat an earlier lunch's or dinner's
   * cook (59c), a batch breakfast or snack covers the next days' same
   * meal, and the search may switch a meal between cooked and leftovers.
   */
  leftovers: boolean;
  /** At most this many days after its cook a leftover is eaten (4). */
  leftoverDays: number;
  /** At most this many cooks in the plan, when asked. */
  cookBudget?: number;
  /**
   * 60a (Da3): the most meals one lunch or dinner cook feeds, 2–4
   * (`MEALS_PER_COOK_DEFAULT` 3 when absent); past two only when its
   * recipe makes enough servings (`mainCookCap`). A cook budget lifts it.
   */
  mealsPerCook?: number;
  /** No recipe cooked twice within this many days (leftovers aside). */
  noRepeatDays: number;
  seed: number;
  /** The local search's moves, at most (`PLAN_ITERATIONS`). */
  iterations?: number;
  /** 58e2: meals kept from an earlier plan, as they were. */
  pinned?: PlanPin[];
  /** 58e2: recipes no other meal may take (a dish swapped out). */
  exclude?: string[];
  /** 58e2: meals whose dishes come only from a list (a swap "for something vegetarian"). */
  only?: PlanOnly[];
  /** 58e2: meals left out on their day ("I'm skipping lunch on Friday"). */
  skip?: PlanCell[];
  /**
   * 59c (Dc5): the nice-to-have diet and ingredient wishes, which a dish's
   * `misses` names: weighed, never a filter, and said when not met.
   */
  nice?: PlanNiceWish[];
  /** 63f: the kind-of-dish wishes: quotas and weights over the meals. */
  kinds?: PlanKindWish[];
  /** Your usual week, on the plan's days. */
  usual?: PlanUsualNight[];
}

/** The roles a pool dish can fill. */
export type PlanRole = "breakfast" | "lunch" | "dinner" | "side" | "snack";

/** 72a: when a dish was last cooked, or planned. */
export interface RecentDish {
  /** `YYYY-MM-DD`. */
  date: string;
  how: "made" | "planned";
  /** 1, just cooked, fading toward 0. */
  weight: number;
}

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
  /**
   * 68s (f03): `servings` is its yield read as counted pieces
   * (`countedPieces`: "36 cookies", never a whole pie or pan): its cook is
   * never scaled under 1×.
   */
  pieces?: true;
  /** The component slugs its lines name or link. */
  uses?: string[];
  /**
   * Keeps for days and is good again (De14): a breakfast or snack made once
   * can cover the same meal on the next days (`planPoolDish` decides).
   */
  batch?: true;
  /**
   * 59c (Dc2): an egg dish that is no main, side or dessert (De9) — a
   * breakfast, and a dinner too, at `EGG_DINNER_COST`: a main comes first.
   */
  eggs?: true;
  /** 59c (Dc5): the nice wishes (`DaysInput.nice` ids) the judge says it misses. */
  misses?: string[];
  /**
   * 63f: the kinds the dish is (`dishKinds`): its main-ingredient tags
   * ("seafood", "beans"), narrower words ("salmon", "lentil") and "greens".
   */
  kinds?: string[];
  /**
   * 63f: keeps poorly (fish and seafood): cooked for the meal that eats
   * it, never planned as leftovers — its cook feeds one meal.
   */
  fresh?: true;
  /**
   * 65c (f06): a starch — rice, potatoes, bread, pasta, grains. A side that
   * is one may go beside a light main as its starch; a main that is one
   * takes none.
   */
  starch?: true;
  /**
   * 65c: its servings are a guess from its calories (no yield read, no
   * page label to divide by): the scale cap doesn't hold it to them.
   */
  servingsEstimate?: true;
  /**
   * 65c (f07): nutrients its numbers don't count — counted by a page label
   * that doesn't state them. A plan with a target on one of them takes the
   * dish as uncounted.
   */
  uncountedFor?: PlanNutrient[];
  /**
   * 65c (f06): no yield, so its servings are the page's — its counted
   * calories over the page's kcal a serving — not `from`, worked out at
   * ~550 a main. Said in the plan's notes.
   */
  pageServings?: { from: number; page: number };
  /**
   * 65c (f07): under-weighed — its worked-out kcal a serving (`weighed`)
   * far under its page label's (`page`) — so it counts by the page's
   * label. Said in the plan's notes.
   */
  pageLabel?: { weighed: number; page: number };
  /** 72a: had lately: cooked again only when little else fits. */
  recent?: RecentDish;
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
  /**
   * Each daily target's id: met or not. Left out on a day with a meal out,
   * whose total is not all of it, unless it is over already.
   */
  meets: Record<string, boolean>;
  /** The meals eaten out: nothing is cooked for them. */
  out?: string[];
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
  /** A batch breakfast or snack (De14): made whole, eaten over several days. */
  batch?: true;
}

export interface DaysPlan {
  days: DaysDay[];
  cooks: DaysCook[];
  /** A must target missed, a thin pool, a component with too few users. */
  shortfalls: string[];
  /** 59c: a nice-to-have target or wish the plan doesn't meet, said. */
  unmet?: string[];
  /** 63f: each kind-of-dish wish, met or not ("fish: 2 of 2 dinners"). */
  kinds?: PlanKindReport[];
  /** 63f: what the count took as said (a dish counted toward two wishes). */
  kindNotes?: string[];
  /** Your usual week's nights, each met, set aside or not. */
  usual?: PlanUsualReport[];
  score: number;
  /** 59c: how many runs the planner made (`PLAN_RESTARTS`, stopped when clean). */
  runs?: number;
}

/** A dish under this many kcal a serving is a light main: it gets a side (and, 65c, may take a starch). */
export const LIGHT_MAIN_KCAL = 450;
/**
 * 65c (f06): a lunch or dinner cook feeds at most this many times its
 * servings per eater in meals (`scaleCap`): about a doubled recipe.
 */
export const COOK_SCALE_MAX = 2;
/** Coverage by weight a dish needs to count toward targets (D: 60%). */
export const PLAN_COVERAGE_MIN = COUNTED_COVERAGE_MIN;
/** "About 2,000 kcal" is between ±5% (D9). */
export const PLAN_ABOUT = 0.05;
/** The local search's moves, a run. */
export const PLAN_ITERATIONS = 3000;
/**
 * 59c: the planner's runs at most — each from its own greedy start, on a
 * seed derived from the ask's (`restartSeed`), searched and polished; the
 * best score is kept. Deterministic: no clock decides how many run.
 */
export const PLAN_RESTARTS = 6;
/** 59c: the runs always made before a clean plan (`clean`) stops the rest. */
export const PLAN_RESTARTS_MIN = 2;
/** 59c: past this many ms the planner says so in the log (it never stops for time). */
export const PLAN_SLOW_MS = 3000;
/** How many of a pool the greedy start scores for each slot. */
export const GREEDY_CANDIDATES = 40;
/** 59c: the polish after the search, at most this many rounds. */
export const POLISH_ROUNDS = 3;
/** The most days a plan spans. */
export const PLAN_DAYS_MAX = 14;
/** A main cooked costs this much in the score (De15): fewer cooks, real life. */
export const COOK_COST = 0.25;
/** The same dish cooked twice inside the no-repeat window (De16). */
export const REPEAT_COST = 3;
/** The same dish eaten twice in one day (De16). */
export const SAME_DAY_COST = 5;
/** A day's target missed at all, on top of its deviation: targets win (De15). */
export const MISS_COST = 2;
/** Each meal a cook feeds past what it keeps for. */
export const OVER_CAP_COST = 3;
/**
 * 59c (Dc4): a nice-to-have target's deviation (a day's, or a meal's for a
 * per-meal one) weighs this much — as a must's does, but with no
 * `MISS_COST` on top.
 */
export const NICE_WEIGHT = 10;
/** 59c (Dc5): each meal eating a dish that misses a nice-to-have wish. */
export const NICE_MISS_COST = 1;
/** 59c (Dc2): an egg dish (no main) as a dinner: more than a cook, so a main comes first. */
export const EGG_DINNER_COST = 0.5;
/**
 * 59c (Dc1): a lunch or dinner of leftovers eaten at the same meal it was
 * cooked for (the same dinner two nights) — variety: under `COOK_COST`, so
 * a dinner still feeds a later dinner when that saves a cook, and the next
 * lunch when there is one.
 */
export const LEFTOVER_SAME_MEAL_COST = 0.1;
/** 59c (Dc1): a lunch or dinner of leftovers, each day past the day after its cook. */
export const LEFTOVER_AGE_COST = 0.02;
/** A dinner (or lunch) cook feeds its own meal and one more: a later lunch or dinner (59c). */
export const DINNER_MEALS_MAX = 2;
/**
 * 59c: a lunch or dinner cook whose recipe makes at least this many meals'
 * servings (`servings` ≥ 3 × people) may feed this many meals.
 */
export const BIG_COOK_MEALS_MAX = 3;
/**
 * 60a (Da3, Roger's c01): how many meals one lunch or dinner cook may feed
 * at most, from Settings › My days or the ask ("cook once, eat three
 * times"): 2 to 4, and 3 when nothing says — 59c's cap, so a plan that
 * sets nothing plans as before.
 */
export const MEALS_PER_COOK_MIN = 2;
export const MEALS_PER_COOK_MAX = 4;
export const MEALS_PER_COOK_DEFAULT = BIG_COOK_MEALS_MAX;
/**
 * 59c: each meal a lunch or dinner cook feeds past `DINNER_MEALS_MAX` —
 * more than `LEFTOVER_SAME_MEAL_COST`, so the same dinner a third night
 * (0.1 + 0.15) never beats a cook (0.25) on its own, while a third meal
 * elsewhere (dinner, lunch, a later lunch) does when it saves one.
 */
export const LEFTOVER_THIRD_MEAL_COST = 0.15;
/**
 * 63f: each meal a must kind wish is short of its quota (or, for a must
 * weight, each meal not of the kind) — more than a repeat, a same-day
 * repeat, or one meal as far off a nice calorie target as a meal can be
 * (`NICE_WEIGHT` × 1, with nothing counted), so a quota is met whenever the
 * pool can meet it: a 130 kcal garlic shrimp is taken on its own, before
 * the search finds it a side.
 */
export const KIND_SHORT_COST = 12;
/** 63f: each meal a nice-to-have quota is short. */
export const KIND_NICE_SHORT_COST = 1;
/**
 * 63f: each meal not of a nice-to-have weight's kind ("lots of greens"):
 * two cooks' worth, so a greens side is added or a main swapped when the
 * calories allow.
 */
export const KIND_WEIGHT_COST = 0.5;
/** 63f: how many dishes of a wished kind the greedy start and the polish try past their first. */
export const KIND_CANDIDATES = 40;
/**
 * 72a: a lunch or dinner cooked from a dish had lately (`PoolDish.recent`),
 * times its weight — more than a cook, a wish weighed or a day a little off
 * a nice target, so a week is new while the pool has other dishes; under a
 * must target well missed or `KIND_SHORT_COST`, so "fish twice" is still
 * met with two fish recipes.
 */
export const RECENT_COST = 3;
/** 72a: a side had lately, times its weight: rice may come round again. */
export const RECENT_SIDE_COST = 1;
/** A usual leftovers night that cooks: as a must kind wish is short. */
export const USUAL_MISS_COST = 12;
/** A batch breakfast or snack covers at most this many days (De14). */
export const BATCH_DAYS_MAX = 4;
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

/* ------------------------------------------------------------------ */
/* Same dish (De17)                                                     */
/* ------------------------------------------------------------------ */

/** Each pool dish's same-dish key: the first slug (sorted) of its dish. */
function dishKeys(pool: readonly PoolDish[]): Map<string, string> {
  const words = pool.map((dish) => dishWords(dish.name));
  const parent = pool.map((_, index) => index);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  /* Only names that share a word can match: an index by word. */
  const byWord = new Map<string, number[]>();
  words.forEach((set, index) => {
    for (const word of set) {
      byWord.set(word, [...(byWord.get(word) ?? []), index]);
    }
  });
  const tried = new Set<string>();
  for (const list of byWord.values()) {
    if (list.length > 60) continue; /* "chicken": too common to decide alone. */
    for (let a = 0; a < list.length; a++) {
      for (let b = a + 1; b < list.length; b++) {
        const pair = `${list[a]}:${list[b]}`;
        if (tried.has(pair)) continue;
        tried.add(pair);
        if (sameDish(pool[list[a]].name, pool[list[b]].name)) {
          const ra = find(list[a]);
          const rb = find(list[b]);
          if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
        }
      }
    }
  }
  return new Map(
    pool.map((dish, index) => [dish.slug, pool[find(index)].slug]),
  );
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
  /** 65c: a light main's starch, beside its side: a cook. */
  starch?: string;
  /** The ask placed this slot's main; never moved. */
  fixed?: boolean;
  /** The main is a component's cook. */
  component?: boolean;
  /** 58e2: kept from an earlier plan: its main and side never change. */
  pinned?: boolean;
  /** 58e2: its dishes come only from these. */
  only?: Set<string>;
  /** Your usual night here. */
  usual?: PlanUsualNight;
  /**
   * `only` is the usual night's: its main comes from the list whatever the
   * dishes' roles, and its sides are free.
   */
  usualOnly?: boolean;
}

const sameCell = (slot: PlanCell, cell: PlanCell) =>
  slot.day === cell.day && slot.meal.toLowerCase() === cell.meal.toLowerCase();

/**
 * The usual nights eaten out that this plan holds: none where the ask, or a
 * plan before it, put something at that meal.
 */
function nightsOut(input: DaysInput): PlanUsualNight[] {
  return (input.usual ?? []).filter(
    (night) =>
      night.is === "out" &&
      ![...(input.pinned ?? []), ...(input.only ?? [])].some((cell) =>
        sameCell(night, cell),
      ) &&
      ![...input.fixed, ...input.components].some(
        (placed) =>
          placed.day === night.day &&
          (placed.meal === undefined ||
            placed.meal.toLowerCase() === night.meal.toLowerCase()),
      ),
  );
}

interface Built {
  slots: Slot[];
  byDay: number[][];
  /** The usual nights eaten out, of the meals the plan has. */
  out: PlanUsualNight[];
}

function emptySlots(input: DaysInput): Built {
  const slots: Slot[] = [];
  const byDay: number[][] = [];
  const nights = nightsOut(input);
  const out: PlanUsualNight[] = [];
  for (let day = 1; day <= input.days; day++) {
    const { weekday } = dayDate(input.start, day);
    const names =
      input.weekendSlots && (weekday === "Sat" || weekday === "Sun")
        ? input.weekendSlots
        : input.slots;
    byDay.push([]);
    for (const meal of names) {
      if (
        input.skip?.some(
          (cell) =>
            cell.day === day && cell.meal.toLowerCase() === meal.toLowerCase(),
        )
      ) {
        continue;
      }
      const eatenOut = nights.find((night) => sameCell(night, { day, meal }));
      if (eatenOut) {
        out.push({ ...eatenOut, meal });
        continue;
      }
      const usual = input.usual?.find((night) =>
        sameCell(night, { day, meal }),
      );
      byDay[day - 1].push(slots.length);
      slots.push({
        day,
        meal,
        roles: slotRoles(meal),
        ...(usual ? { usual } : {}),
      });
    }
  }
  return { slots, byDay, out };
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
  /** Each dish's same-dish key (De17). */
  keys: Map<string, string>;
  /** 63f: each dish's kind wishes met, in `input.kinds` order. */
  kindHas: Map<string, boolean[]>;
  /** 63f: each kind wish's slots (`kindSlots`), found once. */
  kindOver?: number[][];
  /** The usual nights eaten out. */
  out: PlanUsualNight[];
  /** The days with one. */
  outDays: ReadonlySet<number>;
}

/** The slot whose cook a slot's main eats: itself, or its leftover's root. */
function rootIndex(ctx: Ctx, index: number, depth = 0): number | undefined {
  const entry = ctx.slots[index].main;
  if (!entry || depth > ctx.slots.length) return undefined;
  if (entry.kind === "leftover") return rootIndex(ctx, entry.of, depth + 1);
  return index;
}

/** The slug a slot's main serves (following a leftover to its cook). */
function mainSlug(ctx: Ctx, index: number): string | undefined {
  const root = rootIndex(ctx, index);
  const entry = root === undefined ? undefined : ctx.slots[root].main;
  return entry && entry.kind !== "leftover" ? entry.slug : undefined;
}

/**
 * The component a slot's main uses, when its cook is a component's user —
 * leftovers of the chili mac carry the chili too (De2).
 */
function componentSlug(ctx: Ctx, index: number): string | undefined {
  const root = rootIndex(ctx, index);
  const entry = root === undefined ? undefined : ctx.slots[root].main;
  return entry?.kind === "user" ? mainSlug(ctx, entry.of) : undefined;
}

function add(into: PlanNutrients, from: PlanNutrients | undefined): void {
  if (!from) return;
  for (const [key, value] of Object.entries(from) as [PlanNutrient, number][]) {
    into[key] = (into[key] ?? 0) + value;
  }
}

/** 65c: a slot's sides — its side, and a light main's starch. */
function sidesOf(slot: Slot): string[] {
  const out: string[] = [];
  if (slot.side) out.push(slot.side);
  if (slot.starch) out.push(slot.starch);
  return out;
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
  count(mainSlug(ctx, index));
  count(componentSlug(ctx, index));
  for (const slug of sidesOf(ctx.slots[index])) count(slug);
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

/**
 * A day's deviation from a daily target. With a meal out the day's total is
 * not all that is eaten, so only going over counts.
 */
function dayDeviation(
  ctx: Pick<Ctx, "outDays">,
  target: PlanTarget,
  day: number,
  value: number,
): number {
  return ctx.outDays.has(day) &&
    (target.max === undefined || value <= target.max)
    ? 0
    : deviation(target, value);
}

const isBatchMeal = (slot: Slot) =>
  !slot.roles.includes("dinner") && slot.meal.toLowerCase() !== "lunch";

/**
 * 60a (Da3): how many meals a lunch or dinner cook of `dish` may feed — at
 * most `input.mealsPerCook` (2–4; `MEALS_PER_COOK_DEFAULT` 3 when unset),
 * and past `DINNER_MEALS_MAX` only as many as its recipe makes servings
 * for (servings ≥ meals × people: 59c's `BIG_COOK_MEALS_MAX` check, for any
 * cap). The default plans as 59c did: two meals, or three when the recipe
 * makes three meals' servings.
 */
export function mainCookCap(
  input: Pick<DaysInput, "mealsPerCook" | "people">,
  dish: Pick<PoolDish, "servings"> | undefined,
): number {
  const most = mealsPerCookOf(input.mealsPerCook);
  if (most <= DINNER_MEALS_MAX || !dish)
    return Math.min(most, DINNER_MEALS_MAX);
  const people = Math.max(1, input.people);
  const fed = Math.floor(dish.servings / people);
  return Math.max(DINNER_MEALS_MAX, Math.min(most, fed));
}

/**
 * 65c (f06): the most meals a lunch or dinner cook of `dish` may feed by
 * its scale — `COOK_SCALE_MAX` times its servings per eater, at least one
 * meal: a recipe for 1 feeds two people one meal (scale 2), a recipe for
 * 3 two meals (scale 4/3), and one meal for six from a recipe for 2 is
 * still a meal (scale 3). Not on servings guessed from calories
 * (`servingsEstimate`).
 */
export function scaleCap(
  input: Pick<DaysInput, "people">,
  dish: Pick<PoolDish, "servings" | "servingsEstimate"> | undefined,
): number {
  /* A guessed count (no yield, no page label) is no recipe's to hold to. */
  if (!dish || !(dish.servings > 0) || dish.servingsEstimate) {
    return Number.POSITIVE_INFINITY;
  }
  const people = Math.max(1, input.people);
  return Math.max(1, Math.floor((COOK_SCALE_MAX * dish.servings) / people));
}

/** 60a: a cap as the planner holds it — a whole number from 2 to 4, else the default 3. */
export function mealsPerCookOf(value: number | undefined): number {
  return value === undefined || !Number.isFinite(value)
    ? MEALS_PER_COOK_DEFAULT
    : Math.max(
        MEALS_PER_COOK_MIN,
        Math.min(MEALS_PER_COOK_MAX, Math.floor(value)),
      );
}

/**
 * How many meals the cook at slot `index` keeps for: under a cook budget,
 * every meal in the window; a component's, the mains the ask placed it in
 * and one lunch more; a dinner or lunch, its own and one more
 * (`DINNER_MEALS_MAX`), or (59c) more when its recipe makes those meals'
 * servings, up to the plan's cap (60a, `mainCookCap`), and (65c) never past
 * its scale cap (`scaleCap`); a batch breakfast or
 * snack, min(servings ÷ people, `BATCH_DAYS_MAX`) (De14); else just its own.
 */
function capOf(ctx: Ctx, index: number): number {
  const slot = ctx.slots[index];
  if (ctx.input.cookBudget !== undefined) return Number.POSITIVE_INFINITY;
  if (slot.component) {
    const again = ctx.slots.filter(
      (other) =>
        other.fixed &&
        other.main?.kind === "leftover" &&
        other.main.of === index,
    ).length;
    return DINNER_MEALS_MAX + again;
  }
  const entry = slot.main;
  const dish =
    entry && entry.kind !== "leftover" ? ctx.pool.get(entry.slug) : undefined;
  /* 63f: fish and seafood are cooked for the meal that eats them — but a
   * meal kept from an earlier plan that eats one is that plan's history,
   * never a cost on every score. */
  if (dish?.fresh) {
    return (
      1 +
      ctx.slots.filter(
        (other) =>
          other.pinned &&
          other.main?.kind === "leftover" &&
          other.main.of === index,
      ).length
    );
  }
  if (!isBatchMeal(slot)) {
    return Math.min(mainCookCap(ctx.input, dish), scaleCap(ctx.input, dish));
  }
  if (!dish?.batch) return 1;
  return Math.max(
    1,
    Math.min(BATCH_DAYS_MAX, Math.floor(dish.servings / ctx.input.people)),
  );
}

/** How many meals eat each cook slot's main (its own included). */
function mealsByRoot(ctx: Ctx): Map<number, number> {
  const out = new Map<number, number>();
  ctx.slots.forEach((slot, index) => {
    if (!slot.main) return;
    const root = rootIndex(ctx, index);
    if (root !== undefined) out.set(root, (out.get(root) ?? 0) + 1);
  });
  return out;
}

/** Lunch or dinner: a main meal, where any earlier main meal's leftovers may go (59c). */
const isMainMeal = (slot: Slot) => !isBatchMeal(slot);

/**
 * 59c: one meal's own costs — each dish eaten that misses a nice-to-have
 * wish (Dc5), an egg dish as a dinner (Dc2), and a lunch or dinner of
 * leftovers eaten at the meal it was cooked for or days later (Dc1).
 */
function mealCosts(ctx: Ctx, index: number): number {
  const slot = ctx.slots[index];
  if (!slot.main) return 0;
  let total = 0;
  const main = mainSlug(ctx, index);
  for (const slug of [main, componentSlug(ctx, index), ...sidesOf(slot)]) {
    const misses = slug ? ctx.pool.get(slug)?.misses : undefined;
    if (misses) total += NICE_MISS_COST * misses.length;
  }
  if (main && slot.roles.includes("dinner") && ctx.pool.get(main)?.eggs) {
    total += EGG_DINNER_COST;
  }
  if (slot.main.kind === "leftover" && isMainMeal(slot)) {
    const root = rootIndex(ctx, index);
    if (root !== undefined) {
      const cook = ctx.slots[root];
      if (cook.meal.toLowerCase() === slot.meal.toLowerCase()) {
        total += LEFTOVER_SAME_MEAL_COST;
      }
      total += LEFTOVER_AGE_COST * Math.max(0, slot.day - cook.day - 1);
    }
  }
  return total;
}

/** 63f: the slots a kind wish is over (`kindWishCovers`). */
function kindSlots(ctx: Ctx, wish: PlanKindWish): number[] {
  const out: number[] = [];
  ctx.slots.forEach((slot, index) => {
    if (kindWishCovers(wish, slot.meal)) out.push(index);
  });
  return out;
}

/**
 * 63f: is slot `index`'s meal of kind wish `k` — its main; or (`part:
 * "any"`) its side; or (`part: "all"`) its main and its side both?
 */
function slotIsKind(ctx: Ctx, index: number, k: number): boolean {
  const part = ctx.input.kinds?.[k].part;
  const main = mainSlug(ctx, index);
  const sides = sidesOf(ctx.slots[index]);
  const mainIs = main !== undefined && ctx.kindHas.get(main)?.[k] === true;
  const isKind = (slug: string) => ctx.kindHas.get(slug)?.[k] === true;
  if (part === "all") return mainIs && sides.every(isKind);
  return mainIs || (part === "any" && sides.some(isKind));
}

/**
 * 63f: what a kind wish has, and what it wants. A weight: its meals of the
 * kind, of all its meals. A quota: the meals where a dish of the kind is
 * **cooked** that no earlier one cooked (by `sameDish`) — leftovers and a
 * recipe cooked again add nothing — of its number (`hoped`: with "once or
 * twice"'s second).
 */
function kindCount(
  ctx: Ctx,
  k: number,
  over: readonly number[],
): { met: number[]; wanted: number; hoped: number } {
  const wish = ctx.input.kinds![k];
  if (wish.count === undefined) {
    const met = over.filter(
      (index) =>
        ctx.slots[index].main !== undefined && slotIsKind(ctx, index, k),
    );
    return { met, wanted: over.length, hoped: over.length };
  }
  const seen = new Set<string>();
  const fresh = (slug: string | undefined): boolean => {
    if (!slug || !ctx.kindHas.get(slug)?.[k]) return false;
    const key = ctx.keys.get(slug) ?? slug;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  };
  const met: number[] = [];
  for (const index of over) {
    const slot = ctx.slots[index];
    const entry = slot.main;
    if (!entry) continue;
    let hit = false;
    if (entry.kind !== "leftover") {
      hit =
        wish.part === "all"
          ? slotIsKind(ctx, index, k) && fresh(entry.slug)
          : fresh(entry.slug);
    }
    /* A side is cooked for its meal, whatever the main. */
    if (!hit && wish.part === "any") hit = sidesOf(slot).some(fresh);
    if (hit) met.push(index);
  }
  const wanted = Math.min(wish.count, over.length);
  return {
    met,
    wanted,
    hoped: Math.min(wish.count + (wish.more ?? 0), over.length),
  };
}

/** 63f: each kind wish's slots, found once a run. */
function kindOvers(ctx: Ctx): number[][] {
  return (ctx.kindOver ??= (ctx.input.kinds ?? []).map((wish) =>
    kindSlots(ctx, wish),
  ));
}

/** 63f: the kind wishes' cost: each meal a quota is short, or a weight's meal is not of the kind. */
function kindCosts(ctx: Ctx): number {
  const kinds = ctx.input.kinds;
  if (!kinds || kinds.length === 0) return 0;
  const overs = kindOvers(ctx);
  let total = 0;
  kinds.forEach((wish, k) => {
    const { met, wanted, hoped } = kindCount(ctx, k, overs[k]);
    const short = Math.max(0, wanted - met.length);
    total +=
      short *
      (wish.food?.weight ?? 1) *
      (wish.kind !== "nice"
        ? KIND_SHORT_COST
        : wish.count !== undefined
          ? KIND_NICE_SHORT_COST
          : KIND_WEIGHT_COST);
    /* "Once or twice": the second is weighed, never held. */
    total +=
      KIND_NICE_SHORT_COST * Math.max(0, hoped - Math.max(wanted, met.length));
  });
  return total;
}

/**
 * The score (lower is better), on vectors of the targets' nutrients only
 * (see the module note's step 5).
 */
function score(ctx: Ctx): number {
  const { input, slots } = ctx;
  const width = input.targets.length;
  let total = kindCosts(ctx);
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
    count(mainSlug(ctx, index));
    count(componentSlug(ctx, index));
    for (const slug of sidesOf(slots[index])) count(slug);
    return { v, uncounted };
  };
  const keyOf = (slug: string) => ctx.keys.get(slug) ?? slug;
  const recentWeight = (slug: string) =>
    ctx.pool.get(slug)?.recent?.weight ?? 0;
  for (const [at, indexes] of ctx.byDay.entries()) {
    const day = new Array<number>(width).fill(0);
    const eaten = new Set<string>();
    for (const index of indexes) {
      /* The same dish twice in one day (De16). */
      for (const slug of [mainSlug(ctx, index), ...sidesOf(slots[index])]) {
        if (!slug) continue;
        const key = keyOf(slug);
        if (eaten.has(key)) total += SAME_DAY_COST;
        eaten.add(key);
      }
      total += mealCosts(ctx, index);
      if (width === 0) continue;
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
          /* 59c (Dc4): a per-meal target weighs each meal as a daily one
           * weighs a day — a must's miss `MISS_COST` on top. Before 59c a
           * per-meal must weighed its deviation alone (1×), under a cook. */
          const off = deviation(target, v[k]);
          if (off > 0) {
            total +=
              target.kind === "nice" ? NICE_WEIGHT * off : MISS_COST + 10 * off;
          }
        }
      }
    }
    for (let k = 0; k < width; k++) {
      const target = input.targets[k];
      if (target.per !== "day") continue;
      const off = dayDeviation(ctx, target, at + 1, day[k]);
      if (off > 0) {
        total +=
          target.kind === "nice" ? NICE_WEIGHT * off : MISS_COST + 10 * off;
      }
    }
  }
  /* Repeats inside the window: a dish cooked again within noRepeatDays. */
  const cookedOn = new Map<string, number[]>();
  let cooks = 0;
  const cooked = (slug: string, day: number) => {
    const key = keyOf(slug);
    const days = cookedOn.get(key);
    if (!days) {
      cookedOn.set(key, [day]);
      return;
    }
    for (const other of days) {
      if (Math.abs(day - other) < input.noRepeatDays) total += REPEAT_COST;
    }
    days.push(day);
  };
  for (const slot of slots) {
    if (
      slot.usual?.is === "leftovers" &&
      !slot.fixed &&
      slot.main?.kind !== "leftover"
    ) {
      total += USUAL_MISS_COST;
    }
    if (slot.main && slot.main.kind !== "leftover") {
      cooked(slot.main.slug, slot.day);
      cooks++;
      total += COOK_COST;
      if (!slot.fixed && !slot.pinned && isMainMeal(slot)) {
        total += RECENT_COST * recentWeight(slot.main.slug);
      }
    }
    for (const slug of sidesOf(slot)) {
      cooked(slug, slot.day);
      if (!slot.pinned) total += RECENT_SIDE_COST * recentWeight(slug);
    }
  }
  /* A cook feeding more meals than it keeps for; (59c) a lunch or dinner
   * cook's third meal and on. */
  for (const [root, meals] of mealsByRoot(ctx)) {
    const cap = capOf(ctx, root);
    if (meals > cap) total += OVER_CAP_COST * (meals - cap);
    if (
      meals > DINNER_MEALS_MAX &&
      isMainMeal(slots[root]) &&
      !slots[root].component
    ) {
      total += LEFTOVER_THIRD_MEAL_COST * (meals - DINNER_MEALS_MAX);
    }
  }
  if (input.cookBudget !== undefined && cooks > input.cookBudget) {
    total += 0.5 * (cooks - input.cookBudget);
  }
  return total;
}

/* ------------------------------------------------------------------ */
/* Pools                                                                */
/* ------------------------------------------------------------------ */

/**
 * The pool for a role: counted dishes first when there are targets — and
 * (63f) a dish of a wished kind (`wished`) whether counted or not: "fish
 * twice" is not lost to a fish recipe whose lines the bank can't weigh.
 */
function rolePool(
  input: DaysInput,
  pool: readonly PoolDish[],
  role: PlanRole,
  wished: (dish: PoolDish) => boolean = () => false,
): PoolDish[] {
  const all = pool.filter((dish) => dish.roles.includes(role));
  if (input.targets.length === 0) return all;
  const counted = all.filter((dish) => dish.counted);
  return counted.length > 0
    ? all.filter((dish) => dish.counted || wished(dish))
    : all;
}

/* ------------------------------------------------------------------ */
/* The planner                                                          */
/* ------------------------------------------------------------------ */

/** 59c: run `k`'s seed, from the ask's: run 0 is the ask's own. */
export function restartSeed(seed: number, k: number): number {
  return k === 0 ? seed : (Math.imul(seed >>> 0, 31) + k) >>> 0;
}

/** What every run of one plan shares: the input as planned, the pool, its maths. */
interface Shared {
  plan: DaysInput;
  sortedPool: PoolDish[];
  pool: Map<string, PoolDish>;
  vectors: Map<string, number[]>;
  keys: Map<string, string>;
  kindHas: Map<string, boolean[]>;
}

/** One run's plan, its score, and whether it is clean (`planOnce`). */
interface Attempt {
  plan: DaysPlan;
  score: number;
  clean: boolean;
}

const clock = (): number =>
  typeof performance !== "undefined" ? performance.now() : Date.now();

/**
 * Plan the days (see the module note). 59c: up to `PLAN_RESTARTS` runs,
 * each from its own greedy start on `restartSeed(seed, k)`, searched and
 * polished; the lowest score is kept. After `PLAN_RESTARTS_MIN` runs, the
 * first clean plan (every daily target met, must and nice, and no dish
 * cooked twice inside the no-repeat window) stops the rest. A trial run
 * (`iterations: 0`, no search) is one run.
 */
export function planDays(
  input: DaysInput,
  poolList: readonly PoolDish[],
): DaysPlan {
  const began = clock();
  const days = Math.max(1, Math.min(PLAN_DAYS_MAX, Math.floor(input.days)));
  const people = Math.max(1, input.people);
  const plan: DaysInput = { ...input, days, people };
  /* 65c (f07): a dish counted by a page label that doesn't state a
   * target's nutrient is uncounted in this plan. */
  const targeted = new Set(input.targets.map((target) => target.nutrient));
  const sortedPool = [
    ...poolList.map((dish) =>
      dish.counted && dish.uncountedFor?.some((each) => targeted.has(each))
        ? { ...dish, counted: false }
        : dish,
    ),
  ].sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  const vectors = new Map<string, number[]>();
  for (const dish of sortedPool) {
    if (!dish.counted) continue;
    vectors.set(
      dish.slug,
      plan.targets.map((target) => dish.per[target.nutrient] ?? 0),
    );
  }
  const kindHas = new Map<string, boolean[]>();
  if (plan.kinds?.length) {
    for (const dish of sortedPool) {
      const has = plan.kinds.map((wish) =>
        wish.kinds.some((kind) => dish.kinds?.includes(kind)),
      );
      if (has.some(Boolean)) kindHas.set(dish.slug, has);
    }
  }
  const shared: Shared = {
    plan,
    sortedPool,
    pool: new Map(sortedPool.map((dish) => [dish.slug, dish])),
    vectors,
    keys: dishKeys(sortedPool),
    kindHas,
  };
  const runs = (plan.iterations ?? PLAN_ITERATIONS) > 0 ? PLAN_RESTARTS : 1;
  let best: Attempt | undefined;
  let made = 0;
  for (let k = 0; k < runs; k++) {
    const attempt = planOnce(shared, restartSeed(plan.seed, k));
    made++;
    if (!best || attempt.score < best.score - 1e-9) best = attempt;
    if (made >= PLAN_RESTARTS_MIN && (attempt.clean || best.clean)) break;
  }
  const ms = clock() - began;
  if (ms > PLAN_SLOW_MS) {
    console.warn(
      `planDays: ${made} run${made === 1 ? "" : "s"} took ${Math.round(ms)} ms (over ${PLAN_SLOW_MS} ms).`,
    );
  }
  return { ...best!.plan, runs: made };
}

/** One run of the planner on `seed` (steps 1–6 of the module note). */
function planOnce(shared: Shared, seed: number): Attempt {
  const { plan, sortedPool, pool, vectors, keys, kindHas } = shared;
  const random = prng(seed);
  const { slots, byDay, out } = emptySlots(plan);
  const ctx: Ctx = {
    input: plan,
    pool,
    slots,
    byDay,
    vectors,
    keys,
    kindHas,
    out,
    outDays: new Set(out.map((night) => night.day)),
  };
  /**
   * 63f: a slot's candidates — a list's first `GREEDY_CANDIDATES`, and,
   * with kind wishes, up to `KIND_CANDIDATES` more that are of a wished
   * kind, so a quota's dish is tried wherever the seed put it.
   */
  const candidates = (list: readonly PoolDish[]): PoolDish[] => {
    const head = list.slice(0, GREEDY_CANDIDATES);
    if (kindHas.size === 0 || list.length <= GREEDY_CANDIDATES) return head;
    const more = wishedFirst(
      list.slice(GREEDY_CANDIDATES).filter((dish) => kindHas.has(dish.slug)),
    ).slice(0, KIND_CANDIDATES);
    return [...head, ...more];
  };
  /* R15: with foods to use up, a dish that uses more of them is tried
   * first — a shelf of twelve things is in half the book. */
  const foods = (plan.kinds ?? []).map((wish) => wish.food?.weight ?? 0);
  const worth = (dish: PoolDish) =>
    (kindHas.get(dish.slug) ?? []).reduce(
      (sum, has, k) => sum + (has ? foods[k] : 0),
      0,
    );
  const wishedFirst = (list: PoolDish[]): PoolDish[] =>
    foods.some((weight) => weight > 0)
      ? list
          .map((dish, index) => ({ dish, index, worth: worth(dish) }))
          .sort((a, b) => b.worth - a.worth || a.index - b.index)
          .map(({ dish }) => dish)
      : list;
  const shortfalls: string[] = [];
  const window = Math.max(0, plan.leftoverDays);
  const leftovers = plan.leftovers || plan.cookBudget !== undefined;

  /* 58e2: the meals kept from an earlier plan, placed first and never
   * moved; a meal's own list (`only`). A pin whose recipe or meal is gone
   * is left out (that meal is planned again). */
  const cellIndex = (cell: PlanCell) =>
    slots.findIndex((slot) => sameCell(slot, cell));
  for (const only of plan.only ?? []) {
    const at = cellIndex(only);
    if (at >= 0) slots[at].only = new Set(only.slugs);
  }
  for (const pin of plan.pinned ?? []) {
    const at = cellIndex(pin);
    if (at < 0 || slots[at].main) continue;
    const main = pin.main;
    let entry: Entry | undefined;
    if ("cook" in main) {
      if (pool.has(main.cook)) {
        entry = { kind: "cook", slug: main.cook, fixed: true };
      }
    } else if ("leftoverOf" in main) {
      const of = cellIndex(main.leftoverOf);
      if (of >= 0 && of !== at) entry = { kind: "leftover", of };
    } else {
      const of = cellIndex(main.of);
      if (of >= 0 && of !== at && pool.has(main.user)) {
        entry = { kind: "user", slug: main.user, of };
      }
    }
    if (!entry) continue;
    slots[at].main = entry;
    slots[at].fixed = true;
    slots[at].pinned = true;
    if ("cook" in main && main.component) slots[at].component = true;
    if (pin.side && pool.has(pin.side)) slots[at].side = pin.side;
    if (pin.starch && pool.has(pin.starch)) slots[at].starch = pin.starch;
  }

  /* A dish that uses a component is placed only as its user (step 1a),
   * never on its own: a chili dog without the chili. 58e2: nor a dish
   * swapped out. */
  const componentSlugs = new Set(plan.components.map((each) => each.slug));
  const excluded = new Set(plan.exclude ?? []);
  const free = sortedPool.filter(
    (dish) =>
      !(dish.uses ?? []).some((slug) => componentSlugs.has(slug)) &&
      !componentSlugs.has(dish.slug) &&
      !excluded.has(dish.slug),
  );
  const wished = (dish: PoolDish) => kindHas.has(dish.slug);
  const pools: Record<PlanRole, PoolDish[]> = {
    breakfast: shuffled(rolePool(plan, free, "breakfast", wished), random),
    lunch: shuffled(rolePool(plan, free, "lunch", wished), random),
    dinner: shuffled(rolePool(plan, free, "dinner", wished), random),
    side: shuffled(rolePool(plan, free, "side", wished), random),
    snack: shuffled(rolePool(plan, free, "snack", wished), random),
  };
  /** Each usual dish night's list, in this run's order. */
  const usualPools = new Map<Slot, PoolDish[]>();
  const slotPool = (slot: Slot): PoolDish[] => {
    if (slot.usualOnly) return usualPools.get(slot) ?? [];
    const seen = new Set<string>();
    const out: PoolDish[] = [];
    for (const role of slot.roles) {
      for (const dish of pools[role]) {
        if (seen.has(dish.slug)) continue;
        if (slot.only && !slot.only.has(dish.slug)) continue;
        seen.add(dish.slug);
        out.push(dish);
      }
    }
    return out;
  };
  const isDinner = (slot: Slot) => slot.roles.includes("dinner");
  const firstSlot = (
    day: number | undefined,
    meal: string | undefined,
    slug: string,
  ) => {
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
    /* A dish with no day of its own takes a night that is free, or one it
     * is usual on, before it sets a usual night aside. */
    return (
      candidates.find(
        ({ slot }) => !slot.usual || slot.usual.slugs?.includes(slug),
      ) ?? candidates[0]
    )?.index;
  };
  const nameOf = (slug: string) => pool.get(slug)?.name ?? slug;

  /** A side for slot `slot` may be `dish` (58e2: its own list, if any). */
  const sideFits = (slot: Slot, dish: PoolDish) =>
    !slot.only || slot.usualOnly === true || slot.only.has(dish.slug);

  /* 1a. The components: their cook, then the dishes that use them. */
  for (const component of plan.components) {
    /* 58e2: a component kept from an earlier plan is placed, with its users. */
    if (
      slots.some(
        (slot) =>
          slot.component &&
          slot.main?.kind === "cook" &&
          slot.main.slug === component.slug,
      )
    ) {
      continue;
    }
    const at =
      firstSlot(component.day, component.meal, component.slug) ??
      firstSlot(component.day, undefined, component.slug) ??
      firstSlot(undefined, undefined, component.slug);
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
      )
      /* Free nights, and leftovers nights, before the other usual ones. */
      .sort(
        (a, b) =>
          Number(a.slot.usual?.is === "dish") -
          Number(b.slot.usual?.is === "dish"),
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
      firstSlot(fixed.day, fixed.meal, fixed.slug) ??
      firstSlot(undefined, fixed.meal, fixed.slug);
    if (at === undefined) {
      shortfalls.push(`No free meal for ${nameOf(fixed.slug)}.`);
      continue;
    }
    slots[at].main = { kind: "cook", slug: fixed.slug, fixed: true };
    slots[at].fixed = true;
  }

  /* 1c. Your usual dish nights: each its own list, less what is kept out,
   * the dishes the targets can count first. A meal placed above, or given
   * its own list by a follow-up, sets its night aside. */
  for (const slot of slots) {
    if (slot.usual?.is !== "dish" || slot.main || slot.only) continue;
    const wanted = new Set(slot.usual.slugs);
    const list = shuffled(
      free.filter((dish) => wanted.has(dish.slug)),
      random,
    );
    if (list.length === 0) continue;
    if (plan.targets.length > 0) {
      list.sort((a, b) => Number(b.counted) - Number(a.counted));
    }
    slot.only = new Set(list.map((dish) => dish.slug));
    slot.usualOnly = true;
    usualPools.set(slot, list);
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
   * The best of `list` for slot `index`'s main or side: each of the first
   * `GREEDY_CANDIDATES` tried in place and scored, the lowest kept (a tie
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
    const tried = candidates([
      ...unused,
      ...list.filter((dish) => used.has(dish.slug)),
    ]);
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
  /**
   * 65c: a main that may take a starch beside its side — light, and no
   * starch itself (a pasta or a rice bowl takes no rice).
   */
  const takesStarch = (slug: string | undefined) =>
    slug !== undefined && lightMain(slug) && pool.get(slug)?.starch !== true;
  /**
   * 65c (f06): the starches slot `index` may take — beside a light main
   * that is no starch itself (`takesStarch`), and only while its side is
   * no starch (one starch a meal), never its main or its side (by
   * `sameDish`), and (58e2) from its own list, if any.
   */
  const starchOptions = (slot: Slot, index: number): PoolDish[] => {
    const main = mainSlug(ctx, index);
    if (!takesStarch(main)) return [];
    if (slot.side !== undefined && pool.get(slot.side)?.starch === true) {
      return [];
    }
    const taken = new Set(
      [main, slot.side].flatMap((slug) =>
        slug ? [keys.get(slug) ?? slug] : [],
      ),
    );
    return pools.side.filter(
      (dish) =>
        dish.starch === true &&
        !taken.has(keys.get(dish.slug) ?? dish.slug) &&
        sideFits(slot, dish),
    );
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
        pools.side.filter((dish) => dish.slug !== main && sideFits(slot, dish)),
        "side",
      );
      if (side) slot.side = side;
    }
    /* 65c (f06): a light main may take a starch too, when it scores better. */
    if (main && !slot.starch && !slot.pinned && takesStarch(main)) {
      const without = score(ctx);
      let best: { slug: string; score: number } | undefined;
      for (const dish of starchOptions(slot, index).slice(
        0,
        GREEDY_CANDIDATES,
      )) {
        slot.starch = dish.slug;
        const now = score(ctx);
        if (now < (best?.score ?? without) - 1e-9) {
          best = { slug: dish.slug, score: now };
        }
      }
      slot.starch = best?.slug;
      if (best) used.set(best.slug, (used.get(best.slug) ?? 0) + 1);
    }
  }

  /** Does any other slot eat from slot `at`? */
  const eatenFrom = (at: number) =>
    slots.some(
      (other, index) =>
        index !== at &&
        other.main !== undefined &&
        other.main.kind !== "cook" &&
        other.main.of === at,
    );
  /** Dish `slug` may be eaten at `slot` (a lunch's salad is no dinner). */
  const fitsMeal = (slot: Slot, slug: string | undefined) =>
    pool.get(slug ?? "")?.roles.some((role) => slot.roles.includes(role)) ===
    true;
  /**
   * Every meal eating slot `at`'s leftovers could eat `slug` there (59c) —
   * and (63f) a dish that keeps poorly (fish) takes no cook others eat
   * from, unless a cook budget lifts every cap.
   */
  const eatersFit = (at: number, slug: string) =>
    !(
      plan.cookBudget === undefined &&
      pool.get(slug)?.fresh === true &&
      eatenFrom(at)
    ) &&
    slots.every(
      (other) =>
        other.main?.kind !== "leftover" ||
        other.main.of !== at ||
        !isMainMeal(other) ||
        fitsMeal(other, slug),
    );
  /**
   * The cooks slot `index` may eat leftovers of, latest first: a lunch or
   * a dinner, any earlier lunch's or dinner's cook whose dish fits the meal
   * (59c, Dc1: a dinner the next lunch, a later dinner, a lunch a later
   * lunch); a breakfast or snack an earlier batch cook of the same meal.
   * Each inside the window counted from that cook's day, and with room
   * left (`capOf`).
   */
  const sources = (index: number): number[] => {
    const slot = slots[index];
    const meals = mealsByRoot(ctx);
    const out: number[] = [];
    slots.forEach((other, at) => {
      if (at === index || !other.main || other.main.kind === "leftover") return;
      if (other.day >= slot.day || slot.day - other.day > window) return;
      if ((meals.get(at) ?? 0) >= capOf(ctx, at)) return;
      /* 58e2: a meal with its own list eats only leftovers on it. */
      if (slot.only && !slot.only.has(mainSlug(ctx, at) ?? "")) return;
      if (isMainMeal(slot)) {
        if (!isMainMeal(other)) return;
        /* A lunch's salad is no dinner: the dish must fit the meal. */
        if (!fitsMeal(slot, mainSlug(ctx, at))) return;
      } else if (other.meal !== slot.meal) {
        return;
      }
      out.push(at);
    });
    return out.sort((a, b) => slots[b].day - slots[a].day || b - a);
  };

  /* 3. Leftovers: a cook budget turns later dinners into an earlier one's. */
  if (plan.cookBudget !== undefined) {
    const free = dinners.filter(({ slot }) => !slot.fixed);
    let cooks = slots.filter(
      (slot) => slot.main && slot.main.kind !== "leftover",
    ).length;
    for (let k = free.length - 1; k >= 0 && cooks > plan.cookBudget; k--) {
      const { slot, index: at } = free[k];
      /* A dinner others already eat from stays a cook; so does a usual
       * night's dish. */
      if (eatenFrom(at) || slot.usualOnly) continue;
      const earlier = dinners.find(
        ({ slot: other, index }) =>
          other.day < slot.day &&
          slot.day - other.day <= window &&
          other.main?.kind === "cook" &&
          !eatenFrom(index),
      );
      if (!earlier) continue;
      cooks -= 1;
      slot.main = { kind: "leftover", of: earlier.index };
      slot.side = undefined;
      slot.starch = undefined;
    }
  }
  /* A usual leftovers night eats an earlier cook before any other meal
   * takes its room, whether or not the rest of the plan has leftovers. */
  for (const [index, slot] of slots.entries()) {
    if (slot.usual?.is !== "leftovers" || slot.fixed || slot.only) continue;
    const before = slot.main;
    if (before && (before.kind !== "cook" || eatenFrom(index))) continue;
    const { side, starch } = slot;
    let best = Number.POSITIVE_INFINITY;
    let choice: number | undefined;
    slot.side = undefined;
    slot.starch = undefined;
    for (const at of sources(index)) {
      slot.main = { kind: "leftover", of: at };
      const now = score(ctx);
      if (now < best - 1e-9) {
        best = now;
        choice = at;
      }
    }
    if (choice === undefined) {
      slot.main = before;
      slot.side = side;
      slot.starch = starch;
      continue;
    }
    slot.main = { kind: "leftover", of: choice };
    if (before) {
      const times = (used.get(before.slug) ?? 1) - 1;
      if (times > 0) used.set(before.slug, times);
      else used.delete(before.slug);
    }
  }
  /* 59c (Dc1): each lunch and dinner, in the plan's order, eats the
   * earlier cook that scores best — an open lunch always when one has
   * room, a cooked dinner only when that scores better than cooking it.
   * Lunches come before dinners in a day, so a dinner still feeds the next
   * lunch when the plan has lunches, and a later dinner when it hasn't. */
  if (leftovers) {
    slots.forEach((slot, index) => {
      if (!isMainMeal(slot) || slot.fixed) return;
      const before = slot.main;
      if (before && (before.kind !== "cook" || eatenFrom(index))) return;
      const options = sources(index);
      if (options.length === 0) return;
      const side = slot.side;
      const starch = slot.starch;
      let best = before ? score(ctx) : Number.POSITIVE_INFINITY;
      let choice: number | undefined;
      for (const at of options) {
        slot.main = { kind: "leftover", of: at };
        slot.side = undefined;
        slot.starch = undefined;
        const now = score(ctx);
        if (now < best - 1e-9) {
          best = now;
          choice = at;
        }
      }
      if (choice === undefined) {
        slot.main = before;
        slot.side = side;
        slot.starch = starch;
        return;
      }
      slot.main = { kind: "leftover", of: choice };
      if (before?.kind === "cook") {
        const times = (used.get(before.slug) ?? 1) - 1;
        if (times > 0) used.set(before.slug, times);
        else used.delete(before.slug);
      }
    });
  }
  for (const [index, slot] of slots.entries()) {
    if (slot.main) continue;
    const list = slotPool(slot);
    const slug = pick(index, list, "main");
    if (slug) slot.main = { kind: "cook", slug };
    else {
      shortfalls.push(
        slot.only
          ? `None of your ${slot.meal} recipes fits what you asked for ${dayDate(plan.start, slot.day).weekday}'s ${slot.meal}, so it is empty.`
          : `No ${slot.meal} recipes to choose from, so ${dayDate(plan.start, slot.day).weekday}'s ${slot.meal} is empty.`,
      );
    }
  }
  /* 58e2: a kept meal that eats from one nothing could be cooked in is
   * left empty, never pointing at nothing. */
  for (let changed = true; changed;) {
    changed = false;
    slots.forEach((slot, index) => {
      const entry = slot.main;
      if (!entry || entry.kind === "cook") return;
      if (
        mainSlug(ctx, index) === undefined ||
        (entry.kind === "user" && mainSlug(ctx, entry.of) === undefined)
      ) {
        slot.main = undefined;
        changed = true;
      }
    });
  }

  /* 4b. A batch breakfast or snack covers the same meal on the next days
   * (De14), as far as it keeps for. */
  if (leftovers) {
    slots.forEach((slot, index) => {
      if (!isBatchMeal(slot) || slot.main?.kind !== "cook") return;
      if (eatenFrom(index)) return;
      let room = capOf(ctx, index) - 1;
      for (const [next, later] of slots.entries()) {
        if (room <= 0) break;
        if (
          later.meal !== slot.meal ||
          later.day <= slot.day ||
          later.day - slot.day > window ||
          later.fixed ||
          later.main?.kind !== "cook" ||
          (later.only !== undefined && !later.only.has(slot.main.slug)) ||
          eatenFrom(next)
        ) {
          continue;
        }
        later.main = { kind: "leftover", of: index };
        room--;
      }
    });
  }

  /* 5. Local search: one move at a time, kept when the score drops — and,
   * early on, sometimes when it rises a little (a cooling schedule, seeded),
   * so the search can leave a plateau; the best plan seen is the result. */
  const snapshot = () =>
    slots.map((slot) => ({
      main: slot.main,
      side: slot.side,
      starch: slot.starch,
    }));
  const restore = (saved: ReturnType<typeof snapshot>) => {
    saved.forEach((state, index) => {
      slots[index].main = state.main;
      slots[index].side = state.side;
      slots[index].starch = state.starch;
    });
  };
  let current = score(ctx);
  let best = current;
  let bestState = snapshot();
  const movable = slots
    .map((slot, index) => ({ slot, index }))
    .filter(({ slot }) => slot.main !== undefined && !slot.fixed);
  const iterations = Math.max(0, plan.iterations ?? PLAN_ITERATIONS);
  const accept = (now: number, step: number): boolean => {
    if (now <= current) return true;
    const heat = 0.3 * (1 - step / Math.max(1, iterations));
    return heat > 0 && random() < Math.exp(-(now - current) / heat);
  };
  for (let step = 0; step < iterations && best > 0; step++) {
    const move = random();
    let undo: () => void;
    if (move < 0.45 && movable.length > 0) {
      /* Swap one dish for another of its pool. */
      const { slot, index } = movable[Math.floor(random() * movable.length)];
      const list = slotPool(slot);
      if (list.length < 2 || slot.main?.kind !== "cook") continue;
      const next = list[Math.floor(random() * list.length)].slug;
      const before = slot.main;
      if (next === before.slug || !eatersFit(index, next)) continue;
      slot.main = { kind: "cook", slug: next };
      undo = () => {
        slot.main = before;
      };
    } else if (move < 0.6 && movable.length > 1) {
      /* Two meals that share a role swap their dishes (leftovers follow). */
      const pickA = movable[Math.floor(random() * movable.length)];
      const pickB = movable[Math.floor(random() * movable.length)];
      const a = pickA.slot;
      const b = pickB.slot;
      if (a === b || a.main?.kind !== "cook" || b.main?.kind !== "cook") {
        continue;
      }
      if (!a.roles.some((role) => b.roles.includes(role))) continue;
      if (
        !eatersFit(pickA.index, b.main.slug) ||
        !eatersFit(pickB.index, a.main.slug)
      ) {
        continue;
      }
      if (
        (a.only && !a.only.has(b.main.slug)) ||
        (b.only && !b.only.has(a.main.slug))
      ) {
        continue;
      }
      /* A usual night's pizza or soup is no other night's dinner. */
      if (
        (a.usualOnly && !b.usualOnly && !fitsMeal(b, a.main.slug)) ||
        (b.usualOnly && !a.usualOnly && !fitsMeal(a, b.main.slug))
      ) {
        continue;
      }
      [a.main, b.main] = [b.main, a.main];
      undo = () => {
        [a.main, b.main] = [b.main, a.main];
      };
    } else if (move < 0.75 && leftovers && movable.length > 0) {
      /* A meal switched between cooked and leftovers (De15). */
      const { slot, index } = movable[Math.floor(random() * movable.length)];
      const before = slot.main;
      if (before?.kind === "leftover") {
        const list = slotPool(slot);
        if (list.length === 0) continue;
        slot.main = {
          kind: "cook",
          slug: list[Math.floor(random() * list.length)].slug,
        };
      } else if (before?.kind === "cook") {
        if (eatenFrom(index)) continue;
        const from = sources(index);
        if (from.length === 0) continue;
        slot.main = {
          kind: "leftover",
          of: from[Math.floor(random() * Math.min(2, from.length))],
        };
      } else {
        continue;
      }
      undo = () => {
        slot.main = before;
      };
    } else if (move < 0.85 && leftovers && movable.length > 0) {
      /* 59c (Dc1): a leftover meal moved to another cook it may eat. */
      const { slot, index } = movable[Math.floor(random() * movable.length)];
      const before = slot.main;
      if (before?.kind !== "leftover") continue;
      const from = sources(index).filter((at) => at !== before.of);
      if (from.length === 0) continue;
      slot.main = {
        kind: "leftover",
        of: from[Math.floor(random() * from.length)],
      };
      undo = () => {
        slot.main = before;
      };
    } else {
      /* A side on or off, or another side — (59c) a leftover dinner's
       * too: a dinner eating an earlier one's may want a fresh side. */
      if (dinners.length === 0 || pools.side.length === 0) continue;
      const { slot, index } = dinners[Math.floor(random() * dinners.length)];
      if (!slot.main || slot.pinned) continue;
      /* 65c (f06): a light main's starch on or off, or another starch. */
      const starches = starchOptions(slot, index);
      if (
        (starches.length > 0 || slot.starch !== undefined) &&
        random() < 0.4
      ) {
        const before = slot.starch;
        slot.starch =
          random() < 0.3 || starches.length === 0
            ? undefined
            : starches[Math.floor(random() * starches.length)].slug;
        if (slot.starch === before) continue;
        undo = () => {
          slot.starch = before;
        };
      } else {
        const before = slot.side;
        const main = mainSlug(ctx, index);
        const options = pools.side.filter(
          (dish) =>
            dish.slug !== main &&
            /* One starch a meal: none as the side beside a starch. */
            (slot.starch === undefined || dish.starch !== true) &&
            sideFits(slot, dish),
        );
        slot.side =
          random() < 0.3 || options.length === 0
            ? undefined
            : options[Math.floor(random() * options.length)].slug;
        if (slot.side === before) continue;
        undo = () => {
          slot.side = before;
        };
      }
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

  /* 5b. 59c (Dc1): a polish — each meal tried with every dish of its pool's
   * first `GREEDY_CANDIDATES` and, with leftovers, every cook it may eat,
   * the best kept, until a round improves nothing (`POLISH_ROUNDS`). With
   * leftovers free to go to any later lunch or dinner, one leftover ties
   * two days together, and the search's random moves often miss the one
   * dish that fits both. Not on a trial run (no search). */
  for (let round = 0; iterations > 0 && round < POLISH_ROUNDS; round++) {
    let now = score(ctx);
    let improved = false;
    for (const { slot, index } of movable) {
      const before = slot.main;
      if (!before || before.kind === "user") continue;
      const options: Entry[] = [];
      for (const dish of candidates(slotPool(slot))) {
        if (before.kind === "cook" && dish.slug === before.slug) continue;
        if (!eatersFit(index, dish.slug)) continue;
        options.push({ kind: "cook", slug: dish.slug });
      }
      if (leftovers && !eatenFrom(index)) {
        for (const at of sources(index)) {
          if (before.kind === "leftover" && before.of === at) continue;
          options.push({ kind: "leftover", of: at });
        }
      }
      let chosen: Entry | undefined;
      for (const option of options) {
        slot.main = option;
        const tried = score(ctx);
        if (tried < now - 1e-9) {
          now = tried;
          chosen = option;
        }
      }
      slot.main = chosen ?? before;
      if (chosen) improved = true;
    }
    /* 59c: each dinner's side — added, swapped or taken off — as the
     * search's side move may (never a pinned meal's). */
    for (const { slot, index } of dinners) {
      if (!slot.main || slot.pinned) continue;
      const before = slot.side;
      const main = mainSlug(ctx, index);
      const options: (string | undefined)[] =
        before === undefined ? [] : [undefined];
      const sides = pools.side.filter(
        (each) =>
          each.slug !== main &&
          each.slug !== before &&
          (slot.starch === undefined || each.starch !== true) &&
          sideFits(slot, each),
      );
      /* The first sides, up to `GREEDY_CANDIDATES` options with "no side"
       * — and (63f) the sides of a wished kind past them. */
      const room = GREEDY_CANDIDATES - options.length;
      for (const dish of [
        ...sides.slice(0, room),
        ...(kindHas.size > 0
          ? wishedFirst(
              sides.slice(room).filter((each) => kindHas.has(each.slug)),
            ).slice(0, KIND_CANDIDATES)
          : []),
      ]) {
        options.push(dish.slug);
      }
      let found = false;
      let chosen: string | undefined;
      for (const option of options) {
        slot.side = option;
        const tried = score(ctx);
        if (tried < now - 1e-9) {
          now = tried;
          chosen = option;
          found = true;
        }
      }
      slot.side = found ? chosen : before;
      if (found) improved = true;
      /* 65c (f06): a light main's starch — added, swapped or taken off. */
      const starchBefore = slot.starch;
      const starches: (string | undefined)[] = [
        ...(starchBefore === undefined ? [] : [undefined]),
        ...starchOptions(slot, index)
          .filter((each) => each.slug !== starchBefore)
          .slice(0, GREEDY_CANDIDATES)
          .map((each) => each.slug),
      ];
      let starchChosen: string | undefined;
      let starchFound = false;
      for (const option of starches) {
        slot.starch = option;
        const tried = score(ctx);
        if (tried < now - 1e-9) {
          now = tried;
          starchChosen = option;
          starchFound = true;
        }
      }
      slot.starch = starchFound ? starchChosen : starchBefore;
      if (starchFound) improved = true;
      /* A light main whose one side is a starch: that starch moved to the
       * starch's place and another side beside it — a move of two the
       * steps above can't make one at a time. */
      const sideBefore = slot.side;
      if (
        slot.starch === undefined &&
        sideBefore !== undefined &&
        pool.get(sideBefore)?.starch === true &&
        takesStarch(main)
      ) {
        let pairChosen: string | undefined;
        const others = pools.side
          .filter(
            (each) =>
              each.starch !== true &&
              each.slug !== main &&
              sideFits(slot, each),
          )
          .slice(0, GREEDY_CANDIDATES);
        for (const each of others) {
          slot.side = each.slug;
          slot.starch = sideBefore;
          const tried = score(ctx);
          if (tried < now - 1e-9) {
            now = tried;
            pairChosen = each.slug;
          }
        }
        slot.side = pairChosen ?? sideBefore;
        slot.starch = pairChosen === undefined ? undefined : sideBefore;
        if (pairChosen !== undefined) improved = true;
      }
    }
    if (!improved) break;
  }

  /* 6a. A second cook of the same dish inside the window is leftovers of
   * the first (De16): one bigger cook, not two — never a cook others eat
   * from (its eaters may fall outside the first's window), and (59c) only
   * while the first has room (`capOf`). */
  const keyOf = (slug: string) => keys.get(slug) ?? slug;
  slots.forEach((slot, index) => {
    if (!leftovers) return;
    if (slot.fixed || slot.main?.kind !== "cook" || eatenFrom(index)) return;
    const key = keyOf(slot.main.slug);
    const meals = mealsByRoot(ctx);
    const first = slots.findIndex(
      (other, at) =>
        at !== index &&
        other.main?.kind === "cook" &&
        isBatchMeal(other) === isBatchMeal(slot) &&
        (!isBatchMeal(other) || pool.get(other.main.slug)?.batch === true) &&
        keyOf(other.main.slug) === key &&
        other.day < slot.day &&
        slot.day - other.day <= window &&
        (meals.get(at) ?? 0) < capOf(ctx, at),
    );
    if (first >= 0 && slot.usualOnly) {
      const again = slots[first].main;
      if (again?.kind !== "cook" || !slot.only?.has(again.slug)) return;
    }
    if (first >= 0) slot.main = { kind: "leftover", of: first };
  });

  /* A component eaten again as a main gets a side of its own. */
  for (const { slot } of dinners) {
    if (
      slot.main?.kind === "leftover" &&
      slot.fixed &&
      !slot.pinned &&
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
  /* 65c (f06): a starch only beside a light main, and never its side's
   * dish — a swap that made the main heavier leaves none. */
  for (const { slot, index } of dinners) {
    if (slot.starch === undefined || slot.pinned) continue;
    if (!starchOptions(slot, index).some((dish) => dish.slug === slot.starch)) {
      slot.starch = undefined;
    }
  }
  best = score(ctx);

  /* 59c: clean — every day meets every daily target and no dish is cooked
   * twice inside the no-repeat window — stops the runs (`planDays`). */
  let clean = true;
  for (let day = 1; clean && day <= plan.days; day++) {
    const { totals } = dayNutrients(ctx, day);
    clean = plan.targets.every(
      (target) =>
        target.per !== "day" ||
        dayDeviation(ctx, target, day, totals[target.nutrient] ?? 0) === 0,
    );
  }
  /* Nor while a usual leftovers night cooks. */
  clean &&= slots.every(
    (slot) =>
      slot.usual?.is !== "leftovers" ||
      slot.fixed === true ||
      slot.main?.kind === "leftover",
  );
  const cookedOn = new Map<string, number>();
  for (const slot of slots) {
    if (!clean) break;
    if (slot.main?.kind !== "cook") continue;
    const key = keyOf(slot.main.slug);
    const before = cookedOn.get(key);
    if (before !== undefined && slot.day - before < plan.noRepeatDays) {
      clean = false;
    }
    cookedOn.set(key, slot.day);
  }
  /* 63f: nor is a plan clean while a must kind wish is short. */
  if (clean && plan.kinds?.length) {
    const overs = kindOvers(ctx);
    clean = plan.kinds.every((wish, k) => {
      if (wish.kind === "nice") return true;
      const { met, wanted } = kindCount(ctx, k, overs[k]);
      return met.length >= wanted;
    });
  }

  return { plan: render(ctx, best, shortfalls, pools), score: best, clean };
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
  const keyOf = (slug: string) => ctx.keys.get(slug) ?? slug;

  /* Cook ids, in the plan's order: "c1", "c2", … */
  const cookIds = new Map<string, string>();
  const cooks: DaysCook[] = [];
  const cookOf = (
    index: number,
    part: "main" | "side" | "starch",
  ): DaysCook => {
    const key = `${index}:${part}`;
    const known = cookIds.get(key);
    if (known) return cooks.find((cook) => cook.id === known)!;
    const slot = slots[index];
    const entry = slot.main;
    const slug =
      part === "side"
        ? slot.side!
        : part === "starch"
          ? slot.starch!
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
  const mainCook = (index: number): DaysCook | undefined => {
    const root = rootIndex(ctx, index);
    return root === undefined ? undefined : cookOf(root, "main");
  };
  /* The component cook a slot's main uses (its root a user), if any. */
  const componentCook = (index: number): DaysCook | undefined => {
    const root = rootIndex(ctx, index);
    const entry = root === undefined ? undefined : slots[root].main;
    return entry?.kind === "user" ? mainCook(entry.of) : undefined;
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
        const cook = mainCook(index)!;
        cook.portions += people;
        cook.meals += 1;
        /* Leftovers of a component's user carry the component too (De2). */
        const component = componentCook(index);
        if (component) component.portions += people;
        if (entry.kind === "leftover") {
          dishes.push({
            slug: cook.slug,
            name: cook.name,
            portions: people,
            from: cook.id,
            part,
            ...(counted(cook.slug) ? {} : { uncounted: true as const }),
          });
        } else {
          dishes.push({
            slug: entry.slug,
            name: nameOf(entry.slug),
            portions: people,
            cook: cook.id,
            part,
            ...(component ? { from: component.id } : {}),
            ...(counted(entry.slug) ? {} : { uncounted: true as const }),
          });
        }
      }
      for (const part of ["side", "starch"] as const) {
        const slug = slot[part];
        if (!slug) continue;
        const cook = cookOf(index, part);
        cook.portions += people;
        cook.meals += 1;
        dishes.push({
          slug,
          name: nameOf(slug),
          portions: people,
          cook: cook.id,
          part: "side",
          ...(counted(slug) ? {} : { uncounted: true as const }),
        });
      }
      meals.push({ meal: slot.meal, dishes });
    }
    const { totals, uncounted } = dayNutrients(ctx, day);
    const meets: Record<string, boolean> = {};
    for (const target of input.targets) {
      if (target.per !== "day") continue;
      const met =
        dayDeviation(ctx, target, day, totals[target.nutrient] ?? 0) === 0;
      /* With a meal out, the rest of the day can't say it is met. */
      if (met && ctx.outDays.has(day)) continue;
      meets[target.id] = met;
    }
    const eatenOut = ctx.out
      .filter((night) => night.day === day)
      .map((night) => night.meal);
    days.push({
      day,
      date,
      weekday,
      meals,
      totals: roundTotals(totals),
      meets,
      ...(eatenOut.length > 0 ? { out: eatenOut } : {}),
      uncounted: [...new Set(uncounted)],
    });
  }
  /* A batch breakfast or snack, made whole (De14). */
  slots.forEach((slot, index) => {
    if (!isBatchMeal(slot) || slot.main?.kind !== "cook") return;
    if (!pool.get(slot.main.slug)?.batch) return;
    const cook = cooks.find((each) => each.id === cookIds.get(`${index}:main`));
    if (cook && cook.meals > 1) cook.batch = true;
  });

  /* Shortfalls: each day's must targets, then thin pools; a nice one's
   * misses are said together (59c, `unmet`). */
  const unmet: string[] = [];
  const niceMissed = new Map<string, string[]>();
  /* 60a review: with only the planner's defaults (59c's 2,000, 60a's
   * share), an uncounted dish is a wish not met, not a shortfall; with no
   * day's target, it is left out of its meal's totals, not the day's. */
  const onlyDefaults =
    input.targets.length > 0 &&
    input.targets.every((target) => target.by === "default");
  const dayTargets = input.targets.some((target) => target.per === "day");
  for (const day of days) {
    const exact = dayNutrients(ctx, day.day).totals;
    for (const target of input.targets) {
      if (target.per !== "day" || day.meets[target.id] !== false) continue;
      const value = exact[target.nutrient] ?? 0;
      const under = target.min !== undefined && value < target.min;
      const bound = under ? target.min! : target.max!;
      /* 59c: how far off, in the bound's own rounding ("14 kcal under"). */
      const gap = gapWords(target.nutrient, value, bound);
      if (target.kind === "nice") {
        niceMissed.set(target.id, [
          ...(niceMissed.get(target.id) ?? []),
          `${day.weekday} (${amountWords(target.nutrient, value)}, ${gap} ${under ? "under" : "over"})`,
        ]);
        continue;
      }
      shortfalls.push(
        `${day.weekday}: ${amountWords(target.nutrient, value)}, ${gap} ${under ? "under" : "over"} the ${amountWords(target.nutrient, bound)} ${under ? "floor" : "ceiling"} (${target.text}).`,
      );
    }
    if (day.uncounted.length > 0 && input.targets.length > 0) {
      (onlyDefaults ? unmet : shortfalls).push(
        `${day.weekday}: ${day.uncounted.map(nameOf).join(", ")} ${day.uncounted.length === 1 ? "isn't" : "aren't"} counted (under ${Math.round(PLAN_COVERAGE_MIN * 100)}% of ${day.uncounted.length === 1 ? "its" : "their"} ingredients weighed), so ${dayTargets ? "the day's" : "its meal's"} totals leave ${day.uncounted.length === 1 ? "it" : "them"} out.`,
      );
    }
  }
  for (const target of input.targets) {
    const missed = niceMissed.get(target.id);
    if (!missed) continue;
    unmet.push(
      `“${target.text}” (nice to have) isn't met on ${listWords(missed)}.`,
    );
  }
  /* 60a (Da1): a nice per-meal target (a dinners-only plan's share,
   * "dinners with 600–800 calories"), each meal off it said with how far
   * off, as a day's is ("Tue dinner (510 kcal, 90 kcal under)"). A meal
   * with an uncounted dish is left out: its line above says so once. */
  const niceMealSaid = new Set<string>();
  for (const target of input.targets) {
    if (target.per !== "meal" || target.kind !== "nice") continue;
    const missed: string[] = [];
    for (const day of days) {
      for (const index of ctx.byDay[day.day - 1]) {
        const slot = slots[index];
        if (!slot.main || (target.meal && target.meal !== slot.meal)) continue;
        const meal = slotNutrients(ctx, index);
        if (meal.uncounted.length > 0) continue;
        const value = meal.totals[target.nutrient] ?? 0;
        if (deviation(target, value) === 0) continue;
        const under = target.min !== undefined && value < target.min;
        const bound = under ? target.min! : target.max!;
        missed.push(
          `${day.weekday} ${slot.meal} (${amountWords(target.nutrient, value)}, ${gapWords(target.nutrient, value, bound)} ${under ? "under" : "over"})`,
        );
      }
    }
    if (missed.length > 0) {
      niceMealSaid.add(target.id);
      unmet.push(
        `“${target.text}” (nice to have) isn't met at ${listWords(missed)}.`,
      );
    }
  }
  /* 59c (Dc5): a nice-to-have wish a dish eaten misses, by the judge. */
  for (const wish of input.nice ?? []) {
    const where = new Map<string, string[]>();
    for (const day of days) {
      for (const meal of day.meals) {
        for (const dish of meal.dishes) {
          if (!pool.get(dish.slug)?.misses?.includes(wish.id)) continue;
          where.set(dish.slug, [
            ...(where.get(dish.slug) ?? []),
            `${day.weekday} ${meal.meal}`,
          ]);
        }
      }
    }
    if (where.size === 0) continue;
    unmet.push(
      `“${wish.text}” (nice to have) isn't met by ${listWords(
        [...where].map(
          ([slug, meals]) => `${nameOf(slug)} (${meals.join(", ")})`,
        ),
      )}.`,
    );
  }
  for (const target of input.targets) {
    if (target.per !== "meal" || !target.meal) continue;
    /* 60a review: a nice target's misses said meal by meal above say it. */
    if (niceMealSaid.has(target.id)) continue;
    const roles = slotRoles(target.meal);
    const list = pools[roles[0]];
    const meeting = list.filter(
      (dish) => deviation(target, dish.per[target.nutrient] ?? 0) === 0,
    );
    const needed = slots.filter((slot) => slot.meal === target.meal).length;
    /* 65c: every meal of it meets the target — with its sides (a light
     * main's starch) — so no thin pool to say. */
    const allMet = slots.every(
      (slot, index) =>
        slot.meal !== target.meal ||
        !slot.main ||
        deviation(
          target,
          slotNutrients(ctx, index).totals[target.nutrient] ?? 0,
        ) === 0,
    );
    if (meeting.length < needed && !allMet) {
      const said = target.kind === "nice" ? unmet : shortfalls;
      const repeated = slots
        .filter(
          (slot) => slot.meal === target.meal && slot.main?.kind === "cook",
        )
        .map((slot) => (slot.main as { slug: string }).slug)
        .filter((slug, i, all) => all.indexOf(slug) !== i);
      said.push(
        `Only ${meeting.length} ${target.meal}${meeting.length === 1 ? "" : "s"} meet ${target.text}${repeated.length > 0 ? `, so ${[...new Set(repeated)].map(nameOf).join(" and ")} repeat${repeated.length === 1 ? "s" : ""}` : ""}.`,
      );
    }
  }
  /* A dish cooked again inside the window: a thin pool, or the targets. */
  const repeatsByMeal = new Map<string, Set<string>>();
  /* Those cooked for a usual night, before or after. */
  const usualRepeats = new Set<string>();
  const usualCooks = new Set(
    slots.flatMap((slot) =>
      slot.main?.kind === "cook" && slot.usual?.slugs?.includes(slot.main.slug)
        ? [keyOf(slot.main.slug)]
        : [],
    ),
  );
  const seen = new Map<string, number>();
  for (const slot of slots) {
    if (slot.main?.kind !== "cook") continue;
    const key = keyOf(slot.main.slug);
    const before = seen.get(key);
    if (before !== undefined && slot.day - before < input.noRepeatDays) {
      const set = repeatsByMeal.get(slot.meal) ?? new Set<string>();
      set.add(slot.main.slug);
      repeatsByMeal.set(slot.meal, set);
      if (usualCooks.has(key)) usualRepeats.add(slot.main.slug);
    }
    seen.set(key, slot.day);
  }
  const slotsOf = (meal: string) =>
    slots.filter((slot) => slot.meal === meal).length;
  for (const [meal, slugs] of repeatsByMeal) {
    const roles = slotRoles(meal);
    const size = new Set(
      roles.flatMap((role) => pools[role].map((d) => keyOf(d.slug))),
    ).size;
    const names = [...slugs].map(nameOf).join(", ");
    const come = slugs.size === 1 ? "comes" : "come";
    /* 63f: a must kind wish over every meal may be why ("mostly
     * vegetarian" held with two vegetarian mains). */
    const held = (input.kinds ?? []).find(
      (wish, k) =>
        wish.kind !== "nice" &&
        wish.count === undefined &&
        [...slugs].some((slug) => ctx.kindHas.get(slug)?.[k]),
    );
    if ([...slugs].some((slug) => usualRepeats.has(slug))) {
      shortfalls.push(
        `${names} ${come} back within ${input.noRepeatDays} days, to keep your usual week.`,
      );
      continue;
    }
    shortfalls.push(
      size < slotsOf(meal)
        ? `Only ${size} ${meal} recipe${size === 1 ? "" : "s"} to choose from${input.targets.length > 0 ? " that can be counted" : ""}, so ${names} ${come} back.`
        : held
          ? `${names} ${come} back within ${input.noRepeatDays} days, to hold “${held.text}”.`
          : `${names} ${come} back within ${input.noRepeatDays} days: ${slugs.size === 1 ? "it fits" : "they fit"} the targets better than the other ${meal} recipes.`,
    );
  }
  /* 63f: each kind-of-dish wish, counted over its meals and said. */
  const kinds: PlanKindReport[] = [];
  const kindNotes: string[] = [];
  /* Each dish a quota counted, and the wishes it counted toward. */
  const countedFor = new Map<string, string[]>();
  (input.kinds ?? []).forEach((wish, k) => {
    const over = kindOvers(ctx)[k];
    const { met, wanted } = kindCount(ctx, k, over);
    /* Its meals' one name ("dinner"), or "meal" over lunches and dinners. */
    const names = new Set(over.map((index) => slots[index].meal.toLowerCase()));
    const mealWord = wish.meal ?? (names.size === 1 ? [...names][0] : "meal");
    const where = met.map((index) => {
      const slot = slots[index];
      const { weekday, date } = dayDate(input.start, slot.day);
      /* Past a week a weekday comes twice: "Mon 14". */
      const day =
        input.days > 7 ? `${weekday} ${Number(date.slice(8))}` : weekday;
      return mealWord === "meal" ? `${day} ${slot.meal.toLowerCase()}` : day;
    });
    const must = wish.kind !== "nice";
    const quota = wish.count !== undefined;
    /* A wish over a meal the plan has none of is not met: it is said. */
    const ok =
      over.length > 0 &&
      (quota
        ? met.length >= wanted
        : must
          ? met.length >= over.length
          : met.length * 2 >= over.length);
    /* How many dishes of the kind the plan could choose from. */
    const fittingOf = () => {
      const roles = new Set(
        over.flatMap((index) => [
          ...slots[index].roles,
          ...(wish.part === "any" ? (["side"] as PlanRole[]) : []),
        ]),
      );
      /* Different dishes: two recipes of one dish are one (`sameDish`). */
      return new Set(
        [...roles].flatMap((role) =>
          pools[role]
            .filter((dish) => ctx.kindHas.get(dish.slug)?.[k])
            .map((dish) => keyOf(dish.slug)),
        ),
      ).size;
    };
    if (wish.food) {
      /* R15: a food to use up is said by the dishes that use it. */
      const dishes = over.flatMap((index) => {
        const slot = slots[index];
        const own =
          slot.main && slot.main.kind !== "leftover" ? [slot.main.slug] : [];
        const { weekday, date } = dayDate(input.start, slot.day);
        const day =
          input.days > 7 ? `${weekday} ${Number(date.slice(8))}` : weekday;
        return [...own, ...sidesOf(slot)]
          .filter((slug) => ctx.kindHas.get(slug)?.[k] === true)
          .map((slug) => ({ slug, name: nameOf(slug), where: day }));
      });
      kinds.push({
        id: wish.id,
        text: wish.text,
        label: wish.label,
        met: met.length,
        cells: met.map((index) => ({
          day: slots[index].day,
          meal: slots[index].meal,
        })),
        wanted,
        of: over.length,
        meal: "meal",
        where: dishes.map((dish) => dish.where),
        kind: must ? "must" : "nice",
        ok,
        food: { wish: wish.food.wish, dishes, fitting: fittingOf() },
      });
      if (must && !ok) {
        shortfalls.push(`Nothing in the plan uses up the ${wish.label}.`);
      }
      return;
    }
    kinds.push({
      id: wish.id,
      text: wish.text,
      label: wish.label,
      met: met.length,
      cells: met.map((index) => ({
        day: slots[index].day,
        meal: slots[index].meal,
      })),
      ...(quota ? { wanted } : {}),
      of: over.length,
      meal: mealWord,
      where,
      kind: must ? "must" : "nice",
      ok,
    });
    if (quota) {
      for (const index of met) {
        const main = slots[index].main;
        const slug =
          main && main.kind !== "leftover" && ctx.kindHas.get(main.slug)?.[k]
            ? main.slug
            : sidesOf(slots[index]).find(
                (each) => ctx.kindHas.get(each)?.[k] === true,
              );
        if (!slug) continue;
        countedFor.set(slug, [...(countedFor.get(slug) ?? []), wish.text]);
      }
    }
    const plural = (n: number) =>
      n === 1 ? mealWord : mealWord === "lunch" ? "lunches" : `${mealWord}s`;
    if (over.length === 0) {
      (must ? shortfalls : unmet).push(
        `“${wish.text}”${must ? "" : " (nice to have)"}: the plan has no ${plural(2)}.`,
      );
      return;
    }
    if (quota && wish.count! > over.length) {
      shortfalls.push(
        `“${wish.text}”: the plan has only ${over.length} ${plural(over.length)}, so it is held to ${over.length}.`,
      );
    }
    if (ok) return;
    const fitting = fittingOf();
    const from = `your ${mealWord} recipes${wish.part === "any" ? " and sides" : ""}`;
    const thin =
      fitting === 0
        ? ` None of ${from} counts as ${wish.label}.`
        : fitting < wanted
          ? ` Only ${fitting} of ${from} count${fitting === 1 ? "s" : ""} as ${wish.label}.`
          : "";
    const total = quota ? wanted : over.length;
    (must ? shortfalls : unmet).push(
      `“${wish.text}”${must ? "" : " (nice to have)"}: only ${met.length} of ${total} ${plural(total)}.${thin}`,
    );
  });
  for (const [slug, texts] of countedFor) {
    if (texts.length < 2) continue;
    kindNotes.push(
      `${nameOf(slug)} counts toward ${texts.map((text) => `“${text}”`).join(" and ")}.`,
    );
  }
  /* Your usual week, each night said. */
  const usual: PlanUsualReport[] = [
    ...ctx.out.map(({ day, meal, text }): PlanUsualReport => ({
      day,
      meal,
      text,
      weekday: dayDate(input.start, day).weekday,
      how: "out",
    })),
    ...slots.flatMap((slot, index): PlanUsualReport[] => {
      const night = slot.usual;
      if (!night) return [];
      const slug = mainSlug(ctx, index);
      const met =
        night.is === "leftovers"
          ? slot.main?.kind === "leftover"
          : slug !== undefined && night.slugs?.includes(slug) === true;
      const asked =
        !met &&
        !slot.pinned &&
        (slot.fixed || (slot.only !== undefined && !slot.usualOnly));
      return [
        {
          day: slot.day,
          meal: slot.meal,
          text: night.text,
          weekday: dayDate(input.start, slot.day).weekday,
          how: met ? "met" : asked ? "asked" : "short",
          ...(slug ? { dish: nameOf(slug) } : {}),
          ...(met || asked
            ? {}
            : {
                why: slot.pinned
                  ? "This dinner is kept from the plan before."
                  : night.is === "leftovers"
                    ? "No dinner before it makes enough to eat again."
                    : night.slugs?.length
                      ? "None of the recipes that fit it could be used."
                      : "None of your dinners fits it.",
              }),
        },
      ];
    }),
  ].sort((a, b) => a.day - b.day);
  if (input.cookBudget !== undefined) {
    const mains = slots.filter(
      (slot) => slot.main && slot.main.kind !== "leftover",
    ).length;
    if (mains > input.cookBudget && slots.some((slot) => slot.usualOnly)) {
      shortfalls.push(
        `Your usual week's dinners make it ${mains} cooks, over the ${input.cookBudget} asked for.`,
      );
    }
  }
  return {
    days,
    cooks,
    ...(usual.length > 0 ? { usual } : {}),
    shortfalls: [...new Set(shortfalls)],
    ...(unmet.length > 0 ? { unmet: [...new Set(unmet)] } : {}),
    ...(kinds.length > 0 ? { kinds } : {}),
    ...(kindNotes.length > 0 ? { kindNotes } : {}),
    score: Math.round(finalScore * 1000) / 1000,
  };
}

/**
 * 59c: a day's distance from its bound, as the two amounts are shown
 * ("1,886 kcal" and "1,900 kcal": "14 kcal"; never "0" for a miss).
 */
function gapWords(
  nutrient: PlanNutrient,
  value: number,
  bound: number,
): string {
  const step = nutrient === "iron" ? 0.1 : 1;
  const shown = (n: number) => Math.round(n / step) * step;
  const gap = Math.max(step, Math.abs(shown(bound) - shown(value)));
  return amountWords(nutrient, Math.round(gap / step) * step);
}

/** "Tue", "Tue and Thu", "Tue, Wed and Thu". */
function listWords(items: readonly string[]): string {
  return items.length <= 1
    ? (items[0] ?? "")
    : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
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
