import { recipeItems } from "recipe-website-common/controller/data/readRecipeItem";
import { groupItems } from "recipe-website-common/controller/data/readGroupItem";
import {
  gatherShoppingSources,
  type ShoppingSources,
} from "recipe-website-common/util/shoppingAdd";

/**
 * 66d2, at build: what an add from this page could read — the recipe or the
 * plan's tree, their recipes and every sub-recipe a line links — baked into
 * the page, so "Add to list" works in the browser with no server (and
 * offline). Read through the same cached item reads the pages use.
 */
export function shoppingSourcesFor(
  input: { recipe: string } | { group: string },
): Promise<ShoppingSources> {
  return gatherShoppingSources(input, {
    readRecipe: (slug) => recipeItems.read(slug),
    readGroup: (slug) => groupItems.read(slug),
  });
}
