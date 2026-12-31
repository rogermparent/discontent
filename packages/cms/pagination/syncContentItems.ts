import type { Key } from "../store/types";
import { updateAggregates } from "../aggregates/updateAggregates";
import { isDraftKey } from "../content/drafts";
import type { AnyContentTypeConfig } from "../content/types";
import { indexesOf, paginationSpace } from "../store/indexes";
import { aggregatesOf } from "../taxonomies/aggregates";
import { recordPaginationChanges } from "./changes";
import type {
  PaginationIndexConfig,
  SyncDerivedResult,
  SyncPaginationItemsOptions,
} from "./types";
import { updatePaginationIndexes } from "./updatePaginationIndexes";
import { writeSortedEntries } from "./writeSortedEntry";

/**
 * The call the content layer makes after writing *several* items of one type.
 *
 * **The one seat that brings derived state back in step**, for both kinds. It
 * runs pagination's two phases and then the aggregate pass, so the three write
 * paths and the dependent cascade all pick up a new kind by doing nothing.
 * Adding the aggregate call to five call sites instead would have made "did we
 * remember to run it everywhere" a standing question.
 *
 * Phase 1 runs for every item inside **one batch per index**, then phase
 * 2 runs **once**. Phase 2 walks the whole sorted keyspace, so running it per
 * item would cost K walks to reach a state one walk already describes — and
 * the intermediate results would be diffs against states no build ever sees.
 * That is what makes a write with K dependents cost the same phase 2 as a
 * write with one.
 *
 * A content type that declares neither indexes nor aggregates, or a call with
 * no items, returns empty lists having opened nothing and written nothing.
 *
 * Must be called *after* the content index environment is closed: the rebuild
 * path inside phase 2 opens that environment itself.
 *
 * @example
 * ```ts
 * const pagination = await syncPaginationItems({
 *   config: featuredRecipeConfig,
 *   contentDirectory,
 *   items: [
 *     { id: "monday", entry: { key, value } },
 *     { id: "tuesday", entry: { key: otherKey, value: otherValue } },
 *   ],
 * });
 * ```
 */
export async function syncPaginationItems<TIndexValue, TKey extends Key>(
  options: SyncPaginationItemsOptions<TIndexValue, TKey>,
): Promise<SyncDerivedResult> {
  const { config, contentDirectory, items } = options;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const indexes: PaginationIndexConfig<any, any, any>[] =
    config.paginationIndexes ?? [];
  /*
   * `aggregatesOf`, not `config.aggregates`: since F33 a content type can
   * declare a taxonomy and no hand-written aggregate at all, and reading the
   * raw field here would skip the whole derived pass for it — silently, as an
   * aggregate that is simply never folded. The gate has to ask the same
   * question `updateAggregates` answers.
   */
  const hasAggregates = aggregatesOf(config as AnyContentTypeConfig).length > 0;
  if ((indexes.length === 0 && !hasAggregates) || items.length === 0) {
    return { pagination: [], aggregates: [] };
  }

  /*
   * The id *is* the slug, so a rename is a delete plus an insert. Removing
   * first matters: both entries would otherwise sit in the sorted keyspace at
   * once, and the walk would count the item twice.
   */
  const writes = items.flatMap(({ id, previousId, entry }) => [
    ...(previousId !== undefined && previousId !== id
      ? [{ id: previousId }]
      : []),
    /* A draft is in no page: written as one, it leaves the ones it was in. */
    entry && isDraftKey(entry.key) ? { id } : { id, entry },
  ]);
  /* Each index is a space of its own, so phase 1 across them never contends. */
  const indexStore = indexesOf(contentDirectory);
  await Promise.all(
    indexes.map((paginationConfig) =>
      writeSortedEntries(
        indexStore,
        paginationSpace(config, paginationConfig),
        paginationConfig,
        writes,
      ),
    ),
  );

  const results = await updatePaginationIndexes({ config, contentDirectory });

  /*
   * Aggregates after phase 2, not beside it. Both open the content environment
   * — phase 2's rebuild path does, and this pass always does — and the
   * sequencing note above is the reason: two passes racing to open and close
   * the same environment is the one interleaving that is not safe.
   */
  const aggregates = await updateAggregates({ config, contentDirectory });

  /* One artifact write covering both kinds, rather than one per kind. */
  await recordPaginationChanges({
    contentType: config.contentType,
    contentDirectory,
    results,
    aggregates,
  });

  return { pagination: results, aggregates };
}

export default syncPaginationItems;
