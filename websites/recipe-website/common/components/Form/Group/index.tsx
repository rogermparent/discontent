"use client";

import { useState, useSyncExternalStore } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { DateTimeInput } from "@discontent/component-library/components/Form/inputs/DateTime";
import { LexicalMarkdownInput } from "@discontent/component-library/components/Form/inputs/LexicalMarkdown";
import { RECIPE_MARKDOWN } from "@discontent/component-library/components/Form/inputs/LexicalMarkdown/transformers";
import { SelectInput } from "@discontent/component-library/components/Form/inputs/Select";
import { TextInput } from "@discontent/component-library/components/Form/inputs/Text";
import {
  Errors,
  FieldWrapper,
} from "@discontent/component-library/components/Form";
import { useCurrentTimezone } from "@discontent/cms/hooks/useCurrentTimezone";
import type { StaticImageProps } from "@discontent/next-static-image/src";
import { ImageInput } from "recipe-website-common/components/Form/Image";
import type { PictureInputs } from "recipe-website-common/components/Form/pictureCarry";
import { RecipeSelectInput } from "recipe-website-common/components/Form/inputs/RecipeSelect";
import { GroupSelectInput } from "recipe-website-common/components/Form/inputs/GroupSelect";
import { groupSlugFromName } from "recipe-website-common/controller/createGroupSlug";
import {
  TagChips,
  TagField,
  TagPickerProvider,
} from "recipe-website-common/components/Form/Tags";
import type { TagPickerData } from "recipe-website-common/components/Form/Tags/tagPicker";
import type { GroupFormState } from "recipe-website-common/controller/groupFormState";
import type { Group, GroupItem } from "recipe-website-common/controller/types";
import { tagSlug } from "recipe-website-common/controller/tagSlug";
import { localDay } from "recipe-website-common/util/holidays";
import {
  upcomingHolidays,
  type HolidayChoice,
} from "recipe-website-common/util/upcomingHolidays";
import {
  splitByVariation,
  type VariationView,
} from "recipe-website-common/util/itemVariation";
import { VariationFields } from "./Variation";

const noSubscription = () => () => {};

/**
 * 65k/65k2: a row's variation with `patch` in, every empty part dropped —
 * `undefined` when nothing is left (the row cooks the recipe as written).
 */
function withVariation(
  current: GroupItem["variation"],
  patch: NonNullable<GroupItem["variation"]>,
): GroupItem["variation"] {
  const next = { ...current, ...patch };
  const out: NonNullable<GroupItem["variation"]> = {};
  if (next.picks && Object.keys(next.picks).length > 0) out.picks = next.picks;
  if (next.fills && Object.keys(next.fills).length > 0) out.fills = next.fills;
  if (next.label) out.label = next.label;
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * 51 (Dg4): "Upcoming: Thanksgiving · Thu 26 Nov" — one line of one-click
 * tag chips under the tags field, for the holidays coming up on *this
 * browser's* calendar (the server cannot know it; the form is not static).
 * A chip whose tag the group already has is not offered. The line's height
 * is reserved from the first render, so the form does not jump when the
 * chips arrive after hydration; nothing is rendered with no candidate.
 */
function UpcomingHolidayChips({
  holidays,
  tags,
  onAdd,
}: {
  holidays: readonly HolidayChoice[];
  tags: readonly string[];
  onAdd(slug: string): void;
}) {
  const hydrated = useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );
  const have = new Set(tags.map((tag) => tagSlug(tag)));
  const shown = hydrated
    ? upcomingHolidays(holidays, localDay(new Date()), have)
    : [];
  return (
    <div
      className="flex min-h-7 flex-wrap items-center gap-x-2 gap-y-1 text-sm"
      data-testid="upcoming-holidays"
    >
      {shown.length > 0 && (
        <>
          <span className="text-muted-foreground">Upcoming:</span>
          {shown.map((holiday) => (
            <Button
              key={holiday.slug}
              type="button"
              size="sm"
              variant="outline"
              className="h-7 px-2 text-xs max-sm:h-11 max-sm:px-3"
              data-testid="upcoming-holiday"
              onClick={() => onAdd(holiday.slug)}
            >
              <Plus aria-hidden className="size-3" />
              {holiday.label}
              <span className="text-muted-foreground">· {holiday.when}</span>
            </Button>
          ))}
        </>
      )}
    </div>
  );
}

