/**
 * 62a (Da2): whether a linked page is worth a model's reading at all.
 *
 * The 61 real check (job 01M96XQ4NHZQ6AJ2HXRQ1TA6EP) sent two technique
 * pages a cake linked — room-temperature butter and the like — to Claude:
 * no recipe data, no ingredient list, about half that import's cost, and
 * both came back "not a recipe". So before a linked page goes to a model,
 * this cheap look over the page already fetched decides: the mapper found
 * a recipe body (a schema.org Recipe with lines or steps) — read it as
 * ever; otherwise its text (`pageText`, what a model would read) must show
 * an ingredient list — an "Ingredients" label of its own, or at least
 * `MIN_INGREDIENT_LINES` lines that read as ingredients (an amount first:
 * `looksLikeIngredient`, the gap filler's own rule). Neither, and the page
 * is "not a recipe" without a model call.
 *
 * Pure, no I/O: the page is the one the import fetched, never a second
 * request, and never a model read just to list candidates.
 */
import type { ImportedRecipe } from "recipe-website-common/util/importRecipeData";
import { pageText } from "recipe-website-common/util/pageText";
import { looksLikeIngredient } from "recipe-website-common/util/ingredientLooks";
import { ImportError } from "./errors";

/** A linked page the cheap look turned away: never read by a model. */
export class NotARecipeError extends ImportError {}

/** Amount-first lines a page with no "Ingredients" label must show. */
export const MIN_INGREDIENT_LINES = 3;

/** "Ingredients", "You'll need", "What you need" — a label line of its own. */
const INGREDIENTS_LABEL =
  /^(ingredients?|you(?:'|’)?ll need|you will need|what you(?:'|’)?ll need|what you need)\s*:?$/iu;

/** A markdown line as a person reads it: no heading marks, bullets or bold. */
function bare(line: string): string {
  return line
    .replace(/^\s*#{1,6}\s+/, "")
    .replace(/^\s*(?:[-*+•▪]\s+)+/, "")
    .replace(/\*\*|__/g, "")
    .trim();
}

/**
 * Whether a page's text reads as holding a recipe's ingredients (see the
 * module comment): a label line, or enough amount-first lines.
 */
export function textReadsAsRecipe(text: string): boolean {
  let amounts = 0;
  for (const raw of text.split("\n")) {
    const line = bare(raw);
    if (!line) continue;
    if (INGREDIENTS_LABEL.test(line)) return true;
    if (looksLikeIngredient(line)) {
      amounts += 1;
      if (amounts >= MIN_INGREDIENT_LINES) return true;
    }
  }
  return false;
}

/** The mapper found what a recipe is made of: lines or steps. */
function hasRecipeBody(mapped: Partial<ImportedRecipe> | undefined): boolean {
  return (
    !!mapped &&
    !mapped.partial &&
    ((mapped.ingredients?.length ?? 0) > 0 ||
      (mapped.instructions?.length ?? 0) > 0)
  );
}

/**
 * Why a fetched linked page is not worth reading, or nothing when it is:
 * a recipe body from its own data, or text that reads as a recipe.
 */
export function notARecipeReason(
  mapped: Partial<ImportedRecipe> | undefined,
  html: string,
): string | undefined {
  if (hasRecipeBody(mapped)) return undefined;
  let text: string;
  try {
    text = pageText(html);
  } catch {
    /* A page the text reader cannot walk: let the reading decide. */
    return undefined;
  }
  if (textReadsAsRecipe(text)) return undefined;
  return "its page has no recipe data and nothing that reads as ingredients — not sent to a model";
}
