/**
 * What was bought, to put on the shelf (`docs/shopping-shelf.md`): the rows
 * Done shopping clears, as the names a person keeps on What can I make? —
 * without what every kitchen has and what is on hand already.
 *
 * Pure, and safe in the browser.
 */
import { dedupeItems, inventoryKey, MAX_ITEM_LENGTH } from "./inventoryText";
import {
  DEFAULT_STAPLES,
  parseInventoryItem,
  probablyOnHand,
  type InventoryItem,
} from "./makeable";
import { canonicalItem, matcherOf, patternError } from "./matchers";
import { isNamed, shoppingNameOf, type ShoppingRow } from "./shoppingView";

export interface ShelfOfferItem {
  /** As the shelf keeps it: "heavy cream", "canned tomatoes". */
  name: string;
  /** How much was bought, as the row said. */
  quantity?: string;
}

export interface ShelfOffer {
  /** What can go on the shelf, in the order the rows came. */
  items: ShelfOfferItem[];
  /** Bought, and on hand already (or in every kitchen, like salt). */
  already: string[];
  /**
   * Of those, what the shelf holds by name, as the shelf spells it: bought
   * again, so its day there starts over (`docs/use-first.md`).
   */
  again: string[];
}

/** A row's name as the shelf keeps it. */
export function shelfName(row: ShoppingRow): string {
  /* Merge off, or a line no name could be read from: the row is the line. */
  const name =
    row.ids.includes(row.key) || !isNamed(row.nameKey)
      ? shoppingNameOf(row.name).label
      : row.name;
  /* `2 cans tomatoes` says the can in its amount; the shelf has to say it. */
  const said =
    row.nameKey.startsWith("canned ") && !/\bcanned\b/i.test(name)
      ? `canned ${name}`
      : name;
  return canonicalItem(said.replace(/\s+/g, " ").trim());
}

/**
 * Is `name` on the shelf already? By its own name ("lemon" for "lemons") or
 * a pattern there (`any bean`), never by what could stand in for it: lemons
 * at home are no reason to leave out the bottle of lemon juice.
 */
function onShelf(
  name: string,
  known: ReadonlyMap<string, string>,
  patterns: InventoryItem[],
  staples: InventoryItem[],
): boolean {
  const { key, requirement } = shoppingNameOf(name);
  return (
    known.has(key) ||
    (requirement !== undefined &&
      probablyOnHand(requirement, patterns, staples))
  );
}

export function shelfOffer(
  rows: readonly ShoppingRow[],
  inventory: readonly string[],
  staples: readonly string[] = DEFAULT_STAPLES,
): ShelfOffer {
  const known = new Map(
    inventory.map((item) => [shoppingNameOf(item).key, item]),
  );
  const patterns = inventory.filter(matcherOf).map(parseInventoryItem);
  const stapleItems = staples.map(parseInventoryItem);
  const items = new Map<string, ShelfOfferItem>();
  const already: string[] = [];
  const again = new Set<string>();
  for (const row of rows) {
    const name = shelfName(row);
    const key = inventoryKey(name);
    if (!key || name.length > MAX_ITEM_LENGTH || patternError(name)) continue;
    if (onShelf(name, known, patterns, stapleItems)) {
      already.push(name);
      const held = known.get(shoppingNameOf(name).key);
      if (held !== undefined && !matcherOf(held)) again.add(held);
    } else if (!items.has(key)) {
      items.set(key, {
        name,
        ...(row.quantity ? { quantity: row.quantity } : {}),
      });
    }
  }
  return {
    items: [...items.values()],
    already: dedupeItems(already),
    again: [...again],
  };
}
