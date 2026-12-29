/**
 * Recipes a book has twice: which pairs to show, and what says so.
 *
 * A guess for a person to judge, never a verdict. The same name is no proof:
 * of four pairs once checked by hand, three were different dishes. So each
 * pair carries what the two have in common in numbers, the surest come first,
 * and a pair that shares only its name is listed apart.
 *
 * Three things make a pair:
 *
 * - both came from the same page, and are named or made alike (one page can
 *   hold several recipes, so the page alone is not enough);
 * - their names read as one dish (`closeDishName`: "Prime Rib" and "Prime
 *   Rib Recipe");
 * - their ingredients are the same, amounts and all, under another name.
 *
 * Never a pair: two recipes where one is an ingredient of the other ("Pie
 * Crust" in "Pie"), and a pair a person has said is two recipes.
 *
 * Pure: `controller/curation/recipeTwins.ts` reads the files.
 */
import { recipeLinkSlugs } from "../controller/buildIndexValue";
import type { Recipe } from "../controller/types";
import { closeDishName, nameWords } from "./closeRecipeName";
import { nameKey, parseIngredientList } from "./ingredientNames";
import { lineKey } from "./lineGroups";
import { sourceUrlKey } from "./sourceUrlKey";

/** How alike two ingredient lists are. */
export interface IngredientOverlap {
  /** Foods in both, whatever the amounts. */
  shared: number;
  /** Foods in either. */
  total: number;
  /** `shared` as a share of the two lists, 0 to 1 (Dice). */
  foods: number;
  /** Lines written the same way, amounts included, 0 to 1 (Dice). */
  lines: number;
}

/**
 * - `same`: nearly the same ingredients. Most likely one recipe, twice.
 * - `close`: named alike or from one page, with ingredients that differ.
 * - `name`: named alike and little else. Often two recipes.
 */
export type TwinSort = "same" | "close" | "name";

export interface TwinPair {
  /** Slugs, in alphabetical order. */
  a: string;
  b: string;
  sort: TwinSort;
  samePage: boolean;
  sameName: boolean;
  overlap: IngredientOverlap;
}

export interface TwinRecipe {
  slug: string;
  recipe: Pick<Recipe, "name" | "source" | "ingredients">;
}

interface Read {
  slug: string;
  name: string;
  words: Set<string>;
  page?: string;
  list: List;
  links: Set<string>;
}

/** At or above this share of the same foods, two lists are the same dish's. */
export const SAME_FOODS = 0.8;
/** Under this, a shared name is all the two have in common. */
export const CLOSE_FOODS = 0.5;
/** Another name altogether: more of the list, and the amounts, must agree. */
const RENAMED_FOODS = 0.9;
const RENAMED_LINES = 0.6;
/** … and a list long enough that agreeing means something. */
const RENAMED_MIN = 6;

function dice(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (a.size + b.size === 0) return 0;
  return (2 * common(a, b)) / (a.size + b.size);
}

function common(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  let count = 0;
  for (const one of a) if (b.has(one)) count += 1;
  return count;
}

interface List {
  lines: Set<string>;
  readonly foods: Set<string>;
}

/**
 * An ingredient list as its lines and its foods, headings left out. The
 * foods are read when first asked for: reading a line as a food is most of
 * the work here, and few recipes ever get that far.
 */
function readList(ingredients: Recipe["ingredients"]): List {
  const written = (ingredients ?? []).filter(({ type }) => type !== "heading");
  const texts = written.map(({ ingredient }) => ingredient);
  let foods: Set<string> | undefined;
  return {
    lines: new Set(texts.map(lineKey).filter(Boolean)),
    get foods() {
      foods ??= new Set(
        parseIngredientList(texts)
          .map(({ alternatives }) =>
            alternatives.map(nameKey).filter(Boolean).sort().join("|"),
          )
          .filter(Boolean),
      );
      return foods;
    },
  };
}

function overlapOf(a: List, b: List): IngredientOverlap {
  const shared = common(a.foods, b.foods);
  return {
    shared,
    total: a.foods.size + b.foods.size - shared,
    foods: dice(a.foods, b.foods),
    lines: dice(a.lines, b.lines),
  };
}

export function ingredientOverlap(
  a: Recipe["ingredients"],
  b: Recipe["ingredients"],
): IngredientOverlap {
  return overlapOf(readList(a), readList(b));
}

/** The lines of `mine` that `theirs` doesn't have, as written. */
export function linesOnlyIn(
  mine: Recipe["ingredients"],
  theirs: Recipe["ingredients"],
): string[] {
  const there = readList(theirs).lines;
  return (mine ?? [])
    .filter(({ type }) => type !== "heading")
    .map(({ ingredient }) => ingredient)
    .filter((line) => lineKey(line) && !there.has(lineKey(line)));
}

/** One name for a pair, whichever way round it is given. */
export function pairKey(a: string, b: string): string {
  return a < b ? `${a}\n${b}` : `${b}\n${a}`;
}

/** The recipes this one's ingredients link to: its parts. */
export function ingredientParts(
  recipe: Pick<Recipe, "ingredients">,
): Set<string> {
  return new Set(
    (recipe.ingredients ?? []).flatMap(({ ingredient }) =>
      recipeLinkSlugs(ingredient),
    ),
  );
}

