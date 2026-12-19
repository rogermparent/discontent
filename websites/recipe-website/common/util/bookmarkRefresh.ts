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
 * - **There, by slug:** shown, and kept, as the corpus has it now.
 * - **Gone by slug, but its date is there:** a rename. A recipe's `date` is
 *   its creation time and an update or a rename carries it (the form's
 *   hidden field, `updateRecipe`'s `patch.date ?? current.date`), so the one
 *   recipe that has it now is the same recipe under its new slug. Nothing
 *   records old slugs (52b rewrites links in place, and the old URL 404s),
 *   so the date is the only thread. Followed only when exactly one unsaved
 *   recipe has that date and exactly one gone bookmark asks for it.
 * - **Gone, and no rename to follow:** marked "No longer in your recipes",
 *   with Remove — never dropped behind the person's back.
 * - **No corpus to read** (offline, or it has not landed): shown as saved.
 */

/** What a bookmark keeps: the fields its card shows, and the rename key. */
export type BookmarkSnapshot = Pick<
  MassagedRecipeEntry,
  "slug" | "date" | "name" | "image"
>;

/**
 * - `current`: the corpus has it (by slug, or by following a rename).
 * - `missing`: the corpus was read and it is not there.
 * - `saved`: no corpus to compare with; shown as it was saved.
 */
export type BookmarkState = "current" | "missing" | "saved";

export interface BookmarkRow {
  recipe: BookmarkSnapshot;
  state: BookmarkState;
  /** The slug it was saved under, when a rename was followed. */
  renamedFrom?: string;
}

export interface BookmarkRefresh {
  rows: BookmarkRow[];
  /**
   * The bookmarks to store, when they differ from what is stored (a newer
   * name or photo, a followed rename); `undefined` when nothing changed, so
   * a store write never loops back into another.
   */
  next: BookmarkSnapshot[] | undefined;
}

/**
 * The fields a bookmark keeps — what `BookmarkButton` has always saved
 * (`{slug, date, name, image}`). Never the corpus's tags, ingredients or
 * groups: they would bloat the store and change the card.
 */
export function bookmarkSnapshot(recipe: BookmarkSnapshot): BookmarkSnapshot {
  const snapshot: BookmarkSnapshot = {
    slug: recipe.slug,
    date: recipe.date,
    name: recipe.name,
  };
  if (recipe.image) snapshot.image = recipe.image;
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
  return (
    JSON.stringify(bookmarkSnapshot(stored)) === JSON.stringify(next) &&
    Object.keys(stored).length === Object.keys(next).length
  );
}

/**
 * Read the saved bookmarks against the corpus. `corpus` is `undefined` when
 * there is none to read (offline, still loading, or its fetch failed): every
 * bookmark is then shown as saved and nothing is written.
 */
export function refreshBookmarks(
  saved: readonly BookmarkSnapshot[],
  corpus: readonly BookmarkSnapshot[] | undefined,
): BookmarkRefresh {
  if (!corpus) {
    return {
      rows: saved.map((recipe) => ({ recipe, state: "saved" })),
      next: undefined,
    };
  }

  const bySlug = new Map(corpus.map((recipe) => [recipe.slug, recipe]));
  const savedSlugs = new Set(saved.map((recipe) => recipe.slug));

  /* A rename's target: the one recipe with that date that is not saved
   * under its own slug already, asked for by one gone bookmark only. */
  const unsavedByDate = new Map<number, BookmarkSnapshot[]>();
  for (const recipe of corpus) {
    if (savedSlugs.has(recipe.slug) || typeof recipe.date !== "number") {
      continue;
    }
    const list = unsavedByDate.get(recipe.date) ?? [];
    list.push(recipe);
    unsavedByDate.set(recipe.date, list);
  }
  const goneByDate = new Map<number, number>();
  for (const recipe of saved) {
    if (bySlug.has(recipe.slug) || typeof recipe.date !== "number") continue;
    goneByDate.set(recipe.date, (goneByDate.get(recipe.date) ?? 0) + 1);
  }

  const rows: BookmarkRow[] = saved.map((stored) => {
    const current = bySlug.get(stored.slug);
    if (current) {
      return { recipe: bookmarkSnapshot(current), state: "current" };
    }
    const candidates =
      typeof stored.date === "number"
        ? unsavedByDate.get(stored.date)
        : undefined;
    if (candidates?.length === 1 && goneByDate.get(stored.date) === 1) {
      return {
        recipe: bookmarkSnapshot(candidates[0]),
        state: "current",
        renamedFrom: stored.slug,
      };
    }
    /* Kept as saved: the snapshot is all there is of it now. */
    return { recipe: bookmarkSnapshot(stored), state: "missing" };
  });

  const changed = rows.some(
    (row, index) => !sameSnapshot(saved[index], row.recipe),
  );
  return {
    rows,
    next: changed ? rows.map((row) => row.recipe) : undefined,
  };
}
