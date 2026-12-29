import type { Key } from "../store/types";
import { indexesOf, paginationSpace } from "../store/indexes";
import { PAGED, SORTED } from "./database";
import type { PaginationIndexOptions } from "./types";

/**
 * Every id in the index, in ascending sort order.
 *
 * A keys-only walk: the sorted keyspace *is* the id list, so listing slugs for
 * `generateStaticParams` costs no value deserialization at all, where reading
 * the content index deserializes the whole corpus to throw all of it away.
 */
export async function readAllIds<TIndexValue, TKey extends Key, TItem>(
  options: PaginationIndexOptions<TIndexValue, TKey, TItem>,
): Promise<string[]> {
  const { config, paginationConfig, contentDirectory } = options;
  /* An unbuilt index reads as empty and stays unbuilt (F30). */
  const keys = await indexesOf(contentDirectory).keys<Key[]>(
    paginationSpace(config, paginationConfig),
    { start: [SORTED], end: [PAGED] },
  );
  return keys.map((key) => String(key[key.length - 1]));
}

export default readAllIds;
