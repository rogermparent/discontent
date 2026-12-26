"use client";

import CreateFeaturedRecipeFields from "recipe-website-common/components/Form/FeaturedRecipe/Create";
import {
  FEATURE_FORM,
  featureOf,
  type FeatureValues,
} from "recipe-website-common/components/Form/FeaturedRecipe/featureMerge";
import {
  FormAnswer,
  useVersionedForm,
} from "recipe-website-common/components/Form/useVersionedForm";
import { SubmitButton } from "@discontent/component-library/components/SubmitButton";
import type { FeaturedRecipeFormState } from "recipe-website-common/controller/featuredRecipeFormState";
import { updateFeaturedRecipe } from "recipe-editor/controller/actions/featuredRecipes";
import type { FeaturedRecipe } from "recipe-website-common/controller/types";

export default function EditFeaturedRecipeForm({
  featuredRecipe,
  slug,
  version,
}: {
  featuredRecipe: FeaturedRecipe;
  slug: string;
  /** `contentVersion` of `featuredRecipe`: a save is refused over any other. */
  version: string;
}) {
  const { formProps, head, values, valuesKey, over, answer, note } =
    useVersionedForm<FeaturedRecipe, FeatureValues, FeaturedRecipeFormState>(
      FEATURE_FORM,
      {
        first: { item: featuredRecipe, slug, version },
        save: ({ item, slug }) =>
          updateFeaturedRecipe.bind(null, item.date, slug),
        draft: `feature/${slug}`,
        title: "recipe",
      },
    );

  return (
    <form id="featured-recipe-form" className="m-2 w-full" {...formProps}>
      <h2 className="font-bold text-2xl mb-2">
        Editing Featured Recipe: {over.slug}
      </h2>
      {head}
      <div className="flex flex-col flex-nowrap">
        <CreateFeaturedRecipeFields
          key={valuesKey}
          state={answer}
          featuredRecipe={featureOf(values)}
          slug={values.slug}
        />
        <FormAnswer message={answer.message} note={note} />
        <div className="my-1">
          <SubmitButton>Submit</SubmitButton>
        </div>
      </div>
    </form>
  );
}
