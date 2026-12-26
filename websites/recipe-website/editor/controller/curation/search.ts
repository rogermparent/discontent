/**
 * Search, without FlexSearch.
 *
 * **There is no server-side search database** (fact 3). `SEARCH_DB_NAME` names
 * a *browser* IndexedDB store; the corpus is shipped to the client and indexed
 * there. So the CLI evaluates the query itself, over the same index values the
 * browser would have received.
 *
 * That makes the free-text pass mandatory rather than optional.
 * `parseQuery` leaves positive bare words in `text` and puts only typed terms
 * and negations into `filter` — the browser hands `text` to FlexSearch and uses
 * `matchesFilter` to narrow what comes back. A CLI that ran only
 * `matchesFilter` would answer `search "chocolate"` with the entire corpus.
 *
 * **Ranked, and OR, since 27d (D12).** Until then every word had to match and
 * rows came back newest-first, so "lime gin" missed every drink that said
 * only one of them, and the curator skill searched one word at a time. Now a
 * row needs at least one word, and rows sort by a score — the browser's field
 * priority made explicit: name 4, tags 3, ingredients 2, description 1, the
 * best field per word, summed over the words — then newest first. Typed terms
 * (`tag:`, `source:`, negations) still narrow exactly as before.
 *
 * **`group:` since 30a.** Membership lives in the groups, not on the recipe
 * rows, so rows are decorated with it before filtering — the browser's rule,
 * from the same corpus `/search/groups` serves — and only when the query has
 * a `group:` term, so every other search reads no groups at all.
 *
 * **Hierarchy-aware `tag:` since 31b.** `tag:dessert` also finds the recipes
 * tagged with any term under `dessert` (`tagExpansion.ts`), from the same
 * vocabulary the browser expands with — read only when the query has a `tag:`
 * term.
 *
 * **`tool:` narrows only when typed.** `/search` also reads "slow cooker" and
 * "no mixer" in plain words as tools; here they stay words, scored as ever,
 * so the curator's searches answer as they did (`plainTools: false`).
 *
 * **Deep, for the curator, since 51c (D8).** `searchRecipeText` scores the
 * same way with each recipe's steps and notes as two more fields, read from
 * the recipe files and kept per HEAD — `recipe_search`'s `deep: true` and
 * `recipes search --deep`. The site's `/search` does the same
 * in the browser when asked (71a).
 */
import { readHead } from "@discontent/cms/git/indexStamp";
import { readContentIndex } from "@discontent/cms/content/readContentIndex";
import { readTaxonomyTerms } from "@discontent/cms/taxonomies/read";
import {
  filterTerms,
  fold,
  matchesFilter,
  parseQuery,
  type FilterNode,
} from "recipe-website-common/components/SearchForm/queryLanguage";
import { getGroupSearchCorpus } from "recipe-website-common/controller/data/readGroupSearchCorpus";
import {
  readRecipeTexts,
  recipeText,
} from "recipe-website-common/controller/data/readRecipeTexts";
import { recipeContentConfig } from "recipe-website-common/controller/recipeContentConfig";
import { recipeTagTaxonomy } from "recipe-website-common/controller/recipeTagTaxonomy";
import type {
  RecipeEntryKey,
  RecipeEntryValue,
} from "recipe-website-common/controller/types";
import {
  freeTextWords,
  indexFieldFor,
  matchIndex,
  matchText,
  snippetAt,
  textEntry,
  type RecipeText,
  type TextEntry,
  type TextHit,
} from "recipe-website-common/util/textMatch";
import type { CurationContext } from "./context";
import { readAllRecipeRows, type RecipeRow } from "./recipes";
import { readTagResolver } from "./tagResolver";

export interface SearchResult {
  query: { raw: string; text: string; hasAdvancedSyntax: boolean };
  total: number;
  recipes: RecipeRow[];
}

/** A word's worth in each field: the browser's field order, as numbers. */
export const FIELD_WEIGHTS = {
  name: 4,
  tags: 3,
  ingredients: 2,
  description: 1,
} as const;

