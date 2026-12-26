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
import { useEffect, useMemo, useRef, useState } from "react";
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
import { recipesCorpusQuery } from "recipe-website-common/components/SearchForm/searchCorpus";
import type {
  BookmarkRow,
  BookmarkSnapshot,
} from "recipe-website-common/util/bookmarkRefresh";

/**
 * 68b: a recipe is called gone only against a corpus that is known to be
 * current. On the editor the tab may hold a corpus from before a recipe
 * written elsewhere (the CLI, another tab), so Saved asks for the content
 * stamps at once (67r, unthrottled) and waits for any refetch that starts:
 * `verified` once that has settled, `unverified` when the stamps could not
 * be read (marking nothing then: the corpus may be anything). The export
 * has no stamps — its corpus is its build's — so this settles at once and
 * fetches nothing: its `/bookmarks` stays the quiet page 67b's T1 counts
 * on. Once verified it stays so: a later refetch keeps the corpus on
 * screen, and the marks with it.
 */
export function useCorpusChecked(): "pending" | "verified" | "unverified" {
  const client = useQueryClient();
  const [checked, setChecked] = useState<"pending" | "verified" | "unverified">(
    "pending",
  );
  useEffect(() => {
    let live = true;
    void (async () => {
      const stamps = await contentFreshness
        .verify()
        .catch(() => "failed" as const);
      if (stamps === "failed") {
        if (live) setChecked("unverified");
        return;
      }
      /* The check invalidates a moved corpus, and the first load may still
       * be on its way: wait for either. A fresh one is left alone. */
      await client
        .refetchQueries(
          { queryKey: recipesCorpusQuery.queryKey, exact: true, stale: true },
          { cancelRefetch: false },
        )
        .catch(() => {});
      if (live) setChecked("verified");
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
  certain,
  onRemove,
}: {
  recipe: BookmarkSnapshot;
  /** Gone for sure; otherwise it may only have been renamed. */
  certain: boolean;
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
        {certain ? "No longer in your recipes" : "Not found under this name"}
      </p>
      <div className="mt-auto px-2 pb-2">
        <Button
          variant="outline"
          size="sm"
          className="max-sm:h-11"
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
 * 64c (69c), the editor offline: a saved recipe this device kept no copy of
 * (saved while offline, past the limit, or not fetched yet) — muted and
 * unlinked, since its page would only be the offline page.
 */
function NotKeptBookmark({
  recipe,
  checking,
}: {
  recipe: BookmarkSnapshot;
  /** Not known yet whether it is kept: neutral, no note. */
  checking?: boolean;
}) {
  return (
    <RecipeCard
      testId={checking ? "bookmark-checking" : "bookmark-not-kept"}
      className="flex flex-col"
    >
      <div className="opacity-60">
        <RecipeCardImageContainer>
          <RecipeCardPlaceholder name={recipe.name} />
        </RecipeCardImageContainer>
        <RecipeCardName>{recipe.name}</RecipeCardName>
      </div>
      {checking ? null : (
        <p className="mx-2 mb-2 text-xs text-muted-foreground">
          Not kept on this device
        </p>
      )}
    </RecipeCard>
  );
}

/**
 * `/bookmarks`, labelled "Saved" since the usability pass (U2): the verb
 * people use. The URL, the storage key and the bookmark button keep their
 * names.
 *
 * 68b: each card is the recipe as it is now (a rename followed), and one
 * that is not found says so, with Remove. Offline, the cards are as saved.
 */
export default function BookmarksPage() {
  return <SavedRecipesPage />;
}

/**
 * The page itself. `offlineKept` (64c, the editor's worker): the slugs this
 * device can open offline, given only while the editor is out of reach —
 * then only those are linked, and the rest say they were not kept; `null`
 * while that is being asked (no card links yet).
 */
export function SavedRecipesPage({
  offlineKept,
}: {
  offlineKept?: ReadonlySet<string> | null;
}) {
  const [{ rows }, { removeBookmark }] = useBookmarks();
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
  const marking = checked === "verified";

  /* After Remove, focus goes to the next card (or the one before), or to
   * the heading once none is left — never lost to the document. */
  const headingRef = useRef<HTMLHeadingElement>(null);
  const focusAfterRemove = useRef<string | null | undefined>(undefined);
  const remove = (slug: string) => {
    const at = sortedBookmarks.findIndex((recipe) => recipe.slug === slug);
    focusAfterRemove.current =
      sortedBookmarks[at + 1]?.slug ?? sortedBookmarks[at - 1]?.slug ?? null;
    removeBookmark(slug);
  };
  useEffect(() => {
    const target = focusAfterRemove.current;
    if (target === undefined) return;
    focusAfterRemove.current = undefined;
    const card =
      target === null
        ? null
        : document.querySelector(
            `[data-bookmark-slug="${CSS.escape(target)}"]`,
          );
    const control = card?.querySelector<HTMLElement>("a[href], button");
    if (control) control.focus();
    else headingRef.current?.focus();
  }, [rows]);

  return (
    <PageMain>
      <PageSection grow>
        <PageHeading ref={headingRef} tabIndex={-1}>
          Saved
        </PageHeading>
        {rows.length > 0 ? (
          <>
            {offlineKept ? (
              <p
                data-testid="bookmarks-offline"
                className="mb-2 text-sm text-muted-foreground"
              >
                Offline:{" "}
                {rows.filter((row) => offlineKept.has(row.recipe.slug)).length}{" "}
                of {rows.length} saved recipes are kept on this device.
              </p>
            ) : null}
            <div className="mb-2 flex justify-end">
              <RecipeSortControl
                value={sort}
                onChange={setSort}
                includeRelevance={false}
              />
            </div>
            <RecipeGrid>
              {sortedBookmarks.map((recipe) => {
                const row = rowsBySlug.get(recipe.slug);
                return (
                  <li key={recipe.slug} data-bookmark-slug={recipe.slug}>
                    {offlineKept === null ? (
                      <NotKeptBookmark recipe={recipe} checking />
                    ) : offlineKept && !offlineKept.has(recipe.slug) ? (
                      <NotKeptBookmark recipe={recipe} />
                    ) : marking && row?.state === "missing" ? (
                      <MissingBookmark
                        recipe={recipe}
                        certain={row.certain === true}
                        onRemove={() => remove(recipe.slug)}
                      />
                    ) : (
                      <ClientListItem recipe={recipe} />
                    )}
                  </li>
                );
              })}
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
