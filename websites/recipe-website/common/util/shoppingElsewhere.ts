/**
 * What another screen has just done to the list, in a few words
 * (`docs/shopping-live.md`): "Just ticked elsewhere: lemons and cream". Both
 * lists are as this page draws them, with this device's own waiting changes
 * over them, so a tick made here is never told as somebody else's.
 */
import type { ShoppingItem } from "./shoppingTypes";

type Line = Pick<ShoppingItem, "id" | "text" | "checked">;

/** How long it is said for. */
export const ELSEWHERE_MS = 30_000;
const NAMED = 2;

function named(texts: readonly string[]): string {
  const shown = texts.slice(0, NAMED);
  const more = texts.length - shown.length;
  return more > 0
    ? `${shown.join(", ")} and ${more} more`
    : shown.join(" and ");
}

/** The words for it, the most telling change alone; undefined, nothing to say. */
export function saidElsewhere(
  shown: readonly Line[],
  now: readonly Line[],
): string | undefined {
  const before = new Map(shown.map((item) => [item.id, item]));
  const ticked: string[] = [];
  const added: string[] = [];
  const unticked: string[] = [];
  for (const item of now) {
    const was = before.get(item.id);
    if (!was) {
      if (!item.checked) added.push(item.text);
    } else if (Boolean(was.checked) !== Boolean(item.checked)) {
      (item.checked ? ticked : unticked).push(item.text);
    }
  }
  if (ticked.length > 0) return `Just ticked elsewhere: ${named(ticked)}`;
  if (added.length > 0) return `Just added elsewhere: ${named(added)}`;
  if (unticked.length > 0) return `Just unticked elsewhere: ${named(unticked)}`;
  return undefined;
}
