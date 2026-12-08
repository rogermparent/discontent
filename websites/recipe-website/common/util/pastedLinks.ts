/**
 * 62m: the links in a paste — one per line, or a message, a note or a page's
 * text with links in it. Every http(s) URL, in the order it appears, each
 * page once (`sourceUrlKey`: the host without `www.`, the path without a
 * trailing slash, the query and fragment aside; one key per YouTube video).
 *
 * Its own module with no parser behind it, so the batch page counts the
 * links as the person types, the way the server reads them.
 */
import { sourceUrlKey } from "./sourceUrlKey";

/** The most links one batch takes (62m, Dm3). */
export const PASTED_LINKS_MAX = 50;

/** An http(s) URL up to the first space, quote or angle bracket. */
const URL_IN_TEXT = /https?:\/\/[^\s<>"'`]+/gi;

/** What may close a sentence or a markdown link after a URL: not the URL's. */
const TRAILING = /[.,;:!?*_'"’”]+$/;

/**
 * A URL as it sits in text, with what is not its own taken off: a full stop
 * or comma after it, a markdown link's closing bracket, an unmatched
 * closing paren ("(see https://example.com/a)") — but a paren the URL opened
 * itself (`…/Pie_(dessert)`) stays.
 */
export function trimPastedUrl(raw: string): string {
  let url = raw;
  for (;;) {
    const before = url;
    url = url.replace(TRAILING, "");
    for (const [open, close] of [
      ["(", ")"],
      ["[", "]"],
      ["{", "}"],
    ]) {
      while (
        url.endsWith(close) &&
        url.split(close).length > url.split(open).length
      ) {
        url = url.slice(0, -1);
      }
    }
    if (url === before) return url;
  }
}

export interface PastedLinks {
  /** Each page once, as written (its fragment dropped), in order. */
  links: string[];
  /** Links left out as another spelling of one already taken. */
  duplicates: number;
  /** Links past `max`, left out. */
  over: number;
}

/**
 * Every http(s) link in `text`, each page once, at most `max` (the rest
 * counted in `over`). A fragment is no part of a page (`#recipe`), so it
 * is dropped, as the importer drops it.
 */
export function extractLinks(
  text: string,
  max: number = PASTED_LINKS_MAX,
): PastedLinks {
  const links: string[] = [];
  const seen = new Set<string>();
  let duplicates = 0;
  let over = 0;
  for (const match of text.matchAll(URL_IN_TEXT)) {
    const url = trimPastedUrl(match[0]).split("#")[0];
    if (!URL.canParse(url)) continue;
    const key = sourceUrlKey(url);
    if (!key) continue;
    if (seen.has(key)) {
      duplicates += 1;
      continue;
    }
    seen.add(key);
    if (links.length >= max) {
      over += 1;
      continue;
    }
    links.push(url);
  }
  return { links, duplicates, over };
}