/**
 * A row, plus the identity React needs to keep it in place.
 *
 * The key cannot be the index — removing row 1 of three would renumber rows 2
 * and 3 onto keys 1 and 2, and React would treat that as "row 3 disappeared and
 * rows 1-2 changed content", remounting the `RecipeSelectInput`s and throwing
 * away their fetched recipe names. It cannot be the recipe slug either: a meal
 * plan may list the same recipe twice, and a fresh row has no slug at all.
 *
 * `isGroup` says which picker the row shows. It cannot be read off `group`: a
 * fresh "Add plan" row has `group: ""`, as falsy as a recipe row's absent one.
 */
/** 58e1: the day plan's fields a row carries through unedited. */
const PLAN_ROW_FIELDS = ["day", "meal", "portions", "cook", "from"] as const;

type ItemRow = GroupItem & {
  id: number;
  isGroup: boolean;
};

/**
 * What the Kind select offers (31c, `24-D5`): a new group is a meal plan. A
 * curated collection is a term now — tag the recipes and describe the term —
 * so "Collection" is offered only to a group that already is one, and only so
 * re-saving it keeps what it was. The server refuses a *new* collection
 * whatever a forged post says (`actions/groups.ts`).
 */
function kindOptions(
  current: string | undefined,
): Array<{ value: string; label: string }> {
  return [
    { value: "meal-plan", label: "Meal plan" },
    ...(current === "collection"
      ? [{ value: "collection", label: "Collection (legacy)" }]
      : []),
  ];
}

