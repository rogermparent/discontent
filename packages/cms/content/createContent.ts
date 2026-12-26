import type { Key } from "../store/types";
import { exists } from "fs-extra";
import { getContentDirectory } from "../fs/getContentDirectory";
import { SlugConflictError } from "./errors";
import { assertNoMergeInProgress, commitContentChanges } from "../git/commit";
import { allOrNothing } from "../git/journal";
import { withWriteLock } from "../git/writeLock";
import { contentSpace, indexesOf } from "../store/indexes";
import {
  assertWritable,
  getContentItemDirectory,
  getUploadInfo,
  processUploadChanges,
  writeContentToFilesystem,
} from "./filesystem";
import { syncPaginationItems } from "../pagination/syncContentItems";
import type { SyncPaginationItem } from "../pagination/types";
import { withFormerSlugs } from "./formerSlugs";
import { claimSlug, releaseFormerSlug } from "./formerSlugWrite";
import { createReferenceResolver, resolveReferences } from "./references";
import { recordToStore } from "./schema";
import { runAlongside, undoAlongside } from "./alongside";
import { updateDependents } from "./updateDependents";
import type {
  AnyContentTypeConfig,
  ContentTypeConfig,
  ContentWriteResult,
  CreateContentOptions,
  FileUploadData,
} from "./types";

export { SlugConflictError };

/**
 * Default upload processor for creating content.
 * Processes each upload field by writing new files.
 */
export async function defaultCreateUploadsProcessor(
  config: ContentTypeConfig,
  slug: string,
  uploads: Record<string, FileUploadData | undefined>,
  contentDirectory: string,
): Promise<string[]> {
  const paths: string[] = [];
  for (const [, uploadData] of Object.entries(uploads)) {
    const uploadPaths = await processUploadChanges(
      config,
      slug,
      uploadData,
      undefined, // No existing file for create
      contentDirectory,
    );
    paths.push(...uploadPaths);
  }
  return paths;
}

/**
 * Create new content in the filesystem and index
 *
 * This function orchestrates the full content creation process:
 * 1. Processes any file uploads
 * 2. Writes the data file to the filesystem
 * 3. Adds an entry to the LMDB index
 * 4. Brings any declared pagination indexes back in step
 * 5. Brings any content that borrows fields from this item back in step
 * 6. Commits the changes to git (or, with `commit: false`, returns their paths)
 *
 * All of it or none of it, in a git repository: a step that fails, the commit
 * included, puts back what the others did (`git/journal.ts`).
 *
 * @example
 * ```ts
 * await createContent({
 *   config: recipeConfig,
 *   slug: "chocolate-cake",
 *   data: { name: "Chocolate Cake", date: Date.now(), ... },
 *   author: { name: "user@example.com", email: "user@example.com" },
 *   uploads: {
 *     image: { file: imageFile },
 *     video: { file: videoFile },
 *   },
 * });
 * ```
 */
export async function createContent<TData, TIndexValue, TKey extends Key>(
  options: CreateContentOptions<TData, TIndexValue, TKey>,
): Promise<ContentWriteResult> {
  /*
   * The whole write — the slug check, files, indexes, pagination, dependents
   * and the commit — under the repository's write lock (epic 34, D6), so no
   * other writer's steps interleave with these and the check-then-write slug
   * test cannot race.
   */
  const contentDirectory = options.contentDirectory || getContentDirectory();
  return withWriteLock(
    contentDirectory,
    `create ${options.config.contentType}/${options.slug}`,
    async () => {
      await assertNoMergeInProgress(contentDirectory);
      return allOrNothing(contentDirectory, () =>
        createContentLocked({ ...options, contentDirectory }),
      );
    },
  );
}

