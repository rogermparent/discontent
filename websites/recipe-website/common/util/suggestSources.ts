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
import type { Ingredient, InstructionEntry } from "../controller/types";
import type { IngredientFill } from "./fills";
import type { ShoppingRecipeSource, ShoppingSources } from "./shoppingAdd";

/**
 * What flattening loses of one line, with the line's flattened text: the
 * index and this document may come from different builds (a deploy
 * between, or the worker's cross-build data cache), so an extra applies
 * only to a line that still reads the same — never to whatever line now
 * sits at its place.
 */
export interface SuggestLine {
  /** The line as `/search/ingredients` has it (`flattenMarkdown`). */
  text: string;
  /** The line as written, for a line that links a recipe. */
  line?: string;
  /** A heading's `choice` (45e). */
  choice?: string;
  /** The line's fill-ins (65k2). */
  fills?: IngredientFill[];
}

/** What flattening loses of a recipe, and its servings. */
export interface SuggestExtra {
  servings?: number;
  /**
   * The yield is counted pieces ("36 cookies"), not servings or a whole
   * item (`countedPieces`, the curator's own reading): `servingsScale`
   * never takes it under 1×.
   */
  pieces?: true;
  /** Line index → what that line loses. */
  lines?: Record<number, SuggestLine>;
  /** The steps, only when their groups make alternatives. */
  instructions?: InstructionEntry[];
}

export type SuggestExtras = Record<string, SuggestExtra>;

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
  /* Each extra applies to a line reading its text: at its own place, else
   * the first unclaimed line that does; else to none. */
  const lost = Object.entries(extra?.lines ?? {}).map(([at, each]) => ({
    at: Number(at),
    each,
    used: false,
  }));
  const claim = (text: string, at: number): SuggestLine | undefined => {
    const found =
      lost.find(
        (one) => !one.used && one.at === at && one.each.text === text,
      ) ?? lost.find((one) => !one.used && one.each.text === text);
    if (!found) return undefined;
    found.used = true;
    return found.each;
  };
  const ingredients: Ingredient[] = (indexed.lines ?? []).map((text, at) => {
    const kept = claim(text, at);
    return {
      ingredient: kept?.line ?? text,
      ...(headings.has(at) ? { type: "heading" as const } : {}),
      ...(kept?.choice ? { choice: kept.choice } : {}),
      ...(kept?.fills ? { fills: kept.fills } : {}),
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
