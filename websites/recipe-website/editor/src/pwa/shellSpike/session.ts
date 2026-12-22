/**
 * 70a spike: the saved session record, framework-free.
 *
 * The shell writes one record (its tabs, each tab's stack, the active one)
 * to `localStorage` whenever the page may be going away: `visibilitychange`
 * to hidden (a phone switching apps, a minimised window; the last moment a
 * mobile page is sure to run) and `pagehide` (a window closed, a full
 * navigation). Chromium fires both when an app window is closed, pagehide
 * first (measured, 70a). On launch the shell reads it back and resumes.
 */

import type { TabStack } from "./stack";

export type SessionTab = { id: string; stack: TabStack };

export type SessionRecord = {
  v: 1;
  savedAt: number;
  /** Why it was written last, for the spike's log. */
  why: string;
  active: string;
  tabs: SessionTab[];
};

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function writeSession(
  store: Store,
  key: string,
  record: SessionRecord,
): void {
  try {
    store.setItem(key, JSON.stringify(record));
  } catch {
    /* Full or blocked storage: the session is not kept, nothing breaks. */
  }
}

/** The record, or null if there is none, it is unreadable or too old. */
export function readSession(
  store: Store,
  key: string,
  now: number,
  maxAgeMs: number,
): SessionRecord | null {
  let record: SessionRecord;
  try {
    const raw = store.getItem(key);
    if (!raw) return null;
    record = JSON.parse(raw) as SessionRecord;
  } catch {
    return null;
  }
  if (record?.v !== 1 || !Array.isArray(record.tabs)) return null;
  if (!(now - record.savedAt <= maxAgeMs)) return null;
  if (!record.tabs.some((tab) => tab.id === record.active)) return null;
  return record;
}

/**
 * Saves `snapshot()` on hidden and on pagehide. Returns the teardown.
 * Both handlers run synchronously: `localStorage` is written before the
 * page can be frozen or discarded.
 */
export function saveWhenHidden(
  win: Window,
  save: (why: "hidden" | "pagehide") => void,
): () => void {
  const onVisibility = () => {
    if (win.document.visibilityState === "hidden") save("hidden");
  };
  const onPageHide = () => save("pagehide");
  win.document.addEventListener("visibilitychange", onVisibility);
  win.addEventListener("pagehide", onPageHide);
  return () => {
    win.document.removeEventListener("visibilitychange", onVisibility);
    win.removeEventListener("pagehide", onPageHide);
  };
}
