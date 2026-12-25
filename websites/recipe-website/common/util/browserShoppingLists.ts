/**
 * Shopping lists kept in the browser (66d2): the static export's lists,
 * which have no server and no content repository behind them. One record
 * per list — its name, its items, and the per-browser aisle choices —
 * changed only through the pure functions here, so the IndexedDB store,
 * its localStorage fallback and the tests apply the same rules.
 *
 * The items are the editor's `ShoppingItem`s, made by the same add
 * (`shoppingAdd.ts`) and shown by the same view (`buildShoppingView`), so a
 * list reads the same in both apps. The list ids follow 50d: `main` for the
 * first list, a lowercase ULID for every other.
 */
import { AISLES, isAisle, type Aisle } from "./aisles";
import {
  cleanListName,
  MAIN_SHOPPING_LIST,
  MAIN_SHOPPING_LIST_NAME,
  SHOPPING_LIST_NAME_MAX,
  type ShoppingListSummary,
} from "./shoppingLists";
import {
  canonicalShoppingItem,
  parseShoppingItem,
  type ShoppingItem,
  type ShoppingSettings,
} from "./shoppingTypes";
import { DEFAULT_STAPLES } from "./makeable";
import { buildShoppingView, shoppingNameOf } from "./shoppingView";
import type { ShoppingView } from "./shoppingView";

/** Lines one list may hold: a plan of plans is a few hundred. */
export const MAX_BROWSER_LIST_ITEMS = 2000;
/** Lists one browser may keep. */
export const MAX_BROWSER_LISTS = 50;
/** A typed line's longest. */
export const MAX_TYPED_LINE = 200;

export interface BrowserShoppingList {
  id: string;
  name: string;
  /** ISO time it was made. */
  created: string;
  /** Milliseconds of the last change: a newer copy wins between tabs. */
  updated: number;
  items: ShoppingItem[];
  /** "Aisle (for every eggs)" from a row's menu: name key → aisle. */
  aisleOverrides?: Record<string, Aisle>;
}

export class BrowserListError extends Error {}

/**
 * The record's shape version (66d2 review), stored as `v` on each list. A
 * later shape bumps it; this code never writes over a newer record.
 */
export const BROWSER_LIST_VERSION = 1;

/** A stored record's `v` (an unversioned record is version 1). */
export function recordVersion(raw: unknown): number {
  if (typeof raw !== "object" || raw === null) return BROWSER_LIST_VERSION;
  const v = (raw as { v?: unknown }).v;
  return typeof v === "number" && Number.isFinite(v) ? v : BROWSER_LIST_VERSION;
}

/**
 * What to store for `list` over the record `raw` it was read from: the
 * record's own fields this code does not know kept (a later version's,
 * say), this code's fields written over them, and `v`. Refuses a record of
 * a newer version, and one it could not read: neither is replaced by what
 * this code would make of it.
 */
export function storableList(
  list: BrowserShoppingList,
  raw: unknown,
): Record<string, unknown> {
  if (raw !== undefined && raw !== null) {
    if (recordVersion(raw) > BROWSER_LIST_VERSION) {
      throw new BrowserListError(
        "This list was saved by a newer version of the site. Reload the page to change it.",
      );
    }
    if (!parseBrowserList(raw)) {
      throw new BrowserListError(
        "This list's saved copy can't be read, so it was left as it is.",
      );
    }
  }
  const base =
    typeof raw === "object" && raw !== null
      ? (raw as Record<string, unknown>)
      : {};
  const next: Record<string, unknown> = {
    ...base,
    ...list,
    v: BROWSER_LIST_VERSION,
  };
  if (!list.aisleOverrides) delete next.aisleOverrides;
  return next;
}

/** Whether a stored record may be deleted: not one newer or unreadable. */
export function deletableRecord(raw: unknown): void {
  if (raw === undefined || raw === null) return;
  if (recordVersion(raw) > BROWSER_LIST_VERSION || !parseBrowserList(raw)) {
    throw new BrowserListError(
      "This list was saved by a newer version of the site, or can't be read; it was left as it is.",
    );
  }
}

/** A new, empty list. The first is `main`, named "Main list". */
export function newBrowserList(
  id: string,
  name: string,
  now: number,
): BrowserShoppingList {
  const clean =
    id === MAIN_SHOPPING_LIST
      ? MAIN_SHOPPING_LIST_NAME
      : cleanListName(name).slice(0, SHOPPING_LIST_NAME_MAX);
  if (!clean) throw new BrowserListError("Give the list a name.");
  return {
    id,
    name: clean,
    created: new Date(now).toISOString(),
    updated: now,
    items: [],
  };
}

/** A stored record, read leniently; `null` when it is no list. */
export function parseBrowserList(raw: unknown): BrowserShoppingList | null {
  if (typeof raw !== "object" || raw === null) return null;
  const value = raw as Record<string, unknown>;
  if (typeof value.id !== "string" || !value.id) return null;
  const name =
    typeof value.name === "string"
      ? cleanListName(value.name).slice(0, SHOPPING_LIST_NAME_MAX)
      : "";
  if (!name) return null;
  const items = Array.isArray(value.items)
    ? value.items.flatMap((item) => {
        const parsed = parseShoppingItem(item);
        return parsed ? [parsed] : [];
      })
    : [];
  const overrides: Record<string, Aisle> = {};
  if (typeof value.aisleOverrides === "object" && value.aisleOverrides) {
    for (const [key, aisle] of Object.entries(value.aisleOverrides)) {
      if (key.trim() && isAisle(aisle)) overrides[key] = aisle;
    }
  }
  return {
    id: value.id,
    name,
    created:
      typeof value.created === "string"
        ? value.created
        : new Date(0).toISOString(),
    updated: typeof value.updated === "number" ? value.updated : 0,
    items,
    ...(Object.keys(overrides).length > 0 ? { aisleOverrides: overrides } : {}),
  };
}

