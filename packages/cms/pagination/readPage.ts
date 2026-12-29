import type { IndexStore, Key } from "../store/types";
import { indexesOf, paginationSpace } from "../store/indexes";
import {
  LOOKUP,
  META_KEY,
  PAGED,
  SORTED,
  pagedPageRange,
  versionOf,
} from "./database";
import type {
  PaginationIndexOptions,
  PaginationLookup,
  PaginationMeta,
  PaginationPage,
  ReadAfterOptions,
  ReadHeadOptions,
  ReadPageOptions,
  SortedEntryValue,
} from "./types";

const EMPTY_META: PaginationMeta = {
  total: 0,
  headPage: 0,
  perPage: 0,
  specHash: "",
  updatedAt: 0,
  rebuildInProgress: false,
};

/** One paginated index, to read. */
interface Reader {
  indexes: IndexStore;
  space: string;
}

/**
 * The index, or null when it has never been built (F30): an unbuilt one reads
 * as empty and stays unbuilt.
 */
async function ifBuilt<TIndexValue, TKey extends Key, TItem>({
  config,
  paginationConfig,
  contentDirectory,
}: PaginationIndexOptions<TIndexValue, TKey, TItem>): Promise<Reader | null> {
  const indexes = indexesOf(contentDirectory);
  const space = paginationSpace(config, paginationConfig);
  return (await indexes.has(space)) ? { indexes, space } : null;
}

function metaOf({ indexes, space }: Reader) {
  return indexes.get<PaginationMeta>(space, META_KEY);
}

/** An empty page, for an index that has not been built. */
function emptyPage<TItem>(pageIndex: number | null): PaginationPage<TItem> {
  return {
    items: [],
    pageIndex,
    headPage: EMPTY_META.headPage,
    total: 0,
    olderPage: null,
    newerPage: null,
    nextCursor: null,
    version: versionOf(EMPTY_META),
  };
}

/** One page's items, in display order, from a single forward range seek. */
async function seekPage<TItem>(
  { indexes, space }: Reader,
  pageIndex: number,
): Promise<{ items: TItem[]; lastId: string | null }> {
  const entries = await indexes.range<TItem, Key[]>(
    space,
    pagedPageRange(pageIndex),
  );
  const lastKey = entries.at(-1)?.key;
  return {
    items: entries.map(({ value }) => value),
    lastId: lastKey ? String(lastKey[lastKey.length - 1]) : null,
  };
}

/** The keyset cursor for an item: its full sorted-keyspace suffix. */
async function cursorFor(
  { indexes, space }: Reader,
  id: string | null,
): Promise<Key[] | null> {
  if (id === null) return null;
  const lookup = await indexes.get<PaginationLookup>(space, [LOOKUP, id]);
  if (!lookup) return null;
  return [...lookup.sortKey, id];
}

/**
 * Read one numbered page.
 *
 * Numbered routes cover `0 … headPage - 2`; `readPage` will still serve the
 * head and the folded page if asked, so a caller that wants the canonical
 * landing content should use `readHead`.
 *
 * Returns null when the index has not been built or the page does not exist.
 */
export async function readPage<TIndexValue, TKey extends Key, TItem>(
  options: ReadPageOptions<TIndexValue, TKey, TItem>,
): Promise<PaginationPage<TItem> | null> {
  const { pageIndex } = options;
  const index = await ifBuilt(options);
  if (!index) return null;
  const meta = await metaOf(index);
  if (!meta || meta.total === 0) return null;
  const { headPage } = meta;
  if (!Number.isInteger(pageIndex) || pageIndex < 0 || pageIndex > headPage) {
    return null;
  }

  const { items, lastId } = await seekPage<TItem>(index, pageIndex);
  if (items.length === 0) return null;

  return {
    items,
    pageIndex,
    headPage,
    total: meta.total,
    olderPage: pageIndex > 0 ? pageIndex - 1 : null,
    // Past `headPage - 2` the next-newer page is the landing page, not a route.
    newerPage: pageIndex + 1 <= headPage - 2 ? pageIndex + 1 : null,
    nextCursor: await cursorFor(index, lastId),
    version: versionOf(meta),
  };
}

