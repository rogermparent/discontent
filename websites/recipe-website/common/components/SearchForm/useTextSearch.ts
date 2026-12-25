"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchContentDocument } from "../../context/contentFreshness";
import { buildTagExpansion } from "../../controller/tagExpansion";
import {
  findInText,
  freeTextWords,
  textEntry,
  type FoundInText,
  type RecipeText,
} from "../../util/textMatch";
import { matchesFilter } from "./queryLanguage";
import { useSearch } from "./SearchContext";

/*
 * 71a: `/search`'s "Also look in steps and notes" — the curator's deep
 * search (51c) in the browser. The index never carries a recipe's steps
 * (they are three times the rest of it), so they come as their own document,
 * fetched the first time someone searches with this on, and matched by the
 * same rules (`textMatch.ts`). What only they find is a band of its own
 * under the results; the engine's results stay what they were.
 */

const STORAGE_KEY = "search-steps-and-notes";
const CHANGED = "recipe-search-steps-and-notes";

function subscribe(callback: () => void) {
  window.addEventListener(CHANGED, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(CHANGED, callback);
    window.removeEventListener("storage", callback);
  };
}

function readOn(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

const serverOn = () => false;

/** Whether searches here read steps and notes too: this browser's choice. */
export function useTextSearchOn(): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(subscribe, readOn, serverOn);
  const setOn = useCallback((next: boolean) => {
    try {
      if (next) localStorage.setItem(STORAGE_KEY, "1");
      else localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* No storage: nothing to remember it in. */
    }
    window.dispatchEvent(new Event(CHANGED));
  }, []);
  return [on, setOn];
}

function fetchRecipeTexts(): Promise<Record<string, RecipeText>> {
  return fetchContentDocument("recipe-text", "/search/text");
}

export interface TextSearch {
  /**
   * The recipes only their steps or notes match, by slug — `undefined` when
   * off, with no words to look for, or not known yet.
   */
  found: ReadonlyMap<string, FoundInText> | undefined;
  /** On, with words, and still loading the steps and notes. */
  loading: boolean;
  /** The steps and notes did not come. */
  failed: boolean;
  retry: () => void;
}

/**
 * Search the steps and notes for the query's words, when `on` — or for
 * `instead` in place of the free text (a typo's correction).
 */
export function useTextSearch(on: boolean, instead?: string): TextSearch {
  const { parsedQuery, allRecipes, allTerms, isSearching, status } =
    useSearch();
  const { filter } = parsedQuery;
  const text = instead ?? parsedQuery.text;
  const words = useMemo(() => freeTextWords(text), [text]);
  const wanted = on && words.length > 0;
  const texts = useQuery({
    queryKey: ["recipe-text"],
    queryFn: fetchRecipeTexts,
    enabled: wanted,
    staleTime: Infinity,
  });
  const entries = useMemo(
    () =>
      wanted &&
      texts.data &&
      new Map(
        Object.entries(texts.data).map(([slug, each]) => [
          slug,
          textEntry(each),
        ]),
      ),
    [wanted, texts.data],
  );
  const resolver = useMemo(() => buildTagExpansion(allTerms), [allTerms]);
  /* Not while the engine still works: `allRecipes` may lack the ingredients
   * the matching reads, and a word in them would count as missed. */
  const ready = wanted && !isSearching && status === "success";
  const found = useMemo(() => {
    if (!ready || !entries) return undefined;
    const kept = filter
      ? allRecipes.filter((recipe) => matchesFilter(recipe, filter, resolver))
      : allRecipes;
    return findInText(kept, entries, words);
  }, [ready, entries, allRecipes, filter, resolver, words]);
  const { refetch } = texts;
  const retry = useCallback(() => void refetch(), [refetch]);
  return {
    found,
    loading: wanted && texts.isPending,
    failed: wanted && texts.isError && !texts.data,
    retry,
  };
}