async function createContentLocked<TData, TIndexValue, TKey extends Key>(
  options: CreateContentOptions<TData, TIndexValue, TKey>,
): Promise<ContentWriteResult> {
  const {
    config,
    slug,
    contentDirectory: providedContentDirectory,
    author,
    commitMessage,
    commit = true,
    uploads,
    uploadFetch,
    processUploads = defaultCreateUploadsProcessor,
    action,
  } = options;

  const contentDirectory = providedContentDirectory || getContentDirectory();
  const touchedPaths: string[] = [];

  // 0. Check for slug conflict
  if (action !== "overwrite") {
    const itemDir = getContentItemDirectory(
      config as ContentTypeConfig,
      slug,
      contentDirectory,
    );
    if (await exists(itemDir)) {
      throw new SlugConflictError(slug);
    }
  } else {
    await assertWritable(config as ContentTypeConfig, slug, contentDirectory);
  }
  /* The version it is stored under (`schema.ts`): refused here if newer. */
  const given = recordToStore(config, slug, options.data);

  /*
   * 0a. Another item's former slug is refused unless the write reuses it
   *     (`formerSlugs.ts`); a reuse takes it off that item below, in this
   *     commit. Checked before anything is written.
   */
  const releaseFrom = await claimSlug(config as AnyContentTypeConfig, slug, {
    reuse: options.reuseFormerSlug,
    contentDirectory,
  });

  /*
   * 0b. Records this write implies (slug refs), before the item: fatal, and
   *     taken back should anything after fail, so a failed write leaves
   *     neither. They join this write's commit.
   */
  const alongside = await runAlongside(
    options.alongside,
    contentDirectory,
    given,
  );
  /* A new item has no history of its own: a copy or an import of an old
   * one never inherits its former slugs. */
  const data = config.formerSlugs
    ? withFormerSlugs(alongside?.data ?? given, undefined)
    : (alongside?.data ?? given);
  touchedPaths.push(...(alongside?.paths ?? []));
  try {
    return await writeItem();
  } catch (error) {
    await undoAlongside(alongside, `${config.contentType}/${slug}`);
    throw error;
  }

  async function writeItem(): Promise<ContentWriteResult> {
  // 1. Process uploads
  if (uploads) {
    const resolvedUploads: Record<string, FileUploadData | undefined> = {};
    for (const [fieldName, spec] of Object.entries(uploads)) {
      resolvedUploads[fieldName] = await getUploadInfo(spec, uploadFetch);
    }
    const uploadPaths = await processUploads(
      config as ContentTypeConfig,
      slug,
      resolvedUploads,
      contentDirectory,
    );
    if (uploadPaths) {
      touchedPaths.push(...uploadPaths);
    }
  }

  // 2. Write to filesystem
  const dataFilePath = await writeContentToFilesystem(
    config as ContentTypeConfig<TData>,
    slug,
    data,
    contentDirectory,
  );
  touchedPaths.push(dataFilePath);

  // 3. Write to index
  //
  // One resolver for the whole operation. Module-global would serve values
  // from before the last write; per call would re-read the same target once
  // per dependent later on.
  const resolver = createReferenceResolver(contentDirectory);
  const refs = await resolveReferences({ config, data, resolver });
  const indexKey = config.buildIndexKey(slug, data);
  const indexValue = config.buildIndexValue(data, refs);
  await indexesOf(contentDirectory).batch(contentSpace(config), [
    { put: indexKey, value: indexValue },
  ]);

  // 3b. A reused former slug comes off the item that held it.
  const released = releaseFrom
    ? await releaseFormerSlug(
        config as AnyContentTypeConfig,
        releaseFrom,
        slug,
        contentDirectory,
        resolver,
      )
    : undefined;
  if (released) touchedPaths.push(released.path);

  // 4. Update pagination indexes (and the released item's, in one pass)
  const { pagination, aggregates } = await syncPaginationItems({
    config,
    contentDirectory,
    items: [
      { id: slug, entry: { key: indexKey, value: indexValue } },
      ...(released ? [released.item as SyncPaginationItem<TIndexValue, TKey>] : []),
    ],
  });

  /*
   * 5. Bring dependents in step.
   *
   * A create fires this too: a dependent whose reference was dangling until
   * now resolves for the first time, so its borrowed values have to be filled
   * in. Seeding the resolver means the pass reads this item's data file zero
   * times however many dependents it has.
   */
  resolver.seed(config.contentType, slug, data);
  const { dependents, touchedPaths: dependentPaths } = await updateDependents({
    config,
    contentDirectory,
    slug,
    data,
    resolver,
  });
  touchedPaths.push(...dependentPaths);

  // 6. Commit to git — unless the caller is batching (`commit: false`),
  //    in which case the paths go back to it instead.
  if (!commit) {
    return {
      pagination,
      aggregates,
      dependents,
      touchedPaths,
    };
  }
  const message = commitMessage || `Add new ${config.contentType}: ${slug}`;
  await commitContentChanges(message, author, touchedPaths, contentDirectory);

  return { pagination, aggregates, dependents };
  }
}

export default createContent;
