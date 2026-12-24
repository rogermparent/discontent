/**
 * A group form's draft (70d): the fields as they stand, half-typed rows
 * included, as the group the form starts from. The save's own parse is
 * `parseGroupFormData`, which drops an empty row and refuses a scale that is
 * no number; a draft keeps both.
 */
import type { FormFields } from "@discontent/cms/forms/readFormFields";
import type { Group, GroupItem } from "../../../controller/types";
import { sameEditValue } from "../../../util/editRequest";
import { parseItemFills, parseItemPicks } from "../../../util/itemVariation";
import type { PictureInputs } from "../pictureCarry";
import { fieldDate, fieldList, fieldText } from "../useFieldsDraft";
import { GROUP_MERGE_FIELDS, type GroupMergeValues } from "./groupMerge";

export interface GroupDraft {
  values: GroupMergeValues;
  /** What it was made over, for a merge when that changed. */
  base: { group: Group; slug: string };
  pictures?: PictureInputs;
}

function itemFromFields(row: FormFields): GroupItem {
  const text = (name: string) => fieldText(row, name)?.trim() || undefined;
  const number = (name: string) => {
    const value = Number(text(name) ?? NaN);
    return Number.isFinite(value) ? value : undefined;
  };
  const picks = parseItemPicks(text("pick"));
  const fills = parseItemFills(text("fills"));
  const label = text("variationLabel");
  const variation = {
    ...(Object.keys(picks).length > 0 ? { picks } : {}),
    ...(Object.keys(fills).length > 0 ? { fills } : {}),
    ...(label ? { label } : {}),
  };
  const rest = {
    label: text("label"),
    note: text("note"),
    scale: text("scale"),
    variation: Object.keys(variation).length > 0 ? variation : undefined,
    day: number("day"),
    meal: text("meal"),
    portions: number("portions"),
    cook: text("cook"),
    from: text("from"),
  };
  return {
    /* A sub-group's row is one by its field, picked or not. */
    ...("group" in row
      ? { group: text("group") ?? "" }
      : { recipe: text("recipe") ?? "" }),
    ...Object.fromEntries(
      Object.entries(rest).filter(([, value]) => value !== undefined),
    ),
  } as GroupItem;
}

export function groupFromFields(
  fields: FormFields,
): Partial<Group> & { slug: string; tags: string[]; items: GroupItem[] } {
  const rows = Array.isArray(fields.items) ? fields.items : [];
  return {
    name: fieldText(fields, "name") ?? "",
    kind: fieldText(fields, "kind") as Group["kind"],
    description: fieldText(fields, "description") ?? "",
    date: fieldDate(fields, "date"),
    slug: fieldText(fields, "slug") ?? "",
    tags: fieldList(fields, "tags"),
    items: rows
      .filter((row) => typeof row === "object" && row !== null)
      .map((row) => itemFromFields(row as FormFields)),
  };
}

/** Without the rows nobody has filled in yet: a save drops those. */
export function withoutBlankRows(values: GroupMergeValues): GroupMergeValues {
  return {
    ...values,
    items: values.items.filter((item) => item.recipe || item.group),
  };
}

/** Nothing in it at all: "Add recipe" was pressed, and that is all. */
const untouched = (item: GroupItem) => Object.values(item).every((one) => !one);

export function sameGroupForm(
  a: GroupMergeValues,
  b: GroupMergeValues,
): boolean {
  const [x, y] = [a, b].map((values) => ({
    ...values,
    items: values.items.filter((item) => !untouched(item)),
  }));
  return GROUP_MERGE_FIELDS.every(({ key }) => sameEditValue(x[key], y[key]));
}
