import type { CommitAuthor } from "../git/commit";
import { withWriteLock } from "../git/writeLock";
import type { Key } from "../store/types";
import { indexKeyOf } from "./drafts";
import { readContentFromFilesystem } from "./filesystem";
import type { ContentTypeConfig, ContentWriteResult } from "./types";
import { updateContent } from "./updateContent";

/**
 * Publish a draft as it is stored (`drafts.ts`): the save that takes `draft`
 * off its record and changes nothing else, its date included. Saving an item
 * without `draft` does the same. One that is published already is left alone.
 */
export async function publishContent<TData, TIndexValue, TKey extends Key>({
  config,
  slug,
  contentDirectory,
  author,
  commitMessage = `Publish ${config.contentType}: ${slug}`,
}: {
  config: ContentTypeConfig<TData, TIndexValue, TKey>;
  slug: string;
  contentDirectory: string;
  author?: CommitAuthor;
  commitMessage?: string;
}): Promise<ContentWriteResult> {
  /* Read and written under one lock, so no save in between is undone. */
  return withWriteLock(
    contentDirectory,
    `publish ${config.contentType}/${slug}`,
    async () => {
      const stored = await readContentFromFilesystem<TData>(
        config as ContentTypeConfig<TData>,
        slug,
        contentDirectory,
      );
      const { draft, ...data } = stored as TData & { draft?: unknown };
      if (draft !== true) {
        return { pagination: [], aggregates: [], dependents: [] };
      }
      return updateContent({
        config,
        slug,
        currentSlug: slug,
        currentIndexKey: indexKeyOf(config, slug, stored),
        data: data as TData,
        contentDirectory,
        author,
        commitMessage,
      });
    },
  );
}
