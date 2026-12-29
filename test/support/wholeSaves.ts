/**
 * The saves `test/wholeSaves.test.ts` breaks at every step, on the recipe
 * site's own content types: between them they write uploads, replace and remove
 * them, move folders, rewrite the records that name the item, write a record
 * alongside, and move rows in every kind of list.
 */
import { createContent } from "@discontent/cms/content/createContent";
import { deleteContent } from "@discontent/cms/content/deleteContent";
import { readContentFromFilesystem } from "@discontent/cms/content/filesystem";
import type { AnyContentTypeConfig } from "@discontent/cms/content/types";
import { updateContent } from "@discontent/cms/content/updateContent";
import { recipe, recipeHistory, recipeTypes } from "./recipeHistory";

export const author = { name: "Ann", email: "ann@test.local" };
export const typeOf = (contentType: string): AnyContentTypeConfig =>
  recipeTypes.find((type) => type.contentType === contentType)!;
const recipes = typeOf("recipes");

const picture = (name: string) => new File([`picture ${name}`], name);

/** A site for the saves to change, made of the creates of the history. */
export async function makeSite(contentDirectory: string): Promise<void> {
  for (const step of recipeHistory(8)) {
    if (step.op !== "create") continue;
    await createContent({
      config: typeOf(step.type),
      contentDirectory,
      author,
      slug: step.slug,
      data: step.data,
      ...(step.slug === "recipe-3"
        ? { uploads: { image: { file: picture("old.jpg") } } }
        : {}),
    });
  }
}

async function stored(contentDirectory: string, slug: string) {
  const data = await readContentFromFilesystem<Record<string, unknown>>(
    recipes,
    slug,
    contentDirectory,
  );
  return { data, indexKey: recipes.buildIndexKey(slug, data) };
}

const alongside = async (contentDirectory: string, data: unknown) => {
  const config = typeOf("tag-terms");
  const made = await createContent({
    config,
    contentDirectory,
    author,
    slug: "brand-new",
    data: { label: "Brand new", date: 5 },
    commit: false,
  });
  return {
    data: { ...(data as object), tags: ["brand-new", "soup"] },
    paths: made.touchedPaths ?? [],
  };
};

export const SAVES: Record<string, (dir: string) => Promise<unknown>> = {
  create: (contentDirectory) =>
    createContent({
      config: recipes,
      contentDirectory,
      author,
      slug: "new-dish",
      data: recipe(20),
      uploads: { image: { file: picture("new.jpg") } },
      alongside,
    }),
  async rename(contentDirectory) {
    const { data, indexKey } = await stored(contentDirectory, "recipe-3");
    return updateContent({
      config: recipes,
      contentDirectory,
      author,
      slug: "tomato-soup",
      currentSlug: "recipe-3",
      currentIndexKey: indexKey,
      data: { ...data, name: "Tomato soup", date: 7, tags: ["soup"] },
      uploads: {
        image: { file: picture("new.jpg"), existingFile: "old.jpg" },
      },
    });
  },
  async delete(contentDirectory) {
    const { indexKey } = await stored(contentDirectory, "recipe-3");
    return deleteContent({
      config: recipes,
      contentDirectory,
      author,
      slug: "recipe-3",
      indexKey,
    });
  },
};
