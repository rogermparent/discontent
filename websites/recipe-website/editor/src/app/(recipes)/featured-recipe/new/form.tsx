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
import { createFeaturedRecipe } from "recipe-editor/controller/actions/featuredRecipes";

export default function NewFeaturedRecipeForm({
  preselectedRecipe,
  preselectedGroup,
  preselectedTerm,
}: {
  preselectedRecipe?: string;
  /** From `?group=` — the group page's Feature button (22g). */
  preselectedGroup?: string;
  /** From `?term=` — the term page's Feature button (24c). */
  preselectedTerm?: string;
}) {
  const initialState = { message: "", errors: {} } as FeaturedRecipeFormState;
  const keeper = useDraftKeeper<FormFields>();
  const [state, dispatch] = useActionState(
    savesDraft(createFeaturedRecipe, keeper.finish),
    initialState,
  );
  const formRef = useRef<HTMLFormElement>(null);
  const drafts = useFieldsDraft(keeper, formRef, {
    item: "new-feature",
    /* A Feature button is about its own recipe, not the last draft. */
    auto: !preselectedRecipe && !preselectedGroup && !preselectedTerm,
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
      <h2 className="font-bold text-2xl mb-2">New Featured Recipe</h2>
      <DraftBar keeper={keeper} view={drafts.view} noun="feature" several />
      <div className="flex flex-col flex-nowrap">
        <CreateFeaturedRecipeFields
          key={drafts.fieldsKey}
          state={state}
          featuredRecipe={
            kept ?? {
              recipe: preselectedRecipe,
              group: preselectedGroup,
              term: preselectedTerm,
            }
          }
          slug={kept?.slug}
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