export default function GroupFields({
  group,
  state,
  slug,
  defaultImage,
  tagPicker,
  holidays,
  pictures,
}: {
  group?: Partial<Group>;
  state?: GroupFormState;
  slug?: string;
  /**
   * The group's current picture, already transformed by the edit page — the
   * same hand-off the recipe form has (`recipe/[slug]/edit/page.tsx`), because
   * the transform is server-side and this is a client component. Absent on
   * `/group/new`, where there is nothing to show yet.
   */
  defaultImage?: StaticImageProps;
  /**
   * The tag picker's vocabulary and counts (`readTagPicker`, 45a): the same
   * field and type-ahead the recipe form has. Read by the *page*, because
   * that read is a server one and this is a client component — the same
   * hand-off `defaultImage` uses, and the one the recipe form pages make.
   */
  tagPicker?: TagPickerData;
  /**
   * 51: the holiday terms, for the "Upcoming" chips under the tags (read by
   * the page; the browser picks the ones coming up). Absent: no chips.
   */
  holidays?: HolidayChoice[];
  /** The picture input as it was before a remount (`pictureCarry`). */
  pictures?: PictureInputs;
}) {
  const { name, kind, description, date, items, tags } = group || {};
  const currentTimezone = useCurrentTimezone();

  const [rows, setRows] = useState<ItemRow[]>(() =>
    (items && items.length > 0 ? items : [{ recipe: "" }]).map(
      (item, index) => ({ ...item, id: index, isGroup: "group" in item }),
    ),
  );

  /*
   * The tags, held in state rather than in a form library (T13): this form
   * is uncontrolled `FormData`, parsed by `parseGroupFormData`. Since 45a it
   * draws the recipe form's picker — `TagChips` (which renders the hidden
   * `tags[i]` inputs that actually submit) and `TagField` over this state.
   */
  const [tagValues, setTagValues] = useState<string[]>(() => tags ?? []);

  const [nameValue, setNameValue] = useState<string>(name ?? "");
  /*
   * The slug placeholder tracks the name as it is typed, which is what makes
   * the Advanced block honest: it shows the slug the server would derive, and
   * the server derives it with the same function. A saved group's slug is
   * shown as stored: it is its identity, never derived again (wave 2e).
   */
  const slugPlaceholder =
    slug ||
    groupSlugFromName(nameValue) ||
    /* A name that slugifies to nothing gets `group-<ulid>`, made by the
     * action — random, so it is not rendered here (epic 34, D9). */
    "auto";

  /*
   * The next id is one past the largest one live, derived from the rows
   * themselves. A `useRef` counter would be the obvious way to write this and
   * is the wrong one twice over: `react-hooks/refs` rejects reading a ref
   * during render, and a ref would have to be seeded during render to match the
   * initial rows. Deriving it inside the updater keeps the whole thing a pure
   * function of state — and it still only ever goes up, so an id can never
   * collide with a live key.
   */
  const addRow = (isGroup: boolean) =>
    setRows((current) => [
      ...current,
      {
        ...(isGroup ? { group: "" } : { recipe: "" }),
        isGroup,
        id: current.reduce((max, row) => Math.max(max, row.id), -1) + 1,
      },
    ]);
  const removeRow = (id: number) =>
    setRows((current) => current.filter((row) => row.id !== id));
  /* 65k: a recipe row's chosen recipe and its picks, kept in the row. */
  const updateRow = (id: number, patch: Partial<GroupItem>) =>
    setRows((current) =>
      current.map((row) =>
        row.id === id ? ({ ...row, ...patch } as ItemRow) : row,
      ),
    );
  /*
   * 65k: "Split by variation" — the row becomes one row per option, each
   * with the label, note and scale typed into it so far (the inputs are
   * uncontrolled, so they are read from the form), in its place.
   */
  const splitRow = (
    id: number,
    index: number,
    variation: VariationView,
    form: HTMLFormElement | null,
  ) => {
    const typed = (field: string) => {
      const input = form?.elements.namedItem(`items[${index}].${field}`);
      const value =
        input instanceof HTMLInputElement ? input.value.trim() : undefined;
      return value === undefined ? undefined : value || null;
    };
    setRows((current) => {
      const at = current.findIndex((row) => row.id === id);
      if (at < 0) return current;
      const { id: _id, isGroup: _isGroup, ...item } = current[at];
      void _id;
      void _isGroup;
      const base: Record<string, unknown> = { ...item };
      for (const field of ["label", "note", "scale"] as const) {
        const value = typed(field);
        if (value === null) delete base[field];
        else if (value !== undefined) base[field] = value;
      }
      let next = current.reduce((max, row) => Math.max(max, row.id), -1) + 1;
      const split = splitByVariation(base as GroupItem, variation).map(
        (each): ItemRow => ({ ...each, id: next++, isGroup: false }),
      );
      return [...current.slice(0, at), ...split, ...current.slice(at + 1)];
    });
  };

  return (
    <>
      <TextInput
        label="Name"
        name="name"
        id="group-form-name"
        defaultValue={name}
        onChange={(event) => setNameValue(event.target.value)}
        errors={state?.errors?.name}
      />
      <SelectInput
        label="Kind"
        name="kind"
        id="group-form-kind"
        defaultValue={kind ?? "meal-plan"}
        errors={state?.errors?.kind}
        options={kindOptions(kind)}
      />
      <LexicalMarkdownInput
        dialect={RECIPE_MARKDOWN}
        label="Description"
        name="description"
        id="group-form-description"
        defaultValue={description}
        errors={state?.errors?.description}
      />
      {/*
        After the prose and before the recipes (22h): the picture belongs with
        what the group *is*, not with what is in it. No `encType` on the form
        around it — a server action receives the `File` from `FormData`
        directly, which is what the recipe forms have always relied on.
      */}
      <ImageInput
        id="group-form-image"
        existingAlt="Existing group image"
        defaultImage={defaultImage}
        initialFile={pictures?.imageFile}
        initialClear={pictures?.clearImage}
        errors={state?.errors?.image}
      />

      {/*
        Groups joined the site's one tag vocabulary at 24b (D4), so a group can
        be classified the same way a recipe is and shows up on the same
        `/tags/<slug>` page. Between the picture and the members, which is where
        the recipe form puts its own chips relative to the body of the record.
      */}
      <FieldWrapper label="Tags" id="group-form-tags">
        <TagPickerProvider data={tagPicker}>
          <div className="flex flex-col gap-2">
            <TagChips
              tags={tagValues}
              fieldId="group-form-tags"
              onRemove={(index) =>
                setTagValues((current) => current.filter((_, i) => i !== index))
              }
            />
            <TagField
              id="group-form-tags"
              tags={tagValues}
              onChange={setTagValues}
            />
            {holidays && holidays.length > 0 && (
              <UpcomingHolidayChips
                holidays={holidays}
                tags={tagValues}
                onAdd={(slug) =>
                  setTagValues((current) =>
                    current.some((tag) => tagSlug(tag) === slug)
                      ? current
                      : [...current, slug],
                  )
                }
              />
            )}
          </div>
        </TagPickerProvider>
      </FieldWrapper>

      <fieldset className="my-2 flex flex-col flex-nowrap gap-3">
        <legend className="text-sm font-semibold">Recipes</legend>
        <Errors errors={state?.errors?.items} />
        {rows.map((row, index) => (
          <div
            key={row.id}
            data-testid={
              row.isGroup ? "group-item-group-row" : "group-item-row"
            }
            className="rounded-lg border border-border p-2"
          >
            <div className="flex flex-row flex-nowrap items-start justify-between gap-2">
              <div className="grow">
                {row.isGroup ? (
                  /*
                   * A sub-group row has a picker since epic 31 (it was carried
                   * read-only from 23c/D18). The picker is the same one the
                   * featured form uses, and a dangling slug keeps an option of
                   * its own, so an edit never drops a sub-group it did not
                   * touch. The server action runs the curation seat's cycle
                   * check (T38) before writing.
                   */
                  <GroupSelectInput
                    label={`Plan ${index + 1}`}
                    name={`items[${index}].group`}
                    id={`group-form-item-${row.id}-group`}
                    defaultValue={row.group || undefined}
                  />
                ) : (
                  <RecipeSelectInput
                    label={`Recipe ${index + 1}`}
                    name={`items[${index}].recipe`}
                    id={`group-form-item-${row.id}-recipe`}
                    defaultValue={row.recipe || undefined}
                    onChange={(recipe) =>
                      /* Another recipe's picks mean nothing: start as written. */
                      updateRow(row.id, {
                        recipe: recipe ?? "",
                        variation: undefined,
                      })
                    }
                  />
                )}
              </div>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="max-sm:h-11 max-sm:w-11"
                aria-label={
                  row.isGroup
                    ? `Remove plan ${index + 1}`
                    : `Remove recipe ${index + 1}`
                }
                onClick={() => removeRow(row.id)}
              >
                <X />
              </Button>
            </div>
            <TextInput
              label="Label"
              name={`items[${index}].label`}
              id={`group-form-item-${row.id}-label`}
              defaultValue={row.label}
              placeholder="Mon · Dinner"
            />
            <TextInput
              label="Note"
              name={`items[${index}].note`}
              id={`group-form-item-${row.id}-note`}
              defaultValue={row.note}
            />
            {/*
              A recipe row's multiplier (epic 32, D4): "2" for a double batch,
              "1/2" for half. Blank is 1×. A sub-group has no quantities, so
              its row has no Scale.
            */}
            {!row.isGroup && (
              <TextInput
                label="Scale"
                name={`items[${index}].scale`}
                id={`group-form-item-${row.id}-scale`}
                defaultValue={row.scale}
                placeholder="1"
              />
            )}
            {/* 65k: which variation of the recipe this row cooks. */}
            {!row.isGroup && (
              <VariationFields
                index={index}
                rowId={row.id}
                recipe={row.recipe || undefined}
                picks={row.variation?.picks ?? {}}
                onPicks={(picks) =>
                  updateRow(row.id, {
                    variation: withVariation(row.variation, { picks }),
                  })
                }
                fills={row.variation?.fills ?? {}}
                onFills={(fills) =>
                  updateRow(row.id, {
                    variation: withVariation(row.variation, { fills }),
                  })
                }
                label={row.variation?.label ?? ""}
                onLabel={(label) =>
                  updateRow(row.id, {
                    variation: withVariation(row.variation, { label }),
                  })
                }
                onSplit={(variation) =>
                  splitRow(
                    row.id,
                    index,
                    variation,
                    document
                      .getElementById(`group-form-item-${row.id}-label`)
                      ?.closest("form") ?? null,
                  )
                }
              />
            )}
            {/*
              58e1 (D10): a day plan's structure, carried through as it was
              written (the curator's planner writes it; this form edits the
              rest). A row whose cook is removed here eats from nothing, and
              the save drops that link (`withoutDanglingFrom`).
            */}
            {PLAN_ROW_FIELDS.map((field) =>
              row[field] === undefined ? null : (
                <input
                  key={field}
                  type="hidden"
                  name={`items[${index}].${field}`}
                  value={String(row[field])}
                />
              ),
            )}
          </div>
        ))}
        <div className="flex flex-row flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            className="max-sm:h-11"
            onClick={() => addRow(false)}
          >
            <Plus />
            Add recipe
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="max-sm:h-11"
            onClick={() => addRow(true)}
          >
            <Plus />
            Add plan
          </Button>
        </div>
      </fieldset>

      <details className="my-1 py-1" open>
        <summary className="text-sm font-semibold">Advanced</summary>
        <div className="flex flex-col flex-nowrap">
          <TextInput
            label="Page address"
            name="slug"
            id="group-form-slug"
            defaultValue={slug}
            placeholder={slugPlaceholder}
            errors={state?.errors?.slug}
          />
          <DateTimeInput
            label="Date (UTC)"
            name="date"
            id="group-form-date"
            date={date}
            currentTimezone={currentTimezone}
            errors={state?.errors?.date}
          />
        </div>
      </details>
    </>
  );
}
