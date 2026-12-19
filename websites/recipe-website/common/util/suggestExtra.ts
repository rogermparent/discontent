/**
 * 67b: one recipe's extras for `/suggest/sources` (`suggestSources.ts`),
 * worked out at build time. Kept apart from the browser's half so the page
 * never bundles the markdown flattener.
 */
import type { Recipe } from "../controller/types";
import {
  flattenMarkdown,
  recipeLinkSlugs,
} from "../controller/buildIndexValue";
import { readsAsPieces, yieldReading } from "./servings";
import type { SuggestExtra, SuggestLine } from "./suggestSources";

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
  const reading = yieldReading(recipe.recipeYield);
  if (reading?.count) {
    extra.servings = reading.count;
    /* 68s: the curator's reading (`estimate` is only ever a whole item's). */
    if (readsAsPieces(reading)) extra.pieces = true;
  }
  (recipe.ingredients ?? []).forEach(({ ingredient, choice, fills }, at) => {
    const lost: Omit<SuggestLine, "text"> = {
      ...(recipeLinkSlugs(ingredient).length > 0 ? { line: ingredient } : {}),
      ...(typeof choice === "string" && choice.trim() !== "" ? { choice } : {}),
      ...(fills?.length ? { fills } : {}),
    };
    if (Object.keys(lost).length > 0) {
      (extra.lines ??= {})[at] = { text: flattenMarkdown(ingredient), ...lost };
    }
  });
  if (recipe.instructions && stepsMatter(recipe)) {
    extra.instructions = recipe.instructions;
  }
  return Object.keys(extra).length > 0 ? extra : undefined;
}
