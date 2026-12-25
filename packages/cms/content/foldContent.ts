import type { Key } from "lmdb";
import { getContentDirectory } from "../fs/getContentDirectory";
import { assertNoMergeInProgress, commitContentChanges } from "../git/commit";
import { withWriteLock } from "../git/writeLock";
import { syncPaginationItems } from "../pagination/syncContentItems";
import { getContentDatabase, removeFromIndex, writeToIndex } from "./database";
import {
  deleteContentFromFilesystem,
  getUploadInfo,
  readContentFromFilesystem,
  writeContentToFilesystem,
} from "./filesystem";
import { formerSlugsOf, nextFormerSlugs, withFormerSlugs } from "./formerSlugs";
import { createReferenceResolver, resolveReferences } from "./references";
import type {
  ContentTypeConfig,
  ContentWriteResult,
  FileUploadData,
  UpdateContentOptions,
  UploadSpec,
} from "./types";
import { defaultUpdateUploadsProcessor } from "./updateContent";
import { updateDependents } from "./updateDependents";

export interface FoldContentOptions<
  TData = Record<string, unknown>,
  TIndexValue = unknown,
  TKey extends Key = Key,
> {
  config: ContentTypeConfig<TData, TIndexValue, TKey>;
  /** The item that stays. */
  slug: string;
  /** The item that goes: everything that named it names `slug` instead. */
  foldSlug: string;
  /** The kept item's record, whole, as it should read afterwards. */
  data: TData;
  uploads?: Record<string, UploadSpec>;
  contentDirectory?: string;
  author?: { name: string; email: string };
  commitMessage?: string;
  /** `false`: no commit, the paths come back (`UpdateContentOptions.commit`). */
  commit?: boolean;
  /**
   * What names the item by slug outside the engine (`onRename`'s hook):
   * called with `previousSlug` the folded item's and `slug` the kept one's.
   */
  onRename?: UpdateContentOptions<TData, TIndexValue, TKey>["onRename"];
}

/**
 * Fold one item into another of its type: the folded one is deleted, and
 * everything that pointed at it points at the kept one, in one write and one
 * commit.
 *
 * To whatever names an item by slug this is a rename onto a slug that is
 * already taken, which `updateContent` refuses for good reason. So it is a
 * seat of its own, and does what a rename does:
 *
 * - the dependents (`referencedBy`) are rewritten and their indexes brought
 *   in step, the kept item's own links to the folded one included;
 * - for a type that keeps former slugs, the folded item's slug and its own
 *   former ones become the kept item's, so every old address still lands;
 * - `onRename` follows for state outside the engine.
 *
 * And what a delete does: the folded item's files, uploads and index entry
 * go. `data` is the kept item's record as the caller wants it — what to carry
 * over from the folded one is the caller's to decide, not the engine's.
 */
export async function foldContent<TData, TIndexValue, TKey extends Key>(
  options: FoldContentOptions<TData, TIndexValue, TKey>,
): Promise<ContentWriteResult> {
  const { config, slug, foldSlug } = options;
  if (slug === foldSlug) {
    throw new Error(`${config.contentType}/${slug}: cannot fold into itself`);
  }
  const contentDirectory = options.contentDirectory || getContentDirectory();
  return withWriteLock(
    contentDirectory,
    `fold ${config.contentType}/${foldSlug} into ${slug}`,
    async () => {
      await assertNoMergeInProgress(contentDirectory);
      return foldLocked({ ...options, contentDirectory });
    },
  );
}

