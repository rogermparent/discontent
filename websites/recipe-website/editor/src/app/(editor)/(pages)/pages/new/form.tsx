"use client";

import CreatePageFields from "@discontent/pages-collection/components/Form/Create";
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
import { useActionState, useRef } from "react";
import { Button } from "@discontent/component-library/components/Button";
import { PageFormState } from "@discontent/pages-collection/controller/formState";
import { createPage } from "../../../../../../controller/actions/pages";
import Link from "next/link";

export default function NewPageForm() {
  const initialState = { message: "", errors: {} } as PageFormState;
  const keeper = useDraftKeeper<FormFields>();
  const [state, dispatch] = useActionState(
    savesDraft(createPage, keeper.finish),
    initialState,
  );
  const formRef = useRef<HTMLFormElement>(null);
  const drafts = useFieldsDraft(keeper, formRef, {
    item: "new-page",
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
      <DraftBar keeper={keeper} view={drafts.view} noun="page" several />
      <CreatePageFields
        key={drafts.fieldsKey}
        page={drafts.fields && pageFromFields(drafts.fields)}
        slug={drafts.fields && fieldText(drafts.fields, "slug")}
        state={state}
      />
      <div className="flex flex-row flex-nowrap my-1">
        <Button type="submit">Submit</Button>
      </div>
      <div>
        <Link href="/pages">Back to Pages</Link>
      </div>
    </form>
  );
}
