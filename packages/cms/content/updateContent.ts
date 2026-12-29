import type { IndexOp, Key } from "../store/types";
import { getContentDirectory } from "../fs/getContentDirectory";
import { assertNoMergeInProgress, commitContentChanges } from "../git/commit";
import { allOrNothing } from "../git/journal";
import { withWriteLock } from "../git/writeLock";
import { contentSpace, indexesOf } from "../store/indexes";
import {
  assertWritable,
  getUploadInfo,
  processUploadChanges,
  readContentFromFilesystem,
  renameContentDirectory,
  writeContentToFilesystem,
} from "./filesystem";
import { syncPaginationItems } from "../pagination/syncContentItems";
import type { SyncPaginationItem } from "../pagination/types";
import { formerSlugsOf, nextFormerSlugs, withFormerSlugs } from "./formerSlugs";
import { claimSlug, releaseFormerSlug } from "./formerSlugWrite";
import type {
  AnyContentTypeConfig,
  ContentTypeConfig,
  ContentWriteResult,
  FileUploadData,
  UpdateContentOptions,
  UploadSpec,
} from "./types";
import {
  borrowedFieldsOf,
  createReferenceResolver,
  resolveReferences,
} from "./references";
import { RecordUpgradeError } from "./errors";
import { indexKeyOf } from "./drafts";
import { recordToStore } from "./schema";
import { runAlongside, undoAlongside } from "./alongside";
import { updateDependents } from "./updateDependents";
import { assertVersion } from "./expectVersion";

/**
 * Default upload processor for updating content.
 * Handles directory renames, removes old files, and writes new files.
 */
export async function defaultUpdateUploadsProcessor(
  config: ContentTypeConfig,
  /* Uploads are processed at the *current* slug, before any rename. */
  _slug: string,
  uploads: Record<string, FileUploadData | undefined>,
  contentDirectory: string,
  currentSlug: string,
  uploadSpecs: Record<string, UploadSpec>,
): Promise<string[]> {
  const paths: string[] = [];
  // Process uploads at current slug location before rename
  for (const [fieldName, uploadData] of Object.entries(uploads)) {
    const existingFile = uploadSpecs[fieldName]?.existingFile;
    const uploadPaths = await processUploadChanges(
      config,
      currentSlug,
      uploadData,
      existingFile,
      contentDirectory,
    );
    paths.push(...uploadPaths);
  }
  return paths;
}

/**
 * Update existing content in the filesystem and index
 *
 * This function orchestrates the full content update process:
 * 1. Processes any file uploads (at current slug location)
 * 2. Renames directories if slug changed
 * 3. Writes the data file to the filesystem
 * 4. Updates the LMDB index (removes old entry if key changed, writes new)
 * 5. Brings any declared pagination indexes back in step
 * 6. Brings content that borrows fields from this item back in step, including
 *    rewriting its slug references when the slug changed
 * 6b. On a rename, runs the caller's `onRename` for state outside the engine
 * 7. Commits the changes to git (or, with `commit: false`, returns their paths)
 *
 * All of it or none of it, as `createContent` is.
 *
 * @example
 * ```ts
 * await updateContent({
 *   config: recipeConfig,
 *   slug: "chocolate-cake-deluxe",
 *   currentSlug: "chocolate-cake",
 *   currentIndexKey: [1738438739783, "chocolate-cake"],
 *   data: { name: "Chocolate Cake Deluxe", date: 1738438739783, ... },
 *   author: { name: "user@example.com", email: "user@example.com" },
 *   uploads: {
 *     image: { file: newImageFile, existingFile: "old-image.jpg" },
 *   },
 * });
 * ```
 */
export async function updateContent<TData, TIndexValue, TKey extends Key>(
  options: UpdateContentOptions<TData, TIndexValue, TKey>,
): Promise<ContentWriteResult> {
  /* The whole write under the write lock — see `createContent`. */
  const contentDirectory = options.contentDirectory || getContentDirectory();
  return withWriteLock(
    contentDirectory,
    `update ${options.config.contentType}/${options.currentSlug}`,
    async () => {
      await assertNoMergeInProgress(contentDirectory);
      await assertWritable(
        options.config as ContentTypeConfig,
        options.currentSlug,
        contentDirectory,
      );
      /* The version guard first of all: a refused write has touched nothing. */
      await assertVersion(
        options.config,
        options.currentSlug,
        options.expectVersion,
        contentDirectory,
      );
      return allOrNothing(contentDirectory, () =>
        updateContentLocked({ ...options, contentDirectory }),
      );
    },
  );
}

