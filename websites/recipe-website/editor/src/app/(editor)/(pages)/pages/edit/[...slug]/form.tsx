"use client";

import UpdatePageFields from "@discontent/pages-collection/components/Form/Update";
import { PAGE_FORM, type PageValues } from "@/drafts/pageFields";
import {
  FormAnswer,
  useVersionedForm,
} from "recipe-website-common/components/Form/useVersionedForm";
import { SubmitButton } from "@discontent/component-library/components/SubmitButton";
import type { Page } from "@discontent/pages-collection/controller/types";
import type { PageFormState } from "@discontent/pages-collection/controller/formState";
import Link from "next/link";
import { updatePage } from "../../../../../../../controller/actions/pages";

export default function EditPageForm({
  page,
  slug,
  version,
}: {
  slug: string;
  page: Page;
  /** `contentVersion` of `page`: a save is refused over any other. */
  version: string;
}) {
  // On a refused round-trip — a validation error, an expired session, a page
  // that changed since — and when a draft comes back (70d), the fields render
  // what was typed rather than the stored record. They are uncontrolled, so
  // this only takes effect via the remount key below.
  const { formProps, head, values, valuesKey, over, answer, note } =
    useVersionedForm<Page, PageValues, PageFormState>(PAGE_FORM, {
      first: { item: page, slug, version },
      // `update` is keyed on [date, slug] because that is the LMDB index key,
      // so the stored date has to be bound alongside the stored slug.
      save: ({ item, slug }) => updatePage.bind(null, item.date, slug),
      draft: `page/${slug}`,
      title: "name",
    });
  return (
    <form
      id="page-form"
      className="w-full h-full flex flex-col grow"
      {...formProps}
    >
      {head}
      <UpdatePageFields
        key={valuesKey}
        page={values}
        slug={values.slug}
        storedSlug={over.slug}
        state={answer}
      />
      <FormAnswer message={answer.message} note={note} />
      <div className="flex flex-row flex-nowrap my-1">
        <SubmitButton>Submit</SubmitButton>
      </div>
      <div>
        <Link href="/pages">Back to Pages</Link>
      </div>
    </form>
  );
}