function changed(
  list: BrowserShoppingList,
  items: ShoppingItem[],
  now: number,
): BrowserShoppingList {
  return { ...list, items, updated: Math.max(now, list.updated + 1) };
}

/** Put items on the list, after what is there (an add is two lots of cooking). */
export function addItems(
  list: BrowserShoppingList,
  added: readonly ShoppingItem[],
  now: number,
): BrowserShoppingList {
  const total = list.items.length + added.length;
  if (total > MAX_BROWSER_LIST_ITEMS) {
    throw new BrowserListError(
      `The list would hold ${total} lines; it holds at most ${MAX_BROWSER_LIST_ITEMS}. Clear what was bought first. Nothing was added.`,
    );
  }
  const known = new Set(list.items.map((item) => item.id));
  return changed(
    list,
    [
      ...list.items,
      ...added
        .filter((item) => !known.has(item.id))
        .map((item) => canonicalShoppingItem(item)),
    ],
    now,
  );
}

/** A line typed in by hand, as the editor's typed adds are (`manual`). */
export function typedItem(text: string, id: string): ShoppingItem {
  const line = text.replace(/\s+/g, " ").trim().slice(0, MAX_TYPED_LINE);
  if (!line) throw new BrowserListError("Type something to add.");
  return canonicalShoppingItem({ id, text: line, manual: true });
}

/** Tick or untick these items. */
export function tickItems(
  list: BrowserShoppingList,
  ids: readonly string[],
  checked: boolean,
  now: number,
): BrowserShoppingList {
  const set = new Set(ids);
  return changed(
    list,
    list.items.map((item) =>
      set.has(item.id) ? canonicalShoppingItem({ ...item, checked }) : item,
    ),
    now,
  );
}

/** Take these items off the list. */
export function removeItems(
  list: BrowserShoppingList,
  ids: readonly string[],
  now: number,
): BrowserShoppingList {
  const set = new Set(ids);
  return changed(
    list,
    list.items.filter((item) => !set.has(item.id)),
    now,
  );
}

/** Clear what was bought: every ticked item. */
export function clearChecked(
  list: BrowserShoppingList,
  now: number,
): BrowserShoppingList {
  return changed(
    list,
    list.items.filter((item) => !item.checked),
    now,
  );
}

export function renameList(
  list: BrowserShoppingList,
  name: string,
  now: number,
): BrowserShoppingList {
  if (list.id === MAIN_SHOPPING_LIST) {
    throw new BrowserListError("The main list keeps its name.");
  }
  const clean = cleanListName(name).slice(0, SHOPPING_LIST_NAME_MAX);
  if (!clean) throw new BrowserListError("Give the list a name.");
  return { ...list, name: clean, updated: Math.max(now, list.updated + 1) };
}

/**
 * "Aisle (for every eggs)": this list's own aisle for a name, keyed as the
 * view routes rows (the editor's `overrideKey`: "Eggs" → `egg`).
 */
export function setAisle(
  list: BrowserShoppingList,
  name: string,
  aisle: Aisle,
  now: number,
): BrowserShoppingList {
  const key = shoppingNameOf(name).key;
  if (!key.trim() || !AISLES.includes(aisle)) return list;
  return {
    ...list,
    aisleOverrides: { ...list.aisleOverrides, [key]: aisle },
    updated: Math.max(now, list.updated + 1),
  };
}

/**
 * The list's settings for the view: merge, amounts, aisles and sources on;
 * sub-recipes opened; no stores and no pantry fold — and none of the
 * editor's own store names (66d2 review: they are Roger's, not a reader's).
 * This list's aisle choices over the built-in table.
 */
export function browserListSettings(
  list: Pick<BrowserShoppingList, "aisleOverrides">,
): ShoppingSettings {
  return {
    features: {
      merge: true,
      quantities: true,
      aisles: true,
      stores: false,
      onHand: false,
      sources: true,
      subRecipes: true,
      holdTicks: false,
    },
    aisleOrder: [...AISLES],
    stores: [],
    defaultStore: "",
    storeByAisle: {},
    aisleOverrides: { ...list.aisleOverrides },
    storeOverrides: {},
  };
}

/** The list as `/shopping` shows it: merged, by aisle, water left off. */
export function browserListView(
  items: readonly ShoppingItem[],
  settings: ShoppingSettings,
): ShoppingView {
  return buildShoppingView([...items], settings, [], DEFAULT_STAPLES, [], {
    rules: [],
  });
}

/** The switcher's summary: the main list first, then the newest. */
export function browserListSummary(
  list: BrowserShoppingList,
): ShoppingListSummary {
  return {
    id: list.id,
    name: list.name,
    ...(list.id === MAIN_SHOPPING_LIST ? { main: true as const } : {}),
    created: list.created,
    items: list.items.length,
    left: list.items.filter((item) => !item.checked).length,
  };
}