async function updateContentLocked<TData, TIndexValue, TKey extends Key>(
  options: UpdateContentOptions<TData, TIndexValue, TKey>,
): Promise<ContentWriteResult> {
  const {
    config,
    slug,
    currentSlug,
    currentIndexKey,
    contentDirectory: providedContentDirectory,
    author,
    commitMessage,
    commit = true,
    uploads,
    uploadFetch,
    processUploads,
  } = options;

  const contentDirectory = providedContentDirectory || getContentDirectory();
  const willRename = currentSlug !== slug;
  const touchedPaths: string[] = [];

  /*
   * 0. Read what this item looks like now, while it is still readable —
   *    before the rename moves it and before step 3 overwrites it — for the
   *    fields other types borrow (step 6), its former slugs (0a) and the key
   *    it is indexed under (step 4). A missing item reads as `undefined`:
   *    "every borrowed field changed" over-invalidates rather than going
   *    stale. An unreadable one does too, and is said.
   */
  const stored = await readContentFromFilesystem<TData>(
    config as ContentTypeConfig<TData>,
    currentSlug,
    contentDirectory,
  ).catch((error: unknown) => {
    /* It is there and readable: a bad step must not cost the record. */
    if (error instanceof RecordUpgradeError) throw error;
    if ((error as { code?: unknown })?.code !== "ENOENT") {
      console.warn(
        `${config.contentType}/${currentSlug}: could not read the stored item (${error instanceof Error ? error.message : String(error)}); ${config.formerSlugs ? "its former slugs are not kept by this write" : "this write replaces it"}`,
      );
    }
    return undefined;
  });
  const previousData =
    borrowedFieldsOf(config as ContentTypeConfig).length > 0
      ? stored
      : undefined;

  /* The version it is stored under (`schema.ts`): refused here if newer. */
  const given = recordToStore(config, slug, options.data);

  /*
   * 0a. Former slugs (`formerSlugs.ts`), for a type that keeps them: a rename
   *     onto another item's former slug is refused unless the write reuses
   *     it — checked before anything is written — and the stored list is
   *     carried, whatever the caller sent, with the slug this rename leaves
   *     appended.
   */
  let releaseFrom: string | undefined;
  let formerSlugs: string[] | undefined;
  if (config.formerSlugs) {
    if (willRename) {
      releaseFrom = await claimSlug(config as AnyContentTypeConfig, slug, {
        self: currentSlug,
        reuse: options.reuseFormerSlug,
        contentDirectory,
      });
    }
    formerSlugs = nextFormerSlugs(formerSlugsOf(stored), {
      ...(willRename ? { from: currentSlug } : {}),
      to: slug,
    });
  }

  /*
   * 0b. Records this write implies (slug refs), before the item — see
   *     `createContent`: fatal, taken back should anything after fail, and
   *     in this write's commit.
   */
  const alongside = await runAlongside(
    options.alongside,
    contentDirectory,
    given,
  );
  const data = config.formerSlugs
    ? withFormerSlugs(alongside?.data ?? given, formerSlugs)
    : (alongside?.data ?? given);
  touchedPaths.push(...(alongside?.paths ?? []));
  try {
    return await writeItem();
  } catch (error) {
    await undoAlongside(alongside, `${config.contentType}/${slug}`);
    throw error;
  }

  async function writeItem(): Promise<ContentWriteResult> {
  // 1. Process uploads at current slug location (before rename)
  if (uploads) {
    const resolvedUploads: Record<string, FileUploadData | undefined> = {};
    for (const [fieldName, spec] of Object.entries(uploads)) {
      resolvedUploads[fieldName] = await getUploadInfo(spec, uploadFetch);
    }

    const uploadProcessor = processUploads || defaultUpdateUploadsProcessor;
    const uploadPaths = await uploadProcessor(
      config as ContentTypeConfig,
      slug,
      resolvedUploads,
      contentDirectory,
      currentSlug,
      uploads,
    );
    if (uploadPaths) {
      touchedPaths.push(...uploadPaths);
    }
  }

  // 2. Rename directories if slug changed
  if (willRename) {
    const renamePaths = await renameContentDirectory(
      config as ContentTypeConfig,
      currentSlug,
      slug,
      contentDirectory,
    );
    touchedPaths.push(...renamePaths);
  }

  // 3. Write to filesystem
  const dataFilePath = await writeContentToFilesystem(
    config as ContentTypeConfig<TData>,
    slug,
    data,
    contentDirectory,
  );
  touchedPaths.push(dataFilePath);

  // 4. Update index (see `createContent` on the resolver's scope)
  const resolver = createReferenceResolver(contentDirectory);
  const refs = await resolveReferences({ config, data, resolver });
  const newIndexKey = indexKeyOf(config, slug, data);
  const indexValue = config.buildIndexValue(data, refs);
  /*
   * The entries this item leaves: the one the caller read it under, and the
   * one the stored item is filed under, which is another when something moved
   * its date in between. (Stringified to compare: keys are arrays.)
   * They leave in the batch that writes the new one, so no reader finds the
   * item twice, or not at all.
   */
  const moves: IndexOp[] = [];
  for (const oldKey of [
    currentIndexKey,
    ...(stored ? [indexKeyOf(config, currentSlug, stored)] : []),
  ]) {
    if (JSON.stringify(newIndexKey) !== JSON.stringify(oldKey)) {
      moves.push({ remove: oldKey });
    }
  }

  await indexesOf(contentDirectory).batch(contentSpace(config), [
    ...moves,
    { put: newIndexKey, value: indexValue },
  ]);

  // 4b. A reused former slug comes off the item that held it.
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

  // 5. Update pagination indexes (and the released item's, in one pass)
  const { pagination, aggregates } = await syncPaginationItems({
    config,
    contentDirectory,
    items: [
      {
        id: slug,
        previousId: willRename ? currentSlug : undefined,
        entry: { key: newIndexKey, value: indexValue },
      },
      ...(released
        ? [released.item as SyncPaginationItem<TIndexValue, TKey>]
        : []),
    ],
  });

  /*
   * 6. Bring dependents in step.
   *
   * This replaces both halves of what used to be here: an `updateReferences`
   * pass that rewrote the referencing type's slugs, and a forced full
   * pagination rebuild of that type to cover the index writes it made behind
   * pagination's back (F15). One pass does both, reading each dependent's data
   * file once and reporting exactly the pages that moved.
   *
   * It also fires for writes the old code did not notice at all — any change
   * to a field a dependent borrows, rename or not.
   */
  resolver.seed(config.contentType, slug, data);
  const { dependents, touchedPaths: dependentPaths } = await updateDependents({
    config,
    contentDirectory,
    slug,
    previousSlug: willRename ? currentSlug : undefined,
    previousData,
    data,
    resolver,
  });
  touchedPaths.push(...dependentPaths);

  /*
   * 6b. What the engine does not own that names the item by slug (52b) —
   *     inside the lock, so it lands in this commit and nothing writes in
   *     between.
   */
  let renamePaths: string[] | undefined;
  const warnings: string[] = [];
  const warn = (message: string) => {
    console.warn(`${config.contentType}/${slug}: ${message}`);
    warnings.push(message);
  };
  if (willRename && options.onRename) {
    /*
     * Never fatal (Db6): the rename is what was asked for, so a hook that
     * throws becomes a warning and the write commits without it. Whatever the
     * hook wrote through `atomicWrite` before it threw is put back.
     */
    const { onRename } = options;
    try {
      renamePaths = await allOrNothing(contentDirectory, () =>
        onRename({
          contentDirectory,
          previousSlug: currentSlug,
          slug,
          warn,
        }),
      );
      touchedPaths.push(...renamePaths);
    } catch (error) {
      warn(
        `The rename's follow-through outside the content types failed, so it is not in this commit: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  const renameResult = {
    ...(renamePaths ? { renamePaths } : {}),
    ...(warnings.length > 0 ? { warnings } : {}),
  };

  // 7. Commit to git — unless the caller is batching (`commit: false`),
  //    in which case the paths go back to it instead.
  if (!commit) {
    return {
      pagination,
      aggregates,
      dependents,
      touchedPaths,
      ...renameResult,
    };
  }
  const message = commitMessage || `Update ${config.contentType}: ${slug}`;
  await commitContentChanges(message, author, touchedPaths, contentDirectory);

  return { pagination, aggregates, dependents, ...renameResult };
  }
}

export default updateContent;
