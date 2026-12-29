/**
 * Your usual week in a plan (`common/util/usualWeek.ts`): which nights a
 * plan's days have, what the ask says otherwise, and the recipes each night
 * may be. All in code: no model reads a usual night.
 *
 * - **The ask wins** (`readUsualAsk`). "Ignore my usual week" leaves every
 *   night out. A weekday it says something of ("tacos on Monday", "we're home
 *   Saturday") sets that night aside. "Eating out Friday" and "leftovers on
 *   Thursday" are that night, usual or not.
 * - **A diet holds** (`usualPool`): with a diet asked, a night's recipes are
 *   judged as the plan's others are, since the plan's own draw of each course
 *   may hold none of them.
 */
import { fold } from "recipe-website-common/util/fold";
import {
  dayDate,
  type PlanUsualNight,
  type PoolDish,
} from "recipe-website-common/util/planDays";
import type { SuggestBook } from "recipe-website-common/util/suggestPicker";
import {
  readUsualNight,
  usualDayOf,
  usualDishes,
  type UsualDay,
  type UsualWeek,
} from "recipe-website-common/util/usualWeek";

/** What an ask says of your usual week. */
export interface UsualAsk {
  /** "Ignore my usual week". */
  none: boolean;
  /** Weekdays it says something of, and the night it says when it is one. */
  days: Partial<Record<UsualDay, "aside" | "out" | "leftovers">>;
}

