"use client";

import React, {
  ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useSyncExternalStore,
} from "react";
import { useQuery } from "@tanstack/react-query";
import { MassagedRecipeEntry } from "../controller/data/read";
import { recipesCorpusQuery } from "../components/SearchForm/searchCorpus";
import {
  bookmarkSnapshot,
  datesIn,
  parseBookmarks,
  refreshBookmarks,
  type BookmarkRow,
  type BookmarkSnapshot,
} from "../util/bookmarkRefresh";

interface BookmarksState {
  /** What this browser has stored, as saved. */
  bookmarks: BookmarkSnapshot[];
  /**
   * Each bookmark read against the current corpus (68b): as the corpus has
   * it now, a rename followed, or marked missing — or as saved, when there
   * is no corpus to read (offline, or not landed yet).
   */
  rows: BookmarkRow[];
}

interface BookmarksActions {
  toggleBookmark: (recipe: MassagedRecipeEntry) => void;
  isBookmarked: (slug: string) => boolean;
  /** Drop a bookmark by its slug (Saved's Remove on a missing recipe). */
  removeBookmark: (slug: string) => void;
}

const BookmarksContext = React.createContext<
  [BookmarksState, BookmarksActions] | undefined
>(undefined);

const LOCAL_STORAGE_KEY = "recipe_bookmarks";

/**
 * Where this browser's saved recipes live, and the event a save in this tab
 * fires — read by the reader site's service worker bridge (66d,
 * `export/src/pwa/SavedOffline.tsx`), which keeps each saved recipe offline.
 */
export const BOOKMARKS_STORAGE_KEY = LOCAL_STORAGE_KEY;
export const BOOKMARKS_EVENT = "recipe-bookmarks";

const getBookmarksSnapshot = () => localStorage.getItem(LOCAL_STORAGE_KEY);
const getServerBookmarksSnapshot = () => null;

const subscribeBookmarks = (callback: () => void) => {
  /* And another window's, or a list from another device it wrote here. */
  const onStorage = ({ key }: StorageEvent) => {
    if (key === LOCAL_STORAGE_KEY || key === null) callback();
  };
  window.addEventListener(BOOKMARKS_EVENT, callback);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(BOOKMARKS_EVENT, callback);
    window.removeEventListener("storage", onStorage);
  };
};

/** As stored this moment, which a render may be behind. */
const storedNow = () => parseBookmarks(getBookmarksSnapshot());

const saveBookmarks = (newBookmarks: BookmarkSnapshot[]) => {
  localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(newBookmarks));
  window.dispatchEvent(new Event(BOOKMARKS_EVENT));
};

/* Online, by the browser's word: offline, the saved snapshots stand. */
const subscribeOnline = (callback: () => void) => {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
};
const getOnline = () => navigator.onLine !== false;
const getServerOnline = () => true;

export function BookmarksProvider({ children }: { children: ReactNode }) {
  const storedBookmarks = useSyncExternalStore(
    subscribeBookmarks,
    getBookmarksSnapshot,
    getServerBookmarksSnapshot,
  );

  const bookmarks = useMemo(
    () => parseBookmarks(storedBookmarks),
    [storedBookmarks],
  );

  /*
   * 68b: the corpus the search reads (one cache entry, never a second
   * fetch), asked for only by a browser with something saved: a first visit
   * has nothing to compare. It follows the content (67r), so the bookmarks
   * follow it too. Before it lands, or if its fetch failed, there is nothing to
   * read them against: they are shown as saved and nothing is written.
   * Offline too, though the export's worker would answer with its last
   * copy of the corpus: that copy may be older than a bookmark, and offline
   * Saved says nothing new.
   */
  const online = useSyncExternalStore(
    subscribeOnline,
    getOnline,
    getServerOnline,
  );
  const corpusQuery = useQuery({
    ...recipesCorpusQuery,
    enabled: bookmarks.length > 0,
  });
  const corpus = online && corpusQuery.isSuccess ? corpusQuery.data : undefined;
  /* When the corpus on hand was read: a bookmark saved after it is not
   * judged by it (a stale tab would follow a rename backwards). */
  const corpusAt = corpusQuery.dataUpdatedAt;
  const { rows, next } = useMemo(
    () => refreshBookmarks(bookmarks, corpus, corpusAt),
    [bookmarks, corpus, corpusAt],
  );

  /* Keep the newer name and photo, the slug a rename moved to and what was
   * learned of its date: the snapshot is what offline shows, and what the
   * export's worker keeps (`SavedOffline` hears the event). `next` is
   * undefined once stored, so this writes once per change; never over a list
   * that changed since it was read. */
  useEffect(() => {
    if (next && getBookmarksSnapshot() === storedBookmarks) saveBookmarks(next);
  }, [next, storedBookmarks]);

  const toggleBookmark = useCallback(
    (recipe: MassagedRecipeEntry) => {
      const stored = storedNow();
      /* By what the button shows: one that says Save saves. */
      if (bookmarks.some((b) => b.slug === recipe.slug)) {
        saveBookmarks(stored.filter((b) => b.slug !== recipe.slug));
        return;
      }
      /* Whether another recipe has its date, when the corpus has it: a
       * rename is only ever followed from a date of its own. */
      const known = corpus?.some((entry) => entry.slug === recipe.slug);
      saveBookmarks([
        ...stored.filter((b) => b.slug !== recipe.slug),
        bookmarkSnapshot({
          ...recipe,
          savedAt: Date.now(),
          dateShared:
            known && typeof recipe.date === "number"
              ? (datesIn(corpus!).get(recipe.date) ?? 0) > 1
              : undefined,
        }),
      ]);
    },
    [bookmarks, corpus],
  );

  const removeBookmark = useCallback((slug: string) => {
    saveBookmarks(storedNow().filter((b) => b.slug !== slug));
  }, []);

  const isBookmarked = useCallback(
    (slug: string) => bookmarks.some((b) => b.slug === slug),
    [bookmarks],
  );

  const value = useMemo<[BookmarksState, BookmarksActions]>(
    () => [
      { bookmarks, rows },
      { toggleBookmark, isBookmarked, removeBookmark },
    ],
    [bookmarks, rows, toggleBookmark, isBookmarked, removeBookmark],
  );

  return (
    <BookmarksContext.Provider value={value}>
      {children}
    </BookmarksContext.Provider>
  );
}

export function useBookmarks() {
  const context = React.useContext(BookmarksContext);
  if (context === undefined) {
    throw new Error("useBookmarks must be used within a BookmarksProvider");
  }
  return context;
}
