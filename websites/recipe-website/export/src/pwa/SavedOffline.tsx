"use client";

import { useEffect } from "react";
import {
  BOOKMARKS_EVENT,
  BOOKMARKS_STORAGE_KEY,
} from "recipe-website-common/context/BookmarksContext";
import { requestPersistentStorage } from "./persist";

/** The slugs this browser has saved, read straight from storage. */
export function savedSlugs(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const slugs = parsed.flatMap((entry) =>
      entry &&
      typeof entry === "object" &&
      typeof (entry as { slug?: unknown }).slug === "string"
        ? [(entry as { slug: string }).slug]
        : [],
    );
    return [...new Set(slugs)].sort();
  } catch {
    return [];
  }
}

/**
 * 66d: saved recipes stay readable offline. Tells the service worker which
 * recipes this browser has saved (`/bookmarks`) on every load and whenever
 * one is saved or unsaved — here or in another tab — and the worker keeps
 * each one's page and main photo, and drops the unsaved (`sw.js`,
 * `syncSaved`). Saving the first recipe asks for persistent storage.
 *
 * Reads storage itself rather than the bookmarks context: the context's
 * first render is the server's empty list, which would read as "nothing
 * saved" and drop every offline copy until the next render put them back.
 */
export function SavedOffline() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;
    let last: string | undefined;
    const send = () => {
      let raw: string | null = null;
      try {
        raw = localStorage.getItem(BOOKMARKS_STORAGE_KEY);
      } catch {
        return;
      }
      const slugs = savedSlugs(raw);
      const key = slugs.join("\n");
      if (key === last) return;
      last = key;
      if (slugs.length > 0) void requestPersistentStorage();
      void navigator.serviceWorker.ready.then((reg) =>
        reg.active?.postMessage({ type: "saved", slugs }),
      );
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === BOOKMARKS_STORAGE_KEY) send();
    };
    send();
    window.addEventListener(BOOKMARKS_EVENT, send);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(BOOKMARKS_EVENT, send);
      window.removeEventListener("storage", onStorage);
    };
  }, []);
  return null;
}
