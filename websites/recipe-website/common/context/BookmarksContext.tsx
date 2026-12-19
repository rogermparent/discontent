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
import { recipesCorpusQuery } from "../components/SearchForm/SearchContext";
import {
  bookmarkSnapshot,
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
  /** The corpus is being fetched (again): a `missing` row may yet be back. */
  corpusFetching: boolean;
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
  window.addEventListener(BOOKMARKS_EVENT, callback);
  return () => {
    window.removeEventListener(BOOKMARKS_EVENT, callback);
  };
};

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
   * 68b: the corpus `SearchProvider` already holds (one cache entry, never
   * a second fetch). It follows the content (67r), so the bookmarks follow
   * it too. Before it lands, or if its fetch failed, there is nothing to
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
  const corpusQuery = useQuery(recipesCorpusQuery);
  const corpus = online && corpusQuery.isSuccess ? corpusQuery.data : undefined;
  const { rows, next } = useMemo(
    () => refreshBookmarks(bookmarks, corpus),
    [bookmarks, corpus],
  );

  /* Keep the newer name and photo, and the slug a rename moved to: the
   * snapshot is what offline shows, and what the export's worker keeps
   * (`SavedOffline` hears the event). `next` is undefined once stored, so
   * this writes once per change. */
  useEffect(() => {
    if (next) saveBookmarks(next);
  }, [next]);

  const toggleBookmark = (recipe: MassagedRecipeEntry) => {
    if (typeof window !== "undefined") {
      const index = bookmarks.findIndex((b) => b.slug === recipe.slug);
      if (index >= 0) {
        const newBookmarks = [...bookmarks];
        newBookmarks.splice(index, 1);
        saveBookmarks(newBookmarks);
      } else {
        saveBookmarks([...bookmarks, bookmarkSnapshot(recipe)]);
      }
    }
  };

  const removeBookmark = useCallback(
    (slug: string) => {
      saveBookmarks(bookmarks.filter((b) => b.slug !== slug));
    },
    [bookmarks],
  );

  const isBookmarked = (slug: string) => {
    return bookmarks.some((b) => b.slug === slug);
  };

  return (
    <BookmarksContext.Provider
      value={[
        { bookmarks, rows, corpusFetching: corpusQuery.isFetching },
        { toggleBookmark, isBookmarked, removeBookmark },
      ]}
    >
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
