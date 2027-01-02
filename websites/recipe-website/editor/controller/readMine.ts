import { access } from "node:fs/promises";
import { MINE_FORMAT, type Mine } from "@/away/mine";
import { readBookShelf } from "./books/store";
import type { CurationContext } from "./curation/context";
import { readCookedLog } from "./curation/cooked";
import { readInventory, readInventoryDays } from "./curation/inventory";
import { readLeftovers } from "./curation/leftovers";

/** What only the owner sees, for their own device to keep (`src/away/mine.ts`). */
export async function readMine(
  ctx: Pick<CurationContext, "contentDirectory">,
): Promise<Mine> {
  const [leftovers, cooked, shelf, { items, path }, since] = await Promise.all([
    readLeftovers(ctx),
    readCookedLog(ctx),
    readBookShelf(ctx),
    readInventory(ctx),
    readInventoryDays(ctx),
  ]);
  return {
    format: MINE_FORMAT,
    leftovers,
    cooked,
    books: shelf.books,
    unreadableBooks: shelf.unreadable,
    onHand: {
      items,
      since,
      missing: await access(path).then(
        () => false,
        () => true,
      ),
    },
  };
}