/**
 * The landing page: the head page folded together with the one below it.
 *
 * The head alone holds between 1 and `perPage` items, which makes a poor
 * landing page, so this returns `perPage + 1` to `2 * perPage` items from two
 * bounded range seeks. The folded page is excluded from the numbered routes,
 * so no content appears at two URLs.
 */
export async function readHead<TIndexValue, TKey extends Key, TItem>(
  options: ReadHeadOptions<TIndexValue, TKey, TItem>,
): Promise<PaginationPage<TItem>> {
  const { paginationConfig } = options;
  const newestFirst = paginationConfig.newestFirst ?? true;
  const index = await ifBuilt(options);
  if (!index) return emptyPage(EMPTY_META.headPage);
  const meta = (await metaOf(index)) ?? EMPTY_META;
  const { headPage } = meta;

  const head = await seekPage<TItem>(index, headPage);
  const folded =
    headPage > 0
      ? await seekPage<TItem>(index, headPage - 1)
      : { items: [], lastId: null };

  /*
   * Newest-first reads the head page first, since it holds the newest items.
   * An ascending index reads the other way round — though such an index is
   * better served by `readPage(0)` as its landing.
   */
  const items = newestFirst
    ? [...head.items, ...folded.items]
    : [...folded.items, ...head.items];
  const lastId = newestFirst
    ? (folded.lastId ?? head.lastId)
    : (head.lastId ?? folded.lastId);

  return {
    items,
    pageIndex: headPage,
    headPage,
    total: meta.total,
    olderPage: headPage - 2 >= 0 ? headPage - 2 : null,
    newerPage: null,
    nextCursor: await cursorFor(index, lastId),
    version: versionOf(meta),
  };
}

/**
 * Keyset read: everything after a cursor, in display order.
 *
 * The one reverse read in the module, and bounded by `limit`. It exists for
 * the case ids cannot cover — a backdated insert between two fetches shifts
 * later positions, so resuming from a page number would be approximate where
 * resuming from the last entry's own key is exact.
 */
export async function readAfter<TIndexValue, TKey extends Key, TItem>(
  options: ReadAfterOptions<TIndexValue, TKey, TItem>,
): Promise<PaginationPage<TItem>> {
  const { paginationConfig, after, limit = 20 } = options;
  const newestFirst = paginationConfig.newestFirst ?? true;
  const index = await ifBuilt(options);
  if (!index) return emptyPage(null);
  const meta = (await metaOf(index)) ?? EMPTY_META;

  /*
   * The cursor's own entry is dropped below where the range has it: reading
   * forward it is the inclusive start, reading backward it is the end, which
   * a range never includes. One extra to see whether anything follows this
   * batch, plus one more when resuming, for that entry.
   */
  const cursor = after ? [SORTED, ...after] : undefined;
  const raw = await index.indexes.range<SortedEntryValue<TItem>, Key[]>(
    index.space,
    {
      ...(newestFirst
        ? { start: [SORTED], end: cursor ?? [PAGED], reverse: true }
        : { start: cursor ?? [SORTED], end: [PAGED] }),
      limit: limit + (after ? 2 : 1),
    },
  );
  const cursorKey = after ? JSON.stringify([SORTED, ...after]) : null;
  const entries = raw.filter(
    ({ key }) => cursorKey === null || JSON.stringify(key) !== cursorKey,
  );
  const page = entries.slice(0, limit);

  const items = page.map(({ value }) => value.item);
  const last = page[page.length - 1];
  const lastKey = last ? last.key.slice(1) : null;
  const exhausted = entries.length <= limit;

  return {
    items,
    pageIndex: null,
    headPage: meta.headPage,
    total: meta.total,
    olderPage: null,
    newerPage: null,
    nextCursor: exhausted ? null : lastKey,
    version: versionOf(meta),
  };
}

/** What page an item is on, or null if it is not in this index. */
export async function readItemPage<TIndexValue, TKey extends Key, TItem>(
  options: PaginationIndexOptions<TIndexValue, TKey, TItem> & { id: string },
): Promise<number | null> {
  const index = await ifBuilt(options);
  if (!index) return null;
  const lookup = await index.indexes.get<PaginationLookup>(index.space, [
    LOOKUP,
    options.id,
  ]);
  return lookup?.pageIndex ?? null;
}

export default readPage;
