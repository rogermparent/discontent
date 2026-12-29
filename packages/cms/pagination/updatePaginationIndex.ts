import {
  LISTED,
  contentSpace,
  indexesOf,
  paginationSpace,
  updateSpace,
} from "../store/indexes";
import type { IndexOp, IndexStore, Key } from "../store/types";
import {
  LOOKUP,
  META,
  META_KEY,
  PAGED,
  PAGE_SUMMARY,
  SORTED,
  computeHeadPage,
  computeSpecHash,
  getId,
  pagedKey,
  pagedPageRange,
} from "./database";
import { hashValue } from "./hash";
import { sortedEntryOps } from "./writeSortedEntry";
import type {
  PageSummary,
  PaginationIndexConfig,
  PaginationLookup,
  PaginationMeta,
  PaginationUpdateResult,
  SortedEntryValue,
  UpdatePaginationIndexOptions,
} from "./types";

/**
 * The one seat where "which page does this item land on" is decided.
 *
 * Everything else — the keyspaces, the projection, the hashing, the diff — is
 * independent of the answer, so swapping in key buckets (`/2026/03`) or
 * content-defined chunking is a change to this function and nothing else.
 */
export type AssignPage = (position: number, perPage: number) => number;

/**
 * Fixed-size pages counted from the oldest item. Optimises the common write —
 * an append lands at the natural end of the keyspace and moves no existing
 * position — and keeps page sizes uniform, so "page N of M" is honest.
 */
export const fixedSizeFromStableEnd: AssignPage = (position, perPage) =>
  Math.floor(position / perPage);

const assignPage: AssignPage = fixedSizeFromStableEnd;

interface WalkEntry {
  id: string;
  item: unknown;
  fingerprint: unknown;
  sortKey: Key[];
  position: number;
}

/**
 * Drops the whole keyspace and rewrites the sorted entries from the content
 * index. Reached when there is no meta record, when the spec hash no longer
 * matches, or when a previous rebuild did not finish.
 */
async function rebuildSortedKeyspace<TIndexValue, TKey extends Key, TItem>(
  indexes: IndexStore,
  space: string,
  options: UpdatePaginationIndexOptions<TIndexValue, TKey, TItem>,
  specHash: string,
): Promise<void> {
  const { config, paginationConfig } = options;

  const entries = await indexes.range<TIndexValue, TKey>(
    contentSpace(config),
    LISTED,
  );

  /*
   * One batch (29a): the flag, the removes and the rewrite. These were three
   * awaited commits; together they cannot be seen half-done at all. The flag
   * still goes down, because the paged keyspace is only rebuilt by the walk
   * after this, in a batch of its own — a crash between the two leaves an
   * index that is visibly mid-rebuild rather than one that looks complete and
   * is not.
   */
  await indexes.batch(space, [
    {
      put: META_KEY,
      value: {
        total: 0,
        headPage: 0,
        perPage: paginationConfig.perPage,
        specHash,
        updatedAt: Date.now(),
        rebuildInProgress: true,
      } satisfies PaginationMeta,
    },
    { removeRange: { start: [SORTED], end: [META] } },
    ...sortedEntryOps(
      paginationConfig,
      entries.map(({ key, value }) => ({
        id: getId(paginationConfig, key),
        entry: { key, value },
      })),
      new Map(),
    ),
  ]);
}

/**
 * Phase 2: assign every item to a page, materialize the paged keyspace, and
 * report which pages a reader would now render differently.
 *
 * The walk is O(N) by design — a full pass is much easier to get right than an
 * incremental one, and at this corpus size it is milliseconds. Ascending
 * storage leaves the door open: sealed pages are a prefix of the walk, so a
 * later version can seek straight to `headPage * perPage`.
 *
 * @example
 * ```ts
 * const { dirtyPages } = await updatePaginationIndex({
 *   config: recipeConfig,
 *   paginationConfig: recipesByDate,
 * });
 * ```
 */
export async function updatePaginationIndex<
  TIndexValue,
  TKey extends Key,
  TItem,
