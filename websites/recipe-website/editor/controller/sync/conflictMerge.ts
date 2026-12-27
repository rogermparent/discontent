/**
 * A conflicted record as a choice (48d, B's "a conflict as a recipe
 * choice"): keep both changes, keep only this editor's, or keep only the
 * other side's.
 *
 * The smallest honest "keep both" (Dd4): a three-way merge of the record's
 * JSON by **top-level field**, from git's three stages of the file — the
 * common ancestor (`:1:`), this side (`:2:`, ours) and the other (`:3:`,
 * theirs). A field only one side changed takes that side's value; a field
 * both changed to the same value takes it; tags or aliases both changed
 * merge as a set — what either side added, less what either side
 * removed. A field both changed differently is the one line that asks: the
 * person picks a side for it, and nothing is guessed. A file that is not a
 * JSON object on all three sides (an image, a record added or deleted on one
 * side) offers only the two whole-file choices.
 *
 * Pure: `resolveConflict` reads the stages and writes the result. The merge
 * itself is the engine's (`@discontent/cms/content/mergeRecord`); this says
 * which of a recipe's lists are sets, and names the fields for a person.
 */

import {
  mergeBoth as mergeRecords,
  planConflict as planRecords,
  type ConflictPlan,
  type FieldChange,
  type Json,
  type JsonObject,
  type Side,
} from "@discontent/cms/content/mergeRecord";

export {
  ConflictChoiceError,
  mergeWords,
  sameJson,
  type ConflictPlan,
  type FieldChange,
  type FieldClash,
  type Side,
} from "@discontent/cms/content/mergeRecord";

/**
 * The fields whose lists are sets of words, whose order means nothing:
 * a recipe's or group's tags, a term's aliases. Any other list — notes
 * (numbered), a term's pinned recipes (ordered), ingredients — that both
 * sides changed differently is a clash for the person to pick.
 */
const SET_FIELDS: ReadonlySet<string> = new Set(["tags", "aliases"]);

export function planConflict(
  base: string | undefined,
  ours: string | undefined,
  theirs: string | undefined,
): ConflictPlan {
  return planRecords(base, ours, theirs, { sets: SET_FIELDS });
}

export function mergeBoth(
  base: string | undefined,
  ours: string | undefined,
  theirs: string | undefined,
  picks: Record<string, Side>,
): JsonObject {
  return mergeRecords(base, ours, theirs, picks, {
    sets: SET_FIELDS,
    label: fieldLabel,
  });
}

const FIELD_LABELS: Record<string, string> = {
  name: "Name",
  description: "Description",
  ingredients: "Ingredients",
  instructions: "Steps",
  tags: "Tags",
  servings: "Servings",
  yield: "Yield",
  prepTime: "Prep time",
  cookTime: "Cook time",
  totalTime: "Total time",
  notes: "Notes",
  image: "Picture",
  source: "Source",
  drink: "Drink",
  date: "Date",
  label: "Label",
  items: "Items",
  pinned: "Pinned recipes",
  aliases: "Aliases",
  parent: "Parent",
};

/** "Servings", "Prep time"; an unknown field split from its camelCase. */
export function fieldLabel(field: string): string {
  const known = FIELD_LABELS[field];
  if (known) return known;
  const words = field.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A value short enough for a line: a number, a short string, a count. */
export function valueWords(value: Json): string {
  if (value === undefined || value === null) return "nothing";
  if (typeof value === "string") {
    const flat = value.replace(/\s+/g, " ").trim();
    return flat.length > 60 ? `“${flat.slice(0, 57)}…”` : `“${flat}”`;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (Array.isArray(value)) {
    return value.length === 1 ? "1 entry" : `${value.length} entries`;
  }
  return "changed";
}

/** One side's change to one field, in a line: "8 → 12", "+ Punch, − Cider". */
export function changeWords(change: FieldChange): string {
  if (change.added || change.removed) {
    const parts = [
      ...(change.added ?? []).map((word) => `+ ${word}`),
      ...(change.removed ?? []).map((word) => `− ${word}`),
    ];
    if (parts.length > 0) return parts.join(", ");
  }
  if (change.before === undefined) return `added ${valueWords(change.after)}`;
  if (change.after === undefined) return "removed";
  const before = valueWords(change.before);
  const after = valueWords(change.after);
  if (before === after) return "changed";
  return `${before} → ${after}`;
}
