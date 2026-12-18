import { getSearchCorpus } from "recipe-website-common/controller/data/read";
import { recipeItems } from "recipe-website-common/controller/data/readRecipeItem";
import { suggestExtra } from "recipe-website-common/util/suggestExtra";
import type { SuggestExtras } from "recipe-website-common/util/suggestSources";

// Statically rendered under `output: "export"`, as the search documents are:
// `force-static` bakes it at build.
export const dynamic = "force-static";

/**
 * 67b: what `/suggest`'s "Add all to a list" needs beyond the search
 * documents (`suggestExtra`: a line that links a recipe as written, a
 * heading's choice, fill-ins, steps that make alternatives, the servings),
 * only for the recipes that have some. Kept with the service worker's
 * shell, so the add works offline whatever was picked. A read that fails
 * fails the build, as 66d2's baked sources do.
 */
export async function GET() {
  const { recipes } = await getSearchCorpus();
  const extras: SuggestExtras = {};
  for (const { slug } of recipes) {
    const recipe = await recipeItems.read(slug);
    const extra = recipe ? suggestExtra(recipe) : undefined;
    if (extra) extras[slug] = extra;
  }
  return Response.json(extras);
}
