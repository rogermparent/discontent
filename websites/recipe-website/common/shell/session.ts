/**
 * The saved session (70c, D2), framework-free: the main window's pages with
 * their places, in `localStorage`, so the icon brings them back after the
 * window was closed or the phone let it go.
 *
 * Only the window that holds the app's lock writes it. An explicit window
 * (D4a) keeps its own pages in its own `sessionStorage`, for as long as it
 * lives. The version is in the key: an older app never overwrites a newer
 * record, and a newer one migrates by reading the older key.
 */

import {
  readClosed,
  readKept,
  readOpenPages,
  type ClosedPage,
  type Kept,
  type OpenPage,
} from "./pages";

export type SessionRecord = {
  v: 1;
  /** Whose session it is: a hash, null for a guest. */
  owner: string | null;
  /** The window that wrote it: its own record is not another's. */
  by: string;
  savedAt: number;
  active: string;
  pages: OpenPage[];
  /** The tabs closed last (70e): an older app's record has none. */
  closed?: ClosedPage[];
  /** What the window keeps whatever page it shows (the timers). */
  wide: Kept;
};

type Store = Pick<Storage, "getItem" | "setItem">;

export const sessionKey = (name: string) => `${name}:session:v1`;

export function writeSession(
  store: Store,
  name: string,
  record: SessionRecord,
): void {
  store.setItem(sessionKey(name), JSON.stringify(record));
}

/** The record, or null if there is none or it is not one. */
export function readSession(
  store: Store,
  name: string,
  now: number,
): SessionRecord | null {
  let record: Partial<SessionRecord> | null;
  try {
    record = JSON.parse(store.getItem(sessionKey(name)) ?? "null");
  } catch {
    return null;
  }
  if (record?.v !== 1 || typeof record.by !== "string") return null;
  const pages = readOpenPages(record.pages, now);
  if (!pages?.some((page) => page.id === record.active)) return null;
  return {
    v: 1,
    owner: typeof record.owner === "string" ? record.owner : null,
    by: record.by,
    savedAt: typeof record.savedAt === "number" ? record.savedAt : 0,
    active: record.active as string,
    pages,
    closed: readClosed(record.closed, now),
    wide: readKept(record.wide, now),
  };
}

/** Removes every version's record. */
export function clearSession(store: Storage, name: string): void {
  for (const key of Object.keys(store)) {
    if (key.startsWith(`${name}:session:`)) store.removeItem(key);
  }
}

/**
 * Calls `save` when the page may be going away: hidden (a phone switching
 * apps: the last moment a mobile page is sure to run) and `pagehide` (a
 * window closed, a full navigation). Returns the teardown.
 */
export function saveWhenHidden(win: Window, save: () => void): () => void {
  const onVisibility = () => {
    if (win.document.visibilityState === "hidden") save();
  };
  win.document.addEventListener("visibilitychange", onVisibility);
  win.addEventListener("pagehide", save);
  return () => {
    win.document.removeEventListener("visibilitychange", onVisibility);
    win.removeEventListener("pagehide", save);
  };
}

/** Set on `<html>` while the start page only waits to be replaced. */
export const RESUMING = "data-resuming";

/**
 * Runs before the start page paints: in the app's own window, just opened,
 * with another page to go back to, the start page is not shown on the way.
 * At most `capMs`: a slow or failed resume shows it after all.
 */
export function resumePrePaintScript(
  name: string,
  startUrl: string,
  capMs = 3_000,
): string {
  const [record, pages, start] = [
    sessionKey(name),
    `${name}:pages`,
    startUrl,
  ].map((value) => JSON.stringify(value));
  return `try{if(location.pathname+location.search+location.hash===${start}&&!document.referrer&&!window.name&&!sessionStorage.getItem(${pages})&&!matchMedia("(display-mode: browser)").matches){var r=JSON.parse(localStorage.getItem(${record})||"null");var p=r&&r.pages&&r.pages.find(function(p){return p.id===r.active});if(p&&p.url!==${start}){var h=document.documentElement;h.setAttribute("${RESUMING}","");setTimeout(function(){h.removeAttribute("${RESUMING}")},${capMs})}}}catch(e){}`;
}
