import { shoppingRowLine } from "./shoppingExport";
import type { ShoppingView } from "./shoppingView";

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
 * `t` is its title; `a` an aisle, for the `i` lines after it; `n`, last, how
 * many lines there are, which tells a link cut short on its way.
 *
 * `export/public/list/list.js` reads this on the other phone, on its own (that
 * page loads nothing of the app). `test/listLink.test.ts` holds the two to
 * each other.
 */

export interface SharedListSection {
  /** The aisle, or the store, or both; "" where the list has neither. */
  name: string;
  lines: string[];
}

export interface SharedList {
  title: string;
  sections: SharedListSection[];
}

/** Where the page is on the public site. */
export const LIST_PATH = "/list";
/** Its script, which says whether the site has the page yet. */
export const LIST_SCRIPT = "/list/list.js";

export const LIST_TITLE_LIMIT = 80;
export const LIST_AISLE_LIMIT = 80;
export const LIST_LINE_LIMIT = 200;
/** As many as the editor adds at once. */
export const LIST_LINES_LIMIT = 200;
/** Longer than this, some apps cut a link or refuse the message. */
export const LIST_URL_LIMIT = 8000;

const tidy = (text: string, limit: number) =>
  text.replace(/\s+/g, " ").trim().slice(0, limit).trim();

/**
 * `encodeURIComponent`, and the marks it leaves that an app may take for the
 * end of a link: "(diced)", "Mom's", "ripe!".
 */
function encode(text: string): string {
  return encodeURIComponent(text)
    .replace(
      /[!'()*]/g,
      (mark) => `%${mark.charCodeAt(0).toString(16).toUpperCase()}`,
    )
    .replace(/%20/g, "+");
}

function decode(text: string): string {
  try {
    return decodeURIComponent(text.replace(/\+/g, " "));
  } catch {
    return "";
  }
}

/** The rows left on `view`, an aisle at a time; `trip` before each name. */
function sectionsOf(view: ShoppingView, trip?: string): SharedListSection[] {
  return view.stores
    .filter((store) => store.count > 0)
    .flatMap((store) =>
      store.sections.map((section) => ({
        name: [trip, store.store?.name, section.label]
          .filter(Boolean)
          .join(" · "),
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
  }: {
    title: string;
    onHand?: boolean;
    later?: { name: string; view: ShoppingView };
  },
): SharedList {
  const sections = sectionsOf(view);
  if (onHand) {
    sections.push({
      name: "Probably at home already",
      lines: view.onHand.map(shoppingRowLine),
    });
  }
  if (later) sections.push(...sectionsOf(later.view, later.name));
  return {
    title,
    sections: sections.filter((section) => section.lines.length > 0),
  };
}

/** The part after the `#`; "" for a list with nothing on it. */
export function listHash({ title, sections }: SharedList): string {
  const parts: string[] = [];
  const shownTitle = tidy(title, LIST_TITLE_LIMIT);
  if (shownTitle) parts.push(`t=${encode(shownTitle)}`);
  let count = 0;
  let aisle = "";
  for (const section of sections) {
    const lines = section.lines.flatMap((line) => {
      const text = tidy(line, LIST_LINE_LIMIT);
      return text ? [text] : [];
    });
    if (lines.length === 0) continue;
    const name = tidy(section.name, LIST_AISLE_LIMIT);
    if (name !== aisle) parts.push(`a=${encode(name)}`);
    aisle = name;
    for (const line of lines) parts.push(`i=${encode(line)}`);
    count += lines.length;
  }
  if (count === 0) return "";
  return [...parts, `n=${count}`].join("&");
}

/** A list from a link's part after the `#`, and how many lines never came. */
export function readListHash(hash: string): SharedList & { missing: number } {
  const list: SharedList = { title: "", sections: [] };
  let section: SharedListSection | undefined;
  let said: number | undefined;
  let count = 0;
  for (const part of hash.replace(/^#/, "").split("&")) {
    const at = part.indexOf("=");
    const key = part.slice(0, Math.max(at, 0));
    const value = part.slice(at + 1);
    if (key === "t") list.title = tidy(decode(value), LIST_TITLE_LIMIT);
    else if (key === "n") said = Number(value) || 0;
    else if (key === "a") {
      section = { name: tidy(decode(value), LIST_AISLE_LIMIT), lines: [] };
      list.sections.push(section);
    } else if (key === "i") {
      const line = tidy(decode(value), LIST_LINE_LIMIT);
      if (!line || count >= LIST_LINES_LIMIT) continue;
      if (!section) {
        section = { name: "", lines: [] };
        list.sections.push(section);
      }
      section.lines.push(line);
      count += 1;
    }
  }
  return {
    title: list.title,
    sections: list.sections.filter((each) => each.lines.length > 0),
    /* No count at all: the end of the link is gone, one line at least. */
    missing: Math.max(0, (said ?? count + 1) - count),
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
