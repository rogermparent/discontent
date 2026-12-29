"use client";

import CreateGroupFields from "recipe-website-common/components/Form/Group/Create";
import {
  groupFromFields,
  sameGroupForm,
  withoutBlankRows,
  type GroupDraft,
} from "recipe-website-common/components/Form/Group/groupDraft";
import {
  DraftBar,
  draftAttributes,
  draftTime,
} from "recipe-website-common/components/Form/DraftBar";
import { keptPictures } from "recipe-website-common/components/Form/recipeDraft";
import { savesDraft } from "recipe-website-common/state/draftKeeper";
import { useDraft, useDraftKeeper } from "recipe-website-common/state/useDraft";
import readFormFields from "@discontent/cms/forms/readFormFields";
import { useActionState, useRef, useState } from "react";
import { FormerSlugConfirm } from "recipe-website-common/components/Form/Group/FormerSlugConfirm";
import { FreeAddress } from "recipe-website-common/components/Form/Group/FreeAddress";
import { ChangedSinceOpened } from "recipe-website-common/components/Form/ChangedSinceOpened";
import {
  GROUP_MERGE_FIELDS,
  groupMergeValues,
  type GroupMergeValues,
} from "recipe-website-common/components/Form/Group/groupMerge";
import {
  pictureCarry,
  pictureTouched,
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
  const keeper = useDraftKeeper<GroupDraft>();
  const [state, dispatch] = useActionState(
    savesDraft(
      updateGroup.bind(null, opened.group.date, opened.slug),
      keeper.finish,
    ),
    initialState,
  );
  /* The newest version this page knows: what discarding a draft goes back to. */
  const [newest, setNewest] = useState<Opened>(opened);
  /* 70d: a restored draft made over an older version than the newest. */
  const [outdated, setOutdated] = useState<{ at: number }>();
  const [restores, setRestores] = useState(0);
  const [merged, setMerged] = useState<Held & { after: GroupFormState }>();
  /* The form at the last Submit: a picked file isn't in what comes back, and
   * nothing is when the save couldn't read the form (a scale of "two"). */
  const [sent, setSent] = useState<{
    values?: GroupMergeValues;
    pictures: PictureInputs;
  }>();
  const formRef = useRef<HTMLFormElement>(null);

  /* Each answer mounts the fields afresh, a second one like the first too. */
  const [answers, setAnswers] = useState({ state, count: 0 });
  if (answers.state !== state) {
    setAnswers({ state, count: answers.count + 1 });
  }

  /* What the last save said, unless a merge came after it. */
  const answer = merged?.after === state ? initialState : state;
  const refusedOver: Opened | undefined = answer.changed && {
    group: answer.changed.record as Group,
    slug: answer.changed.slug,
    version: answer.changed.version,
  };
  const now = refusedOver ?? (outdated ? newest : undefined);
  const refused = answer.formData;
  const unread = answers.count > 0 && answer === state && !refused;
  /* A refused save's inputs start over with what was sent (React resets a
   * form its action has answered), a merge's with what it made. */
  const held: Held | undefined = refused
    ? {
        key: `refused-${answers.count}`,
        values: {
          ...groupMergeValues(refused, refused.slug || opened.slug),
          date: refused.date ?? opened.group.date,
        },
        pictures: sent?.pictures,
      }
    : unread && sent?.values
      ? {
          key: `refused-${answers.count}`,
          values: sent.values,
          pictures: sent.pictures,
        }
      : merged;

  /** The fields as they stand, half-typed rows included. */
  const readFields = (form: HTMLFormElement): GroupMergeValues => {
    const { date, ...rest } = groupFromFields(readFormFields(form).fields);
    return groupMergeValues(
      { ...rest, date: date ?? opened.group.date },
      rest.slug,
    );
  };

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
    if (!now) return;
    setMerged({
      key: `merged-${now.version}`,
      values,
      ...(kept !== "theirs" && formRef.current
        ? { pictures: readPictureInputs(formRef.current) }
        : {}),
      note: MERGED_NOTE[kept],
      after: state,
    });
    setOpened(now);
    setNewest(now);
    setOutdated(undefined);
  };

  /* 70d: what a draft keeps of the form, and the form filled from one. */
  const drafts = useDraft(keeper, {
    item: `group/${slug}`,
    also: group.formerSlugs?.map((former) => `group/${former}`),
    auto: true,
    read() {
      const form = formRef.current;
      if (!form) return undefined;
      const values = readFields(form);
      const read = readPictureInputs(form);
      const { pictures, files } = keptPictures(
        pictureCarry(read, pictureTouched(read, {})),
      );
      return {
        held: {
          values,
          base: { group: opened.group, slug: opened.slug },
          ...(pictures ? { pictures } : {}),
        },
        title: values.name,
        over: opened.version,
        files,
        pristine:
          !pictures &&
          files.length === 0 &&
          sameGroupForm(values, groupMergeValues(opened.group, opened.slug)),
      };
    },
    restore(found) {
      /* A refused save has just said what the plan is now. */
      const latest = refusedOver ?? newest;
      const current = !found || found.over === latest.version;
      setNewest(latest);
      setOpened(
        current
          ? latest
          : { ...found.held.base, version: found.over ?? "unknown" },
      );
      setOutdated(current ? undefined : { at: found.at });
      setRestores(restores + 1);
      setMerged({
        key: `draft-${restores + 1}`,
        values:
          found?.held.values ?? groupMergeValues(latest.group, latest.slug),
        ...(found?.held.pictures ? { pictures: found.held.pictures } : {}),
        after: state,
      });
    },
  });

  return (
    <form
      id="group-form"
      ref={formRef}
      className="m-2 w-full"
      action={dispatch}
      onSubmit={({ currentTarget }) =>
        setSent({
          values: readFields(currentTarget),
          pictures: readPictureInputs(currentTarget),
        })
      }
      {...draftAttributes(drafts)}
    >
      <h2 className="mb-2 text-2xl font-bold">
        Editing plan: {opened.group.name}
      </h2>
      <DraftBar
        keeper={keeper}
        view={drafts}
        noun={opened.group.kind === "meal-plan" ? "plan" : "collection"}
      />
      <input type="hidden" name={BASE_VERSION_FIELD} value={opened.version} />
      {now && held ? (
        <ChangedSinceOpened
          key={`${answers.count}-${restores}`}
          since={
            outdated && !refusedOver
              ? `since your unsaved changes from ${draftTime(outdated.at)}`
              : undefined
          }
          noun={opened.group.kind === "meal-plan" ? "plan" : "collection"}
          fields={GROUP_MERGE_FIELDS}
          base={groupMergeValues(opened.group, opened.slug)}
          mine={withoutBlankRows(held.values)}
          theirs={groupMergeValues(now.group, now.slug)}
          readMine={readMine}
          notes={
            opened.group.image !== now.group.image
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
        <FreeAddress slug={answer.freeSlug} />
        <div className="my-1">
          <SubmitButton className="max-sm:h-11">Submit</SubmitButton>
        </div>
      </div>
    </form>
  );
}
