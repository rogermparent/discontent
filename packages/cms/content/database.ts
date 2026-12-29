import type { RootDatabase } from "lmdb";
import { resolve } from "path";
import { getContentDirectory } from "../fs/getContentDirectory";
import { openCachedEnvironment } from "../lmdb/environmentCache";
import type { Key } from "../store/types";
import type { ContentTypeConfig } from "./types";

/**
 * Get the path to the LMDB index directory for a content type
 */
export function getIndexDirectory(
  /*
   * Only `indexDirectory` is read, and it does not depend on the generics —
   * but naming the whole `ContentTypeConfig` pins it to the *default*
   * instantiation, so passing a real typed config is a variance error. Same
   * narrowing, and for the same reason, as `getUploadsDirectory`.
   */
  config: Pick<ContentTypeConfig, "indexDirectory">,
  contentDirectory?: string,
): string {
  const baseDir = contentDirectory || getContentDirectory();
  return resolve(baseDir, config.indexDirectory);
}

/**
 * One content type's index as its LMDB environment, for a test or a measuring
 * script. The engine doesn't use it: it reads and writes through `indexesOf`
 * (`store/indexes.ts`), which may not be LMDB at all.
 *
 * The key type is flexible to support different content types (can be string, number, array, etc.)
 *
 * Cached per process (F1), which is what makes a static export stop mapping and
 * unmapping the same file once per `generateStaticParams` and once per rendered
 * page. The environment is therefore *shared*: no caller may close it, because
 * a close hands every later reader in the process a closed environment. Tests
 * that build an index under a tmpdir use `closeCachedEnvironments`.
 */
export function getContentDatabase<
  TIndexValue = unknown,
  TKey extends Key = Key,
>(
  config: Pick<ContentTypeConfig, "indexDirectory">,
  contentDirectory?: string,
): RootDatabase<TIndexValue, TKey> {
  return openCachedEnvironment<TIndexValue, TKey>(
    getIndexDirectory(config, contentDirectory),
  );
}

/**
 * Write an entry to the content index
 */
export async function writeToIndex<
  TIndexValue = unknown,
  TKey extends Key = Key,
>(
  db: RootDatabase<TIndexValue, TKey>,
  key: TKey,
  value: TIndexValue,
): Promise<void> {
  await db.put(key, value);
}

/**
 * Remove an entry from the content index
 */
export async function removeFromIndex<
  TIndexValue = unknown,
  TKey extends Key = Key,
>(db: RootDatabase<TIndexValue, TKey>, key: TKey): Promise<void> {
  await db.remove(key);
}

/**
 * Get the total count of entries in the index
 */
export function getIndexCount<TIndexValue = unknown, TKey extends Key = Key>(
  db: RootDatabase<TIndexValue, TKey>,
): number {
  return db.getCount();
}
