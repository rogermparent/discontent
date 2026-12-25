import { listFromLink } from "recipe-website-common/util/listLink";

/**
 * 65h: the installed app as a share target. Sharing a recipe from another
 * app (Chrome, YouTube, Instagram…) opens `/share?title=…&text=…&url=…`
 * (the manifest's `share_target`, a GET); this reads what was shared and
 * sends it to the import a pasted link uses.
 *
 * Android puts the link wherever the sharing app chose: often in `text`
 * ("Check out this recipe! https://…"), sometimes in `url`, now and then in
 * `title`. The first http(s) URL found in `url`, then `text`, then `title`
 * is the link. Nothing here fetches anything: the import page fills its URL
 * field, and the Import button starts the job (38b, D3).
 */

/** What a share sends, each as the sharing app filled it (or not). */
export interface SharedParams {
  title?: string | null;
  text?: string | null;
  url?: string | null;
}

/** Where a shared shopping list is looked over and added (`?add=`). */
export const RECEIVE_LIST_PATH = "/shopping/receive";

/** The path the share target posts to (a GET, in the manifest). */
export const SHARE_TARGET_PATH = "/share";

/**
 * What waits to be sent (`docs/away-changes.md`), and where the worker opens a
 * share that the editor isn't there to take. `sw-routes.js` has both paths.
 */
export const OUTBOX_PATH = "/outbox";

export function isOutbox(pathname: string): boolean {
  return pathname.replace(/\/$/, "") === OUTBOX_PATH;
}

/**
 * The most of a shared text carried to the import page, as its encoded
 * length in the address (`encodeURIComponent`), not its characters: 4,000
 * accented or emoji characters encode to ~36 KB, and a signed-out share's
 * `/login` callback encodes the address once more — past Node's 16 KiB
 * request-header limit (a 431). 2,000 encoded stays well inside it twice.
 */
export const SHARED_ENCODED_MAX = 2000;

/**
 * `text` cut to at most `max` encoded characters, whole code points only:
 * a cut through an emoji's surrogate pair would leave half of it, which
 * `encodeURIComponent` refuses (a URIError, a 500). A lone surrogate the
 * text came with is dropped too.
 */
export function capShared(text: string, max = SHARED_ENCODED_MAX): string {
  let out = "";
  let length = 0;
  for (const point of text) {
    const code = point.codePointAt(0)!;
    /* A lone surrogate (a pair is one code point here). */
    if (code >= 0xd800 && code <= 0xdfff) continue;
    const encoded = encodeURIComponent(point).length;
    if (length + encoded > max) break;
    out += point;
    length += encoded;
  }
  return out;
}

/* A URL's run in text: up to whitespace, quotes or angle brackets. */
const URL_IN_TEXT = /https?:\/\/[^\s<>"'`]+/gi;

/** Trailing punctuation a sentence leaves on a URL ("see https://x.test/a."). */
function trimTrailing(candidate: string): string {
  let url = candidate;
  for (;;) {
    const last = url.at(-1);
    if (last && ".,;:!?*'\"»”’".includes(last)) {
      url = url.slice(0, -1);
      continue;
    }
    /* A closing bracket the URL itself never opened: "(https://x.test/a)". */
    const pairs: Record<string, string> = { ")": "(", "]": "[", "}": "{" };
    if (last && pairs[last]) {
      const opens = url.split(pairs[last]).length - 1;
      const closes = url.split(last).length - 1;
      if (closes > opens) {
        url = url.slice(0, -1);
        continue;
      }
    }
    return url;
  }
}

/** `candidate` as an http(s) URL, or nothing. */
function httpUrl(candidate: string): string | undefined {
  try {
    const url = new URL(candidate);
    if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
    if (!url.hostname) return undefined;
    return candidate;
  } catch {
    return undefined;
  }
}

/** The first http(s) URL in `text`, or nothing. */
export function firstHttpUrl(
  text: string | null | undefined,
): string | undefined {
  if (!text) return undefined;
  for (const match of text.matchAll(URL_IN_TEXT)) {
    const url = httpUrl(trimTrailing(match[0]));
    if (url) return url;
  }
  return undefined;
}

/** The shared link: the first http(s) URL in `url`, `text`, then `title`. */
export function sharedLink(params: SharedParams): string | undefined {
  return (
    firstHttpUrl(params.url) ??
    firstHttpUrl(params.text) ??
    firstHttpUrl(params.title)
  );
}

/**
 * What was shared, as words — the title, then the text when it says more
 * — for the import page to show when there was no link.
 */
export function sharedWords(params: SharedParams): string {
  const title = params.title?.trim() ?? "";
  const text = params.text?.trim() ?? "";
  const words =
    title && text && !text.includes(title)
      ? `${title}\n\n${text}`
      : text || title;
  return capShared(words);
}

/**
 * Where a share lands: a shopping list's link (`docs/list-link.md`) on the page
 * that adds it to a list here; else the import with its link filled in
 * (`/new-recipe?import=<link>`), or — no link in it — the import page with
 * what was shared (`/new-recipe?shared=<words>`), or plain `/new-recipe`
 * when nothing came at all. `/new-recipe` sends a signed-out person through
 * `/login` and back to the same address.
 */
export function shareDestination(params: SharedParams): string {
  const link = sharedLink(params);
  const list = link && listFromLink(link);
  if (list) return `${RECEIVE_LIST_PATH}?add=${encodeURIComponent(list.hash)}`;
  if (link) return `/new-recipe?import=${encodeURIComponent(link)}`;
  const words = sharedWords(params);
  return words
    ? `/new-recipe?shared=${encodeURIComponent(words)}`
    : "/new-recipe";
}
