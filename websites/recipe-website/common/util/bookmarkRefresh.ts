import type { MassagedRecipeEntry } from "../controller/data/read";

/*
 * 68b (r02): Saved follows the current recipes.
 *
 * A bookmark is a snapshot kept in this browser (`recipe_bookmarks`): the
 * slug, date, name and photo the recipe had when it was saved. It used to be
 * shown as saved forever, so a renamed, re-photographed or deleted recipe
 * showed its old self on `/bookmarks`. Now each one is read against the
 * current corpus (`/search/all`):
 *
 * - **There, by slug (and date):** shown, and kept, as the corpus has it now.
 * - **Gone by slug, which a recipe has as a former one:** followed. That is
 *   the recipe's own word: it was renamed away from it, or the bookmarked
 *   one was folded into it (`/duplicates`), whose date is another's.
 * - **Gone by slug, its date there:** a rename, followed — under strict
 *   conditions, because `date` is no identity. A recipe's `date` is its
 *   creation time and an update or a rename carries it
 *   (`updateRecipe`'s `patch.date ?? current.date`), but the form's
 *   "Date (UTC)" field is visible and editable, and the real content has
 *   twins: 36 recipes share the migration's date, and two more share
 *   another. So a rename is followed only for a bookmark that was seen
 *   current with a date no other recipe had (`dateShared: false`), whose
 *   date no other recipe has now either, and which no other gone bookmark
 *   asks for. For a rename from before recipes kept their old slugs, this
 *   is the only thread there is.
 * - **Gone, and no rename to follow:** marked, with Remove — never dropped
 *   behind the person's back. "No longer in your recipes" only where a
 *   rename would have been found (`dateShared: false`); otherwise the
 *   softer "Not found under this name" (`certain: false`).
 * - **Saved after the corpus was read** (`savedAt` newer than its
 *   `dataUpdatedAt`): shown as saved. A corpus older than the bookmark says
 *   nothing about it — it would follow a rename backwards, or call a new
 *   recipe gone.
 * - **No corpus to read** (offline, or it has not landed): shown as saved.
 */

/** What a bookmark keeps: the fields its card shows, and what follows it. */
export type BookmarkSnapshot = Pick<
  MassagedRecipeEntry,
  "slug" | "date" | "name" | "image"
> & {
  /**
   * When this snapshot was written (ms): by the person's save, or by a
   * refresh from a corpus read at this time. A corpus older than it is not
   * read against it.
   */
  savedAt?: number;
  /**
   * Another recipe had this date when the bookmark was seen current.
   * Sticky once true. Absent until it has been seen: a rename is followed
   * only from `false`.
   */
  dateShared?: boolean;
};

/**
 * - `current`: the corpus has it (by slug, or by following a rename).
 * - `missing`: the corpus was read and it is not there.
 * - `saved`: no corpus to compare with, or one older than the bookmark;
 *   shown as it was saved.
 */
export type BookmarkState = "current" | "missing" | "saved";

export interface BookmarkRow {
  recipe: BookmarkSnapshot;
  state: BookmarkState;
  /** The slug it was saved under, when a rename was followed. */
  renamedFrom?: string;
  /**
   * `missing` only: true when a rename would have been followed had there
   * been one (its date was its own), so it is gone; false when it may
   * only have been renamed.
   */
  certain?: boolean;
}

export interface BookmarkRefresh {
  rows: BookmarkRow[];
  /**
   * The bookmarks to store, when they differ from what is stored (a newer
   * name or photo, a followed rename, what was learned of its date);
   * `undefined` when nothing changed, so a store write never loops back
   * into another.
   */
  next: BookmarkSnapshot[] | undefined;
}

/**
 * The fields a bookmark keeps, in one order — what `BookmarkButton` has
 * always saved (`{slug, date, name, image}`) and 68b's two. Never the
 * corpus's tags, ingredients or groups: they would bloat the store and
 * change the card.
 */
export function bookmarkSnapshot(recipe: BookmarkSnapshot): BookmarkSnapshot {
  const snapshot: BookmarkSnapshot = {
    slug: recipe.slug,
    date: recipe.date,
    name: recipe.name,
  };
  if (recipe.image) snapshot.image = recipe.image;
  if (typeof recipe.savedAt === "number") snapshot.savedAt = recipe.savedAt;
  if (typeof recipe.dateShared === "boolean") {
    snapshot.dateShared = recipe.dateShared;
  }
  return snapshot;
}

function isSnapshot(value: unknown): value is BookmarkSnapshot {
  return (
    !!value &&
    typeof value === "object" &&
    typeof (value as { slug?: unknown }).slug === "string"
  );
}

/** The stored list, whatever shape it is in: `[]` for anything not a list. */
export function parseBookmarks(raw: string | null): BookmarkSnapshot[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter(isSnapshot) : [];
  } catch {
    return [];
  }
}

/** Stored exactly as `next`: no field more, none different. */
function sameSnapshot(stored: BookmarkSnapshot, next: BookmarkSnapshot) {
  return JSON.stringify(stored) === JSON.stringify(next);
}

