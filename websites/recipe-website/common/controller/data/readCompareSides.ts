import type { CompareSide } from "../../util/compareRecipes";
import { compareSide, compareTables } from "../../util/compareSide";
import { currentRecipeSlug } from "./readFormerSlugs";
import { gramsBankOrSeed, readGramsBankEntries } from "./readGramsBank";
import {
  nutritionBankOrSeed,
  readNutritionBankData,
} from "./readNutritionBank";
import { recipeItems } from "./readRecipeItem";

/** The recipes `/compare` was asked for, by the slug asked; null when gone. */
export async function readCompareSides(
  slugs: readonly string[],
): Promise<Record<string, CompareSide | null>> {
  if (slugs.length === 0) return {};
  const [grams, nutrition, recipes] = await Promise.all([
    readGramsBankEntries().catch(gramsBankOrSeed),
    readNutritionBankData().catch(nutritionBankOrSeed),
    Promise.all(
      slugs.map(async (asked) => {
        const recipe = await recipeItems.read(asked);
        if (recipe) return { slug: asked, recipe };
        const slug = await currentRecipeSlug(asked);
        const moved = slug ? await recipeItems.read(slug) : null;
        return slug && moved ? { slug, recipe: moved } : null;
      }),
    ),
  ]);
  const tables = compareTables(grams, nutrition);
  return Object.fromEntries(
    slugs.map((asked, index) => {
      const found = recipes[index];
      return [asked, found && compareSide(found.slug, found.recipe, tables)];
    }),
  );
}
