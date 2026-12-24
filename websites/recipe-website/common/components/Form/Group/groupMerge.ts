/**
 * The group form's fields as a merge reads them (`threeWayMerge.ts`). The
 * rows are joined line by line, so a dish added on the phone and one taken
 * off by an agent both hold. The picture is a file outside these values: the
 * newer version's stays unless the form sets its own.
 */
import type { Group, GroupItem } from "../../../controller/types";
import { formatItemPicks } from "../../../util/itemVariation";
import type { MergeField } from "../../../util/threeWayMerge";
import { mergeDateLines, mergeTextLines } from "../recipeMerge";

type Fields = "name" | "kind" | "description" | "date";

export type GroupMergeValues = Pick<Group, Fields> & {
  slug: string;
  tags: string[];
  items: GroupItem[];
};

export function groupMergeValues(
  group: Partial<Pick<Group, Fields | "tags" | "items">>,
  slug: string,
): GroupMergeValues {
  return {
    name: group.name ?? "",
    kind: group.kind ?? "meal-plan",
    description: group.description ?? "",
    date: group.date as number,
    slug,
    tags: (group.tags as string[] | undefined) ?? [],
    items: group.items ?? [],
  };
}

/** "Mon · Dinner: beef-stew ×2 (double the carrots)". */
function itemLine(item: GroupItem): string {
  const what = item.group ? `group ${item.group}` : item.recipe;
  const picks = formatItemPicks(item.variation?.picks);
  const batch = item.variation?.label || picks;
  return `${item.label ? `${item.label}: ` : ""}${what}${batch ? ` [${batch}]` : ""}${
    item.scale ? ` ×${item.scale}` : ""
  }${item.note ? ` (${item.note})` : ""}`;
}

export const GROUP_MERGE_FIELDS: readonly MergeField<GroupMergeValues>[] = [
  { key: "name", label: "Name", join: "whole", lines: mergeTextLines },
  { key: "kind", label: "Kind", join: "whole", lines: mergeTextLines },
  {
    key: "description",
    label: "Description",
    join: "whole",
    lines: mergeTextLines,
  },
  {
    key: "tags",
    label: "Tags",
    join: "words",
    lines: (value) => [...((value as string[] | undefined) ?? [])],
  },
  {
    key: "items",
    label: "Recipes",
    join: "parts",
    lines: (value) => ((value as GroupItem[] | undefined) ?? []).map(itemLine),
  },
  {
    key: "slug",
    label: "Address (slug)",
    join: "whole",
    lines: mergeTextLines,
  },
  { key: "date", label: "Date", join: "whole", lines: mergeDateLines },
];
