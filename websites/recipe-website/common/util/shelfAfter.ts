import { shelfKey } from "./freshKeeps";
import { dedupeItems } from "./inventoryText";
import { canonicalItems } from "./matchers";

/** What's on hand, as the editor saves it: the list, and each thing's day. */
export interface Shelf {
  items: string[];
  /** By `shelfKey`, `YYYY-MM-DD`. */
  since: Record<string, string>;
}

/** What one press changes of it. */
export interface ShelfPatch {
  add?: string[];
  remove?: string[];
  /** The day one thing on it is from. */
  day?: { item: string; day: string };
}

/**
 * The list after one change, for a page drawn without the editor: what went
 * off, then what went on, as the editor's own `patchInventory` has it.
 */
export function shelfAfter(
  { items, since }: Shelf,
  { add = [], remove = [], day }: ShelfPatch,
  today: string,
): Shelf {
  const off = new Set(remove.map(shelfKey));
  const kept = items.filter((item) => !off.has(shelfKey(item)));
  const have = new Set(kept.map(shelfKey));
  const added = dedupeItems(canonicalItems(add)).filter(
    (item) => !have.has(shelfKey(item)),
  );
  const days: Record<string, string> = {};
  for (const item of kept) {
    const key = shelfKey(item);
    if (Object.hasOwn(since, key)) days[key] = since[key];
  }
  for (const item of added) days[shelfKey(item)] = today;
  if (day) {
    const key = shelfKey(day.item);
    if (have.has(key) || Object.hasOwn(days, key)) days[key] = day.day;
  }
  return {
    items: [...kept, ...added].sort((a, b) =>
      a.localeCompare(b, undefined, { sensitivity: "base" }),
    ),
    since: days,
  };
}

const few = (items: readonly string[]) =>
  items.length > 3
    ? `${items.slice(0, 2).join(", ")} and ${items.length - 2} more`
    : items.length > 1
      ? `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`
      : (items[0] ?? "");

/** "Lime and mint on your saved list", "Cream off your saved list". */
export function shelfText({ add = [], remove = [], day }: ShelfPatch): string {
  const words = [
    ...(add.length > 0 ? [`${few(add)} on`] : []),
    ...(remove.length > 0 ? [`${few(remove)} off`] : []),
    ...(day ? [`The day for ${day.item} on`] : []),
  ].join(", ");
  return `${words ? words[0].toUpperCase() + words.slice(1) : "Nothing new on"} your saved list`;
}
