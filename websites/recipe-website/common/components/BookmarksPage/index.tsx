"use client";

import { useBookmarks } from "recipe-website-common/context/BookmarksContext";
import { ClientListItem } from "recipe-website-common/components/ClientList";
import Link from "next/link";
import {
  PageMain,
  PageSection,
  PageHeading,
} from "recipe-website-common/components/PageLayout";
import { EmptyState } from "recipe-website-common/components/EmptyState";
import { Button } from "@discontent/component-library/components/ui/button";
import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  RecipeSort,
  RecipeSortControl,
  useSortedRecipes,
} from "recipe-website-common/components/RecipeSort";
import {
  RecipeCard,
  RecipeCardImageContainer,
  RecipeCardName,
  RecipeCardPlaceholder,
  RecipeGrid,
} from "recipe-website-common/components/List/shared";
import { contentFreshness } from "recipe-website-common/context/contentFreshness";
import { recipesCorpusQuery } from "recipe-website-common/components/SearchForm/SearchContext";
import type {
  BookmarkRow,
  BookmarkSnapshot,
} from "recipe-website-common/util/bookmarkRefresh";

/**
 * 68b: a recipe is called gone only against a corpus that is known to be
 * current. On the editor the tab may hold a corpus from before a recipe
 * written elsewhere (the CLI, another tab) and bookmarked since, so Saved
 * asks for the content stamps at once (67r, unthrottled) and waits for any
 * refetch that starts. The export has no stamps, so this settles at once
 * and fetches nothing: its `/bookmarks` stays the quiet page 67b's T1
 * counts on.
 */
function useCorpusChecked(): boolean {
  const client = useQueryClient();
  const [checked, setChecked] = useState(false);
  useEffect(() => {
    let live = true;
    void (async () => {
      await contentFreshness.check({ force: true }).catch(() => {});
      /* The check invalidates a moved corpus, and the first load may still
       * be on its way: wait for either. A fresh one is left alone. */
      await client
        .refetchQueries(
          { queryKey: recipesCorpusQuery.queryKey, exact: true, stale: true },
          { cancelRefetch: false },
        )
        .catch(() => {});
      if (live) setChecked(true);
    })();
    return () => {
      live = false;
    };
  }, [client]);
  return checked;
}

/**
 * A saved recipe the current recipes no longer have: muted, unlinked (its
 * page is gone), with the name it was saved under and a way to let it go.
 */
function MissingBookmark({
  recipe,
  onRemove,
}: {
  recipe: BookmarkSnapshot;
  onRemove: () => void;
}) {
  return (
    <RecipeCard testId="bookmark-missing" className="flex flex-col">
      <div className="opacity-60">
        <RecipeCardImageContainer>
          <RecipeCardPlaceholder name={recipe.name} />
        </RecipeCardImageContainer>
        <RecipeCardName>{recipe.name}</RecipeCardName>
      </div>
      <p className="mx-2 mb-2 text-xs text-muted-foreground">
        No longer in your recipes
      </p>
      <div className="mt-auto px-2 pb-2">
        <Button
          variant="outline"
          size="sm"
          onClick={onRemove}
          aria-label={`Remove ${recipe.name}`}
        >
          Remove
        </Button>
      </div>
    </RecipeCard>
  );
}

/**
 * `/bookmarks`, labelled "Saved" since the usability pass (U2): the verb
 * people use. The URL, the storage key and the bookmark button keep their
 * names.
 *
 * 68b: each card is the recipe as it is now (a rename followed), and one
 * that is gone says so, with Remove. Offline, the cards are as saved.
 */
export default function BookmarksPage() {
  const [{ rows, corpusFetching }, { removeBookmark }] = useBookmarks();
  const checked = useCorpusChecked();
  const [sort, setSort] = useState<RecipeSort>("newest");
  const recipes = useMemo(() => rows.map((row) => row.recipe), [rows]);
  const sortedBookmarks = useSortedRecipes(recipes, sort) ?? [];
  const rowsBySlug = useMemo(
    () =>
      new Map<string, BookmarkRow>(rows.map((row) => [row.recipe.slug, row])),
    [rows],
  );
  /* Until the check settles, a recipe the corpus lacks is shown as saved:
   * it may be new, not gone. */
  const marking = checked && !corpusFetching;

  return (
    <PageMain>
      <PageSection grow>
        <PageHeading>Saved</PageHeading>
        {rows.length > 0 ? (
          <>
            <div className="mb-2 flex justify-end">
              <RecipeSortControl
                value={sort}
                onChange={setSort}
                includeRelevance={false}
              />
            </div>
            <RecipeGrid>
              {sortedBookmarks.map((recipe) => (
                <li key={recipe.slug}>
                  {marking &&
                  rowsBySlug.get(recipe.slug)?.state === "missing" ? (
                    <MissingBookmark
                      recipe={recipe}
                      onRemove={() => removeBookmark(recipe.slug)}
                    />
                  ) : (
                    <ClientListItem recipe={recipe} />
                  )}
                </li>
              ))}
            </RecipeGrid>
          </>
        ) : (
          <EmptyState
            title="Nothing saved yet"
            message="Save a recipe with its bookmark button and it shows up here."
            action={
              <Button asChild>
                <Link href="/recipes">Browse recipes</Link>
              </Button>
            }
          />
        )}
      </PageSection>
    </PageMain>
  );
}
