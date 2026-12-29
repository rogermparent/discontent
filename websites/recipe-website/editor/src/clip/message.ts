/**
 * What the "Save recipe" bookmark and the editor's `/new-recipe/clip` page
 * say to each other, and the checks on it. Dependency-free: the page, the
 * bookmark's text and the tests load it.
 *
 * The page is told to by whatever site opened it, so nothing here is trusted:
 * a message counts only from the window that opened the page (the page checks
 * that), and only for an address on the site that sent it.
 */

/** Marks a message, and a copied page, as the bookmark's. */
export const CLIP_KIND = "recipe-clip";
/** What the editor's page says once it is there and signed in. */
export const CLIP_READY = `${CLIP_KIND}-ready`;
/** Where the bookmark opens the editor. */
export const CLIP_PATH = "/new-recipe/clip";

/** The most of a page taken from another tab, before it is trimmed. */
export const CLIP_RAW_MAX = 20_000_000;
/** The most sent on to the editor's server, trimmed (`trimPage`). */
export const CLIP_HTML_MAX = 2_000_000;
/** The longest address read. */
export const CLIP_URL_MAX = 4_000;

export interface Clip {
  /** The page's address, as its own window has it. */
  url: string;
  html: string;
}

export type ClipReading =
  { clip: Clip; problem?: undefined } | { clip?: undefined; problem: string };

const NOT_A_PAGE = "That isn't a page the Save recipe bookmark copied.";

/** Whether `data` calls itself the bookmark's page. */
export function isClipMessage(data: unknown): data is Record<string, unknown> {
  return (
    !!data &&
    typeof data === "object" &&
    (data as { kind?: unknown }).kind === CLIP_KIND
  );
}

/**
 * A page from another tab (`origin`: the message's, which the browser sets
 * and the sender cannot) or from a paste (no `origin`).
 */
export function readClip(data: unknown, origin?: string): ClipReading {
  if (!isClipMessage(data)) return { problem: NOT_A_PAGE };
  const { url, html } = data;
  if (typeof url !== "string" || typeof html !== "string" || !html.trim()) {
    return { problem: NOT_A_PAGE };
  }
  if (url.length > CLIP_URL_MAX) {
    return { problem: "That page's address is too long to keep." };
  }
  if (html.length > CLIP_RAW_MAX) {
    return { problem: "That page is too big to read." };
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { problem: NOT_A_PAGE };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { problem: "Only a page on the web can be saved." };
  }
  /* A site speaks for its own pages only. */
  if (origin !== undefined && parsed.origin !== origin) {
    return { problem: "That page came from another site than it says." };
  }
  return { clip: { url: parsed.href, html } };
}

/** A copied page, as the bookmark's Copy writes it: JSON. */
export function readPastedClip(text: string): ClipReading {
  if (text.length > CLIP_RAW_MAX * 1.5) {
    return { problem: "That page is too big to read." };
  }
  try {
    return readClip(JSON.parse(text));
  } catch {
    return { problem: NOT_A_PAGE };
  }
}
