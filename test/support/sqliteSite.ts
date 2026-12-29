import { readContentFromFilesystem } from "@discontent/cms/content/filesystem";
import { updateContent } from "@discontent/cms/content/updateContent";
import { withWriteLock } from "@discontent/cms/git/writeLock";
import { author, typeOf } from "./wholeSaves";

/** Read a record under the lock and save it one higher. */
export function countOne(contentDirectory: string): Promise<unknown> {
  const config = typeOf("recipes");
  return withWriteLock(contentDirectory, "count one", async () => {
    const data = await readContentFromFilesystem<Record<string, unknown>>(
      config,
      "recipe-1",
      contentDirectory,
    );
    return updateContent({
      config,
      contentDirectory,
      author,
      slug: "recipe-1",
      currentSlug: "recipe-1",
      currentIndexKey: config.buildIndexKey("recipe-1", data),
      data: { ...data, prepTime: Number(data.prepTime ?? 0) + 1 },
    });
  });
}
