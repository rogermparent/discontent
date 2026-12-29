/**
 * What to cook instead of a planned dish (docs/plan-changes.md). Apart from
 * `planMove.ts`, because it reads the whole book: the plan page asks the editor
 * for it. Pure.
 */
import type { GroupItem } from "../controller/types";
import { slotOf } from "./goesWith";
import { eatersOf, mealOf, type DishYield } from "./planMove";
import { planRoles } from "./planPool";
import {
  seededDraw,
  type SuggestBook,
  type SuggestEntry,
} from "./suggestPicker";

export interface InsteadPick {
  slug: string;
  name: string;
  minutes?: number;
  /** Had lately: offered only because too little else fits. */
  lately?: true;
}

/** A recipe offered in a dish's place, and both yields, to scale it by. */
export type InsteadOffer = InsteadPick & {
  yields?: DishYield;
  /** The dish's it would replace. */
  was?: DishYield;
};

/** What to cook instead of a row's dish (`planInstead.ts`), best first. */
export interface PlanInstead {
  picks: InsteadOffer[];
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
