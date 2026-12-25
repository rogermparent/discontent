"use client";

import { useSyncExternalStore } from "react";

/*
 * The search this tab is on: its words, kept in sessionStorage. Apart from
 * the search itself so that what only sets the words (a tag chip, Ask, ⌘K's
 * opener) brings none of the search's code to its page.
 */

const SESSION_EVENT = "recipe-search-storage";
const QUERY_KEY = "search-query";
const INPUT_KEY = "search-inputValue";

/**
 * Debounce before a keystroke drives the shared FlexSearch query. Lives here —
 * beside the query state it feeds — so the two live surfaces (`SearchInput` and
 * the ⌘K palette) can't drift apart; they carried private copies of the same
 * number until PR 20.
 */
export const SEARCH_DEBOUNCE_MS = 180;

function subscribeSession(callback: () => void) {
  window.addEventListener(SESSION_EVENT, callback);
  return () => window.removeEventListener(SESSION_EVENT, callback);
}

function readSession(key: string) {
  return sessionStorage.getItem(key) ?? "";
}

function writeSession(key: string, value: string) {
  if (value) {
    sessionStorage.setItem(key, value);
  } else {
    sessionStorage.removeItem(key);
  }
  window.dispatchEvent(new Event(SESSION_EVENT));
}

/** The committed query, now. */
export const searchQuery = () => readSession(QUERY_KEY);
const searchInput = () => readSession(INPUT_KEY);
const getServerSnapshot = () => "";

/** The committed query: what the results are for. */
export function useSearchQuery(): string {
  return useSyncExternalStore(subscribeSession, searchQuery, getServerSnapshot);
}

/** What the search field holds, ahead of the query while typing. */
export function useSearchInputValue(): string | undefined {
  return (
    useSyncExternalStore(subscribeSession, searchInput, getServerSnapshot) ||
    undefined
  );
}

export function setSearchInput(value: string): void {
  writeSession(INPUT_KEY, value);
}

/** Search for `query`: every search surface in this tab follows. */
export function submitSearch(query: string): void {
  writeSession(QUERY_KEY, query);
  writeSession(INPUT_KEY, query);
}
