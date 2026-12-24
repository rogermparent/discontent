import { CONFUSABLE_WORDS } from "./ingredientNames";
import { fold } from "./fold";

/*
 * The word someone meant when the word they typed is nowhere in the book
 * ("avacado", "avocado"). A doubled letter is no typo here, nor to the search
 * engine, which reads "gnochi" as "gnocchi" by itself.
 *
 * Search asks only after it found nothing, and says what it did, so this may
 * reach further than Make's `typoOf` (`makeable.ts`), which quietly calls two
 * ingredients the same: two letters out in a long word, a swap in a short one.
 */

/** Shorter words are left alone: nearly all of them sit next to another. */
const MIN_WORD = 4;
/** From here on, any one edit is a typo; below, only a swap. */
const ONE_EDIT_WORD = 6;
/** Both words this long: two edits. */
const TWO_EDIT_WORD = 8;

/**
 * Edits between two words, a swap of neighbours counting as one ("chikcen"),
 * or `limit + 1` once it is more than `limit`.
 */
export function editsBetween(a: string, b: string, limit: number): number {
  const over = limit + 1;
  if (Math.abs(a.length - b.length) > limit) return over;
  let before: number[] = [];
  let last = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    let least = i;
    for (let j = 1; j <= b.length; j += 1) {
      let edits = Math.min(
        last[j] + 1,
        row[j - 1] + 1,
        last[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        edits = Math.min(edits, before[j - 2] + 1);
      }
      row.push(edits);
      least = Math.min(least, edits);
    }
    if (least > limit) return over;
    before = last;
    last = row;
  }
  return Math.min(last[b.length], over);
}

/** The same letters with two neighbours swapped. */
function differsBySwap(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i += 1;
  return (
    i < a.length - 1 &&
    a[i] === b[i + 1] &&
    a[i + 1] === b[i] &&
    a.slice(i + 2) === b.slice(i + 2)
  );
}

const singled = (word: string) => word.replace(/(\p{L})\1+/gu, "$1");

/** How far `word` is from `typed` when it may be what was meant. */
function closeness(typed: string, word: string): number | undefined {
  /* A typo rarely starts the word, unless it swaps its first two letters. */
  if (typed[0] !== word[0] && !(typed[0] === word[1] && typed[1] === word[0])) {
    return undefined;
  }
  const limit = Math.min(typed.length, word.length) >= TWO_EDIT_WORD ? 2 : 1;
  const [a, b] = [singled(typed), singled(word)];
  const edits = editsBetween(a, b, limit);
  if (edits > limit) return undefined;
  if (
    edits > 0 &&
    Math.max(typed.length, word.length) < ONE_EDIT_WORD &&
    !differsBySwap(a, b)
  ) {
    return undefined;
  }
  if (CONFUSABLE_WORDS.has([typed, word].sort().join("|"))) return undefined;
  return edits;
}

/** Folded words, and how many recipes say each. */
export type BookWords = ReadonlyMap<string, number>;

/**
 * The book's word closest to `typed` (folded), or none. The nearest wins;
 * of two as near, the one that finds more recipes.
 */
export function closestWord(
  typed: string,
  words: BookWords,
): string | undefined {
  if (typed.length < MIN_WORD) return undefined;
  let nearest = Infinity;
  let tied: string[] = [];
  for (const word of words.keys()) {
    if (word.length < MIN_WORD) continue;
    const edits = closeness(typed, word);
    if (edits === undefined || edits > nearest) continue;
    if (edits < nearest) tied = [];
    nearest = edits;
    tied.push(word);
  }
  if (tied.length < 2) return tied[0];
  /* A search finds word beginnings: "tomato" answers for "tomatoes" too. */
  const reach = (start: string) => {
    let recipes = 0;
    for (const [word, count] of words) {
      if (word.startsWith(start)) recipes += count;
    }
    return recipes;
  };
  return tied
    .map((word) => ({ word, recipes: reach(word) }))
    .sort((a, b) => b.recipes - a.recipes || (a.word < b.word ? -1 : 1))[0]
    .word;
}

/** What a recipe is called and made of. */
export interface WordedRecipe {
  name: string;
  tags?: readonly string[];
  ingredients?: readonly string[];
}

/**
 * Every word in the recipes' names, tags and ingredients. Not their
 * descriptions: those are prose, where a food the book hasn't got is one
 * letter from an ordinary word ("currant", "current").
 */
export function bookWords(recipes: Iterable<WordedRecipe>): BookWords {
  const counts = new Map<string, number>();
  for (const { name, tags = [], ingredients = [] } of recipes) {
    const said = new Set<string>();
    for (const text of [name, ...tags, ...ingredients]) {
      for (const word of fold(text).match(/\p{L}+/gu) ?? []) said.add(word);
    }
    for (const word of said) counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  return counts;
}
