/**
 * Drafts, for a content type that sets `drafts: true`: an item whose record
 * says `draft: true` is saved and versioned like any other, and nothing that
 * lists the type shows it until it is saved without it.
 *
 * It stays in the content index, filed where no list looks: under its own key
 * with `null, true` before it, beside the items that have no date (`LISTED`,
 * `store/indexes.ts`). So a list, a count, a page of a list, a tag or an
 * aggregate leaves drafts out without knowing of them, on every adapter, and
 * `readContentIndex({ drafts: true })` reads them and nothing else.
 */
import type { Key, KeyRange } from "../store/types";
import { readContentFromFilesystem } from "./filesystem";
import type { AnyContentTypeConfig, ContentTypeConfig } from "./types";

/** The keys `indexKeyOf` files drafts under, and no undated item's. */
export const DRAFTS: KeyRange = {
  start: [null, true],
  end: [null, -Number.MAX_VALUE],
};

/** Whether a record is a draft of its type: never, for one that has none. */
export function isDraft(
  config: Pick<AnyContentTypeConfig, "drafts">,
  data: unknown,
): boolean {
  return (
    config.drafts === true && (data as { draft?: unknown })?.draft === true
  );
}

/**
 * The key an item is filed under. For everything that writes the index:
 * `config.buildIndexKey` is only where the item goes once it is published.
 */
export function indexKeyOf<TData, TIndexValue, TKey extends Key>(
  config: ContentTypeConfig<TData, TIndexValue, TKey>,
  slug: string,
  data: TData,
): TKey {
  const key = config.buildIndexKey(slug, data);
  if (!isDraft(config, data)) return key;
  /* `null` for a part with no value: LMDB can't find the key it read back for
   * an `undefined` one, so that row could not be removed again. */
  const parts = (Array.isArray(key) ? key : [key]).map((part) => part ?? null);
  return [null, true, ...parts] as Key as TKey;
}

export function isDraftKey(key: Key): boolean {
  return Array.isArray(key) && key[0] === null && key[1] === true;
}

/** The key `config.buildIndexKey` gave, whichever way the item is filed. */
export function itemKey<TKey extends Key>(key: TKey): TKey {
  if (!isDraftKey(key)) return key;
  const own = (key as Key[]).slice(2);
  return (own.length === 1 ? own[0] : own) as TKey;
}

/**
 * A record for a page anyone can open: the record, or the error a missing one
 * gives (`ENOENT`), so a page that answers "not found" to that says the same
 * of a draft.
 */
export function publishedOnly<TData>(
  config: Pick<AnyContentTypeConfig, "contentType" | "drafts">,
  data: TData,
): TData {
  if (!isDraft(config, data)) return data;
  throw Object.assign(
    new Error(`This item of ${config.contentType} is not published.`),
    { code: "ENOENT" },
  );
}

/**
 * Whether a file under the uploads is a draft's. `path` is relative to the
 * content directory: `uploads/project/<slug>/uploads/cover.png`.
 */
export async function isDraftUpload(
  configs: readonly AnyContentTypeConfig[],
  path: string,
  contentDirectory: string,
): Promise<boolean> {
  for (const config of configs) {
    const folder = `${config.uploadsDirectory}/`;
    if (!config.drafts || !config.uploadsDirectory) continue;
    if (!path.startsWith(folder)) continue;
    const [slug] = path.slice(folder.length).split("/uploads/");
    const data = await readContentFromFilesystem(
      config as ContentTypeConfig,
      slug,
      contentDirectory,
    ).catch(() => undefined);
    if (isDraft(config, data)) return true;
  }
  return false;
}
