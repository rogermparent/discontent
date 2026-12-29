import { getContentDirectory } from "../fs/getContentDirectory";
import { assertNoMergeInProgress, commitContentChanges } from "../git/commit";
import { withWriteLock } from "../git/writeLock";
import { deleteContent } from "./deleteContent";
import {
  readContentFromFilesystem,
  writeContentToFilesystem,
} from "./filesystem";
import { formerSlugsOf, nextFormerSlugs, withFormerSlugs } from "./formerSlugs";
import { indexKeyOf } from "./drafts";
import { createReferenceResolver } from "./references";
import type {
  ContentTypeConfig,
  ContentWriteResult,
  UpdateContentOptions,
  UploadSpec,
} from "./types";
import { updateContent } from "./updateContent";
import { updateDependents } from "./updateDependents";

/** Whatever a type may be filed under. */
type Key = ReturnType<ContentTypeConfig["buildIndexKey"]>;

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
 * The rest it leaves to the two seats that know how: `updateContent` saves the
 * kept item and `deleteContent` takes the folded one away. `data` is the kept
 * item's record as the caller wants it: what to carry over from the folded one
 * is the caller's to decide, not the engine's.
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
  const store = (one: string, record: TData) =>
    writeContentToFilesystem(
      config as ContentTypeConfig<TData>,
      one,
      record,
      contentDirectory,
    );
  const shared = { config, contentDirectory, author, commit: false as const };

  /* 1. The folded item as it is: one that can't be written can't be folded
   *    either, and says so here, before anything has changed. */
  await store(foldSlug, folded);

  /*
   * 2. The kept item. An update keeps the former slugs that are stored,
   *    whatever it is given, so the folded item's addresses are stored first.
   *    It goes before the delete: a file it can't write (an upload) stops the
   *    fold with nothing gone.
   */
  if (config.formerSlugs) {
    await store(
      slug,
      withFormerSlugs(
        kept,
        nextFormerSlugs([...formerSlugsOf(kept), ...formerSlugsOf(folded)], {
          from: foldSlug,
          to: slug,
        }),
      ),
    );
  }
  let updated: ContentWriteResult;
  try {
    updated = await updateContent({
      ...shared,
      slug,
      currentSlug: slug,
      currentIndexKey: indexKeyOf(config, slug, kept),
      data: given,
      uploads,
    });
  } catch (error) {
    await store(slug, kept);
    throw error;
  }

  // 3. The folded item goes.
  const deleted = await deleteContent({
    ...shared,
    slug: foldSlug,
    indexKey: indexKeyOf(config, foldSlug, folded),
  });

  // 4. What named it names the kept one, as a rename of it would have it.
  const moved = await updateDependents({
    config,
    contentDirectory,
    slug,
    previousSlug: foldSlug,
    previousData: folded,
    data: await read(slug),
    resolver: createReferenceResolver(contentDirectory),
  });
  const touchedPaths = [updated, deleted, moved].flatMap(
    (write) => write.touchedPaths ?? [],
  );

  /* 5. Outside the engine; never fatal, as `updateContent`'s 6b says why. */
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
    pagination: [...updated.pagination, ...deleted.pagination],
    aggregates: [...updated.aggregates, ...deleted.aggregates],
    dependents: [updated, deleted, moved].flatMap((write) => write.dependents),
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