/**
 * How well a row answers the free text: for each word, the weight of the best
 * field it appears in (0 if none), summed.
 *
 * `fieldMatches` is the browser's own prefix-at-word-start matcher, exported
 * from `queryLanguage.ts` for exactly this (fact 3), so `search "choc"` finds
 * here what it finds while it is being typed there. A row scoring 0 matched no
 * word and is not a result.
 */
export function scoreFreeText(row: RecipeRow, text: string): number {
  let score = 0;
  for (const word of freeTextWords(text)) {
    const field = indexFieldFor(row, word);
    if (field) score += FIELD_WEIGHTS[field];
  }
  return score;
}

/** Whether any leaf of the filter is a `field:` term, negated or not. */
export function hasFieldTerm(
  filter: FilterNode | undefined,
  field: "group" | "tag" | "tool",
): boolean {
  return filterTerms(filter).some(
    ({ node }) => node.type === "text" && node.field === field,
  );
}

/**
 * Recipe slug → the strings a `group:` term may match: each membership
 * contributes the group's slug and its name, so `group:weeknight-favourites`
 * and `group:weeknight` both find it. `SearchContext`'s `groupsByRecipe`, on
 * the same corpus — transitive through sub-groups, as the browser's is.
 */
export async function readGroupsByRecipe(
  ctx: CurationContext,
): Promise<Map<string, string[]>> {
  const groups = await getGroupSearchCorpus({
    contentDirectory: ctx.contentDirectory,
  });
  const map = new Map<string, string[]>();
  for (const group of groups) {
    for (const slug of group.recipes) {
      const existing = map.get(slug);
      if (existing) existing.push(group.slug, group.name);
      else map.set(slug, [group.slug, group.name]);
    }
  }
  return map;
}

/**
 * Recipe slug → the tools it uses (`util/recipeTools.ts`), for a `tool:`
 * term. Read apart so the rows a search returns keep their shape: the ids
 * and their `?` are the index's, not something to answer with.
 */
async function readToolsByRecipe(
  ctx: CurationContext,
): Promise<Map<string, string[] | undefined>> {
  const { entries } = await readContentIndex<
    RecipeEntryValue,
    RecipeEntryKey,
    [string, string[] | undefined]
  >({
    config: recipeContentConfig,
    contentDirectory: ctx.contentDirectory,
    map: ({ key: [, slug], value }) => [slug, value.tools],
  });
  return new Map(entries);
}

export async function searchRecipes(
  ctx: CurationContext,
  raw: string,
  { limit = 20, offset = 0 }: { limit?: number; offset?: number } = {},
): Promise<SearchResult> {
  const query = raw ?? "";
  const { text, filter, hasAdvancedSyntax } = parseQuery(query, {
    plainTools: false,
  });
  const scored = await rankRows(ctx, { text, filter }, (row) => ({
    row,
    score: scoreFreeText(row, text),
  }));
  const matched = scored.map(({ row }) => row);
  return {
    query: { raw: query, text, hasAdvancedSyntax },
    total: matched.length,
    recipes: matched.slice(offset, offset + limit),
  };
}

/**
 * The rows a parsed query keeps, scored and sorted: the typed terms narrow
 * exactly (`group:`, `tag:` and `tool:` read their corpora only when the query
 * has one); with free text, `score` decides and a row scoring 0 is not a
 * result; without, every row the terms keep scores 0. Best first, then
 * newest — the order `readAllRecipeRows` already has. `searchRecipes` and
 * the deep search (51c) share it, so the two differ only in how they score.
 */
