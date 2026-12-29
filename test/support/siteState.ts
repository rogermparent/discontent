/** One save of a site's history, and all that its lists say after it. */
import { createContent } from "@discontent/cms/content/createContent";
import { deleteContent } from "@discontent/cms/content/deleteContent";
import { readContentFromFilesystem } from "@discontent/cms/content/filesystem";
import { updateContent } from "@discontent/cms/content/updateContent";
import { typeSpaces } from "@discontent/cms/lmdb/contentStamp";
import { indexesOf } from "@discontent/cms/store/indexes";
import { recipeTypes, type Step } from "./recipeHistory";

const author = { name: "Ann", email: "ann@test.local" };

export async function save(contentDirectory: string, step: Step) {
  const config = recipeTypes.find((type) => type.contentType === step.type)!;
  const shared = { config, contentDirectory, author };
  if (step.op === "create") {
    return createContent({ ...shared, slug: step.slug, data: step.data });
  }
  const stored = await readContentFromFilesystem<Record<string, unknown>>(
    config,
    step.slug,
    contentDirectory,
  );
  const indexKey = config.buildIndexKey(step.slug, stored);
  if (step.op === "delete") {
    return deleteContent({ ...shared, slug: step.slug, indexKey });
  }
  return updateContent({
    ...shared,
    slug: step.to ?? step.slug,
    currentSlug: step.slug,
    currentIndexKey: indexKey,
    data: step.change(stored),
  });
}

/** Every entry of every list, tag and count, without the write times. */
export async function lists(contentDirectory: string): Promise<string[]> {
  const index = indexesOf(contentDirectory);
  const lines: string[] = [];
  for (const space of recipeTypes.flatMap(typeSpaces)) {
    for (const { key, value } of await index.range(space)) {
      lines.push(
        `${space} ${JSON.stringify(key)} ${JSON.stringify(sorted(value))}`,
      );
    }
  }
  return lines;
}
function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([name, entry]) => name !== "updatedAt" && entry !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([name, entry]) => [name, sorted(entry)]),
  );
}
