import type { Key } from "../store/types";
import { contentVersion } from "./contentVersion";
import { ContentChangedError, ContentGoneError } from "./errors";
import { formerSlugOwner } from "./formerSlugOwner";
import { readContentFileOrNull } from "./readContentFile";
import type { AnyContentTypeConfig, ContentTypeConfig } from "./types";

/** Throw unless the item at `slug` is still the one at `version`. */
export async function assertVersion<TData, TIndexValue, TKey extends Key>(
  config: ContentTypeConfig<TData, TIndexValue, TKey>,
  slug: string,
  version: string | undefined,
  contentDirectory: string,
): Promise<void> {
  if (version === undefined) return;
  const stored = await readContentFileOrNull<TData, TIndexValue, TKey>({
    config,
    slug,
    contentDirectory,
  });
  if (!stored) throw new ContentGoneError(slug);
  const now = contentVersion(stored);
  if (now !== version) throw new ContentChangedError(slug, now, stored);
}

/**
 * Where the item a form was opened on is now: at `slug`, or, renamed since,
 * at the slug that keeps this one as a former slug. `ContentGoneError` when
 * it is at neither.
 */
export async function locateContent<TData, TIndexValue, TKey extends Key>(
  config: ContentTypeConfig<TData, TIndexValue, TKey>,
  slug: string,
  contentDirectory: string,
): Promise<string> {
  const read = (at: string) =>
    readContentFileOrNull<TData, TIndexValue, TKey>({
      config,
      slug: at,
      contentDirectory,
    });
  if (await read(slug)) return slug;
  const moved = await formerSlugOwner(
    config as unknown as AnyContentTypeConfig,
    slug,
    contentDirectory,
  );
  if (moved && (await read(moved))) return moved;
  throw new ContentGoneError(slug);
}
