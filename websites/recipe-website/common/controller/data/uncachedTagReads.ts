import { readAggregate } from "@discontent/cms/aggregates/readAggregate";
import { readContentFileOrNull } from "@discontent/cms/content/readContentFile";
import { readTaxonomyTerms } from "@discontent/cms/taxonomies/read";
import { termTreeAggregate } from "@discontent/cms/taxonomies/tree";
import type { TermTree } from "@discontent/cms/taxonomies/tree";
import { groupContentConfig } from "../groupContentConfig";
import { groupTagTaxonomy } from "../groupTagTaxonomy";
import { recipeContentConfig } from "../recipeContentConfig";
import { recipeTagTaxonomy } from "../recipeTagTaxonomy";
import { tagTermContentConfig } from "../tagTermContentConfig";
import type { TagTerm, TagTermEntryKey, TagTermIndexValue } from "../types";

/**
 * The tag reads `/search/terms` and `/search/term-descriptions` make, straight
 * from the indexes and data files rather than through Next's data cache (67r).
 *
 * The browser fetches those documents again when the content stamp
 * (`/search/version`) moves. A write from another process — the CLI or MCP
 * straight at the content directory, a sync's reindex — moves the stamp but
 * fires none of this process's cache tags, so a cached read would hand the
 * browser the old vocabulary, and the browser would not ask again until the
 * next write. Each read here is O(1) per aggregate (one record), or one file
 * per recorded term for the descriptions, which load only when a term card
 * first shows.
 */
export const uncachedTagReads = {
  recipeTerms: () =>
    readTaxonomyTerms({
      config: recipeContentConfig,
      taxonomy: recipeTagTaxonomy,
    }),
  groupTerms: () =>
    readTaxonomyTerms({
      config: groupContentConfig,
      taxonomy: groupTagTaxonomy,
    }),
  tree: () =>
    readAggregate<
      TagTermIndexValue,
      TagTermEntryKey,
      Map<string, TermTree[string]>,
      TermTree
    >({
      config: tagTermContentConfig,
      aggregateConfig: termTreeAggregate(),
    }),
  /** A term's record, or `null` when its file is gone. */
  /* `OrNull`: no such term is null, as the cached read answers; anything
   * else (a permission, a half-written file) still throws. */
  item: (slug: string): Promise<TagTerm | null> =>
    readContentFileOrNull<TagTerm, TagTermIndexValue, TagTermEntryKey>({
      config: tagTermContentConfig,
      slug,
    }),
};

export default uncachedTagReads;
