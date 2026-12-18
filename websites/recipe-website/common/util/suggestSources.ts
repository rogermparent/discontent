/**
 * What `/suggest`'s "Add all to a list" reads (67b). A pick may be any
 * recipe, and the recipe and plan pages bake only their own sources (66d2),
 * so the add rebuilds each recipe's lines from the search documents the
 * page already holds — kept offline by the service worker — and one small
 * baked document of what flattening loses (`/suggest/sources`):
 *
 * - the lines, flattened (`/search/ingredients`), and which are headings
 *   (`ingredientHeadings` on `/search/all`): what the add reads of a line
 *   is its flattened text (`recipeLines`), so a flattened line adds the
 *   same;
 * - **the extras**, per recipe, only where there are some: a line that
 *   links a recipe, as written (the link's place decides a sub-recipe,
 *   `subRecipeLink`); a line's fill-ins (65k2); a heading's `choice`, and
 *   the steps of a recipe whose step groups make alternatives (45e:
 *   nothing else of a step is read there); and the yield read as servings,
 *   for the people cooked for.
 *
 * On the real book (1,146 recipes, 2026-12-18) the extras are 54 KB (14 KB
 * gzipped), where whole lines would be 1.2 MB; every one of its recipes
 * rebuilt this way added exactly what the whole recipe adds, and
 * `test/suggestPicker.test.ts` checks the same on a fixture.
 *
 * The picks go on the list as one plan, through the plan add (scales,
 * sub-recipes, the same warnings): a plan of their own, never stored.
 *
 * Pure, and safe in the browser.
 */
import type { Ingredient, InstructionEntry, Recipe } from "../controller/types";
import type { IngredientFill } from "./fills";
import { recipeLinkSlugs } from "../controller/buildIndexValue";
import { yieldReading } from "./servings";
import type { ShoppingRecipeSource, ShoppingSources } from "./shoppingAdd";

/** What flattening loses of a recipe, and its servings. */
export interface SuggestExtra {
  servings?: number;
  /** Line index → the line as written, for a line that links a recipe. */
  links?: Record<number, string>;
  /** Line index → a heading's `choice` (45e). */
  choices?: Record<number, string>;
  /** Line index → the line's fill-ins (65k2). */
  fills?: Record<number, IngredientFill[]>;
  /** The steps, only when their groups make alternatives. */
  instructions?: InstructionEntry[];
}

export type SuggestExtras = Record<string, SuggestExtra>;

/** A recipe's step groups make alternatives (a `choice` on a group). */
function stepsMatter(recipe: Pick<Recipe, "instructions">): boolean {
  return (recipe.instructions ?? []).some(
    (entry) =>
      "instructions" in entry &&
      typeof entry.choice === "string" &&
      entry.choice.trim() !== "",
  );
}

/** One recipe's extras, or `undefined` when it has none (build time). */
export function suggestExtra(recipe: Recipe): SuggestExtra | undefined {
  const extra: SuggestExtra = {};
  const servings = yieldReading(recipe.recipeYield)?.count;
  if (servings) extra.servings = servings;
  (recipe.ingredients ?? []).forEach(({ ingredient, choice, fills }, line) => {
    if (recipeLinkSlugs(ingredient).length > 0) {
      (extra.links ??= {})[line] = ingredient;
    }
    if (typeof choice === "string" && choice.trim() !== "") {
      (extra.choices ??= {})[line] = choice;
    }
    if (fills?.length) (extra.fills ??= {})[line] = fills;
  });
  if (recipe.instructions && stepsMatter(recipe)) {
    extra.instructions = recipe.instructions;
  }
  return Object.keys(extra).length > 0 ? extra : undefined;
}

/** What the search documents hold of a recipe. */
export interface SuggestIndexed {
  name: string;
  /** Flattened lines (`/search/ingredients`). */
  lines?: readonly string[];
  /** `ingredientHeadings` (`/search/all`). */
  headings?: readonly number[];
}

/** A recipe as the add reads it, rebuilt from the index and its extras. */
export function suggestRecipeSource(
  indexed: SuggestIndexed,
  extra: SuggestExtra | undefined,
): ShoppingRecipeSource {
  const headings = new Set(indexed.headings ?? []);
  const ingredients: Ingredient[] = (indexed.lines ?? []).map((text, line) => {
    const choice = extra?.choices?.[line];
    const fills = extra?.fills?.[line];
    return {
      ingredient: extra?.links?.[line] ?? text,
      ...(headings.has(line) ? { type: "heading" as const } : {}),
      ...(choice ? { choice } : {}),
      ...(fills ? { fills } : {}),
    };
  });
  return {
    name: indexed.name,
    ...(ingredients.length > 0 ? { ingredients } : {}),
    ...(extra?.instructions ? { instructions: extra.instructions } : {}),
  };
}

/** The plan the picks make, by a slug no stored plan can have. */
export const SUGGEST_PLAN = "__suggestions__";

/**
 * The shopping sources for adding `picks`, each at its scale, as one plan,
 * over every recipe in `recipes` (sub-recipes included). A pick not there
 * is skipped, and said.
 */
export function suggestShoppingSources(
  recipes: Record<string, ShoppingRecipeSource>,
  picks: readonly { slug: string; scale?: string }[],
  name = "Suggestions",
): ShoppingSources {
  return {
    recipes,
    groups: {
      [SUGGEST_PLAN]: {
        name,
        items: picks.map(({ slug, scale }) => ({
          recipe: slug,
          ...(scale ? { scale } : {}),
        })),
      },
    },
  };
}
