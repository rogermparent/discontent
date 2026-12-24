"use client";

import { useActionState, useRef } from "react";
import { SubmitButton } from "@discontent/component-library/components/SubmitButton";
import TermFields, {
  termFromFields,
} from "recipe-website-common/components/Form/Term";
import {
  DraftBar,
  draftAttributes,
} from "recipe-website-common/components/Form/DraftBar";
import { useFieldsDraft } from "recipe-website-common/components/Form/useFieldsDraft";
import { savesDraft } from "recipe-website-common/state/draftKeeper";
import { useDraftKeeper } from "recipe-website-common/state/useDraft";
import type { FormFields } from "@discontent/cms/forms/readFormFields";
import type { TermParentOption } from "recipe-website-common/controller/tagVocabulary";
import type { TermFormState } from "recipe-website-common/controller/termFormState";
import { createTermFromForm } from "recipe-editor/controller/actions/tagTerms";

export default function NewTermForm({
  parentOptions,
  parent,
}: {
  parentOptions: TermParentOption[];
  /** Preselected from `?parent=` (35p). */
  parent?: string;
}) {
  const initialState: TermFormState = { message: "", errors: {} };
  const keeper = useDraftKeeper<FormFields>();
  const [state, dispatch] = useActionState(
    savesDraft(createTermFromForm, keeper.finish),
    initialState,
  );
  const formRef = useRef<HTMLFormElement>(null);
  const drafts = useFieldsDraft(keeper, formRef, {
    item: "new-term",
    /* "Add a narrower term" is about its parent, not the last draft. */
    auto: !parent,
    title: "label",
    answer: state,
  });

  return (
    <form
      id="term-form"
      ref={formRef}
      className="m-2 w-full"
      action={dispatch}
      onSubmit={drafts.onSubmit}
      {...draftAttributes(drafts.view)}
    >
      <h2 className="mb-2 text-2xl font-bold">New Term</h2>
      <DraftBar keeper={keeper} view={drafts.view} noun="term" several />
      <div className="flex flex-col flex-nowrap">
        {/*
          Remounted when a draft comes back and after each refusal, so what
          was typed becomes the fields' defaults rather than being reset away.
        */}
        <TermFields
          key={drafts.fieldsKey}
          state={
            drafts.fields
              ? { ...state, formData: termFromFields(drafts.fields) }
              : state
          }
          initial={parent ? { parent } : undefined}
          parentOptions={parentOptions}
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
