/**
 * The one argument every curation function takes first.
 *
 * There is no `getContentDirectory()` anywhere under `controller/curation/`
 * and there cannot be one: `packages/cms/fs/getContentDirectory.ts` evaluates
 * its module-scope `contentDirectory` const at import time and reads
 * `CONTENT_DIRECTORY` verbatim, so a process that sets the env after importing
 * the engine gets the wrong directory with no error at all (T16). Threading it
 * explicitly is also what lets 22d's API routes reuse this layer per request,
 * and what lets `test/curation.test.ts` drive it against a tmpdir.
 *
 * `author` is only ever the git `--author` of the commit a write makes. The
 * *committer* identity comes from the content repository itself, which is why
 * `author.ts` preflights it separately.
 */
import type { ContentWriteResult } from "@discontent/cms/content/types";
import path from "node:path";
import { featuredRecipeContentConfig } from "recipe-website-common/controller/featuredRecipeContentConfig";
import { groupContentConfig } from "recipe-website-common/controller/groupContentConfig";
import { recipeContentConfig } from "recipe-website-common/controller/recipeContentConfig";
import { tagTermContentConfig } from "recipe-website-common/controller/tagTermContentConfig";

export interface Author {
  name: string;
  email: string;
}

/**
 * One write, as the engine described it.
 *
 * `createContent`/`updateContent`/`deleteContent` each return a
 * `ContentWriteResult` naming exactly which pagination pages, aggregates and
 * dependents moved — the input `revalidateContentWrite` needs, and the thing
 * this layer used to throw away because a CLI has no cache to invalidate (fact
 * 2). It is reported rather than returned so the CLI's JSON contract is
 * unchanged: a caller that does not set `onWrite` sees exactly what 22c
 * shipped.
 */
export interface ContentWriteEvent {
  /** `recipes`, `groups`, … — the key `successConfigFor` is keyed by. */
  contentType: string;
  kind: "create" | "update" | "delete";
  result: ContentWriteResult;
  slug: string;
  /** Set only when an update moved the slug; the old URL needs expiring too. */
  previousSlug?: string;
}

export interface CurationContext {
  /** Absolute path to the content directory every engine call is given. */
  contentDirectory: string;
  author?: Author;
  /**
   * What the caller may do, when a token decided it (27b/D6). Set only by
   * `requireCurationContext`; the CLI and stdio MCP leave it unset, which
   * means unrestricted — they run as whoever owns the content directory. The
   * MCP-over-HTTP route reads it to register only the read-only tools.
   */
  scope?: "read" | "write";
  /**
   * Called after every successful write, with the engine's own result.
   *
   * The seat the API routes fill with `revalidateContentWrite` (D9), and the
   * whole reason a write through the editor needs no "Settings → Maintenance →
   * Reload" afterwards. Synchronous and fire-and-forget: `revalidatePath` and
   * `revalidateTag` are both synchronous in Next, and a curation function must
   * not fail a write that already landed on disk because a cache hint threw.
   */
  onWrite?: (event: ContentWriteEvent) => void;
  /**
   * Called after a write that moved *everything* — a git revert or restore
   * (23d/D20).
   *
   * `onWrite` cannot describe those: the engine never ran, so there is no
   * `ContentWriteResult` naming which pages moved, and after a checkout of an
   * arbitrary revision the honest answer is "all of them". `git.ts` rebuilds
   * the indexes itself (`reindex`, which is Node-safe) and then fires this for
   * the half that is Next-only — `revalidatePath("/", "layout")` plus
   * `revalidateDerivedState`, exactly what `POST /api/revalidate` does.
   *
   * Synchronous and fire-and-forget for the same reason `onWrite` is: the
   * commit has already landed, and a cache hint must not fail it. The CLI and
   * `readContext` leave it unset — a separate process cannot invalidate a
   * running editor's caches, which is what the stale-editor hint says.
   */
  onBulkChange?: () => void;
  /**
   * Set only inside `withBatchCommit` (`batch.ts`, F34): the writes a
   * multi-carrier seat makes skip their own commit and leave their paths here,
   * and the batch commits them once at the end. Never set by a transport —
   * a caller that builds a context leaves it unset, and every write commits
   * on its own as it always has.
   */
  batch?: CommitBatch;
  /**
   * 50d (Dd2): the shopping list a shopping call reads and writes — `main`,
   * a saved list's id, or its name, resolved by the seat on every call.
   * Absent is the main list. Only `curation/shopping.ts` reads it; a
   * transport sets it from `?list=`, `--list` or a tool's `list` argument.
   * The rules, merges and settings are every list's and ignore it.
   */
  shoppingList?: string;
  /** A device's own id for this write, which its commit names (`changeOnce.ts`). */
  change?: string;
  /**
   * 53b review: said in the subject of every recipe a create through this
   * context commits, after the write's own note ("Create recipe: x (local
   * model; approved by the curator: preferred source example.com)"). Set
   * only by the curator's own approval (`autoApprove.ts`), so the Git page
   * never shows that import as the person's.
   */
  commitNote?: string;
  /**
   * 53b review: the importer refuses a page — the recipe's own, or a page
   * it links to (50e) — when this answers a reason for where the page ended
   * up after its redirects (its final URL), before anything is written. Set
   * only by the curator's own approval: a page that lands off the
   * preferred source is never its to import.
   */
  pageCheck?: (finalUrl: string) => string | undefined;
}

