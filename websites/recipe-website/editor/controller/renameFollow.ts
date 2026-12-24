/**
 * What a recipe rename rewrote (52b), said back to whoever renamed it.
 *
 * The engine does the rewriting, in the rename's own write and commit: the
 * `rewrite` edges on `recipeContentConfig.referencedBy` (`/recipe/<old>`
 * links in recipes, groups, features and terms, and terms' `pinned`), F32's
 * group items, 32a's features, and — through `onRename` — the shopping-list
 * items (`repointShoppingRecipe`). This module reads its `ContentWriteResult`
 * into one summary, `relinked`, for the curation result (the MCP
 * `recipe_update` result, the CLI's `--json`, `PUT /api/recipe/<slug>`), and
 * carries it across the edit form's redirect as a query string the recipe
 * page turns into a notice.
 *
 * Plain module (no `"use server"`), so the tests and the success config can
 * import it.
 */
import type { ContentWriteResult } from "@discontent/cms/content/types";

/** A rename's follow-through: the slugs rewritten, by kind. */
export interface Relinked {
  /** Other recipes whose `/recipe/<old>` links now name the new slug. */
  recipes: string[];
  /** Groups (meal plans) whose items or links named the old slug. */
  groups?: string[];
  /** Terms whose `pinned` or description named it. */
  terms?: string[];
  /** Features of the recipe, or whose note linked it. */
  featured?: string[];
  /** Shopping-list items, on every list, whose recipe it was. */
  shoppingItems?: number;
}

const KINDS: Record<string, "recipes" | "groups" | "terms" | "featured"> = {
  recipes: "recipes",
  groups: "groups",
  "tag-terms": "terms",
  "featured-recipes": "featured",
};

/**
 * The follow-through of a write that moved a recipe from `previousSlug` to
 * `slug`. The renamed recipe itself is not listed among `recipes`, though
 * its own links to the old slug were rewritten too.
 */
export function relinkedOf(result: ContentWriteResult, slug: string): Relinked {
  const found: Record<
    "recipes" | "groups" | "terms" | "featured",
    Set<string>
  > = {
    recipes: new Set(),
    groups: new Set(),
    terms: new Set(),
    featured: new Set(),
  };
  for (const dependent of result.dependents) {
    const kind = KINDS[dependent.contentType];
    if (!kind) continue;
    for (const updated of dependent.updatedSlugs) {
      if (kind === "recipes" && updated === slug) continue;
      found[kind].add(updated);
    }
  }
  const sorted = (set: Set<string>) => [...set].sort();
  const relinked: Relinked = { recipes: sorted(found.recipes) };
  if (found.groups.size > 0) relinked.groups = sorted(found.groups);
  if (found.terms.size > 0) relinked.terms = sorted(found.terms);
  if (found.featured.size > 0) relinked.featured = sorted(found.featured);
  /* 71f: the cooked log follows too, silently, as features do. */
  const shopping = (result.renamePaths ?? []).filter((path) =>
    /^shopping[\\/]/.test(path),
  ).length;
  if (shopping > 0) relinked.shoppingItems = shopping;
  return relinked;
}

/** Recipes the notice names; the rest are counted. */
export const NOTICE_RECIPES = 20;

/**
 * The query string the edit form's redirect carries (`?renamed=…`), or `""`
 * when the rename rewrote nothing a reader would look for. Features are left
 * out: they always followed a rename silently, and still do. `warnings` is
 * how many things the rename's shopping follow-through said it skipped
 * (Db6, `ContentWriteResult.warnings`).
 */
export function renameNoticeQuery(
  previousSlug: string,
  relinked: Relinked,
  warnings = 0,
): string {
  const { recipes, groups = [], terms = [], shoppingItems = 0 } = relinked;
  if (
    recipes.length === 0 &&
    groups.length === 0 &&
    terms.length === 0 &&
    shoppingItems === 0 &&
    warnings === 0
  ) {
    return "";
  }
  const params = new URLSearchParams({ renamed: previousSlug });
  if (recipes.length > 0) {
    params.set("relinked", recipes.slice(0, NOTICE_RECIPES).join(","));
    if (recipes.length > NOTICE_RECIPES) {
      params.set("relinkedTotal", String(recipes.length));
    }
  }
  if (groups.length > 0) params.set("plans", String(groups.length));
  if (terms.length > 0) params.set("terms", String(terms.length));
  if (shoppingItems > 0) params.set("shopping", String(shoppingItems));
  if (warnings > 0) params.set("skipped", String(warnings));
  return `?${params.toString()}`;
}

/** What the recipe page shows after a rename, read back from its query. */
export interface RenameNotice {
  previousSlug: string;
  recipes: string[];
  /** All the recipes rewritten, when more than `recipes` names. */
  recipeTotal: number;
  plans: number;
  terms: number;
  shoppingItems: number;
  /** How many warnings the follow-through gave: some items kept the old slug. */
  skipped: number;
}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function one(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function count(value: string | string[] | undefined): number {
  const n = Number(one(value));
  return Number.isInteger(n) && n > 0 ? n : 0;
}

/**
 * The notice a recipe page's search params ask for, or `undefined` for none.
 * Read strictly — slugs only, small counts — since anyone can type a URL.
 */
export function parseRenameNotice(
  params: Record<string, string | string[] | undefined>,
): RenameNotice | undefined {
  const previousSlug = one(params.renamed);
  if (!previousSlug || !SLUG.test(previousSlug)) return undefined;
  const recipes = (one(params.relinked) ?? "")
    .split(",")
    .filter((slug) => SLUG.test(slug))
    .slice(0, NOTICE_RECIPES);
  const notice: RenameNotice = {
    previousSlug,
    recipes,
    recipeTotal: Math.max(recipes.length, count(params.relinkedTotal)),
    plans: count(params.plans),
    terms: count(params.terms),
    shoppingItems: count(params.shopping),
    skipped: count(params.skipped),
  };
  return notice.recipeTotal +
    notice.plans +
    notice.terms +
    notice.shoppingItems +
    notice.skipped >
    0
    ? notice
    : undefined;
}
