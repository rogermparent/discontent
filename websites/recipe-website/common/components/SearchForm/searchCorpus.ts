"use client";

import { useMemo } from "react";
import { queryOptions, useQuery } from "@tanstack/react-query";
import type { MassagedRecipeEntry } from "../../controller/data/read";
import type { GroupSearchEntry } from "../../controller/data/readGroupSearchCorpus";
import type { SearchTerm } from "../../controller/data/readTermPage";
import { fetchContentDocument } from "../../context/contentFreshness";
import { getQueryClient } from "../../context/QueryClientContext";

/*
 * The documents search reads, as queries any page can use without the search
 * itself: this module is on every page (Saved's provider reads it), so it
 * imports no search code. `SearchContext` is where the searching is.
 *
 * Nothing here fetches until a component asks, so a page that shows no
 * recipe list, shelf or search fetches none of them. Once fetched, each is
 * kept for the tab's life (`gcTime`), and `contentFreshness` says when one
 * has to be read again.
 */

/** The tab's life: a document read once is never dropped and read again. */
const KEPT = { staleTime: Infinity, gcTime: Infinity } as const;

/**
 * The display half of the corpus: every field the client renders from it.
 * `ingredients` is **not** here; see `ingredientsCorpusQuery`.
 */
export const recipesCorpusQuery = queryOptions({
  queryKey: ["recipes"],
  queryFn: () =>
    fetchContentDocument<MassagedRecipeEntry[]>("recipes", "/search/all"),
  ...KEPT,
});

/**
 * The heavy half, `Record<slug, string[]>`, fetched only on demand (F4a).
 *
 * It was ~80% of the corpus document — 199 of 247 KiB across the 436-recipe
 * corpus — and nothing renders from it: the free-text index is built from it,
 * and `ingredient:` filters read it. Both are conditions, so this is a
 * conditional fetch (42s: the first free text, the palette opening, or a
 * filter that reads ingredients).
 */
export const ingredientsCorpusQuery = queryOptions({
  queryKey: ["recipe-ingredients"],
  queryFn: () =>
    fetchContentDocument<Record<string, string[]>>(
      "recipe-ingredients",
      "/search/ingredients",
    ),
  ...KEPT,
});

/**
 * Every group (22f): a document of its own beside the display corpus, because
 * a group write moves this and moves nothing on `/search/all`.
 */
export const groupsCorpusQuery = queryOptions({
  queryKey: ["groups"],
  queryFn: () =>
    fetchContentDocument<GroupSearchEntry[]>("groups", "/search/groups"),
  ...KEPT,
});

/**
 * Every term, with its parent and count (31b): the one "all terms" list, and
 * the tree `tag:` expands through.
 */
export const termsCorpusQuery = queryOptions({
  queryKey: ["terms"],
  queryFn: () => fetchContentDocument<SearchTerm[]>("terms", "/search/terms"),
  ...KEPT,
});

/* One array each, so a hook over a document not here yet answers the same one. */
const NO_RECIPES: MassagedRecipeEntry[] = [];
const NO_GROUPS: GroupSearchEntry[] = [];
const NO_TERMS: SearchTerm[] = [];

/** Every recipe, for a page that lists or judges them without searching. */
export function useAllRecipes({ enabled = true }: { enabled?: boolean } = {}): {
  allRecipes: MassagedRecipeEntry[];
  status: "pending" | "success" | "error";
  error: Error | null;
  retry: () => void;
} {
  const { data, status, error, refetch } = useQuery({
    ...recipesCorpusQuery,
    enabled,
  });
  return {
    allRecipes: data ?? NO_RECIPES,
    status,
    error,
    retry: () => void refetch(),
  };
}

/** Every group; empty until the document lands. */
export function useAllGroups(): GroupSearchEntry[] {
  return useQuery(groupsCorpusQuery).data ?? NO_GROUPS;
}

/**
 * `recipes`, each with the groups it belongs to (22f): what a `group:` term
 * matches, each membership giving both the group's slug and its name, so
 * `group:weeknight-favourites` and `group:weeknight` both find it.
 */
export function withGroups(
  recipes: MassagedRecipeEntry[],
  groups: GroupSearchEntry[],
): MassagedRecipeEntry[] {
  if (groups.length === 0) return recipes;
  const byRecipe = new Map<string, string[]>();
  for (const group of groups) {
    for (const slug of group.recipes) {
      const names = byRecipe.get(slug);
      if (names) names.push(group.slug, group.name);
      else byRecipe.set(slug, [group.slug, group.name]);
    }
  }
  return recipes.map((recipe) => {
    const names = byRecipe.get(recipe.slug);
    return names ? { ...recipe, groups: names } : recipe;
  });
}

/**
 * `useAllRecipes`, for a page whose scope may be a plan's (`group:<slug>`):
 * pending until the groups are in too, or that scope would find nothing.
 */
export function useAllRecipesInGroups({
  enabled = true,
}: { enabled?: boolean } = {}): ReturnType<typeof useAllRecipes> {
  const { allRecipes, status, error, retry } = useAllRecipes({ enabled });
  const groups = useQuery({ ...groupsCorpusQuery, enabled });
  const groupList = groups.data ?? NO_GROUPS;
  const inGroups = useMemo(
    () => withGroups(allRecipes, groupList),
    [allRecipes, groupList],
  );
  return {
    allRecipes: inGroups,
    status: status === "success" && groups.isPending ? "pending" : status,
    error,
    retry: () => {
      retry();
      if (groups.isError) void groups.refetch();
    },
  };
}

/** Every term; empty until the document lands. */
export function useAllTerms({
  enabled = true,
}: { enabled?: boolean } = {}): SearchTerm[] {
  return useQuery({ ...termsCorpusQuery, enabled }).data ?? NO_TERMS;
}

/** The terms on hand, without asking for them: for a click's own use. */
export function termsOnHand(): SearchTerm[] {
  return getQueryClient().getQueryData(termsCorpusQuery.queryKey) ?? NO_TERMS;
}

/**
 * Fetch what a search reads, ahead of the search: beside the code when ⌘K
 * opens, and (without the ingredients) by an editor that keeps copies for
 * offline. Never rejects; what fails is asked for again when it is used.
 */
export async function prefetchSearchCorpus({
  ingredients = false,
}: { ingredients?: boolean } = {}): Promise<void> {
  const client = getQueryClient();
  await Promise.all([
    client.prefetchQuery(recipesCorpusQuery),
    client.prefetchQuery(groupsCorpusQuery),
    client.prefetchQuery(termsCorpusQuery),
    ...(ingredients ? [client.prefetchQuery(ingredientsCorpusQuery)] : []),
  ]);
}
