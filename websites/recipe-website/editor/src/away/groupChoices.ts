import type { Library } from "recipe-website-common/library/library";
import { libraryGroups } from "recipe-website-common/library/views";
import {
  groupHasRecipe,
  type GroupChoice,
} from "recipe-website-common/util/groupChoices";

/** The plans and groups to pick from, as the kept library has them. */
export function groupChoicesFrom(
  library: Library,
  recipe: string,
): GroupChoice[] {
  return libraryGroups(library).map(({ slug, name, itemCount }) => ({
    slug,
    name,
    itemCount,
    hasRecipe: groupHasRecipe(library.groups[slug]?.items, recipe),
  }));
}
