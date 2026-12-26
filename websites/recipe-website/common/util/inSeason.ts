import type { MassagedRecipeEntry } from "../controller/data/read";
import { fold } from "./fold";
import { parseIngredientList } from "./ingredientNames";
import {
  COUNTRY_KEY,
  lineHas,
  PRODUCE,
  produce,
  readMonths,
  regionOf,
  type ProduceKey,
  type RegionKey,
} from "./produceSeasons";

/**
 * `/in-season` (docs/in-season.md): a region's year of produce, the recipes
 * each one is for, and what one month of it shows. Pure; the page's server
 * half makes `seasonItems` and the browser asks `monthView` for its own month.
 */

export interface SeasonRecipe {
  slug: string;
  name: string;
  image?: string;
}

export interface SeasonItem {
  key: ProduceKey;
  name: string;
  /** The months it is on the region's chart, 0 being January. */
  here: number[];
  /** The months the whole country has it, for what comes from farther away. */
  away: number[];
  recipes: SeasonRecipe[];
  /** How many more recipes it is in than `recipes` has. */
  more: number;
  /** What "More with …" searches for. */
  search: string;
}

/** Recipes shown for one thing; the rest are a search away. */
export const RECIPES_EACH = 4;

/** What the match reads of a recipe. */
export type SeasonBookRecipe = Pick<
  MassagedRecipeEntry,
  | "slug"
  | "name"
  | "date"
  | "image"
  | "ingredients"
  | "ingredientHeadings"
  | "ingredientAlternates"
>;

const PRODUCE_KEYS = Object.keys(PRODUCE) as ProduceKey[];

/**
 * Which of the produce each recipe is for, best first: named for it, then
 * dishes before drinks, then with a photo, then the newest. A line under an
 * "optional" or a garnish doesn't count, nor one that buys it canned, frozen
 * or dried (`lineHas`).
 */
export function recipesByProduce<T extends SeasonBookRecipe>(
  recipes: readonly T[],
  isDrink: (recipe: T) => boolean = () => false,
): Map<ProduceKey, T[]> {
  const found = new Map<ProduceKey, Array<{ recipe: T; rank: number }>>();
  for (const recipe of recipes) {
    const title = fold(recipe.name);
    const notTaken = new Set(recipe.ingredientAlternates);
    const lines = parseIngredientList(
      recipe.ingredients ?? [],
      recipe.ingredientHeadings,
    ).filter(({ line }) => !notTaken.has(line));
    for (const key of PRODUCE_KEYS) {
      const { title: pattern, named } = produce(key);
      const inTitle = pattern.test(title);
      if (named && !inTitle) continue;
      if (!lines.some((line) => lineHas(key, line))) continue;
      const rank =
        (inTitle ? 0 : 4) + (isDrink(recipe) ? 2 : 0) + (recipe.image ? 0 : 1);
      const rows = found.get(key) ?? [];
      rows.push({ recipe, rank });
      found.set(key, rows);
    }
  }
  return new Map(
    [...found].map(([key, rows]) => [
      key,
      rows
        .sort(
          (a, b) =>
            a.rank - b.rank ||
            b.recipe.date - a.recipe.date ||
            (a.recipe.slug < b.recipe.slug ? -1 : 1),
        )
        .map(({ recipe }) => recipe),
    ]),
  );
}

/** Everything a region's page may show in any month, by name. */
export function seasonItems(
  region: RegionKey,
  recipes: ReadonlyMap<ProduceKey, readonly SeasonBookRecipe[]>,
): SeasonItem[] {
  const here = regionOf(region).seasons;
  const away = region === COUNTRY_KEY ? {} : regionOf(COUNTRY_KEY).seasons;
  return PRODUCE_KEYS.flatMap((key): SeasonItem[] => {
    const months = here[key];
    const farther = away[key];
    if (!months && !farther) return [];
    const { name, search } = produce(key);
    const all = recipes.get(key) ?? [];
    return [
      {
        key,
        name,
        search,
        here: months ? readMonths(months) : [],
        away: farther ? readMonths(farther) : [],
        recipes: all.slice(0, RECIPES_EACH).map((recipe) => ({
          slug: recipe.slug,
          name: recipe.name,
          ...(recipe.image ? { image: recipe.image } : {}),
        })),
        more: Math.max(0, all.length - RECIPES_EACH),
      },
    ];
  }).sort((a, b) => a.name.localeCompare(b.name, "en"));
}

export interface MonthItem extends SeasonItem {
  /** Gone next month (from the same list). */
  last: boolean;
}

export interface MonthView {
  /** Grown in the region this month, the shortest season first. */
  here: MonthItem[];
  /** In season somewhere in the country, and not here. */
  away: MonthItem[];
  /** In season all year, here or in the shops: nothing to wait for. */
  always: SeasonItem[];
  /** Grown here next month and not this one. */
  next: SeasonItem[];
  /** Coming in from farther away next month, and in neither list now. */
  nextAway: SeasonItem[];
}

const YEAR = 12;

export function monthView(
  items: readonly SeasonItem[],
  month: number,
): MonthView {
  const after = (month + 1) % YEAR;
  const view: MonthView = {
    here: [],
    away: [],
    always: [],
    next: [],
    nextAway: [],
  };
  for (const item of items) {
    const { here, away } = item;
    if (here.length < YEAR && here.includes(month)) {
      view.here.push({ ...item, last: !here.includes(after) });
    } else if (here.length === YEAR || away.length === YEAR) {
      view.always.push(item);
    } else if (away.includes(month)) {
      view.away.push({ ...item, last: !away.includes(after) });
    }
    if (here.length < YEAR && here.includes(after) && !here.includes(month)) {
      view.next.push(item);
    } else if (
      away.length < YEAR &&
      away.includes(after) &&
      !away.includes(month) &&
      !here.includes(month) &&
      !here.includes(after)
    ) {
      view.nextAway.push(item);
    }
  }
  view.here.sort((a, b) => a.here.length - b.here.length);
  view.away.sort((a, b) => a.away.length - b.away.length);
  return view;
}
