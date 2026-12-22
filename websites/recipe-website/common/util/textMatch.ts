/**
 * Matching a search's words in a recipe's steps and notes (51c's rules,
 * shared since 71a): the curator's deep search
 * (`editor/controller/curation/search.ts`) and `/search`'s "Also look in
 * steps and notes" read them the same way. Pure and browser-safe; who reads
 * the recipe files is `controller/data/readRecipeTexts.ts`.
 */
import { fieldMatches } from "../components/SearchForm/queryLanguage";
import { fold } from "./fold";

/** A recipe's steps and notes as plain words, in reading order. */
export interface RecipeText {
  steps: string[];
  notes: string[];
}

/** One recipe's text, plain (for the snippet) and folded (for matching). */
export interface TextEntry {
  plain: RecipeText;
  folded: RecipeText;
}

/**
 * Where a word was found: the step's or note's number (1-based, as the
 * recipe page numbers them) and the words around it, so a reader sees *why*
 * "frother" found the latte.
 */
export interface TextHit {
  field: "steps" | "notes";
  number: number;
  text: string;
}

/** The characters a snippet keeps before and after its match. */
export const SNIPPET_BEFORE = 40;
export const SNIPPET_AFTER = 80;

export function textEntry(plain: RecipeText): TextEntry {
  return {
    plain,
    folded: { steps: plain.steps.map(fold), notes: plain.notes.map(fold) },
  };
}

/** Free text's words, folded, as every matcher here reads them. */
export function freeTextWords(text: string): string[] {
  return fold(text).split(/\s+/).filter(Boolean);
}

/** What the search index reads from a recipe. */
export interface IndexedFields {
  name: string;
  tags?: readonly string[];
  ingredients?: readonly string[];
  description?: string;
}

/** The best of the index's own fields `word` appears in, or none. */
export function indexFieldFor(
  row: IndexedFields,
  word: string,
): "name" | "tags" | "ingredients" | "description" | undefined {
  if (fieldMatches(row.name, word)) return "name";
  if ((row.tags ?? []).some((tag) => fieldMatches(tag, word))) return "tags";
  if ((row.ingredients ?? []).some((line) => fieldMatches(line, word))) {
    return "ingredients";
  }
  if (row.description && fieldMatches(row.description, word)) {
    return "description";
  }
  return undefined;
}

/**
 * Where `needle` (folded) matches `hay` (folded) by `fieldMatches`'s rule
 * — a multi-word needle anywhere, any other at the start or at a word's
 * start — or -1. The position is what `fieldMatches` does not answer and
 * the snippet needs; the tests hold the two side by side.
 */
export function matchIndex(hay: string, needle: string): number {
  if (!needle) return -1;
  if (/\s/.test(needle)) return hay.indexOf(needle);
  if (hay.startsWith(needle)) return 0;
  /* A needle with punctuation is in no word (words are letters and digits). */
  if (!WORD_ONLY.test(needle)) return -1;
  /* Each place it occurs, until one starts a word: `indexOf` is what keeps a
   * warm search over a thousand recipes' steps fast (51c's measurement). */
  for (
    let at = hay.indexOf(needle, 1);
    at > 0;
    at = hay.indexOf(needle, at + 1)
  ) {
    if (!WORD_CHAR.test(hay[at - 1])) return at;
  }
  return -1;
}

const WORD_ONLY = /^[\p{L}\p{N}]+$/u;
const WORD_CHAR = /[\p{L}\p{N}]/u;

/**
 * The words around a match. `fold` keeps a precomposed text's length
 * (`util/fold.ts`), so the folded offset is the plain one; where it is not
 * (decomposed text), the snippet starts at the text's start instead.
 */
export function snippetAt(plain: string, folded: string, at: number): string {
  const width = SNIPPET_BEFORE + SNIPPET_AFTER;
  if (plain.length <= width) return plain;
  const offset = plain.length === folded.length ? at : 0;
  /* The window, moved back from the text's end so none of it is wasted. */
  let end = Math.min(
    plain.length,
    Math.max(0, offset - SNIPPET_BEFORE) + width,
  );
  let start = Math.max(0, end - width);
  /* Whole words: forward to a word start, back to a word end. */
  if (start > 0) {
    const space = plain.indexOf(" ", start - 1);
    if (space >= 0 && space < offset) start = space + 1;
  }
  if (end < plain.length) {
    const space = plain.lastIndexOf(" ", end);
    if (space > offset) end = space;
  }
  const body = plain.slice(start, end).trim();
  return `${start > 0 ? "…" : ""}${body}${end < plain.length ? "…" : ""}`;
}

/** The first step, then note, `word` appears in, or none. */
export function textHit(entry: TextEntry, word: string): TextHit | undefined {
  for (const field of ["steps", "notes"] as const) {
    const folded = entry.folded[field];
    for (let index = 0; index < folded.length; index += 1) {
      const at = matchIndex(folded[index], word);
      if (at < 0) continue;
      return {
        field,
        number: index + 1,
        text: snippetAt(entry.plain[field][index], folded[index], at),
      };
    }
  }
  return undefined;
}

/** How a recipe's steps and notes answered the words. */
export interface TextMatch {
  /** Every word together, in one step or note. */
  phrase: boolean;
  /** Where the phrase was, or each missed word, in order. Never empty. */
  hits: TextHit[];
}

/**
 * The steps and notes are stricter than the index (51c review): "dutch
 * oven" must not keep every recipe that says "Preheat oven". Several words:
 * the whole phrase in one step or note first; otherwise the words the index
 * fields `missed` must all be there (AND). One word is the same rule either
 * way.
 */
export function matchText(
  entry: TextEntry,
  words: readonly string[],
  missed: readonly string[],
): TextMatch | undefined {
  if (words.length > 1) {
    const phrase = textHit(entry, words.join(" "));
    if (phrase) return { phrase: true, hits: [phrase] };
  }
  if (missed.length === 0) return undefined;
  const hits: TextHit[] = [];
  for (const word of missed) {
    const hit = textHit(entry, word);
    if (!hit) return undefined;
    hits.push(hit);
  }
  return { phrase: false, hits };
}

/** A recipe only its steps or notes bring in, and where. */
export interface FoundInText extends TextHit {
  phrase: boolean;
}

/**
 * The recipes a search finds only by reading steps and notes: at least one
 * word is in none of the index's fields, and `matchText` finds it. A recipe
 * whose own fields hold every word is the ordinary results' and is left out
 * here, whatever its steps say.
 */
export function findInText<R extends IndexedFields & { slug: string }>(
  recipes: readonly R[],
  entries: ReadonlyMap<string, TextEntry>,
  words: readonly string[],
): Map<string, FoundInText> {
  const found = new Map<string, FoundInText>();
  if (words.length === 0) return found;
  for (const recipe of recipes) {
    const entry = entries.get(recipe.slug);
    if (!entry) continue;
    const missed = words.filter((word) => !indexFieldFor(recipe, word));
    if (missed.length === 0) continue;
    const match = matchText(entry, words, missed);
    if (match) {
      found.set(recipe.slug, { ...match.hits[0], phrase: match.phrase });
    }
  }
  return found;
}
