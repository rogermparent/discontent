import { readContentFile } from "@discontent/cms/content/readContentFile";
import { readContentIndex } from "@discontent/cms/content/readContentIndex";
import { recipeContentConfig } from "../recipeContentConfig";
import {
  IngredientRecipeLink,
  Recipe,
  RecipeEntryKey,
  RecipeEntryValue,
} from "../types";

export type MassagedRecipeEntry = {
  date: number;
  slug: string;
  name: string;
  /** Flattened, truncated recipe description — indexed and shown as a search snippet. */
  description?: string;
  ingredients?: string[];
  image?: string;
  tags?: string[];
  /**
   * Groups this recipe belongs to, as slug + name per membership.
   *
   * **Never written on the server, and never served** — `/search/all` maps this
   * type and no read fills it. It lives on the type because `SearchContext`
   * decorates the fetched corpus with it from `/search/groups` (22f), and every
   * client surface then carries `MassagedRecipeEntry` values that really do
   * have it. Group membership is in the *groups* index, and moves without the
   * recipe index moving at all, which is why it arrives as a second document
   * rather than as a field on this one.
   */
  groups?: string[];
  /** What it was renamed away from, or had folded into it: Saved follows these. */
  formerSlugs?: string[];
  /** Minutes, for the search query language's `time:` filter. */
  prepTime?: number;
  cookTime?: number;
  totalTime?: number;
  /** Heading line indexes, for `/make` (25c). Rides on `/search/all`. */
  ingredientHeadings?: number[];
  /** Lines' recipe links, for `/make` (25c). Rides on `/search/all`. */
  ingredientRecipeLinks?: IngredientRecipeLink[];
  /** Lines off the default option, which `/make` skips (45e). Rides on `/search/all`. */
  ingredientAlternates?: number[];
  /** For the `source:` filter (27d). Ride on `/search/all`; never tokenized. */
  sourceName?: string;
  sourceHost?: string;
  /** For the `tool:` filter. Rides on `/search/all`; never tokenized. */
  tools?: string[];
};

export interface ReadRecipeIndexResult {
  recipes: MassagedRecipeEntry[];
  more: boolean;
}

/**
 * The raw, uncached read of a recipe's data file. Throws ENOENT when there is
 * none.
 *
 * **Rendering code wants `recipeItems.read(slug)` instead** — cached, tagged
 * `item:recipes:<slug>`, and `null` rather than a throw for a missing recipe.
 * This one survives for the write path, which must not read through a cache:
 * `buildUpdateData` reads the current record to carry `image` and `video`
 * forward, and a stale read there would write the stale values back to disk.
 * It also takes `contentDirectory`, which a module-scope cached read cannot.
 *
 * The same split F10c used for `getAllTags`.
 */
export async function getRecipeBySlug({
  slug,
  contentDirectory,
}: {
  slug: string;
  contentDirectory?: string;
}): Promise<Recipe> {
  return readContentFile<Recipe, RecipeEntryValue, RecipeEntryKey>({
    config: recipeContentConfig,
    slug,
    contentDirectory,
  });
}

export async function getRecipes({
  limit,
  offset,
  contentDirectory,
}: {
  limit?: number;
  offset?: number;
  contentDirectory?: string;
} = {}): Promise<ReadRecipeIndexResult> {
  const result = await readContentIndex<
    RecipeEntryValue,
    RecipeEntryKey,
    MassagedRecipeEntry
  >({
    config: recipeContentConfig,
    limit,
    offset,
    reverse: true,
    contentDirectory,
    map: ({
      key: [date, slug],
      value: {
        name,
        description,
        ingredients,
        image,
        tags,
        formerSlugs,
        prepTime,
        cookTime,
        totalTime,
        ingredientHeadings,
        ingredientRecipeLinks,
        ingredientAlternates,
        sourceName,
        sourceHost,
        tools,
      },
    }) => ({
      date,
      slug,
      name,
      description,
      ingredients,
      image,
      tags,
      formerSlugs,
      prepTime,
      cookTime,
      totalTime,
      ingredientHeadings,
      ingredientRecipeLinks,
      ingredientAlternates,
      sourceName,
      sourceHost,
      tools,
    }),
  });

  const recipes = result.entries;

  return { recipes, more: result.more };
}

/**
 * One corpus read, shared by whichever of the two search-corpus routes ask for
 * it at the same moment.
 *
 * **This exists for correctness, not speed.** F4a split `/search/all` into two
 * routes, and the client fetches both at once on a cold load — so the server
 * went from one full-index read per page load to two *concurrent* ones. That
 * is not safe against the environment cache: `readContentIndex` awaits the
 * range read and only then calls `getCount()`, and during that await another
 * request can reach `openCachedEnvironment`, find the content directory's file
 * signature changed, and **close the environment the first read is still
 * using**. The first read then dies on `MDB_BAD_RSLOT`, and its route answers
 * 500. Measured: five in the first half-minute of the container suite, the two
 * routes failing alternately, once the split made the pair concurrent.
 *
 * Collapsing the pair to a single in-flight read removes the concurrency the
 * split introduced. The underlying race — a cached environment closed while
 * another reader holds it — is older than F4a and survives this; it is recorded
 * as **F24** in `packages/cms/docs/incremental-regeneration.md` §11.1.
 *
 * Two consequences worth naming. The callers share one result *object*, so
 * neither may mutate it — both only `map` over it. And a write landing between
 * the two requests is invisible to the second, which is already true of any two
 * reads and bounded here by the duration of one read; both documents are
 * rebuilt whole on any write regardless.
 */
export interface VersionedSearchCorpus {
  /**
   * 67r: the content version taken just before this read began, by the
   * first caller's `stamp` — so a caller that joins the read in flight
   * gets the version the read really is, never its own later one (a write
   * that landed between would otherwise hide behind a newer stamp).
   * `undefined` when no stamp was asked for or it failed.
   */
  version?: string;
  corpus: ReadRecipeIndexResult;
}

let inFlightSearchCorpus: Promise<VersionedSearchCorpus> | undefined;

/**
 * The shared read, with the version it was read at (67r). `stamp` is the
 * editor's content version (`controller/contentVersion.ts`); a stamp that
 * throws is logged and the read goes on without one.
 */
export function readSearchCorpus(
  stamp?: () => Promise<string>,
): Promise<VersionedSearchCorpus> {
  if (inFlightSearchCorpus) return inFlightSearchCorpus;
  const read = readStampedCorpus(stamp).finally(() => {
    // Guarded so a later read's promise is never cleared by an earlier one.
    if (inFlightSearchCorpus === read) inFlightSearchCorpus = undefined;
  });
  inFlightSearchCorpus = read;
  return read;
}

async function readStampedCorpus(
  stamp?: () => Promise<string>,
): Promise<VersionedSearchCorpus> {
  let version: string | undefined;
  try {
    version = await stamp?.();
  } catch (error) {
    console.error("[search] content version unavailable:", error);
  }
  return { version, corpus: await getRecipes() };
}

export function getSearchCorpus(): Promise<ReadRecipeIndexResult> {
  return readSearchCorpus().then(({ corpus }) => corpus);
}

/*
 * `getAllTags()` lived here until 31b. Its callers read `readTagLabels()`
 * (`readTermPage.ts`), the server half of the one "all terms" list, until
 * 45a: the recipe and group forms now read `readTagPicker()`.
 */
