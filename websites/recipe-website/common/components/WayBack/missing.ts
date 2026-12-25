import { words } from "../AppShell/pageTitle";

/** What a missing page's address says it was, and what to search for. */
export interface Missing {
  /** "We can't find that <what>". */
  what: string;
  /** The address's own words, for the search field: "best brownies". */
  search: string;
}

const KINDS: [prefix: string, what: string][] = [
  ["recipe", "recipe"],
  ["featured-recipe", "recipe"],
  ["group", "plan"],
  ["tags", "tag"],
  ["holidays", "holiday"],
];

/**
 * Reads a missing page's address. `/recipe/best-brownies` was a recipe called
 * something like "best brownies"; a lone `/best-brownies` may be one whose
 * link lost its middle, so its words are offered too. Anything else is a page
 * with nothing worth searching for.
 */
export function missingAt(pathname: string | null): Missing {
  const [first = "", second, ...rest] = (pathname ?? "")
    .split("/")
    .filter(Boolean);
  const kind = KINDS.find(([prefix]) => prefix === first);
  if (kind && second) return { what: kind[1], search: searchWords(second) };
  const alone = first && second === undefined && rest.length === 0;
  return { what: "page", search: alone ? searchWords(first) : "" };
}

/** A slug as words, without the characters a search would read as its own. */
function searchWords(slug: string): string {
  return words(slug)
    .replace(/\.html?$/i, "")
    .replace(/[^\p{L}\p{N}'’]+/gu, " ")
    .trim();
}