async function foldLocked<TData, TIndexValue, TKey extends Key>({
  config,
  slug,
  foldSlug,
  data: given,
  uploads,
  contentDirectory,
  author,
  commitMessage,
  commit = true,
  onRename,
}: FoldContentOptions<TData, TIndexValue, TKey> & {
  contentDirectory: string;
}): Promise<ContentWriteResult> {
  const anyConfig = config as unknown as ContentTypeConfig;
  const read = (one: string) =>
    readContentFromFilesystem<TData>(
      config as ContentTypeConfig<TData>,
      one,
      contentDirectory,
    );
  /* Both must be readable: a fold of something missing has nothing to do, and
   * one over a broken file would lose what is in it. */
  const kept = await read(slug);
  const folded = await read(foldSlug);
  const touchedPaths: string[] = [];

  /* 1. The kept item's uploads first: a file that can't be written fails
   *    here, with nothing deleted yet. */
  if (uploads) {
    const resolved: Record<string, FileUploadData | undefined> = {};
    for (const [field, spec] of Object.entries(uploads)) {
      resolved[field] = await getUploadInfo(spec);
    }
    touchedPaths.push(
      ...(await defaultUpdateUploadsProcessor(
        anyConfig,
        slug,
        resolved,
        contentDirectory,
        slug,
        uploads,
      )),
    );
  }

  // 2. The kept record, with the folded item's addresses.
  const data = config.formerSlugs
    ? withFormerSlugs(
        given,
        nextFormerSlugs([...formerSlugsOf(kept), ...formerSlugsOf(folded)], {
          from: foldSlug,
          to: slug,
        }),
      )
    : given;
  touchedPaths.push(
    await writeContentToFilesystem(
      config as ContentTypeConfig<TData>,
      slug,
      data,
      contentDirectory,
    ),
  );

  // 3. The folded item's files and uploads.
  touchedPaths.push(
    ...(await deleteContentFromFilesystem(
      anyConfig,
      foldSlug,
      contentDirectory,
    )),
  );

  // 4. The type's own index, then what is derived from it, in one pass.
  const resolver = createReferenceResolver(contentDirectory);
  const refs = await resolveReferences({ config, data, resolver });
  const key = config.buildIndexKey(slug, data);
  const value = config.buildIndexValue(data, refs);
  const db = getContentDatabase<TIndexValue, TKey>(anyConfig, contentDirectory);
  const keptKey = config.buildIndexKey(slug, kept);
  if (JSON.stringify(keptKey) !== JSON.stringify(key)) {
    await removeFromIndex(db, keptKey);
  }
  await removeFromIndex(db, config.buildIndexKey(foldSlug, folded));
  await writeToIndex(db, key, value);
  const { pagination, aggregates } = await syncPaginationItems({
    config,
    contentDirectory,
    items: [{ id: foldSlug }, { id: slug, entry: { key, value } }],
  });

  /*
   * 5. The dependents, twice: those of the folded item, as a rename of it
   *    would move them; then those the kept item already had, which borrow
   *    whatever it took over (a photo). The second does nothing when no
   *    borrowed field changed.
   */
  resolver.forget(config.contentType, foldSlug);
  resolver.seed(config.contentType, slug, data);
  const moved = await updateDependents({
    config,
    contentDirectory,
    slug,
    previousSlug: foldSlug,
    previousData: folded,
    data,
    resolver,
  });
  const own = await updateDependents({
    config,
    contentDirectory,
    slug,
    previousData: kept,
    data,
    resolver,
  });
  touchedPaths.push(...moved.touchedPaths, ...own.touchedPaths);

  /* 6. Outside the engine; never fatal, as `updateContent`'s 6b says why. */
  const warnings: string[] = [];
  const warn = (message: string) => {
    console.warn(`${config.contentType}/${slug}: ${message}`);
    warnings.push(message);
  };
  let renamePaths: string[] | undefined;
  if (onRename) {
    try {
      renamePaths = await onRename({
        contentDirectory,
        previousSlug: foldSlug,
        slug,
        warn,
      });
      touchedPaths.push(...renamePaths);
    } catch (error) {
      warn(
        `The fold's follow-through outside the content types failed, so it is not in this commit: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  const result: ContentWriteResult = {
    pagination,
    aggregates,
    dependents: [...moved.dependents, ...own.dependents],
    ...(renamePaths ? { renamePaths } : {}),
    ...(warnings.length > 0 ? { warnings } : {}),
  };
  if (!commit) return { ...result, touchedPaths };
  await commitContentChanges(
    commitMessage || `Fold ${config.contentType}: ${foldSlug} into ${slug}`,
    author,
    touchedPaths,
    contentDirectory,
  );
  return result;
}

export default foldContent;
