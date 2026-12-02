/**
 * A page's key: two URLs name the same page when their keys match. Its own
 * module (57d review 5), with no parser behind it, so a client component
 * (`/curator`'s result cards) can key a held import as the server keys it;
 * `roundupPage.ts` re-exports it.
 */
import { youTubeSourceKey } from "./videoUrl";

/** A WordPress comment page's path segment: the same page as without it. */
export const COMMENT_PAGE = /\/comment-page-\d+(?=\/|$)/i;

/**
 * Two URLs name the same page when their keys match: the host without `www.`,
 * the path without a trailing slash, the scheme, query and fragment ignored.
 * How `existing` matches a list item to a recipe's `source.url`.
 *
 * A YouTube video is the exception (46b): its id is in the query
 * (`watch?v=…`) or the path (`youtu.be/…`, `shorts/…`), so every spelling
 * keys as `youtube.com/watch/<id>` — dropping the query had keyed every
 * `watch?v=` link as `youtube.com/watch`, one duplicate of all the others.
 */
export function sourceUrlKey(raw: string): string | undefined {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return;
  const video = youTubeSourceKey(url.href);
  if (video) return video;
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const path = url.pathname.replace(COMMENT_PAGE, "").replace(/\/+$/, "");
  return `${host}${path}`;
}

/**
 * A page shown in a curator conversation, as a key (57d, Dd5): its
 * `sourceUrlKey`, or the text itself when it is no http(s) URL. A held
 * import's `?utm=…` spelling of an earlier pick is the same page.
 */
export function shownKey(url: string): string {
  return sourceUrlKey(url) ?? url;
}
