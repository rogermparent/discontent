"use client";

import UpdatePageFields from "@discontent/pages-collection/components/Form/Update";
import {
  DraftBar,
  draftAttributes,
} from "recipe-website-common/components/Form/DraftBar";
import { pageFromFields } from "@/drafts/pageFields";
import {
  fieldText,
  useFieldsDraft,
} from "recipe-website-common/components/Form/useFieldsDraft";
import { savesDraft } from "recipe-website-common/state/draftKeeper";
import { useDraftKeeper } from "recipe-website-common/state/useDraft";
import type { FormFields } from "@discontent/cms/forms/readFormFields";
import { SubmitButton } from "@discontent/component-library/components/SubmitButton";
import { Page } from "@discontent/pages-collection/controller/types";
import { PageFormState } from "@discontent/pages-collection/controller/formState";
import Link from "next/link";
import { useActionState, useRef } from "react";
import { updatePage } from "../../../../../../../controller/actions/pages";

export default function EditPageForm({
  page,
  slug,
}: {
  slug: string;
  page: Page;
}) {
  const initialState = { message: "", errors: {} } as PageFormState;
  // `update` is keyed on [date, slug] because that is the LMDB index key, so the
  // current date has to be bound alongside the current slug.
  const updateThisPage = updatePage.bind(null, page.date, slug);
  const keeper = useDraftKeeper<FormFields>();
  const [state, dispatch] = useActionState(
    savesDraft(updateThisPage, keeper.finish),
    initialState,
  );

  // On a refused round-trip — a validation error, or an expired session hitting
  // the newly-required auth check — and when a draft comes back (70d), the
  // fields render what was typed rather than the stored record. They are
  // uncontrolled, so this only takes effect via the remount key below.
  const formRef = useRef<HTMLFormElement>(null);
  const drafts = useFieldsDraft(keeper, formRef, {
    item: `page/${slug}`,
    over: true,
    title: "name",
    answer: state,
  });
  return (
    <form
      id="page-form"
      ref={formRef}
      className="w-full h-full flex flex-col grow"
      action={dispatch}
      onSubmit={drafts.onSubmit}
      {...draftAttributes(drafts.view)}
    >
      <DraftBar keeper={keeper} view={drafts.view} noun="page" />
      <UpdatePageFields
        key={drafts.fieldsKey}
        page={drafts.fields ? pageFromFields(drafts.fields) : page}
        slug={drafts.fields ? fieldText(drafts.fields, "slug") : slug}
        storedSlug={slug}
        state={state}
      />
      <div className="flex flex-row flex-nowrap my-1">
        <SubmitButton>Submit</SubmitButton>
      </div>
      <div>
        <Link href="/pages">Back to Pages</Link>
      </div>
    </form>
  );
}
