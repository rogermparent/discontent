import type { MassagedRecipeEntry } from "../../controller/data/read";
import type { GroupSearchEntry } from "../../controller/data/readGroupSearchCorpus";
import { closestWord, type BookWords } from "../../util/closeWord";
import { fold, parseQuery, rewriteFreeText } from "./queryLanguage";

/**
 * What to show for a search that found nothing because of a typo: the same
 * search with the book's closest word ("avacado" as "avocado").
 *
 * Offered beside the empty result, never in place of a search that found
 * something: `SearchContext` makes one only when no recipe and no group
 * matched any of the words, so each of them is nowhere in the book.
 */
export interface SearchCorrection {
  /** The free text as typed, which matched nothing. */
  typed: string;
  /** The free text these results are for. */
  text: string;
  /** The whole query with that text: filters as typed. */
  query: string;
  recipes: MassagedRecipeEntry[];
  groups: GroupSearchEntry[];
}

/**
 * `raw` with its free text spelled as the book does, or `undefined` when no
 * word is close to one of the book's. A word that is close to nothing is left
 * out: it matched nothing, so it changes no result.
 */
export function correctQuery(
  raw: string,
  words: BookWords,
): { query: string; text: string } | undefined {
  let corrected = false;
  const query = rewriteFreeText(raw, (typed) => {
    const known = fold(typed)
      .split(/\s+/)
      .flatMap((word) => {
        let close = false;
        /* "shepard's": each run of letters is a word to the book. */
        const spelled = word.replace(/\p{L}+/gu, (run) => {
          const closest = closestWord(run, words);
          if (closest) close = true;
          return closest ?? run;
        });
        return close ? [spelled] : [];
      });
    if (known.length > 0) corrected = true;
    return known.join(" ");
  });
  return corrected ? { query, text: parseQuery(query).text } : undefined;
}
