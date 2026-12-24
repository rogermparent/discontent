"use client";

import UpdateMenuFields from "@discontent/menus-collection/components/Form/Update";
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
import { Menu } from "@discontent/menus-collection/controller/types";
import { MenuFormState } from "@discontent/menus-collection/controller/formState";
import Link from "next/link";
import { updateMenu } from "../../../../../../../controller/actions/menus";

export default function EditMenuForm({
  menu,
  slug,
}: {
  slug: string;
  menu: Menu | undefined;
}) {
  const initialState = { message: "", errors: {} } as MenuFormState;
  const updateThisMenu = updateMenu.bind(null, slug);
  const keeper = useDraftKeeper<FormFields>();
  const [state, dispatch] = useActionState(
    savesDraft(updateThisMenu, keeper.finish),
    initialState,
  );
  const formRef = useRef<HTMLFormElement>(null);
  const drafts = useFieldsDraft(keeper, formRef, {
    item: `menu/${slug}`,
    over: true,
    title: "name",
    answer: state,
  });
  return (
    <form
      id="menu-form"
      ref={formRef}
      className="w-full h-full flex flex-col grow"
      action={dispatch}
      onSubmit={drafts.onSubmit}
      {...draftAttributes(drafts.view)}
    >
      <DraftBar keeper={keeper} view={drafts.view} noun="menu" />
      <UpdateMenuFields
        key={drafts.fieldsKey}
        menu={
          drafts.fields
            ? { items: (drafts.fields.items as Menu["items"]) ?? [] }
            : menu
        }
        slug={slug}
        state={state}
      />
      <div className="flex flex-row flex-nowrap my-1">
        <SubmitButton>Submit</SubmitButton>
      </div>
      <div>
        <Link href="/menus">Back to Menus</Link>
      </div>
    </form>
  );
}
