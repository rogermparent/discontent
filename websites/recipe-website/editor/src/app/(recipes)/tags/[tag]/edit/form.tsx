"use client";

import { SubmitButton } from "@discontent/component-library/components/SubmitButton";
import type { StaticImageProps } from "@discontent/next-static-image/src";
import TermFields from "recipe-website-common/components/Form/Term";
import {
  TERM_FORM,
  type TermItem,
  type TermValues,
} from "recipe-website-common/components/Form/Term/termMerge";
import {
  FormAnswer,
  useVersionedForm,
} from "recipe-website-common/components/Form/useVersionedForm";
import type { TermParentOption } from "recipe-website-common/controller/tagVocabulary";
import type { TermFormState } from "recipe-website-common/controller/termFormState";
import { saveTermFromForm } from "recipe-editor/controller/actions/tagTerms";

export default function EditTermForm({
  slug,
  hasRecord,
  initial,
  version,
  parentOptions,
  pinnedSuggestions,
  defaultImage,
}: {
  slug: string;
  /** Whether a record exists yet; only the heading and the note depend on it. */
  hasRecord: boolean;
  initial: TermItem;
  /** `contentVersion` of the record, or `NO_TERM_RECORD`. */
  version: string;
  parentOptions: TermParentOption[];
  pinnedSuggestions: string[];
  defaultImage?: StaticImageProps;
}) {
  const { formProps, head, values, valuesKey, imageFile, over, answer, note } =
    useVersionedForm<TermItem, TermValues, TermFormState>(TERM_FORM, {
      first: { item: initial, slug, version },
      save: ({ slug }) => saveTermFromForm.bind(null, slug),
      draft: `term/${slug}`,
      title: "label",
    });

  return (
    <form id="term-form" className="m-2 w-full" {...formProps}>
      <h2 className="mb-2 text-2xl font-bold">Editing Term: {slug}</h2>
      {!hasRecord && (
        <p className="mb-2 text-sm text-muted-foreground">
          This term has no record yet — it exists only as a tag on its recipes
          and groups. Saving creates one, so it can carry a description, a
          picture, a parent and a pinned front.
        </p>
      )}
      {head}
      <div className="flex flex-col flex-nowrap">
        {/*
          Remounted when a draft comes back and after each refusal, so what
          was typed becomes the fields' defaults rather than being reset away.
        */}
        <TermFields
          key={valuesKey}
          state={{ ...answer, formData: values }}
          initial={initial}
          slug={slug}
          parentOptions={parentOptions}
          pinnedSuggestions={pinnedSuggestions}
          defaultImage={
            over.item.image === initial.image ? defaultImage : undefined
          }
          imageFile={imageFile}
          clearImage={values.clearImage}
        />
        <FormAnswer message={answer.message} note={note} />
        <div className="my-1">
          <SubmitButton>Submit</SubmitButton>
        </div>
      </div>
    </form>
  );
}