/** "Not my usual", "ignore the usual week": to its clause's end. */
const IGNORE =
  /\b(?:ignore|ignoring|forget|skip|skipping|drop|without|not|don'?t|except|instead of)\s+(?:(?:about|to|follow|following|use|using|do|doing|have|having|want|plan|keep|for)\s+){0,3}(?:my|our|the)\s+usual(?:\s+(?:week|nights?|days|dinners?|plan))?(?:\s+(?:this|next)\s+(?:week|time))?\s*(?:$|[.;:,!?\n]|\band\b|\bbut\b)/g;
/** "Don't forget my usual week" asks for it. */
const KEEP =
  /\b(?:don'?t|do not|never|without|not)\s+(?:(?:to|you|please|ever)\s+)?$/;
/** "Don't follow my usual week" is not that. */
const DROPS = /^(?:ignore|ignoring|forget|skip|skipping|drop)\b/;

function ignoresUsual(text: string): boolean {
  return [...text.matchAll(IGNORE)].some(
    (match) => !(DROPS.test(match[0]) && KEEP.test(text.slice(0, match.index))),
  );
}

/* Never "sun-dried tomatoes" or "sat fat". */
const DAY =
  "(?:sun(?![- ]dried)|mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?! fat)(?:ur)?)(?:days?)?(?:'s)?";
const DAY_RE = new RegExp(`\\b${DAY}\\b`, "g");
/** The plan's span, not a night: "starting Monday", "Monday to Friday". */
const SPAN = new RegExp(
  `\\b(?:start(?:s|ing)?(?: (?:on|from))?|from|beginning|week of|through|thru|until|till|to) ${DAY}\\b|\\b${DAY} (?:to|through|thru|until|till|-) ${DAY}\\b`,
  "g",
);

const OTHER_MEAL = /\b(?:breakfasts?|brunch(?:es)?|lunch(?:es)?|snacks?)\b/;
const DINNER = /\b(?:dinners?|suppers?)\b/;

/** "Plan dinner for Tuesday" names a night and says nothing of it. */
const ONLY_PLANS =
  /\b(?:plan|make|give|get|me|us|we|i|need|want|please|can|could|you|a|the|my|our|some|just|only|with|dinners?|suppers?|meals?|people|\d{1,2}|two|three|four|five|six|seven)\b/g;

/** What an ask says of the usual week (see the module note). */
export function readUsualAsk(ask: string): UsualAsk {
  const text = fold(ask).replace(/[’‘]/g, "'").replace(/[–—]/g, "-");
  const out: UsualAsk = { none: ignoresUsual(text), days: {} };
  let before: "aside" | "out" | "leftovers" | undefined;
  for (const raw of text.split(/[.;:!?\n,]+|\s+(?:and|but|then)\s+/)) {
    const clause = raw.replace(SPAN, " ").trim();
    const days = clause.match(DAY_RE) ?? [];
    /* "No lunch on Friday" says nothing of Friday's dinner. */
    if (days.length === 0 || (OTHER_MEAL.test(clause) && !DINNER.test(clause)))
      continue;
    const rest = clause
      .replace(DAY_RE, " ")
      .replace(/\b(?:on|for|every|each|this|next|nights?|or)\b/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    /* "Eating out Friday and Saturday": Saturday says what Friday did. */
    if (rest) {
      const night = readUsualNight(rest);
      before =
        night && night.is !== "dish"
          ? night.is
          : rest.replace(ONLY_PLANS, " ").trim()
            ? "aside"
            : undefined;
    }
    if (!before) continue;
    for (const day of days) out.days[usualDayOf(day)] = before;
  }
  return out;
}

/** The plan's usual nights, each a dinner on its day. */
export function usualNights(
  plan: { days: number; start: string },
  week: UsualWeek,
  ask: UsualAsk,
): PlanUsualNight[] {
  const out: PlanUsualNight[] = [];
  for (let day = 1; day <= plan.days; day++) {
    const key = usualDayOf(dayDate(plan.start, day).weekday);
    const said = ask.days[key];
    const cell = { day, meal: "dinner" };
    if (said === "out") out.push({ ...cell, text: "eating out", is: "out" });
    else if (said === "leftovers") {
      out.push({ ...cell, text: "leftovers", is: "leftovers" });
    }
    const text = week[key];
    if (said || ask.none || text === undefined) continue;
    const night = readUsualNight(text);
    if (night) out.push({ ...cell, text, is: night.is });
  }
  return out;
}

/** Each dish night with the recipes it may be, from your book. */
export function withUsualDishes(
  nights: readonly PlanUsualNight[],
  book: SuggestBook,
): PlanUsualNight[] {
  const known = new Map<string, string[]>();
  return nights.map((night) => {
    if (night.is !== "dish") return night;
    let slugs = known.get(night.text);
    if (!slugs) {
      const read = readUsualNight(night.text);
      slugs = read?.is === "dish" ? usualDishes(book, read) : [];
      known.set(night.text, slugs);
    }
    return { ...night, slugs };
  });
}

/** The recipes the nights may be, each once. */
export function usualSlugs(nights: readonly PlanUsualNight[]): string[] {
  return [...new Set(nights.flatMap((night) => night.slugs ?? []))];
}

/**
 * The candidates with a recipe that is only a usual night's (its tags give it
 * no meal: a pizza) kept to that night, so it is no other night's dinner.
 */
export function usualOnlyDishes(
  pool: readonly PoolDish[],
  slugs: readonly string[],
  plansOtherwise: (slug: string) => boolean,
): PoolDish[] {
  const nights = new Set(slugs);
  return pool.map((dish) =>
    nights.has(dish.slug) && !plansOtherwise(dish.slug)
      ? { ...dish, roles: [] }
      : dish,
  );
}

/**
 * `pool` (what a diet let through of `candidates`) with each dish night's own
 * recipes judged too, by `judge`, and those it lets through added.
 */
export async function usualPool(
  nights: readonly PlanUsualNight[],
  candidates: readonly PoolDish[],
  pool: readonly PoolDish[],
  judge: (dishes: PoolDish[]) => Promise<PoolDish[]>,
): Promise<PoolDish[]> {
  const out = [...pool];
  const have = new Set(pool.map((dish) => dish.slug));
  const bySlug = new Map(candidates.map((dish) => [dish.slug, dish]));
  const asked = new Set<string>();
  for (const night of nights) {
    if (night.is !== "dish" || asked.has(night.text)) continue;
    asked.add(night.text);
    const rest = (night.slugs ?? []).flatMap((slug) => {
      const dish = have.has(slug) ? undefined : bySlug.get(slug);
      return dish ? [dish] : [];
    });
    if (rest.length === 0) continue;
    /* As dinners, and counted, so the judge reads every one it has room for. */
    const passed = await judge(
      rest.map((dish) => ({ ...dish, roles: ["dinner"], counted: true })),
    );
    for (const dish of passed) {
      const own = bySlug.get(dish.slug)!;
      have.add(dish.slug);
      out.push(dish.misses ? { ...own, misses: dish.misses } : own);
    }
  }
  return out;
}

/** How to plan without it, said once with the nights. */
export const USUAL_HINT =
  "Dinners follow your usual week (Settings › My days). Say “ignore my usual week”, or what a night is (“cook on Saturday”), to plan it another way.";
