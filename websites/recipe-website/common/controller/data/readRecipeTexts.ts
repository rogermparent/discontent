import { readContentFileOrNull } from "@discontent/cms/content/readContentFile";
import { flatSteps } from "../../components/Form/Instructions/stepChecks";
import { cleanNotes } from "../../util/recipeNotes";
import { stepPlainText } from "../../util/stepPlainText";
import type { RecipeText } from "../../util/textMatch";
import { recipeContentConfig } from "../recipeContentConfig";
import type { Recipe, RecipeEntryKey, RecipeEntryValue } from "../types";

/** How many `recipe.json` reads run at once while the corpus is read. */
const READ_BATCH = 32;

/**
 * A recipe's steps (`flatSteps`: every group's, in order; then
 * `stepPlainText`) and notes (`cleanNotes`, then the same plain-words
 * pass), blank ones dropped.
 */
export function recipeText(
  recipe: Pick<Recipe, "instructions" | "notes">,
): RecipeText {
  return {
    steps: flatSteps(recipe.instructions ?? [])
      .map((step) => stepPlainText(step.text))
      .filter(Boolean),
    notes: cleanNotes(recipe.notes)
      .map((note) => stepPlainText(note))
      .filter(Boolean),
  };
}

/**
 * These recipes' steps and notes, read from each `recipe.json` through the
 * engine (`readContentFileOrNull`: no new filesystem call in traced code).
 * The caller's index decides which recipes there are — a reader never builds
 * one (F30) — and a file that is gone or unreadable is a recipe with no
 * text, not a failed search.
 */
export async function readRecipeTexts(
  slugs: readonly string[],
  contentDirectory?: string,
): Promise<Map<string, RecipeText>> {
  const texts = new Map<string, RecipeText>();
  for (let start = 0; start < slugs.length; start += READ_BATCH) {
    const batch = slugs.slice(start, start + READ_BATCH);
    const recipes = await Promise.all(
      batch.map((slug) =>
        readContentFileOrNull<Recipe, RecipeEntryValue, RecipeEntryKey>({
          config: recipeContentConfig,
          slug,
          contentDirectory,
        }).catch(() => null),
      ),
    );
    batch.forEach((slug, index) => {
      const recipe = recipes[index];
      if (recipe) texts.set(slug, recipeText(recipe));
    });
  }
  return texts;
}

/**
 * `/search/text`'s document (71a): each recipe's steps and notes by slug,
 * those with neither left out.
 */
export function recipeTextDocument(
  texts: ReadonlyMap<string, RecipeText>,
): Record<string, RecipeText> {
  return Object.fromEntries(
    [...texts].filter(
      ([, text]) => text.steps.length > 0 || text.notes.length > 0,
    ),
  );
}
