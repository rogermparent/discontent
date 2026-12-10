/**
 * 63g (F15): a search answer that reads a query's first word only. In the
 * runs of 2026-12-09 SearXNG's Brave, DuckDuckGo and Google were down and
 * Bing answered "leftover turkey recipes" with dictionaries ("leftover"),
 * "best pulled pork recipe" with Best Buy, and "lentil dinner recipe" with
 * pages about lentils. Such an answer is not empty (53f) and need not be
 * junk row by row (58g), so it is told by its shape: most rows say none of
 * the query's words after its first.
 *
 * A cheap heuristic, on purpose: words are folded and matched by a shared
 * prefix of four letters or more, either way
 * (a plural's "s" off), against a row's title, snippet and URL. It judges
 * only a query of two words or more whose later words name something
 * ("recipe", "best", "easy" and the like alone say nothing: "takoyaki
 * recipe" is never judged), and only an answer of `MIN_ROWS` rows or more.
 */
import { fold } from "recipe-website-common/util/fold";

/** Fewer rows than this say nothing about the engine. */
export const FIRST_WORD_MIN_ROWS = 3;

/** Too small, or too common, to tell one page from another. */
const SMALL = new Set(
  "a an and are for from how in is of on or the to what with your my".split(
    " ",
  ),
);

/** Words any recipe search carries: they match, but name nothing. */
const GENERIC = new Set(
  "recipe best easy quick simple good top idea homemade make".split(" "),
);

/** A word as it is matched: folded, a plural's ending off. */
function stem(word: string): string {
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) {
    return word.slice(0, -1);
  }
  return word;
}

/** A query's words, in order, each once: no `site:` term, no small word. */
export function queryWords(query: string): string[] {
  const out: string[] = [];
  for (const raw of fold(query).split(/\s+/)) {
    if (raw.startsWith("site:")) continue;
    for (const part of raw.split(/[^a-z0-9]+/)) {
      if (part.length < 3 || SMALL.has(part)) continue;
      const word = stem(part);
      if (!out.includes(word)) out.push(word);
    }
  }
  return out;
}

/**
 * Whether most of `rows` say none of `query`'s words after its first: the
 * answer of an engine that read the first word alone.
 */
export function firstWordAnswer(
  query: string,
  rows: readonly { title: string; url: string; snippet?: string }[],
): boolean {
  /* Review 5: a row is related by a later word that names something —
   * "recipe" alone relates a row to any query. */
  const rest = queryWords(query)
    .slice(1)
    .filter((word) => !GENERIC.has(word));
  if (rest.length === 0) return false;
  if (rows.length < FIRST_WORD_MIN_ROWS) return false;
  let unrelated = 0;
  for (const row of rows) {
    const words = fold(`${row.title} ${row.snippet ?? ""} ${row.url}`)
      .split(/[^a-z0-9]+/)
      .filter(Boolean)
      .map(stem);
    const related = rest.some((word) =>
      words.some((have) => sharesPrefix(have, word)),
    );
    if (!related) unrelated += 1;
  }
  return unrelated * 2 > rows.length;
}

/**
 * Whether a row's word and a query's are one word in two forms (review 5):
 * either starts with the other, the shorter of four letters or more
 * ("braise" and "braised", "pull" and "pulled"); a shorter word only whole.
 */
function sharesPrefix(have: string, word: string): boolean {
  if (have === word) return true;
  const [short, long] =
    have.length <= word.length ? [have, word] : [word, have];
  return short.length >= 4 && long.startsWith(short);
}

/** How a run's poor searches are said in its answer (a note). */
export function poorSearchNote(poor: number, judged: number): string {
  return `web search returned poor results: ${poor} of ${judged} search${judged === 1 ? "" : "es"} answered mostly a query's first word, so the search engines may be struggling`;
}
