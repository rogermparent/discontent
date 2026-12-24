"use client";

import CreateFeaturedRecipeFields from "recipe-website-common/components/Form/FeaturedRecipe/Create";
import { featureFromFields } from "recipe-website-common/components/Form/FeaturedRecipe";
import {
  DraftBar,
  draftAttributes,
} from "recipe-website-common/components/Form/DraftBar";
import { useFieldsDraft } from "recipe-website-common/components/Form/useFieldsDraft";
import { savesDraft } from "recipe-website-common/state/draftKeeper";
import { useDraftKeeper } from "recipe-website-common/state/useDraft";
import type { FormFields } from "@discontent/cms/forms/readFormFields";
import { useActionState, useRef } from "react";
import { SubmitButton } from "@discontent/component-library/components/SubmitButton";
import { FeaturedRecipeFormState } from "recipe-website-common/controller/featuredRecipeFormState";
import { updateFeaturedRecipe } from "recipe-editor/controller/actions/featuredRecipes";
import { FeaturedRecipe } from "recipe-website-common/controller/types";

export default function EditFeaturedRecipeForm({
  featuredRecipe,
  slug,
}: {
  featuredRecipe: FeaturedRecipe;
  slug: string;
}) {
  const initialState = { message: "", errors: {} } as FeaturedRecipeFormState;
  const keeper = useDraftKeeper<FormFields>();
  const [state, dispatch] = useActionState(
    savesDraft(
      updateFeaturedRecipe.bind(null, featuredRecipe.date, slug),
      keeper.finish,
    ),
    initialState,
  );
  const formRef = useRef<HTMLFormElement>(null);
  const drafts = useFieldsDraft(keeper, formRef, {
    item: `feature/${slug}`,
    over: true,
    title: "recipe",
    answer: state,
  });
  const kept = drafts.fields && featureFromFields(drafts.fields);

  return (
    <form
      id="featured-recipe-form"
      ref={formRef}
      className="m-2 w-full"
      action={dispatch}
      onSubmit={drafts.onSubmit}
      {...draftAttributes(drafts.view)}
    >
      <h2 className="font-bold text-2xl mb-2">
        Editing Featured Recipe: {slug}
      </h2>
      <DraftBar keeper={keeper} view={drafts.view} noun="feature" />
      <div className="flex flex-col flex-nowrap">
        <CreateFeaturedRecipeFields
          key={drafts.fieldsKey}
          state={state}
          featuredRecipe={kept ?? featuredRecipe}
          slug={kept ? kept.slug : slug}
        />
        <div id="missing-fields-error" aria-live="polite" aria-atomic="true">
          {state.message && (
            <p className="mt-2 text-sm text-destructive">{state.message}</p>
          )}
        </div>
        <div className="my-1">
          <SubmitButton>Submit</SubmitButton>
        </div>
      </div>
    </form>
  );
}
