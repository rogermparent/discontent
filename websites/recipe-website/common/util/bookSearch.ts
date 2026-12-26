/**
 * Searching the shelf: which line of which paper cookbook has a dish. Pure
 * and browser-safe, so `/books` and a search page can share it.
 *
 * Every word must be in the line or in the heading above it, in any order:
 * an index prints "short ribs, braised". A word matches at a word's start, as
 * the recipe search does, and one and many are the same ("cherry pies" finds
 * "pie, cherry").
 */
import type { BookLine, CookBook } from "./bookIndex";
import { fold } from "./fold";

/** One line found, and the book it is in. */
export interface BookHit {
  book: Pick<CookBook, "id" | "title" | "author">;
  line: BookLine;
}

/** Words an index leaves out or moves about. */
const SMALL = new Set([
  "a",
  "an",
  "the",
  "and",
  "with",
  "of",
  "in",
  "or",
  "for",
]);

function words(text: string): string[] {
  return fold(text)
    .replace(/['’]/g, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/** One of a thing: "cherries" → "cherry", "tomatoes" → "tomato", "ribs" → "rib". */
export function oneOf(word: string): string {
  if (word.length < 4) return word;
  if (/ies$/.test(word) && word.length > 4) return `${word.slice(0, -3)}y`;
  if (/(?:oes|shes|ches|xes|sses)$/.test(word)) return word.slice(0, -2);
  if (/[^su]s$/.test(word)) return word.slice(0, -1);
  return word;
}

/** The words a search is for; the small ones only when there are no others. */
export function bookQueryWords(query: string): string[] {
  const all = words(query);
  const telling = all.filter((word) => !SMALL.has(word));
  return telling.length > 0 ? telling : all;
}

function has(line: readonly string[], word: string): boolean {
  const one = oneOf(word);
  return line.some((each) => each.startsWith(word) || oneOf(each) === one);
}

/** Higher is nearer: the dish itself first, then what its heading brings in. */
function nearness(line: BookLine, query: readonly string[]): number {
  const own = words(line.text);
  if (!query.every((word) => has(own, word))) {
    const all = [...own, ...words(line.under ?? "")];
    return query.every((word) => has(all, word)) ? 1 : 0;
  }
  return own.length <= query.length ? 3 : 2;
}

/**
 * The lines that answer `query`, nearest first, at most `limit`; `total` is
 * how many there are.
 */
export function searchBooks(
  books: readonly CookBook[],
  query: string,
  limit = 50,
): { hits: BookHit[]; total: number } {
  const wanted = bookQueryWords(query);
  if (wanted.length === 0) return { hits: [], total: 0 };
  const found: (BookHit & { near: number })[] = [];
  for (const { id, title, author, lines } of books) {
    const book = { id, title, ...(author ? { author } : {}) };
    for (const line of lines) {
      const near = nearness(line, wanted);
      if (near > 0) found.push({ book, line, near });
    }
  }
  /* The sort is stable: the same nearness keeps the shelf's order. */
  found.sort((a, b) => b.near - a.near);
  return {
    hits: found.slice(0, limit).map(({ book, line }) => ({ book, line })),
    total: found.length,
  };
}

/** "page 214", "pages 98, 101", "pages 301–3". */
export function pagesText(pages: string): string {
  return `${/[,–]/.test(pages) ? "pages" : "page"} ${pages}`;
}