/** The paths a batched write has left uncommitted so far (F34). */
export interface CommitBatch {
  paths: string[];
}

/**
 * The engine option a curation write spreads into its `createContent` /
 * `updateContent` / `deleteContent` call: `commit: false` inside a batch,
 * nothing outside one, so an unbatched write's call is what it always was.
 */
export function batchOptions(ctx: CurationContext): { commit?: false } {
  return ctx.batch ? { commit: false } : {};
}

/**
 * Hand a write's paths to the batch, when there is one. Called right after
 * the engine returns, before `onWrite` — so a later failure in the same batch
 * still finds this write's paths and commits them as the partial (D3).
 */
export function collectBatch(
  ctx: CurationContext,
  result: ContentWriteResult,
): void {
  if (ctx.batch && result.touchedPaths) {
    ctx.batch.paths.push(...result.touchedPaths);
  }
}

/** Where a recipe is served in both apps. */
export const RECIPE_URL_BASE = "/recipe";
/** Where a group is served in both apps. */
export const GROUP_URL_BASE = "/group";
/**
 * Where one feature's own page is served — singular, unlike the index at
 * `/featured-recipes`. It is the same base `successConfigs.ts` declares as the
 * featured type's `itemBasePath`.
 */
export const FEATURED_URL_BASE = "/featured-recipe";
/**
 * Where a term's page is served (24c) — the same base the `tag-terms` success
 * config declares as its `itemBasePath` (31c).
 */
export const TERM_URL_BASE = "/tags";

export function recipePath(ctx: CurationContext, slug: string): string {
  return path.join(
    ctx.contentDirectory,
    recipeContentConfig.dataDirectory,
    slug,
    recipeContentConfig.dataFilename,
  );
}

export function groupPath(ctx: CurationContext, slug: string): string {
  return path.join(
    ctx.contentDirectory,
    groupContentConfig.dataDirectory,
    slug,
    groupContentConfig.dataFilename,
  );
}

export function featuredPath(ctx: CurationContext, slug: string): string {
  return path.join(
    ctx.contentDirectory,
    featuredRecipeContentConfig.dataDirectory,
    slug,
    featuredRecipeContentConfig.dataFilename,
  );
}

/** A term record's data file — whether or not one has been written yet. */
export function termPath(ctx: CurationContext, slug: string): string {
  return path.join(
    ctx.contentDirectory,
    tagTermContentConfig.dataDirectory,
    slug,
    tagTermContentConfig.dataFilename,
  );
}

export function termUrl(slug: string): string {
  return `${TERM_URL_BASE}/${slug}`;
}

export function recipeUrl(slug: string): string {
  return `${RECIPE_URL_BASE}/${slug}`;
}

export function featuredUrl(slug: string): string {
  return `${FEATURED_URL_BASE}/${slug}`;
}

export function groupUrl(slug: string): string {
  return `${GROUP_URL_BASE}/${slug}`;
}