async function rankRows<T extends { row: RecipeRow; score: number }>(
  ctx: CurationContext,
  { text, filter }: { text: string; filter?: FilterNode },
  score: (row: RecipeRow) => T,
  rows?: RecipeRow[],
): Promise<T[]> {
  rows ??= await readAllRecipeRows(ctx);
  const hasText = fold(text).trim().length > 0;
  const groupsByRecipe = hasFieldTerm(filter, "group")
    ? await readGroupsByRecipe(ctx)
    : null;
  const resolver = hasFieldTerm(filter, "tag")
    ? await readTagResolver(ctx)
    : undefined;
  const toolsByRecipe = hasFieldTerm(filter, "tool")
    ? await readToolsByRecipe(ctx)
    : null;

  const scored: T[] = [];
  for (const row of rows) {
    /* Matched decorated, returned as read: the result rows keep their shape. */
    const candidate = {
      ...row,
      ...(groupsByRecipe && { groups: groupsByRecipe.get(row.slug) }),
      ...(toolsByRecipe && { tools: toolsByRecipe.get(row.slug) }),
    };
    if (filter && !matchesFilter(candidate, filter, resolver)) continue;
    if (!hasText) {
      scored.push({ ...score(row), score: 0 });
      continue;
    }
    const each = score(row);
    if (each.score > 0) scored.push(each);
  }
  scored.sort((a, b) => b.score - a.score || b.row.date - a.row.date);
  return scored;
}

/* ------------------------------------------------------------------ */
/* The deep search: steps and notes too (51c, D8)                      */
/* ------------------------------------------------------------------ */

/**
 * The deep search's two fields beyond the index row's (51c, D8): a word
 * found only in a step or a note counts what a description word does.
 */
export const DEEP_FIELD_WEIGHTS = {
  ...FIELD_WEIGHTS,
  steps: 1,
  notes: 1,
} as const;

/**
 * A word's worth when a step or note has the whole phrase (Dc9): 2, so
 * "dutch oven" in a step (4) outranks "dutch" in an ingredient ("Dutch-
 * process cocoa", 2) plus "oven" in a step (1), while a name match of the
 * words (4 a word) still ranks above both.
 */
export const DEEP_PHRASE_WEIGHT = 2;

/* The matching itself moved to `common/util/textMatch.ts` in 71a, when
 * `/search` began reading steps and notes too; its names stay here. */
export { freeTextWords, matchIndex, recipeText, snippetAt };
export type { RecipeText };
export type DeepHit = TextHit;

export type DeepSearchRow = RecipeRow & { found?: DeepHit };

export interface DeepSearchResult extends SearchResult {
  deep: true;
  recipes: DeepSearchRow[];
}

function scoreEntry(
  row: RecipeRow,
  entry: TextEntry | undefined,
  words: readonly string[],
): { score: number; found?: DeepHit } {
  /* The index fields score each word as `scoreFreeText` does. */
  let score = 0;
  const missed: string[] = [];
  for (const word of words) {
    const field = indexFieldFor(row, word);
    if (field) score += DEEP_FIELD_WEIGHTS[field];
    else missed.push(word);
  }
  if (!entry) return { score };
  /* `matchText`: the whole phrase, worth `DEEP_PHRASE_WEIGHT` a word, or
   * every word the index missed, each worth its field's point. */
  const match = matchText(entry, words, missed);
  if (!match) return { score };
  if (match.phrase) score += DEEP_PHRASE_WEIGHT * words.length;
  else for (const hit of match.hits) score += DEEP_FIELD_WEIGHTS[hit.field];
  return { score, found: match.hits[0] };
}

/**
 * `scoreFreeText` with the steps and notes as two more fields at weight 1
 * (D8). Each word scores the best index field it appears in: name 4,
 * tags 3, ingredients 2, description 1. On top of that, the steps and
 * notes add points in one of two ways:
 * - the whole phrase in one step or note: `DEEP_PHRASE_WEIGHT` (2) a word;
 * - otherwise 1 a word, only when every word the index missed is there.
 * `found` is where the phrase was, or the first of those words.
 */
export function scoreDeepText(
  row: RecipeRow,
  text: RecipeText | undefined,
  query: string,
): { score: number; found?: DeepHit } {
  return scoreEntry(
    row,
    text ? textEntry(text) : undefined,
    freeTextWords(query),
  );
}

/**
 * The text corpus, kept for one content directory at one HEAD (51c):
 * every engine write commits, so a new HEAD is how a running editor or MCP
 * server learns a recipe's steps changed. One entry, not a map keyed by
 * directory — a process searches one content directory, and a second one
 * simply reads again. Outside a repository (no HEAD) nothing is kept:
 * there is nothing to tell a change by.
 */
