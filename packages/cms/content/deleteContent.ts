import type { Key } from "../store/types";
import { getContentDirectory } from "../fs/getContentDirectory";
import { assertNoMergeInProgress, commitContentChanges } from "../git/commit";
import { allOrNothing } from "../git/journal";
import { withWriteLock } from "../git/writeLock";
import { contentSpace, indexesOf } from "../store/indexes";
import { syncPaginationIndexes } from "../pagination/syncContentItem";
import {
  assertWritable,
  deleteContentFromFilesystem,
  readContentFromFilesystem,
} from "./filesystem";
import { indexKeyOf } from "./drafts";
import { borrowedFieldsOf, createReferenceResolver } from "./references";
import { updateDependents } from "./updateDependents";
import type {
  ContentTypeConfig,
  ContentWriteResult,
  DeleteContentOptions,
} from "./types";

/**
 * Delete content from the filesystem and index
 *
 * This function orchestrates the full content deletion process:
 * 1. Removes the data directory from the filesystem
 * 2. Removes any uploads associated with the content
 * 3. Removes the entry from the LMDB index
 * 4. Brings any declared pagination indexes back in step
 * 5. Clears the borrowed values from content that referenced this item
 * 6. Commits the changes to git (or, with `commit: false`, returns their paths)
 *
 * All of it or none of it, as `createContent` is.
 *
 * @example
 * ```ts
 * await deleteContent({
 *   config: recipeConfig,
 *   slug: "chocolate-cake",
 *   indexKey: [1738438739783, "chocolate-cake"],
 *   author: { name: "user@example.com", email: "user@example.com" },
 * });
 * ```
 */
export async function deleteContent<TData, TIndexValue, TKey extends Key>(
  options: DeleteContentOptions<TData, TIndexValue, TKey>,
): Promise<ContentWriteResult> {
  /* The whole write under the write lock — see `createContent`. */
  const contentDirectory = options.contentDirectory || getContentDirectory();
  return withWriteLock(
    contentDirectory,
    `delete ${options.config.contentType}/${options.slug}`,
    async () => {
      await assertNoMergeInProgress(contentDirectory);
      /* Where newer code filed the item can't be known here, so nor can
       * which list entries go with it. */
      await assertWritable(
        options.config as ContentTypeConfig,
        options.slug,
        contentDirectory,
      );
      return allOrNothing(contentDirectory, () =>
        deleteContentLocked({ ...options, contentDirectory }),
      );
    },
  );
}

async function deleteContentLocked<TData, TIndexValue, TKey extends Key>(
  options: DeleteContentOptions<TData, TIndexValue, TKey>,
): Promise<ContentWriteResult> {
  const {
    config,
    slug,
    indexKey,
    contentDirectory: providedContentDirectory,
    author,
    commitMessage,
    commit = true,
  } = options;

  const contentDirectory = providedContentDirectory || getContentDirectory();
  const resolver = createReferenceResolver(contentDirectory);

  /*
   * 0. Read the item while it still exists, so the dependent pass can tell
   *    which borrowed values are leaving, and the index entry it is filed
   *    under goes with it (the caller's `indexKey` is an older one when
   *    something moved the item's date since the caller read it).
   */
  const stored = await readContentFromFilesystem<TData>(
    config as ContentTypeConfig<TData>,
    slug,
    contentDirectory,
  ).catch(() => undefined);
  const previousData =
    borrowedFieldsOf(config as ContentTypeConfig).length > 0
      ? stored
      : undefined;

  // 1. Delete from filesystem (including uploads)
  const deletedPaths = await deleteContentFromFilesystem(
    config as ContentTypeConfig,
    slug,
    contentDirectory,
  );

  // 2. Remove from index
  await indexesOf(contentDirectory).batch(contentSpace(config), [
    { remove: indexKey },
    ...(stored ? [{ remove: indexKeyOf(config, slug, stored) }] : []),
  ]);

  // 3. Update pagination indexes. No `entry`, which is how phase 1 says
  //    "remove this item".
  const { pagination, aggregates } = await syncPaginationIndexes({
    config,
    contentDirectory,
    id: slug,
  });

  /*
   * 4. Cascade to dependents.
   *
   * `forget`, so nothing seeded earlier in this operation can vouch for an
   * item that is now off disk — resolution has to reach the missing file and
   * come back `undefined`.
   *
   * Dependents keep their reference field pointing at the dead slug. Only the
   * borrowed values leave the index: a list row stops showing a name that is
   * gone, while the record of what the item pointed at survives, which is the
   * only thing that could ever repair the link.
   */
  resolver.forget(config.contentType, slug);
  const { dependents } = await updateDependents({
    config,
    contentDirectory,
    slug,
    previousData,
    resolver,
  });

  // 5. Commit to git — unless the caller is batching (`commit: false`),
  //    in which case the paths go back to it instead.
  if (!commit) {
    return { pagination, aggregates, dependents, touchedPaths: deletedPaths };
  }
  const message = commitMessage || `Delete ${config.contentType}: ${slug}`;
  await commitContentChanges(message, author, deletedPaths, contentDirectory);

  return { pagination, aggregates, dependents };
}

export default deleteContent;
