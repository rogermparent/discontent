/**
 * The write path's half of former slugs (`formerSlugs.ts`): the guard a
 * create or a rename passes, and taking a reused slug off the item that
 * held it. Both run inside the write's lock, from `createContent` and
 * `updateContent`.
 */
import type { SyncPaginationItem } from "../pagination/types";
import { contentSpace, indexesOf } from "../store/indexes";
import { indexKeyOf } from "./drafts";
import { FormerSlugConflictError } from "./errors";
import {
  assertWritable,
  readContentFromFilesystem,
  writeContentToFilesystem,
} from "./filesystem";
import { formerSlugOwner } from "./formerSlugOwner";
import {
  formerSlugsOf,
  nextFormerSlugs,
  withFormerSlugs,
} from "./formerSlugs";
import { resolveReferences, type ReferenceResolver } from "./references";
import type { AnyContentTypeConfig, ContentTypeConfig } from "./types";

/**
 * Whether `slug` may be taken by a create (no `self`) or by `self`'s rename.
 * Returns the item to take it from when the write reuses it, `undefined`
 * when it is nobody's former slug (or `self`'s own, a rename back), and
 * throws `FormerSlugConflictError` when it is another item's and the write
 * did not say `reuse`. Writes nothing.
 */
export async function claimSlug(
  config: AnyContentTypeConfig,
  slug: string,
  {
    self,
    reuse,
    contentDirectory,
  }: { self?: string; reuse?: boolean; contentDirectory: string },
): Promise<string | undefined> {
  if (!config.formerSlugs) return undefined;
  const owner = await formerSlugOwner(config, slug, contentDirectory);
  if (!owner || owner === self) return undefined;
  if (!reuse) {
    throw new FormerSlugConflictError(slug, owner, config.contentType);
  }
  /* The slug comes off that item later in this write, so it has to be able to. */
  await assertWritable(config as ContentTypeConfig, owner, contentDirectory);
  return owner;
}

/**
 * Take `slug` off `owner`'s former slugs: its data file and its index entry.
 * The caller syncs the returned entry's pagination and aggregates with its
 * own (one pass) and commits `path` with its own write.
 */
export async function releaseFormerSlug(
  config: AnyContentTypeConfig,
  owner: string,
  slug: string,
  contentDirectory: string,
  resolver: ReferenceResolver,
): Promise<{ path: string; item: SyncPaginationItem }> {
  const typed = config as ContentTypeConfig;
  const stored = await readContentFromFilesystem<Record<string, unknown>>(
    typed,
    owner,
    contentDirectory,
  );
  const data = withFormerSlugs(
    stored,
    nextFormerSlugs(formerSlugsOf(stored), { release: slug }),
  );
  const path = await writeContentToFilesystem(
    typed,
    owner,
    data,
    contentDirectory,
  );
  const refs = await resolveReferences({ config: typed, data, resolver });
  const key = indexKeyOf(typed, owner, data);
  const value = typed.buildIndexValue(data, refs);
  await indexesOf(contentDirectory).batch(contentSpace(typed), [
    { put: key, value },
  ]);
  return { path, item: { id: owner, entry: { key, value } } };
}
