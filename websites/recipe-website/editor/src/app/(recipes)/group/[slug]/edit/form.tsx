"use client";

import CreateGroupFields from "recipe-website-common/components/Form/Group/Create";
import { useActionState, useRef, useState } from "react";
import { FormerSlugConfirm } from "recipe-website-common/components/Form/Group/FormerSlugConfirm";
import { ChangedSinceOpened } from "recipe-website-common/components/Form/ChangedSinceOpened";
import {
  GROUP_MERGE_FIELDS,
  groupMergeValues,
  type GroupMergeValues,
} from "recipe-website-common/components/Form/Group/groupMerge";
import {
  readPictureInputs,
  type PictureInputs,
} from "recipe-website-common/components/Form/pictureCarry";
import { SubmitButton } from "@discontent/component-library/components/SubmitButton";
import { BASE_VERSION_FIELD } from "@discontent/cms/forms/formState";
import type { GroupFormState } from "recipe-website-common/controller/groupFormState";
import type { MergeSide } from "recipe-website-common/util/threeWayMerge";
import { updateGroup } from "recipe-editor/controller/actions/groups";
import parseGroupFormData from "recipe-editor/controller/parseGroupFormData";
import type { Group } from "recipe-website-common/controller/types";
import type { StaticImageProps } from "@discontent/next-static-image/src";
import type { HolidayChoice } from "recipe-website-common/util/upcomingHolidays";
import type { TagPickerData } from "recipe-website-common/components/Form/Tags/tagPicker";

/** What the form was opened on: the stored group, where it is, its version. */
interface Opened {
  group: Group;
  slug: string;
  version: string;
}

/** What the fields start from when the form mounts them. */
interface Held {
  key: string;
  values: GroupMergeValues;
  pictures?: PictureInputs;
  note?: string;
}

const MERGED_NOTE: Record<"both" | MergeSide, string> = {
  both: "Both changes are in the form. Check them, then Submit.",
  mine: "Submit writes your version over the newer one.",
  theirs: "The form has the newer version now.",
};

export default function EditGroupForm({
  group,
  slug,
  version,
  defaultImage,
  tagPicker,
  holidays,
}: {
  group: Group;
  slug: string;
  /** `contentVersion` of `group`: a save is refused over any other. */
  version: string;
  defaultImage?: StaticImageProps;
  tagPicker?: TagPickerData;
  holidays?: HolidayChoice[];
}) {
  const initialState = { message: "", errors: {} } as GroupFormState;
  /* What the edits are over: the group the page loaded, kept from then (a
   * refresh hands this form newer props, never newer inputs), until a merge
   * with a newer version puts that one in its place. */
  const [opened, setOpened] = useState<Opened>({ group, slug, version });
  const [state, dispatch] = useActionState(
    updateGroup.bind(null, opened.group.date, opened.slug),
    initialState,
  );
  const [merged, setMerged] = useState<Held & { after: GroupFormState }>();
  /* The picture input at the last Submit: a file isn't in what comes back. */
  const [sent, setSent] = useState<PictureInputs>();
  const formRef = useRef<HTMLFormElement>(null);

  /* Each answer mounts the fields afresh, a second one like the first too. */
  const [answers, setAnswers] = useState({ state, count: 0 });
  if (answers.state !== state) {
    setAnswers({ state, count: answers.count + 1 });
  }

  /* What the last save said, unless a merge came after it. */
  const answer = merged?.after === state ? initialState : state;
  const { changed } = answer;
  const refused = answer.formData;
  /* A refused save's inputs start over with what was sent (React resets a
   * form its action has answered), a merge's with what it made. */
  const held: Held | undefined = refused
    ? {
        key: `refused-${answers.count}`,
        values: {
          ...groupMergeValues(refused, refused.slug || opened.slug),
          date: refused.date ?? opened.group.date,
        },
        pictures: sent,
      }
    : merged;

  const readMine = (): GroupMergeValues | undefined => {
    if (!formRef.current) return undefined;
    const parsed = parseGroupFormData(new FormData(formRef.current));
    if (!parsed.success) return undefined;
    const { date, slug: typed, ...rest } = parsed.data;
    return groupMergeValues(
      { ...rest, date: date || opened.group.date },
      typed || opened.slug,
    );
  };

  const onMerge = (values: GroupMergeValues, kept: "both" | MergeSide) => {
    if (!changed) return;
    setMerged({
      key: `merged-${changed.version}`,
      values,
      ...(kept !== "theirs" && formRef.current
        ? { pictures: readPictureInputs(formRef.current) }
        : {}),
      note: MERGED_NOTE[kept],
      after: state,
    });
    setOpened({
      group: changed.record as Group,
      slug: changed.slug,
      version: changed.version,
    });
  };

  return (
    <form
      id="group-form"
      ref={formRef}
      className="m-2 w-full"
      action={dispatch}
      onSubmit={(event) => setSent(readPictureInputs(event.currentTarget))}
    >
      <h2 className="mb-2 text-2xl font-bold">Editing Group: {opened.slug}</h2>
      <input type="hidden" name={BASE_VERSION_FIELD} value={opened.version} />
      {changed && held ? (
        <ChangedSinceOpened
          key={answers.count}
          noun={opened.group.kind === "meal-plan" ? "plan" : "group"}
          fields={GROUP_MERGE_FIELDS}
          base={groupMergeValues(opened.group, opened.slug)}
          mine={held.values}
          theirs={groupMergeValues(changed.record as Group, changed.slug)}
          readMine={readMine}
          notes={
            opened.group.image !== (changed.record as Group).image
              ? [
                  "Its picture changed too. The newer one stays unless you set your own below.",
                ]
              : []
          }
          onMerge={onMerge}
        />
      ) : null}
      <div className="flex flex-col flex-nowrap">
        <CreateGroupFields
          key={held?.key}
          state={answer}
          group={held ? held.values : opened.group}
          slug={held ? held.values.slug : opened.slug}
          defaultImage={
            opened.group.image === group.image && opened.slug === slug
              ? defaultImage
              : undefined
          }
          tagPicker={tagPicker}
          holidays={holidays}
          pictures={held?.pictures}
        />
        <div id="missing-fields-error" aria-live="polite" aria-atomic="true">
          {answer.message && (
            <p className="mt-2 text-sm text-destructive">{answer.message}</p>
          )}
          {!answer.message && merged?.note ? (
            <p className="mt-2 text-sm" data-testid="group-form-merged">
              {merged.note}
            </p>
          ) : null}
        </div>
        <FormerSlugConfirm
          slug={answer.slugConflict}
          owner={answer.formerSlugOf}
        />
        <div className="my-1">
          <SubmitButton>Submit</SubmitButton>
        </div>
      </div>
    </form>
  );
}
