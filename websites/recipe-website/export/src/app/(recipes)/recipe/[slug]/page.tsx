import { notFound } from "next/navigation";
import { recipeItems } from "recipe-website-common/controller/data/readRecipeItem";
import { RecipeView } from "recipe-website-common/components/View";
import { readAllRecipeIds } from "recipe-website-common/controller/data/readRecipePages";
import { recipeContentConfig } from "recipe-website-common/controller/recipeContentConfig";
import {
  gramsBankOrSeed,
  readGramsBankEntries,
} from "recipe-website-common/controller/data/readGramsBank";
import {
  nutritionBankOrSeed,
  readNutritionBankData,
} from "recipe-website-common/controller/data/readNutritionBank";
import {
  movedShareMetadata,
  recipeShareMetadata,
} from "recipe-website-common/controller/data/readShareMetadata";
import { recipesByDate } from "recipe-website-common/controller/paginationConfigs";
import {
  formerSlugParams,
  staticSlugParams,
} from "../../../../staticSlugParams";
import { MovedPage } from "recipe-website-common/components/MovedPage";
import {
  allRecipeFormerSlugs,
  currentRecipeSlug,
} from "recipe-website-common/controller/data/readFormerSlugs";
import { readRecipeMark } from "recipe-website-common/controller/data/readRecipeMark";
import { markMetadata } from "recipe-website-common/library/recipeMark";
import { siteAddress } from "recipe-website-common/config/siteAddress";
import { AddRecipeToBrowserList } from "../../../../shopping/AddButtons";
import { shoppingSourcesFor } from "../../../../shopping/sources";
import {
  PageMain,
  PageSection,
} from "recipe-website-common/components/PageLayout";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const recipe = await recipeItems.read(slug);
  if (!recipe) {
    /* A renamed recipe's old slug: a page that sends the reader on. */
    const moved = await currentRecipeSlug(slug);
    if (moved) {
      const current = await recipeItems.read(moved);
      return movedShareMetadata(
        current && (await recipeShareMetadata(moved, current)),
      );
    }
    notFound();
  }
  return {
    ...(await recipeShareMetadata(slug, recipe)),
    /* Which version of the recipe this page is, for the worker to compare a
     * kept copy with the book's (`public/sw.js`), and for the editor's Share
     * to see whether the recipe has changed since (`docs/send-recipe.md`). */
    other: markMetadata(await readRecipeMark(slug, recipe)),
  };
}

export default async function Recipe({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const recipe = await recipeItems.read(slug);
  if (!recipe) {
    const moved = await currentRecipeSlug(slug);
    if (moved) return <MovedPage href={`/recipe/${moved}`} what="recipe" />;
    notFound();
  }
  /* 51f: "Show grams" from the gram bank, read at build time (Df6). */
  const gramsBank = await readGramsBankEntries().catch(gramsBankOrSeed);
  /* 58b: the Nutrition panel from the nutrition bank, read at build time
     as the gram bank is (51f Df6). */
  const nutritionBank =
    await readNutritionBankData().catch(nutritionBankOrSeed);
  /* 66d2: "Add to list", onto a list kept in this browser — the recipe and
     its sub-recipes baked in, so it adds with no server, offline too. */
  const shoppingSources = await shoppingSourcesFor({ recipe: slug });

  return (
    <PageMain>
      <PageSection maxWidth="none" className="py-0" grow>
        <RecipeView
          recipe={recipe}
          slug={slug}
          publicSite={{ address: siteAddress(), here: true }}
          gramsBank={gramsBank}
          nutritionBank={nutritionBank}
          ingredientActions={
            <AddRecipeToBrowserList slug={slug} sources={shoppingSources} />
          }
        />
      </PageSection>
    </PageMain>
  );
}

/*
 * A keys-only walk of the sorted keyspace, not a read of the content index
 * (F7). The old form deserialized every recipe's whole index value to throw
 * all of it away and keep the slug; the keyspace *is* the slug list.
 */
export async function generateStaticParams() {
  /*
   * Never empty, and loud when the index is missing: see `staticSlugParams`.
   */
  const params = await staticSlugParams(
    readAllRecipeIds,
    recipeContentConfig,
    recipesByDate,
  );
  /* And a page at each former slug, which sends the reader on. */
  return [...params, ...(await formerSlugParams(allRecipeFormerSlugs))];
}
