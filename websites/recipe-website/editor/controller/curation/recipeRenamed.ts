/**
 * A recipe rename's follow-through outside the content types (`onRename`),
 * the same for the edit form and the curation seat: the shopping lists'
 * items (52b), then the cooked log (71f) and the plans looked back on (72b). Each writes files and answers their
 * paths; the rename's own commit takes them all.
 */
import type { RenameContext } from "@discontent/cms/content/types";
import { repointCooked } from "./cooked";
import { repointLookBacks } from "./lookBack";
import { repointShoppingRecipe } from "./shopping";

export async function followRecipeRename({
  contentDirectory,
  previousSlug,
  slug,
  warn,
}: RenameContext): Promise<string[]> {
  return [
    ...(await repointShoppingRecipe(
      contentDirectory,
      previousSlug,
      slug,
      warn,
    )),
    ...(await repointCooked(contentDirectory, previousSlug, slug, warn)),
    ...(await repointLookBacks(contentDirectory, previousSlug, slug, warn)),
  ];
}
