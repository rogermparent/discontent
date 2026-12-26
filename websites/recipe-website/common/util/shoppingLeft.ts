/**
 * How many things are left to buy, for the bottom bar's Shopping
 * (`docs/bottom-bar.md`): the number `/shopping` itself shows, "N to buy".
 */
import { dayKey, localDay } from "./holidays";
import type { OutboxEntries } from "./shoppingOutbox";
import type { ShoppingView } from "./shoppingView";

/**
 * Rows to buy on `list` as the editor answered them (`view`), with this
 * device's changes it has not confirmed (`entries`) over them. What waits for
 * a later trip isn't left to buy `today` (`shoppingTrips.ts`).
 */
export function leftWithOutbox(
  view: Pick<ShoppingView, "stores" | "checked">,
  known: readonly { id: string; buyOn?: string }[],
  entries: OutboxEntries,
  list: string,
  today: string = dayKey(localDay(new Date())),
): number {
  const mine = new Map(
    [...entries.values()]
      .filter((entry) => entry.list === list)
      .map((entry) => [entry.id.toLowerCase(), entry]),
  );
  const got = (id: string) => {
    const entry = mine.get(id.toLowerCase());
    return entry?.remove === true || entry?.checked === true;
  };
  const wanted = (id: string) => {
    const entry = mine.get(id.toLowerCase());
    return entry?.checked === false && !entry.remove;
  };
  const waits = new Set(
    known.filter(({ buyOn }) => buyOn && buyOn > today).map(({ id }) => id),
  );
  const toBuy = view.stores.flatMap((store) =>
    store.sections.flatMap((section) => section.rows),
  );
  const there = new Set(known.map((item) => item.id.toLowerCase()));
  const added = [...mine.values()].filter(
    (entry) =>
      entry.add !== undefined &&
      !entry.remove &&
      entry.checked !== true &&
      !there.has(entry.id.toLowerCase()),
  );
  return (
    toBuy.filter((row) => !row.ids.every((id) => got(id) || waits.has(id)))
      .length +
    view.checked.filter((row) => row.ids.some(wanted)).length +
    added.length
  );
}

const listeners = new Set<() => void>();

/** Something was put on a list from this page (`addAndSay`). */
export function tellShoppingAdded(): void {
  for (const listener of listeners) listener();
}

export function onShoppingAdded(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
