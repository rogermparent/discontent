import { shoppingRowLine } from "./shoppingExport";
import type { ShoppingView } from "./shoppingView";
import {
  LIST_LINES_LIMIT,
  listHash,
  readListHash,
  type SharedList,
  type SharedListSection,
} from "@discontent/todo-collection/listLink";

export {
  LIST_AISLE_LIMIT,
  LIST_LINE_LIMIT,
  LIST_LINES_LIMIT,
  LIST_TITLE_LIMIT,
  listHash,
  readListHash,
  type SharedList,
  type SharedListSection,
} from "@discontent/todo-collection/listLink";

/**
 * A shopping list as a link: whoever gets it opens the lines on their own
 * phone and ticks them there, with nothing to install or sign in to.
 *
 *     https://<public site>/list#t=Cabin&a=Produce&i=4+lemons&i=2+onions&n=2
 *
 * The whole list is in the part after the `#`, which a browser never sends to
 * the host. So a list needs no publishing and no server, and only the people
 * who have the link can tell it exists. It holds what is left to buy, as the
 * page words it, and nothing else: no recipe or plan it came from, no ids, no
 * address of the editor.
 *
 * The format itself is the todo lists' (`@discontent/todo-collection/listLink`),
 * which the todo app reads too.
 *
 * `export/public/list/list.js` reads this on the other phone, on its own (that
 * page loads nothing of the app). `test/listLink.test.ts` holds the two to
 * each other.
 */

/** Longer than this, some apps cut a link or refuse the message. */
export const LIST_URL_LIMIT = 8000;

/** Where the page is on the public site. */
export const LIST_PATH = "/list";
/** Its script, which says whether the site has the page yet. */
export const LIST_SCRIPT = "/list/list.js";

/** The rows left on `view`, an aisle at a time; `trip` before each name. */
function sectionsOf(
  view: ShoppingView,
  { trip, perStore = false }: { trip?: string; perStore?: boolean },
): SharedListSection[] {
  return view.stores
    .filter((store) => store.count > 0)
    .flatMap((store) =>
      store.sections.map((section) => ({
        name: [trip, perStore ? undefined : store.store?.name, section.label]
          .filter(Boolean)
          .join(" · "),
        ...(perStore && store.store ? { list: store.store.name } : {}),
        lines: section.rows.map(shoppingRowLine),
      })),
    );
}

/**
 * What is left to buy on `view`, as a link holds it; with `later`, what waits
 * for a second trip too, its aisles under the day ("Thursday · Seafood").
 */
export function sharedListOf(
  view: ShoppingView,
  {
    title,
    onHand = false,
    later,
    perStore = false,
  }: {
    title: string;
    onHand?: boolean;
    later?: { name: string; view: ShoppingView };
    /** For the todo app: each store's lines on a list of its own. */
    perStore?: boolean;
  },
): SharedList {
  const sections = sectionsOf(view, { perStore });
  if (onHand) {
    sections.push({
      name: "Probably at home already",
      lines: view.onHand.map(shoppingRowLine),
    });
  }
  if (later) {
    sections.push(...sectionsOf(later.view, { trip: later.name, perStore }));
  }
  return {
    title,
    sections: sections.filter((section) => section.lines.length > 0),
  };
}

/** The whole link on the public site at `address`, or why there is none. */
export function listUrl(
  address: string,
  list: SharedList,
): { url: string } | { problem: "empty" | "long" } {
  const hash = listHash(list);
  if (!hash) return { problem: "empty" };
  const url = `${address.replace(/\/+$/, "")}${LIST_PATH}#${hash}`;
  const lines = list.sections.reduce((sum, each) => sum + each.lines.length, 0);
  return url.length > LIST_URL_LIMIT || lines > LIST_LINES_LIMIT
    ? { problem: "long" }
    : { url };
}

/** Where the todo app takes a list in (`websites/todo`). */
export const TODO_PATH = "/bring";

/**
 * The link that opens `list` in the todo app at `address`. No limit on its
 * length: a browser opens it here, and no other app passes it on.
 */
export function todoUrl(address: string, list: SharedList): string | undefined {
  const hash = listHash(list);
  return hash
    ? `${address.replace(/\/+$/, "")}${TODO_PATH}#${hash}`
    : undefined;
}

/** A list's link in a text: any site's, since a reader sees the lines first. */
const LINK_IN_TEXT = /https?:\/\/[^\s<>"'`]+\/list(?:\.html)?\/?#[^\s<>"'`]+/i;

/** The list a link holds, with how many lines were cut off; none for others. */
export function listFromLink(
  link: string,
): (SharedList & { missing: number; hash: string }) | undefined {
  const found = LINK_IN_TEXT.exec(link)?.[0];
  if (!found) return undefined;
  const hash = found.slice(found.indexOf("#") + 1);
  const list = readListHash(hash);
  return list.sections.length > 0 ? { ...list, hash } : undefined;
}

/**
 * Pasted text with a list's link in it, as that list's lines, one a line; what
 * was around the link stays. None when there is no such link.
 */
export function pasteListLink(
  text: string,
): { text: string; title: string; count: number; missing: number } | undefined {
  const list = listFromLink(text);
  if (!list) return undefined;
  const lines = list.sections.flatMap((section) => section.lines);
  return {
    text: text
      .replace(LINK_IN_TEXT, () => `\n${lines.join("\n")}\n`)
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .join("\n"),
    title: list.title,
    count: lines.length,
    missing: list.missing,
  };
}
