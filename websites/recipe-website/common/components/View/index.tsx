import type { ReactNode } from "react";
import type { Recipe } from "../../controller/types";
import { getTransformedRecipeImageProps } from "../RecipeImage";
import { RecipeJsonLD } from "./JsonLD";
import { AppearsIn } from "./AppearsIn";
import { resolveRecipeVideoSrc } from "../../controller/recipeVideo";
import { tagTermReads } from "../../controller/data/readTagTerms";
import type { GramsBankEntry } from "../../util/gramsBank";
import type { NutritionBank } from "../../util/nutritionBank";
import { RECIPE_PHOTO, RecipeViewBody } from "./Body";

/**
 * A recipe's page, in both apps: reads what the record doesn't hold (the
 * terms' labels, the photo's sizes, the plans it is in) and hands it to
 * `RecipeViewBody`, which draws it.
 */
export async function RecipeView({
  recipe,
  slug,
  ingredientActions,
  gramsBank,
  nutritionBank,
}: {
  recipe?: Recipe;
  slug: string;
  /** The gram bank's entries (`readGramsBankEntries`), for "Show grams". */
  gramsBank?: readonly GramsBankEntry[];
  /** The nutrition bank (`readNutritionBankData`), for the Nutrition panel. */
  nutritionBank?: NutritionBank;
  /** Controls for the Ingredients header; only the editor passes them. */
  ingredientActions?: ReactNode;
}) {
  if (!recipe) {
    throw new Error("Recipe data not found!");
  }
  const { name, image, tags, video } = recipe;
  /* Slug refs: tags are slugs; what a reader sees is the term's label. */
  const tagTree = tags?.length
    ? await tagTermReads.tree.read().catch(() => null)
    : null;
  const photo = image
    ? await getTransformedRecipeImageProps({
        slug,
        image,
        alt: `Photo of ${name}`,
        ...RECIPE_PHOTO,
      })
    : undefined;
  return (
    <RecipeViewBody
      recipe={recipe}
      slug={slug}
      gramsBank={gramsBank}
      nutritionBank={nutritionBank}
      ingredientActions={ingredientActions}
      tagLabels={tagTree}
      photo={photo?.props}
      jsonLd={
        <RecipeJsonLD
          recipe={recipe}
          tagLabels={tagTree}
          image={photo?.props.src}
          video={resolveRecipeVideoSrc(slug, video)}
        />
      }
      appearsIn={<AppearsIn slug={slug} />}
    />
  );
}