function read({ slug, recipe }: TwinRecipe): Read {
  const page = recipe.source?.url ? sourceUrlKey(recipe.source.url) : undefined;
  return {
    slug,
    name: recipe.name ?? "",
    words: new Set(nameWords(recipe.name ?? "")),
    ...(page ? { page } : {}),
    list: readList(recipe.ingredients),
    links: ingredientParts(recipe),
  };
}

/**
 * Pairs that share something in `index`, with how many things they share: a
 * thousand recipes are half a million pairs, and nearly all share nothing.
 */
function sharing(
  recipes: readonly Read[],
  keys: (recipe: Read) => Iterable<string>,
): Map<string, { a: Read; b: Read; count: number }> {
  const index = new Map<string, Read[]>();
  const pairs = new Map<string, { a: Read; b: Read; count: number }>();
  for (const recipe of recipes) {
    for (const key of keys(recipe)) {
      const holders = index.get(key);
      if (!holders) {
        index.set(key, [recipe]);
        continue;
      }
      for (const other of holders) {
        const id = pairKey(recipe.slug, other.slug);
        const pair = pairs.get(id);
        if (pair) pair.count += 1;
        else pairs.set(id, { a: other, b: recipe, count: 1 });
      }
      holders.push(recipe);
    }
  }
  return pairs;
}

/**
 * Each recipe's rarest lines, enough of them that two lists as alike as
 * `RENAMED_LINES` must share one: everyone has "1 teaspoon salt", and
 * pairing them all up by it would be most of the work. (Two lists that alike
 * share at least `t / (2 - t)` of either's lines, so what is left out here is
 * too few to hold every shared one.)
 */
function rarestLines(recipes: readonly Read[]): (recipe: Read) => string[] {
  const held = new Map<string, number>();
  for (const { list } of recipes) {
    for (const line of list.lines) held.set(line, (held.get(line) ?? 0) + 1);
  }
  const least = RENAMED_LINES / (2 - RENAMED_LINES);
  return ({ list }) => {
    const lines = [...list.lines].sort(
      (a, b) => held.get(a)! - held.get(b)! || (a < b ? -1 : 1),
    );
    return lines.slice(0, lines.length - Math.ceil(least * lines.length) + 1);
  };
}

const ORDER: Record<TwinSort, number> = { same: 0, close: 1, name: 2 };

/**
 * Every pair worth a look, the surest first. `apart` holds the pairs a
 * person has said are two recipes, by `pairKey`.
 */
export function findTwins(
  recipes: readonly TwinRecipe[],
  apart: ReadonlySet<string> = new Set(),
): TwinPair[] {
  const all = recipes.map(read);
  const found = new Map<string, TwinPair>();

  const consider = (a: Read, b: Read) => {
    const id = pairKey(a.slug, b.slug);
    if (a.slug === b.slug || found.has(id) || apart.has(id)) return;
    if (a.links.has(b.slug) || b.links.has(a.slug)) return;
    const samePage = a.page !== undefined && a.page === b.page;
    const sameName = closeDishName(a.name, b.name);
    if (
      !samePage &&
      !sameName &&
      dice(a.list.lines, b.list.lines) < RENAMED_LINES
    ) {
      return;
    }
    const overlap = overlapOf(a.list, b.list);
    const renamed =
      Math.min(a.list.foods.size, b.list.foods.size) >= RENAMED_MIN &&
      overlap.foods >= RENAMED_FOODS &&
      overlap.lines >= RENAMED_LINES;
    if (
      !sameName &&
      !renamed &&
      !(samePage && Math.max(overlap.foods, overlap.lines) >= SAME_FOODS)
    ) {
      return;
    }
    const alike = Math.max(overlap.foods, overlap.lines);
    const [first, second] = a.slug < b.slug ? [a, b] : [b, a];
    found.set(id, {
      a: first.slug,
      b: second.slug,
      sort:
        alike >= SAME_FOODS
          ? "same"
          : samePage || alike >= CLOSE_FOODS
            ? "close"
            : "name",
      samePage,
      sameName,
      overlap,
    });
  };

  for (const { a, b } of sharing(all, ({ page }) =>
    page ? [page] : [],
  ).values()) {
    consider(a, b);
  }
  /* A close name shares most of the shorter name's words (`CLOSE_NAME_MIN`
   * over the whole, or over the part in brackets), so the rest are not
   * worth the closer reading. */
  for (const { a, b, count } of sharing(all, ({ words }) => words).values()) {
    if (count >= 0.7 * Math.min(a.words.size, b.words.size)) consider(a, b);
  }
  /* `consider` counts the lines; this only finds who to count. */
  const rare = rarestLines(all);
  for (const { a, b } of sharing(all, rare).values()) consider(a, b);

  return [...found.values()].sort(
    (x, y) =>
      ORDER[x.sort] - ORDER[y.sort] ||
      Number(y.samePage) - Number(x.samePage) ||
      y.overlap.foods - x.overlap.foods ||
      (x.a < y.a ? -1 : 1),
  );
}

/** What the two have in common, in words: "From the same page. 9 of 11 ingredients the same." */
export function twinReasons(pair: TwinPair): string[] {
  const { shared, total } = pair.overlap;
  return [
    ...(pair.samePage ? ["From the same page"] : []),
    ...(pair.sameName ? ["Named alike"] : ["Named differently"]),
    ...(total > 0
      ? [
          shared === total
            ? `All ${total} ingredients the same`
            : `${shared} of ${total} ingredients the same`,
        ]
      : ["No ingredients to compare"]),
  ];
}
