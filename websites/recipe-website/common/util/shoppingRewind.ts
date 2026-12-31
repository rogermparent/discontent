/**
 * Rewind on the shopping list (`docs/shopping-rewind.md`): what a list was
 * after each of its saves, and what putting a line back means. Pure: the
 * timeline is read by the editor.
 */
import {
  focusLines,
  recordsAtSave,
  timelineLines,
  type Timeline,
  type TimelineLines,
  type TimelineSave,
} from "@discontent/cms/git/timelineView";
import type { ShoppingLayer } from "./shoppingLayers";
import type { ShoppingItem, ShoppingSettings } from "./shoppingTypes";
import type { ShoppingRow } from "./shoppingView";

/** The two kinds of file a list is made of, as a timeline names them. */
export const REWIND_ITEM = "item/";
export const REWIND_LAYER = "layer/";

export interface ShoppingHistory {
  /** Only the saves about this list, oldest first. */
  lines: TimelineLines;
  itemsAt(save: string): ShoppingItem[];
  layersAt(save: string): ShoppingLayer[];
  /** What a save did: "Ticked 6 eggs and 1 gallon milk". */
  words(save: TimelineSave): string;
}

const byId = <T extends { id: string }>(records: T[]): T[] =>
  records.sort((a, b) => (a.id < b.id ? -1 : 1));

const LINE_SHOWN = 40;

/** "6 eggs, 1 gallon milk and 3 more" */
function named(items: readonly ShoppingItem[]): string {
  const names = [
    ...new Set(
      items.map(({ text }) => {
        const line = text.replace(/\s+/g, " ").trim();
        return line.length > LINE_SHOWN
          ? `${line.slice(0, LINE_SHOWN - 1).trimEnd()}…`
          : line;
      }),
    ),
  ];
  const shown = names.length > 3 ? names.slice(0, 2) : names;
  const more = names.length - shown.length;
  const last = more > 0 ? `${more} more` : shown.pop();
  return shown.length > 0 ? `${shown.join(", ")} and ${last}` : `${last}`;
}

export function shoppingHistory(timeline: Timeline): ShoppingHistory {
  const at = recordsAtSave(timeline);
  const lines = focusLines(
    timelineLines(timeline),
    (save) => save.changes.length > 0,
  );
  const item = (version: string | null | undefined) =>
    version
      ? (timeline.versions[version] as unknown as ShoppingItem | undefined)
      : undefined;
  const recordsAt = <T extends { id: string }>(save: string, kind: string) =>
    byId(
      [...at(save)].flatMap(([key, version]) => {
        const record = key.startsWith(kind) && timeline.versions[version];
        return record ? [record as unknown as T] : [];
      }),
    );

  const words = (save: TimelineSave): string => {
    if (save.parents.length > 1) return "Two editors' changes joined";
    const before = at(save.parents[0] ?? "");
    const did: Record<string, ShoppingItem[]> = {};
    const add = (verb: string, one: ShoppingItem) =>
      (did[verb] ??= []).push(one);
    for (const [key, version] of save.changes) {
      if (!key.startsWith(REWIND_ITEM)) continue;
      const old = item(before.get(key));
      const now = item(version);
      if (now && !old) add("Added", now);
      else if (old && !now) add(old.checked ? "Cleared" : "Took off", old);
      else if (old && now && !old.checked !== !now.checked) {
        add(now.checked ? "Ticked" : "Unticked", now);
      } else if (now) add("Changed", now);
    }
    const parts = Object.entries(did).map(
      ([verb, items]) => `${verb} ${named(items)}`,
    );
    return parts.length > 0 ? parts.join(". ") : "Changed how lines read";
  };

  return {
    lines,
    itemsAt: (save) => recordsAt<ShoppingItem>(save, REWIND_ITEM),
    layersAt: (save) => recordsAt<ShoppingLayer>(save, REWIND_LAYER),
    words,
  };
}

/** One list by aisle: nothing folded away, and not split by store. */
export function rewindSettings(settings: ShoppingSettings): ShoppingSettings {
  return {
    ...settings,
    features: { ...settings.features, stores: false, onHand: false },
  };
}

export interface RewindRow {
  row: ShoppingRow;
  /** Where it stands now, when that isn't "on the list, to buy". */
  now?: "gone" | "ticked";
  /** Its items that aren't on the list to buy now: what Put back sends. */
  ids: string[];
}

/** A row as it was, against the list as it is. */
export function rewindRow(
  row: ShoppingRow,
  current: ReadonlyMap<string, ShoppingItem>,
): RewindRow {
  const ids = row.ids.filter((id) => {
    const held = current.get(id);
    return !held || held.checked === true;
  });
  if (ids.length === 0) return { row, ids };
  return {
    row,
    ids,
    now: ids.some((id) => !current.has(id)) ? "gone" : "ticked",
  };
}

/**
 * What to write for a line to be on the list again, to buy: gone since, as it
 * was; ticked now, unticked. One that is there already is left as it is.
 */
export function putBackItems(
  then: readonly ShoppingItem[],
  current: readonly ShoppingItem[],
): ShoppingItem[] {
  const now = new Map(current.map((one) => [one.id, one]));
  return then.flatMap((old) => {
    const held = now.get(old.id);
    if (held && !held.checked) return [];
    const { checked: _ticked, ...line } = held ?? old;
    void _ticked;
    return [line];
  });
}
