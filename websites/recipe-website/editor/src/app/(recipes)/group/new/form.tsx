"use client";

import CreateGroupFields from "recipe-website-common/components/Form/Group/Create";
import { groupFromFields } from "recipe-website-common/components/Form/Group/groupDraft";
import {
  DraftBar,
  draftAttributes,
} from "recipe-website-common/components/Form/DraftBar";
import { useFieldsDraft } from "recipe-website-common/components/Form/useFieldsDraft";
import { savesDraft } from "recipe-website-common/state/draftKeeper";
import { useDraftKeeper } from "recipe-website-common/state/useDraft";
import type { FormFields } from "@discontent/cms/forms/readFormFields";
import { useActionState, useRef } from "react";
import { FormerSlugConfirm } from "recipe-website-common/components/Form/Group/FormerSlugConfirm";
import { FreeAddress } from "recipe-website-common/components/Form/Group/FreeAddress";
import { SubmitButton } from "@discontent/component-library/components/SubmitButton";
import type { GroupFormState } from "recipe-website-common/controller/groupFormState";
import type { GroupPrefill } from "recipe-website-common/controller/groupPrefill";
import type { Group } from "recipe-website-common/controller/types";
import { createGroup } from "recipe-editor/controller/actions/groups";
import type { HolidayChoice } from "recipe-website-common/util/upcomingHolidays";
import type { TagPickerData } from "recipe-website-common/components/Form/Tags/tagPicker";

export default function NewGroupForm({
  prefill,
  tagPicker,
  holidays,
}: {
  /** From a link: a menu's first dishes, or a plan to make again (72b). */
  prefill?: GroupPrefill | Partial<Group>;
  tagPicker?: TagPickerData;
  holidays?: HolidayChoice[];
}) {
  const initialState = { message: "", errors: {} } as GroupFormState;
  const keeper = useDraftKeeper<FormFields>();
  const [state, dispatch] = useActionState(
    savesDraft(createGroup, keeper.finish),
    initialState,
  );
  const formRef = useRef<HTMLFormElement>(null);
  const drafts = useFieldsDraft(keeper, formRef, {
    item: "new-group",
    /* A link that fills the form is about its own recipe or holiday. */
    auto: !prefill,
    title: "name",
    answer: state,
  });
  const kept = drafts.fields && groupFromFields(drafts.fields);

  return (
    <form
      id="group-form"
      ref={formRef}
      className="m-2 w-full"
      action={dispatch}
      onSubmit={drafts.onSubmit}
      {...draftAttributes(drafts.view)}
    >
      <h2 className="mb-2 text-2xl font-bold">New plan</h2>
      <DraftBar keeper={keeper} view={drafts.view} noun="plan" several />
      <div className="flex flex-col flex-nowrap">
        <CreateGroupFields
          key={drafts.fieldsKey}
          slug={kept?.slug}
          state={state}
          tagPicker={tagPicker}
          holidays={holidays}
          /*
           * The link's values become the form's defaults (`groupPrefill`):
           * `?recipe=` the first row, the homepage's menu link a name, tags
           * and a row per course. The row is there either way — a group form
           * with no rows has no obvious affordance — so this only fills it in.
           */
          group={kept ?? (prefill ? { ...prefill } : undefined)}
        />
        <div id="missing-fields-error" aria-live="polite" aria-atomic="true">
          {state.message && (
            <p className="mt-2 text-sm text-destructive">{state.message}</p>
          )}
        </div>
        <FormerSlugConfirm
          slug={state.slugConflict}
          owner={state.formerSlugOf}
        />
        <FreeAddress slug={state.freeSlug} />
        <div className="my-1">
          <SubmitButton className="max-sm:h-11">Submit</SubmitButton>
        </div>
      </div>
    </form>
  );
}
