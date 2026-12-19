/*
 * 64c (69c): saved recipes offline — the page's rules, pure so they are
 * tested on their own (`test/editorServiceWorker.test.ts`). The worker's
 * side is `public/sw.js` ("saved recipes"); the component that sends the
 * saved set is `SavedOffline.tsx`.
 */

/**
 * A saved recipe as the worker hears of it: its slug, its date, and
 * whether another recipe had that date (68b: a rename is followed, and the
 * copy moved, only from `dateShared: false`).
 */
export interface SavedRecipe {
  slug: string;
  date?: number;
  dateShared?: boolean;
}

/**
 * The recipes this browser has saved (`recipe_bookmarks`, raw), newest
 * saved first — the order the worker keeps them in, so the oldest are the
 * ones past its limit. A bookmark with no `savedAt` (saved before 68b)
 * counts as the oldest; ties keep their stored order, newest last.
 */
export function savedRecipesOf(raw: string | null): SavedRecipe[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const seen = new Set<string>();
  const rows: { recipe: SavedRecipe; savedAt: number; at: number }[] = [];
  parsed.forEach((entry: unknown, at) => {
    if (!entry || typeof entry !== "object") return;
    const { slug, date, savedAt, dateShared } = entry as Record<
      string,
      unknown
    >;
    if (typeof slug !== "string" || !slug || seen.has(slug)) return;
    seen.add(slug);
    const recipe: SavedRecipe = { slug };
    if (typeof date === "number") recipe.date = date;
    if (typeof dateShared === "boolean") recipe.dateShared = dateShared;
    rows.push({
      recipe,
      savedAt: typeof savedAt === "number" ? savedAt : 0,
      at,
    });
  });
  rows.sort((a, b) => b.savedAt - a.savedAt || b.at - a.at);
  return rows.map((row) => row.recipe);
}

/**
 * How many pixels across this device needs a full-width photo to be,
 * upright: the screen's short side times its pixel ratio. The worker keeps
 * the one size that covers it (at most 2048 px); sideways, the nearest kept
 * size stands in.
 */
export function photoNeeds(
  screen: { width: number; height: number },
  pixelRatio: number,
): number[] {
  const ratio = pixelRatio > 0 ? pixelRatio : 1;
  const sides = [screen.width, screen.height].filter((side) => side > 0);
  if (sides.length === 0) return [];
  return [Math.round(Math.min(...sides) * ratio)];
}

/** Where the answer to `navigator.storage.persist()` is recorded. */
export const PERSIST_KEY = "recipe-storage-persist";

/** The recorded answer: asked once, on the first save, never again. */
export interface PersistAnswer {
  at: number;
  persisted: boolean;
}

export function readPersistAnswer(raw: string | null): PersistAnswer | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<PersistAnswer>;
    return typeof parsed.at === "number" &&
      typeof parsed.persisted === "boolean"
      ? { at: parsed.at, persisted: parsed.persisted }
      : null;
  } catch {
    return null;
  }
}

/**
 * Whether to ask for persistent storage now: a save just made the saved
 * set grow, and nothing was ever asked here.
 */
export function shouldAskPersist(
  before: number,
  after: number,
  recorded: PersistAnswer | null,
): boolean {
  return after > before && recorded === null;
}