>(
  options: UpdatePaginationIndexOptions<TIndexValue, TKey, TItem>,
): Promise<PaginationUpdateResult> {
  const { config, paginationConfig, contentDirectory, force } = options;
  const { name, perPage, newestFirst = true } = paginationConfig;

  if (!Number.isInteger(perPage) || perPage < 1) {
    throw new Error(
      `Pagination index "${name}" has an invalid perPage: ${perPage}`,
    );
  }

  const indexes = indexesOf(contentDirectory);
  const space = paginationSpace(config, paginationConfig);
  const specHash = computeSpecHash(
    paginationConfig as unknown as PaginationIndexConfig<never, Key, never>,
  );

  const previousMeta = await indexes.get<PaginationMeta>(space, META_KEY);
  const previousHeadPage = previousMeta?.headPage ?? 0;
  const rebuilt =
    force === true ||
    !previousMeta ||
    previousMeta.specHash !== specHash ||
    previousMeta.rebuildInProgress === true;

  if (rebuilt) {
    await rebuildSortedKeyspace(indexes, space, options, specHash);
  }

  /*
   * Read, walk and write as one step: the write lands only if nothing else
   * wrote this index since the read, and the walk starts over if something
   * did.
   */
  return updateSpace(indexes, space, async () => {
    // Page count is small, so the whole diff source fits in memory.
    const oldSummaries = new Map<number, PageSummary>();
    for (const { key, value } of await indexes.range<PageSummary, Key[]>(
      space,
      {
        start: [PAGE_SUMMARY],
        end: [LOOKUP],
      },
    )) {
      oldSummaries.set(key[1] as number, value);
    }

    const dirtyPages: number[] = [];
    const dirtyPageEntries = new Map<number, WalkEntry[]>();
    const pageHashes = new Map<number, string>();

    let position = 0;
    let currentPage = 0;
    let buffer: WalkEntry[] = [];

    /*
     * A page is dirty exactly when the ordered `(id, fingerprint)` sequence it
     * renders changed. Key-diffing would miss the most common edit — a retitle
     * moves neither the key nor the page, but the rendered page is different.
     */
    const flushPage = () => {
      if (buffer.length === 0) return;
      const entries = buffer;
      buffer = [];
      const hash = hashValue(
        entries.map((entry) => [entry.id, entry.fingerprint]),
      );
      const old = oldSummaries.get(currentPage);
      oldSummaries.delete(currentPage);
      if (old && old.hash === hash && old.count === entries.length) return;
      dirtyPages.push(currentPage);
      dirtyPageEntries.set(currentPage, entries);
      pageHashes.set(currentPage, hash);
    };

    for (const { key: fullKey, value: entryValue } of await indexes.range<
      SortedEntryValue,
      Key[]
    >(space, { start: [SORTED], end: [PAGED] })) {
      const pageIndex = assignPage(position, perPage);
      if (pageIndex !== currentPage) {
        flushPage();
        currentPage = pageIndex;
      }
      buffer.push({
        id: String(fullKey[fullKey.length - 1]),
        item: entryValue.item,
        fingerprint: entryValue.fingerprint,
        sortKey: fullKey.slice(1, -1),
        position,
      });
      position += 1;
    }
    flushPage();

    const total = position;
    const headPage = computeHeadPage(total, perPage);
    const removedPages = [...oldSummaries.keys()].sort((a, b) => a - b);

    /*
     * `rebuilt` leads because `rebuildSortedKeyspace` sets `rebuildInProgress`
     * and only the batch below clears it. Every other way to reach a
     * rebuild also makes one of the clauses that follow true, but a *forced*
     * one need not: forcing a rebuild of an index that turns out to be current
     * would otherwise skip the write and leave the index flagged mid-rebuild
     * forever, rebuilding itself on every subsequent pass.
     */
    const stored = await indexes.get<PaginationMeta>(space, META_KEY);
    const metaStale =
      rebuilt ||
      !stored ||
      stored.specHash !== specHash ||
      stored.total !== total ||
      stored.headPage !== headPage ||
      stored.perPage !== perPage ||
      stored.rebuildInProgress;

    const changed =
      dirtyPages.length > 0 || removedPages.length > 0 || metaStale;

    /*
     * A pass that changed nothing leaves `updatedAt` alone. The version string
     * is derived from it, so a no-op update does not invalidate a single cached
     * page.
     */
    const ops: IndexOp[] = [];
    if (changed) {
      for (const pageIndex of dirtyPages) {
        const entries = dirtyPageEntries.get(pageIndex) as WalkEntry[];
        ops.push({ removeRange: pagedPageRange(pageIndex) });
        for (const entry of entries) {
          ops.push(
            {
              put: pagedKey(pageIndex, entry.position, entry.id, newestFirst),
              value: entry.item,
            },
            {
              put: [LOOKUP, entry.id],
              value: {
                sortKey: entry.sortKey,
                pageIndex,
              } satisfies PaginationLookup,
            },
          );
        }
        ops.push({
          put: [PAGE_SUMMARY, pageIndex],
          value: {
            hash: pageHashes.get(pageIndex) as string,
            count: entries.length,
          } satisfies PageSummary,
        });
      }
      for (const pageIndex of removedPages) {
        ops.push(
          { removeRange: pagedPageRange(pageIndex) },
          { remove: [PAGE_SUMMARY, pageIndex] },
        );
      }
      ops.push({
        put: META_KEY,
        value: {
          total,
          headPage,
          perPage,
          specHash,
          updatedAt: Date.now(),
          rebuildInProgress: false,
        } satisfies PaginationMeta,
      });
    }

    return {
      ops,
      result: {
        name,
        total,
        headPage,
        previousHeadPage,
        dirtyPages,
        removedPages,
        unchanged: !changed,
        rebuilt,
      },
    };
  });
}

export default updatePaginationIndex;
