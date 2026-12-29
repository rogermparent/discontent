import { stat } from "node:fs/promises";
import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import { recipeVersion } from "../../library/library";
import type { RecipeMark } from "../../library/recipeMark";
import { getRecipeUploadPath } from "../filesystemDirectories";
import type { Recipe } from "../types";

/** The mark of a recipe as this site's content has it, for its page to carry. */
export async function readRecipeMark(
  slug: string,
  recipe: Recipe,
): Promise<RecipeMark> {
  const version = recipeVersion(recipe);
  if (!recipe.image) return { version };
  const photo = await stat(
    getRecipeUploadPath(getContentDirectory(), slug, recipe.image),
  ).catch(() => undefined);
  return { version, ...(photo ? { photo: String(photo.size) } : {}) };
}
