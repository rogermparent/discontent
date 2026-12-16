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

/** The path the share target posts to (a GET, in the manifest). */
export const SHARE_TARGET_PATH = "/share";

/**
 * The most of a shared text carried to the import page — a URL's length
 * stays well inside what the server reads in a request line.
 */
export const SHARED_TEXT_MAX = 4000;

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
  return words.length > SHARED_TEXT_MAX
    ? words.slice(0, SHARED_TEXT_MAX)
    : words;
}

/**
 * Where a share lands: the import with its link filled in
 * (`/new-recipe?import=<link>`), or — no link in it — the import page with
 * what was shared (`/new-recipe?shared=<words>`), or plain `/new-recipe`
 * when nothing came at all. `/new-recipe` sends a signed-out person through
 * `/login` and back to the same address.
 */
export function shareDestination(params: SharedParams): string {
  const link = sharedLink(params);
  if (link) return `/new-recipe?import=${encodeURIComponent(link)}`;
  const words = sharedWords(params);
  return words
    ? `/new-recipe?shared=${encodeURIComponent(words)}`
    : "/new-recipe";
}
