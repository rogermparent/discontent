import type { Key } from "../store/types";
import { getContentDirectory } from "../fs/getContentDirectory";
import { LISTED, contentSpace, indexesOf } from "../store/indexes";
import { DRAFTS, itemKey } from "./drafts";
import type {
  ReadContentIndexOptions,
  ReadContentIndexResult,
} from "./types";

/**
 * Read entries from the content index with pagination
 *
 * @example
 * ```ts
 * const { entries, total, more } = await readContentIndex({
 *   config: recipeConfig,
 *   limit: 10,
 *   offset: 0,
 *   reverse: true,
 * });
 * ```
 */
export async function readContentIndex<
  TIndexValue,
  TKey extends Key,
  TResult = { key: TKey; value: TIndexValue },
>(
  options: ReadContentIndexOptions<TIndexValue, TKey, TResult>,
): Promise<ReadContentIndexResult<TIndexValue, TKey, TResult>> {
  const {
    config,
    limit,
    offset,
    reverse = true,
    drafts = false,
    contentDirectory: providedContentDirectory,
    map = ({ key, value }) => ({ key, value }),
  } = options;

  const contentDirectory = providedContentDirectory || getContentDirectory();

  const indexes = indexesOf(contentDirectory);
  const space = contentSpace(config);
  /* An unbuilt index reads as empty and stays unbuilt (F30). */
  const wanted = drafts ? DRAFTS : LISTED;
  const total = await indexes.count(space, wanted);
  const entries = (
    await indexes.range<TIndexValue, TKey>(space, {
      ...wanted,
      limit,
      offset,
      reverse,
    })
  ).map(({ key, value }) =>
    (map as (entry: { key: TKey; value: TIndexValue }) => TResult)({
      key: itemKey(key),
      value,
    }),
  );
  /*
   * How many entries this read *returned*, not how many it asked for. The old
   * form added `limit`, so an unlimited read computed `0 < total` — "there is
   * more" for every non-empty corpus, however much of it had just been handed
   * back (F2). Every caller that renders `more` passes a limit, where the two
   * forms agree.
   */
  const more = (offset || 0) + entries.length < total;

  return { entries, total, more };
}

export default readContentIndex;
