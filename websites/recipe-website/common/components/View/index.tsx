import type { ComponentProps } from "react";
import { siteAddress } from "../../config/siteAddress";
import type { Recipe } from "../../controller/types";
import { getTransformedRecipeImageProps } from "../RecipeImage";
import { RecipeJsonLD } from "./JsonLD";
import { AppearsIn } from "./AppearsIn";
import { GoesWith } from "./GoesWith";
import { resolveRecipeVideoSrc } from "../../controller/recipeVideo";
import { tagTermReads } from "../../controller/data/readTagTerms";
import { RECIPE_PHOTO, RecipeViewBody } from "./Body";

/**
 * A recipe's page, in both apps: reads what the record doesn't hold (the
 * terms' labels, the photo's sizes, the plans it is in) and hands it to
 * `RecipeViewBody`, which draws it.
 */
export async function RecipeView({
  recipe,
  slug,
  owner,
  ...rest
}: {
  recipe?: Recipe;
  slug: string;
  /** Signed in to the editor. */
  owner?: boolean;
} & Pick<
  ComponentProps<typeof RecipeViewBody>,
  | "gramsBank"
  | "nutritionBank"
  | "ingredientActions"
  | "tagActions"
  | "cookedLog"
  | "afterCooking"
  | "publicSite"
>) {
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
      publicSite={{ address: siteAddress() }}
      {...rest}
      recipe={recipe}
      slug={slug}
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
      goesWith={<GoesWith slug={slug} name={name} owner={owner} />}
      appearsIn={<AppearsIn slug={slug} />}
    />
  );
}