/** The card's own fields agree (not when or what was learned). */
function sameCard(a: BookmarkSnapshot, b: BookmarkSnapshot) {
  return (
    a.slug === b.slug &&
    a.date === b.date &&
    a.name === b.name &&
    (a.image || undefined) === (b.image || undefined)
  );
}

const hasDate = (recipe: { date?: unknown }): recipe is { date: number } =>
  typeof recipe.date === "number";

/** How many recipes in `corpus` have each date. */
export function datesIn(
  corpus: readonly BookmarkSnapshot[],
): Map<number, number> {
  const counts = new Map<number, number>();
  for (const recipe of corpus) {
    if (hasDate(recipe)) {
      counts.set(recipe.date, (counts.get(recipe.date) ?? 0) + 1);
    }
  }
  return counts;
}

/**
 * Read the saved bookmarks against the corpus. `corpus` is `undefined` when
 * there is none to read (offline, still loading, or its fetch failed): every
 * bookmark is then shown as saved and nothing is written. `corpusAt` is
 * when the corpus was read (the query's `dataUpdatedAt`).
 */
export function refreshBookmarks(
  saved: readonly BookmarkSnapshot[],
  corpus:
    | readonly (BookmarkSnapshot & { formerSlugs?: readonly string[] })[]
    | undefined,
  corpusAt?: number,
): BookmarkRefresh {
  if (!corpus) {
    return {
      rows: saved.map((recipe) => ({ recipe, state: "saved" })),
      next: undefined,
    };
  }

  const bySlug = new Map(corpus.map((recipe) => [recipe.slug, recipe]));
  const dates = datesIn(corpus);
  const savedSlugs = new Set(saved.map((recipe) => recipe.slug));
  const byFormer = new Map(
    corpus.flatMap((recipe) =>
      (recipe.formerSlugs ?? []).map((former) => [former, recipe] as const),
    ),
  );

  const newer = (stored: BookmarkSnapshot) =>
    corpusAt !== undefined &&
    typeof stored.savedAt === "number" &&
    stored.savedAt > corpusAt;

  /* A bookmark looks for its recipe by date when its slug is gone, or
   * names a recipe with another date (the slug was reused). */
  const seeking = (stored: BookmarkSnapshot) => {
    if (newer(stored) || !hasDate(stored)) return false;
    const bySlugNow = bySlug.get(stored.slug);
    return !bySlugNow || (hasDate(bySlugNow) && bySlugNow.date !== stored.date);
  };
  const seekingByDate = new Map<number, number>();
  for (const stored of saved) {
    if (seeking(stored) && hasDate(stored)) {
      seekingByDate.set(stored.date, (seekingByDate.get(stored.date) ?? 0) + 1);
    }
  }

  /** The recipe a rename moved this bookmark to, when it is beyond doubt. */
  const renameTarget = (
    stored: BookmarkSnapshot,
  ): BookmarkSnapshot | undefined => {
    const moved = bySlug.has(stored.slug)
      ? undefined
      : byFormer.get(stored.slug);
    if (moved) {
      /* Two saved copies folded into one recipe: it is shown once. */
      if (savedSlugs.has(moved.slug)) return undefined;
      savedSlugs.add(moved.slug);
      return moved;
    }
    if (!seeking(stored) || !hasDate(stored)) return undefined;
    /* Seen current with a date of its own, and that date is still one
     * recipe's only, asked for by this bookmark only. */
    if (stored.dateShared !== false) return undefined;
    if (dates.get(stored.date) !== 1) return undefined;
    if (seekingByDate.get(stored.date) !== 1) return undefined;
    const target = corpus.find(
      (recipe) => hasDate(recipe) && recipe.date === stored.date,
    );
    if (!target || savedSlugs.has(target.slug)) return undefined;
    return target;
  };

  /** `stored`, as the corpus has `recipe` now. */
  const fresh = (
    stored: BookmarkSnapshot,
    recipe: BookmarkSnapshot,
  ): BookmarkSnapshot => {
    const card = bookmarkSnapshot({
      slug: recipe.slug,
      date: recipe.date,
      name: recipe.name,
      image: recipe.image,
    });
    const shared = hasDate(recipe) && (dates.get(recipe.date) ?? 0) > 1;
    return bookmarkSnapshot({
      ...card,
      /* A new card is as of this corpus; the same card keeps its time. */
      savedAt: sameCard(card, stored)
        ? stored.savedAt
        : (corpusAt ?? stored.savedAt),
      dateShared: stored.dateShared === true || shared,
    });
  };

  const rows: BookmarkRow[] = saved.map((stored) => {
    if (newer(stored)) return { recipe: stored, state: "saved" };
    const target = renameTarget(stored);
    if (target) {
      return {
        recipe: fresh(stored, target),
        state: "current",
        renamedFrom: stored.slug,
      };
    }
    const current = bySlug.get(stored.slug);
    if (current) return { recipe: fresh(stored, current), state: "current" };
    /* Kept as saved: the snapshot is all there is of it now. */
    return {
      recipe: bookmarkSnapshot(stored),
      state: "missing",
      certain: stored.dateShared === false,
    };
  });

  const changed = rows.some(
    (row, index) => !sameSnapshot(saved[index], row.recipe),
  );
  return {
    rows,
    next: changed ? rows.map((row) => row.recipe) : undefined,
  };
}
