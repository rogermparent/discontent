/**
 * The recipe form's fields as a merge reads them (`threeWayMerge.ts`): which
 * two changes may be joined, and how each is shown. The picture and the video
 * are files outside these values: a save that says nothing about them keeps
 * the stored ones, so the newer version's stay (`changedPictures`).
 */
import type { Recipe, Timeline } from "../../controller/types";
import {
  EDIT_FIELD_LABELS,
  EDIT_FIELDS,
  fieldLines,
  type EditField,
} from "../../util/editRequest";
import type { MergeField } from "../../util/threeWayMerge";
import type { RecipeFormValues } from "./formContext";

const sentenceCase = (text: string) =>
  text.charAt(0).toUpperCase() + text.slice(1);

/** Both halves of a citation belong together, and a time is one number. */
const JOIN: Partial<Record<EditField, MergeField<RecipeFormValues>["join"]>> = {
  tags: "words",
  ingredients: "parts",
  instructions: "parts",
  notes: "parts",
  drink: "parts",
};

/** "3 Dec 2026, 14:05 UTC": the form edits the date in UTC too. */
export function mergeDateLines(value: unknown): string[] {
  if (typeof value !== "number" || !Number.isFinite(value)) return [];
  return [
    `${new Date(value).toLocaleString("en-GB", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "UTC",
    })} UTC`,
  ];
}

export const mergeTextLines = (value: unknown): string[] =>
  typeof value === "string" && value.trim() ? [value.trim()] : [];

function timelineLines(value: unknown): string[] {
  return ((value as Timeline[] | undefined) ?? []).map(
    (timeline, index) =>
      `${timeline.name || `Timeline ${index + 1}`}: ${timeline.events
        .map((event) => `${event.name || "step"} ${event.defaultLength} min`)
        .join(", ")}`,
  );
}

export const RECIPE_MERGE_FIELDS: readonly MergeField<RecipeFormValues>[] = [
  ...EDIT_FIELDS.map((key) => ({
    key,
    label: sentenceCase(EDIT_FIELD_LABELS[key]),
    join: JOIN[key] ?? ("whole" as const),
    lines: (value: unknown) => fieldLines(key, value),
  })),
  {
    key: "timelines",
    label: "Timelines",
    join: "whole",
    lines: timelineLines,
  },
  {
    key: "slug",
    label: "Address (slug)",
    join: "whole",
    lines: mergeTextLines,
  },
  { key: "date", label: "Date", join: "whole", lines: mergeDateLines },
];

/** "picture", "video": the files the newer version has others of. */
export function changedPictures(
  base: Pick<Recipe, "image" | "video">,
  theirs: Pick<Recipe, "image" | "video">,
): ("picture" | "video")[] {
  return [
    ...(base.image !== theirs.image ? (["picture"] as const) : []),
    ...(base.video !== theirs.video ? (["video"] as const) : []),
  ];
}