let corpusCache:
  | {
      contentDirectory: string;
      head: string;
      corpus: Promise<Map<string, TextEntry>>;
    }
  | undefined;

/** Forget the kept corpus (the tests; the measurement's cold read). */
export function clearRecipeTextCache(): void {
  corpusCache = undefined;
}

/** Every indexed recipe's steps and notes (`readRecipeTexts`), for matching. */
async function readCorpus(
  ctx: CurationContext,
  slugs: readonly string[],
): Promise<Map<string, TextEntry>> {
  const texts = await readRecipeTexts(slugs, ctx.contentDirectory);
  return new Map([...texts].map(([slug, text]) => [slug, textEntry(text)]));
}

/** The corpus for these slugs: the one kept at this HEAD, or a fresh read. */
async function recipeTextCorpus(
  ctx: CurationContext,
  slugs: readonly string[],
): Promise<Map<string, TextEntry>> {
  const head = await readHead(ctx.contentDirectory);
  if (!head) return readCorpus(ctx, slugs);
  const kept = corpusCache;
  if (kept?.contentDirectory === ctx.contentDirectory && kept.head === head) {
    return kept.corpus;
  }
  const entry = {
    contentDirectory: ctx.contentDirectory,
    head,
    corpus: readCorpus(ctx, slugs),
  };
  corpusCache = entry;
  /* A failed read is not kept: the next search reads again. */
  entry.corpus.catch(() => {
    if (corpusCache === entry) corpusCache = undefined;
  });
  return entry.corpus;
}

/**
 * The curator's search over steps and notes too (51c, D8): `searchRecipes`
 * with the same query language and filters, and two more free-text fields
 * read from the recipe files — so "frother" finds the latte whose step 2
 * says "froth the milk with a frother", which the index (name, tags,
 * ingredients, description) never carries. `/search` reads them only when
 * asked (71a): its corpus is the browser's, and steps make it much bigger.
 *
 * A row that a step or note found carries `found`: where, and the words
 * around it. Without free text no file is read (the typed terms decide).
 */
export async function searchRecipeText(
  ctx: CurationContext,
  raw: string,
  { limit = 20, offset = 0 }: { limit?: number; offset?: number } = {},
): Promise<DeepSearchResult> {
  const query = raw ?? "";
  const { text, filter, hasAdvancedSyntax } = parseQuery(query, {
    plainTools: false,
  });
  const words = freeTextWords(text);
  const rows = await readAllRecipeRows(ctx);
  const corpus =
    words.length > 0
      ? await recipeTextCorpus(
          ctx,
          rows.map((row) => row.slug),
        )
      : undefined;
  const scored = await rankRows(
    ctx,
    { text, filter },
    (row) => ({ row, ...scoreEntry(row, corpus?.get(row.slug), words) }),
    rows,
  );
  const matched: DeepSearchRow[] = scored.map(({ row, found }) =>
    found ? { ...row, found } : row,
  );
  return {
    query: { raw: query, text, hasAdvancedSyntax },
    deep: true,
    total: matched.length,
    recipes: matched.slice(offset, offset + limit),
  };
}

/**
 * Every tag in the corpus, as labels.
 *
 * `readTaxonomyTerms` rather than `getAllTags()`: the latter reads through
 * `unstable_cache` and throws `incrementalCache missing` outside Next (fact 4),
 * and it also cannot take a content directory. It is the Node-safe half of the
 * same folded value the site's cached read wraps. `null` means the aggregate
 * has never been folded — an unbuilt content directory reads as no tags.
 *
 * Mapped to `label` so `/api/tags`, `recipes tags` and the MCP `tag_list` go on
 * answering with the strings a curator types, unchanged in shape by 24b. The
 * slugs and counts the fold also carries are `/tags`' business.
 */
export async function listTags(ctx: CurationContext): Promise<string[]> {
  const terms = await readTaxonomyTerms({
    config: recipeContentConfig,
    taxonomy: recipeTagTaxonomy,
    contentDirectory: ctx.contentDirectory,
  });
  return (terms ?? []).map((term) => term.label);
}
