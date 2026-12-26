import { indexesOf, paginationSpace, updateSpace } from "../store/indexes";
import type { IndexOp, IndexStore, Key } from "../store/types";
import { LOOKUP, getId, sortedKey } from "./database";
import { hashValue } from "./hash";
import type {
  PaginationEntry,
  PaginationIndexConfig,
  PaginationLookup,
  SortedEntryValue,
  WriteSortedEntryOptions,
} from "./types";

/**
 * Projects one entry and computes its fingerprint.
 *
 * Both happen here, at write time, so the pagination pass is pure data
 * movement: it never calls back into the content type's config.
 */
export function projectEntry<TIndexValue, TKey extends Key, TItem>(
  paginationConfig: PaginationIndexConfig<TIndexValue, TKey, TItem>,
  entry: PaginationEntry<TIndexValue, TKey>,
): SortedEntryValue<TItem> {
  const item = paginationConfig.project
    ? paginationConfig.project(entry)
    : (entry.value as unknown as TItem);
  const fingerprint = paginationConfig.fingerprint
    ? paginationConfig.fingerprint(item)
    : item;
  return { item, fingerprint: hashValue(fingerprint) };
}

/** One item to bring one index in step with: no `entry` removes it. */
export interface SortedEntryItem<TIndexValue, TKey extends Key> {
  id: string;
  entry?: { key: TKey; value: TIndexValue };
}

/**
 * Phase 1: what to write so that an index has each item's sorted entry and its
 * lookup, moved or removed as needed. No page is computed — that is phase 2's
 * job.
 *
 * `lookups` answers what the index holds for an id, and is kept in step as the
 * items go by, so an id that comes twice sees what the first one left. An
 * index about to be rewritten whole starts from an empty one.
 */
export function sortedEntryOps<TIndexValue, TKey extends Key, TItem>(
  paginationConfig: PaginationIndexConfig<TIndexValue, TKey, TItem>,
  items: Iterable<SortedEntryItem<TIndexValue, TKey>>,
  lookups: Map<string, PaginationLookup | undefined>,
): IndexOp[] {
  const ops: IndexOp[] = [];
  for (const { id, entry } of items) {
    const previous = lookups.get(id);
    const included =
      entry !== undefined &&
      (!paginationConfig.filter ||
        paginationConfig.filter({ key: entry.key, value: entry.value, id }));

    if (!included) {
      if (previous) {
        ops.push(
          { remove: sortedKey(previous.sortKey, id) },
          { remove: [LOOKUP, id] },
        );
        lookups.delete(id);
      }
      continue;
    }

    const fullEntry: PaginationEntry<TIndexValue, TKey> = {
      key: entry.key,
      value: entry.value,
      id,
    };
    const rawSortKey = paginationConfig.key(fullEntry);
    const sortKey: Key[] = Array.isArray(rawSortKey)
      ? rawSortKey
      : [rawSortKey];

    if (
      previous &&
      JSON.stringify(previous.sortKey) !== JSON.stringify(sortKey)
    ) {
      ops.push({ remove: sortedKey(previous.sortKey, id) });
    }

    /*
     * The stored `pageIndex` is carried forward rather than cleared. It is
     * only ever a hint — phase 2 recomputes it — but keeping it means a lookup
     * stays answerable between the two phases.
     */
    const lookup: PaginationLookup = {
      sortKey,
      pageIndex: previous?.pageIndex,
    };
    ops.push(
      {
        put: sortedKey(sortKey, id),
        value: projectEntry(paginationConfig, fullEntry),
      },
      { put: [LOOKUP, id], value: lookup },
    );
    lookups.set(id, lookup);
  }
  return ops;
}

/** Phase 1 for several items of one index, in one batch. */
export async function writeSortedEntries<TIndexValue, TKey extends Key, TItem>(
  indexes: IndexStore,
  space: string,
  paginationConfig: PaginationIndexConfig<TIndexValue, TKey, TItem>,
  items: readonly SortedEntryItem<TIndexValue, TKey>[],
): Promise<void> {
  await updateSpace(indexes, space, async () => {
    const lookups = new Map<string, PaginationLookup | undefined>();
    for (const { id } of items) {
      lookups.set(id, await indexes.get<PaginationLookup>(space, [LOOKUP, id]));
    }
    return {
      ops: sortedEntryOps(paginationConfig, items, lookups),
      result: undefined,
    };
  });
}

/**
 * Phase 1 for one item against one index.
 *
 * @example
 * ```ts
 * await writeSortedEntry({
 *   config: recipeConfig,
 *   paginationConfig: recipesByDate,
 *   id: "chocolate-cake",
 *   entry: { key: [1738438739783, "chocolate-cake"], value: indexValue },
 * });
 * ```
 */
export async function writeSortedEntry<TIndexValue, TKey extends Key, TItem>(
  options: WriteSortedEntryOptions<TIndexValue, TKey, TItem>,
): Promise<void> {
  const { config, paginationConfig, contentDirectory, id, entry } = options;
  await writeSortedEntries(
    indexesOf(contentDirectory),
    paginationSpace(config, paginationConfig),
    paginationConfig,
    [{ id, entry }],
  );
}

export { getId };
export default writeSortedEntry;
