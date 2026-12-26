import { rewriteAt } from "@discontent/cms/content/referencePath";
import type { ContentTypeConfig } from "@discontent/cms/content/types";
import { rewriteRecipeLinksDeep } from "../util/recipeLinkRewrite";
import { recipeTools } from "../util/recipeTools";
import buildRecipeIndexValue from "./buildIndexValue";
import createDefaultSlug from "./createSlug";
import { featuredRecipeContentConfig } from "./featuredRecipeContentConfig";
import { groupContentConfig } from "./groupContentConfig";
import { recipesByDate } from "./paginationConfigs";
import { recipeTagTaxonomy } from "./recipeTagTaxonomy";
import { tagTermContentConfig } from "./tagTermContentConfig";
import { Recipe, RecipeEntryKey, RecipeEntryValue } from "./types";

/**
 * What the index keeps of a recipe: `buildRecipeIndexValue`'s fields, and the
 * tools it uses, only when there are some (T16). The tools are read here and
 * not there because that module's `flattenMarkdown` ships to the browser, and
 * the reading of a recipe's steps for tools has no business in it.
 */
export function recipeIndexValue(recipe: Recipe): RecipeEntryValue {
  const tools = recipeTools(recipe);
  return {
    ...buildRecipeIndexValue(recipe),
    ...(tools.length ? { tools } : {}),
  };
}

/**
 * Content type configuration for recipes
 */
export const recipeContentConfig: ContentTypeConfig<
  Recipe,
  RecipeEntryValue,
  RecipeEntryKey
> = {
  contentType: "recipes",
  dataDirectory: "recipes/data",
  indexDirectory: "recipes/index",
  dataFilename: "recipe.json",
  uploadsDirectory: "uploads/recipe",
  buildIndexValue: recipeIndexValue,
  /*
   * "2" since 45e: the value gained `ingredientAlternates` (a recipe with
   * alternatives only). Bumping it rebuilds every instance's indexes once at
   * its next start (epic 39, D1), so no manual reindex.
   *
   * "3" since 46f: a recipe whose default options state times carries its
   * default path's times as the page shows them (`indexTimes`) — a
   * projection change, so the same automatic rebuild.
   *
   * "4" since the former-slug redirects: the value carries `formerSlugs`
   * (a renamed recipe only), which the `former-slugs` aggregate folds.
   *
   * "5" since the search by tool: the value carries `tools`, read from the
   * steps, for `tool:` and "no mixer".
   */
  indexVersion: "5",
  buildIndexKey: (slug: string, data: Recipe): RecipeEntryKey => [
    data.date,
    slug,
  ],
  createDefaultSlug: createDefaultSlug,
  referencedBy: [
    {
      config: () => featuredRecipeContentConfig,
      indexField: "recipe",
    },
    /*
     * A rename rewrites every group item naming the recipe (F32). Found in the
     * groups' data files: the group index value does not carry its items.
     */
    {
      config: () => groupContentConfig,
      dataField: "items[].recipe",
    },
    /*
     * 52b: a rename rewrites every `/recipe/<old>` link in the same commit —
     * in every recipe (ingredients and their linked lines, steps, choice
     * sections, notes, description; the renamed one's own links too), in
     * groups' and features' prose, and in terms' descriptions, where a
     * term's `pinned` slugs follow as well. `rewrite` edges follow renames
     * only (no scan on a retitle, no rebuild cascade).
     */
    { config: () => recipeContentConfig, rewrite: rewriteRecipeLinksDeep },
    { config: () => groupContentConfig, rewrite: rewriteRecipeLinksDeep },
    {
      config: () => featuredRecipeContentConfig,
      rewrite: rewriteRecipeLinksDeep,
    },
    {
      config: () => tagTermContentConfig,
      rewrite: (term: Record<string, unknown>, oldSlug, newSlug) =>
        rewriteAt(term, "pinned[]", oldSlug, newSlug) +
        rewriteRecipeLinksDeep(term, oldSlug, newSlug),
    },
  ],
  /*
   * One line turns the whole write path on: every `createContent` /
   * `updateContent` / `deleteContent` now maintains this keyspace and reports
   * which pages it dirtied, and every `rebuildIndex` caller forces a
   * pagination rebuild alongside the content index.
   */
  paginationIndexes: [recipesByDate],
  /*
   * The tag cloud and the inverted tag index, materialized at write time
   * instead of folded per render — and since 24b *derived* rather than
   * hand-written. One declaration replaces the `recipeTags` / `recipesByTag`
   * pair: the engine expands it into the same two aggregates under the same
   * two names (`tags`, `by-tag`), so no cache tag and no LMDB directory moved.
   *
   * `RecipeEntryValue` already carried `tags` for the search corpus, so this
   * is not an index-shape change and forces no rebuild — the fixtures only
   * need the aggregate records themselves, which `build-fixture-indexes.ts`
   * writes.
   */
  taxonomies: [recipeTagTaxonomy],
  /*
   * A rename keeps the slug it leaves (`formerSlugs`), so `/recipe/<old>`
   * redirects in the editor and the export; another recipe may take an old
   * slug only when the write says `reuseFormerSlug`. The engine derives a
   * `former-slugs` aggregate (former → current) and owns the field.
   */
  formerSlugs: true,
};

export default recipeContentConfig;
