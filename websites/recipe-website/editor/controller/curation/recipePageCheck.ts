/**
 * 62a (Da2): whether a linked page is worth a model's reading at all.
 *
 * The 61 real check (job 01M96XQ4NHZQ6AJ2HXRQ1TA6EP) sent two technique
 * pages a cake linked — room-temperature butter and the like — to Claude:
 * no recipe data, no ingredient list, about half that import's cost, and
 * both came back "not a recipe". So before a linked page goes to a model,
 * this cheap look over the page already fetched decides.
 *
 * It errs toward letting a page through: a wasted model read is cheap, a
 * lost recipe is not. A page is read when any of these holds —
 * - the mapper found a recipe body (a schema.org Recipe with lines or
 *   steps);
 * - its text (`pageText`, what a model would read) has an ingredients label
 *   line ("Ingredients", "Ingredients for the crust", "INGREDIENTS (serves
 *   4)", "You'll need", and the common non-English ones: Zutaten,
 *   ingrédients, ingredientes, ingredienti, ingrediënten, składniki,
 *   ingredienser, 材料, 재료, 配料);
 * - at least `MIN_INGREDIENT_LINES` lines read as amounts — amount first
 *   (`looksLikeIngredient`, the gap filler's rule, after the "1. " an `<ol>`
 *   item gets) or a unit in words ("one cup flour", "a pinch of salt");
 * - a directions label ("Directions", "Instructions", "Method", "Steps", …)
 *   with a list under it.
 * None of these, and the page is "not a recipe" without a model call.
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

/** Amount lines a page with no label must show. */
export const MIN_INGREDIENT_LINES = 3;

/**
 * An ingredients label line: the word first, then at most a short tail
 * ("for the crust", "(serves 4)", "（2人分）", a colon). Not followed by a
 * letter, so "Ingredientsandmore" and "材料費" are not labels, while
 * "ingredientes" matches its own spelling.
 */
const INGREDIENTS_LABEL =
  /^(?:ingredients?|zutaten|ingr[ée]dients?|ingredientes|ingredienti|ingredi[ëe]nten|sk[łl]adniki|ingredienser|材料|재료|配料|you(?:'|’)?ll need|you will need|what you(?:'|’)?ll need|what you need)(?![\p{L}\p{N}]).{0,40}$/iu;

/** A directions label line, the same shape: the word first, a short tail. */
const DIRECTIONS_LABEL =
  /^(?:directions?|instructions?|method|steps|preparation|how to make it|zubereitung|anleitung|pr[ée]paration|preparaci[óo]n|instrucciones|procedimento|preparazione|bereiding|przygotowanie|fremgangsm[åa]de|作り方|만드는 법|做法|步骤)(?![\p{L}\p{N}]).{0,40}$/iu;

/** A markdown list item: a bullet, or "1." / "1)". */
const LIST_ITEM = /^\s*(?:[-*+•▪]|\d{1,3}[.)])\s+\S/;

/** How many lines below a directions label its list may start. */
const LIST_REACH = 3;

/**
 * An amount in words, then a unit: "one cup flour", "a pinch of salt",
 * "half a teaspoon of cumin", "two large eggs".
 */
const WORD_AMOUNT =
  /^(?:an?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|half(?: an?)?|a half|a few|a couple(?: of)?|several)\s+(?:heaping\s+|level\s+|scant\s+|large\s+|medium\s+|small\s+)?(?:cups?|tablespoons?|tbsps?|teaspoons?|tsps?|pinch(?:es)?|dash(?:es)?|handfuls?|pounds?|lbs?|ounces?|oz|grams?|kilograms?|kg|millilit(?:er|re)s?|ml|lit(?:er|re)s?|cloves?|sticks?|cans?|jars?|bunch(?:es)?|sprigs?|slices?|eggs?|onions?|lemons?|limes?|sheets?|packages?|packets?)\b/i;

/** A markdown line as a person reads it: no heading marks, bullets or bold. */
function bare(line: string): string {
  return line
    .replace(/^\s*#{1,6}\s+/, "")
    .replace(/^\s*(?:[-*+•▪]\s+)+/, "")
    .replace(/\*\*|__/g, "")
    .trim();
}

/** A line that reads as an amount: amount first (an `<ol>`'s "1. " off), or in words. */
function readsAsAmount(line: string): boolean {
  const item = line.replace(/^\d{1,3}\s*[.)]\s+/, "");
  if (looksLikeIngredient(item)) return true;
  return WORD_AMOUNT.test(item) && item.length <= 120 && !/[.!?]$/.test(item);
}

/**
 * Whether a page's text reads as holding a recipe (see the module comment):
 * an ingredients label, enough amount lines, or a directions label with a
 * list under it.
 */
export function textReadsAsRecipe(text: string): boolean {
  const raws = text.split("\n").filter((raw) => raw.trim() !== "");
  let amounts = 0;
  for (let index = 0; index < raws.length; index += 1) {
    const line = bare(raws[index]);
    if (!line) continue;
    if (INGREDIENTS_LABEL.test(line)) return true;
    if (
      DIRECTIONS_LABEL.test(line) &&
      raws
        .slice(index + 1, index + 1 + LIST_REACH)
        .some((next) => LIST_ITEM.test(next))
    ) {
      return true;
    }
    if (readsAsAmount(line)) {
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
  return "its page has no recipe data and nothing that reads as ingredients or directions — not sent to a model";
}
