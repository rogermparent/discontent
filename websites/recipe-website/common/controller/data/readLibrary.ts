import { readContentFileOrNull } from "@discontent/cms/content/readContentFile";
import type { ContentTypeConfig } from "@discontent/cms/content/types";
import type { Key } from "@discontent/cms/store/types";
import {
  LIBRARY_FORMAT,
  libraryGroup,
  libraryRecipe,
  recipeVersion,
  type Library,
  type LibraryAbout,
} from "../../library/library";
import { featuredRecipeContentConfig } from "../featuredRecipeContentConfig";
import { groupContentConfig } from "../groupContentConfig";
import { recipeContentConfig } from "../recipeContentConfig";
import { gramsBankOrSeed, readGramsBankEntries } from "./readGramsBank";
import {
  nutritionBankOrSeed,
  readNutritionBankData,
} from "./readNutritionBank";
import { readAllFeaturedRecipeIds } from "./readFeaturedRecipePages";
import { readAllGroupIds } from "./readGroupPages";
import { readAllRecipeIds } from "./readRecipePages";
import { uncachedTagReads } from "./uncachedTagReads";

/** How many data files are read at once. */
const READ_BATCH = 32;

/** Each item's data file, by slug: one gone or unreadable is left out. */
async function readAll<TData, TIndexValue, TKey extends Key>(
  config: ContentTypeConfig<TData, TIndexValue, TKey>,
  slugs: readonly string[],
): Promise<Array<[string, TData]>> {
  const read: Array<[string, TData]> = [];
  for (let start = 0; start < slugs.length; start += READ_BATCH) {
    const batch = slugs.slice(start, start + READ_BATCH);
    const items = await Promise.all(
      batch.map((slug) =>
        readContentFileOrNull<TData, TIndexValue, TKey>({ config, slug }).catch(
          (error) => {
            console.warn(`The library leaves out ${slug}:`, error);
            return null;
          },
        ),
      ),
    );
    batch.forEach((slug, index) => {
      const item = items[index];
      if (item) read.push([slug, item]);
    });
  }
  return read;
}

/**
 * Everything the app needs to draw the recipes, plans, tags and holidays by
 * itself (`library/library.ts`), read from the data files and the indexes,
 * past Next's data cache as every document the browser keeps is (67r). About
 * a thousand small files; the editor's route keeps the result while the
 * content's version stands.
 */
export async function readLibrary({
  /* Before the reads: a write that lands during them is newer than this. */
  asOf = Date.now(),
}: {
  /** The export's build time, one for every file of the build. */
  asOf?: number;
} = {}): Promise<Library> {
  const [recipeIds, groupIds, featureIds, tree, grams, nutrition] =
    await Promise.all([
      readAllRecipeIds(),
      readAllGroupIds(),
      readAllFeaturedRecipeIds(),
      uncachedTagReads.tree(),
      readGramsBankEntries().catch(gramsBankOrSeed),
      readNutritionBankData().catch(nutritionBankOrSeed),
    ]);
  const recipes = await readAll(recipeContentConfig, recipeIds);
  const groups = await readAll(groupContentConfig, groupIds);
  const features = await readAll(featuredRecipeContentConfig, featureIds);
  const terms: Library["terms"] = {};
  for (const slug of Object.keys(tree ?? {})) {
    const record = await uncachedTagReads.item(slug).catch(() => null);
    if (!record) continue;
    const { description, image, pinned } = record;
    if (!description && !image && !pinned?.length) continue;
    terms[slug] = {
      ...(description ? { description } : {}),
      ...(image ? { image } : {}),
      ...(pinned?.length ? { pinned } : {}),
    };
  }
  return {
    format: LIBRARY_FORMAT,
    asOf,
    recipes: Object.fromEntries(
      recipes.map(([slug, recipe]) => [slug, libraryRecipe(recipe)]),
    ),
    versions: Object.fromEntries(
      recipes.map(([slug, recipe]) => [slug, recipeVersion(recipe)]),
    ),
    groups: Object.fromEntries(
      groups.map(([slug, group]) => [slug, libraryGroup(group)]),
    ),
    tree: tree ?? {},
    terms,
    features: features.map(([slug, { date, recipe, group, term, note }]) => ({
      slug,
      date,
      ...(recipe ? { recipe } : {}),
      ...(group ? { group } : {}),
      ...(term ? { term } : {}),
      ...(note ? { note } : {}),
    })),
    grams,
    nutrition,
  };
}

export function libraryAbout(
  library: Pick<Library, "asOf" | "recipes">,
  photoWidths?: readonly number[],
): LibraryAbout {
  return {
    format: LIBRARY_FORMAT,
    asOf: library.asOf,
    recipes: Object.keys(library.recipes).length,
    ...(photoWidths ? { photoWidths: [...photoWidths] } : {}),
  };
}
