/**
 * Whether two recipe names read as the same dish (51a, Dd2 of epic 51: "a
 * name close to one of Roger's is shown marked 'Close to yours'"). Folded
 * (case, accents, punctuation), stop words and filler dropped, then the
 * word sets compared by Dice similarity. Versions of a dish that differ in a
 * method word (oven / slow cooker) are different dishes, so method words stay.
 * 51b's online plan reuses it, and 53e's `closeDishName` builds on it.
 */
import { fold } from "./fold";
import { wordDice } from "./wordDice";

/** Words that do not tell one dish from another. */
const FILLER = new Set([
  "a",
  "an",
  "the",
  "and",
  "or",
  "with",
  "for",
  "of",
  "to",
  "in",
  "my",
  "best",
  "easy",
  "simple",
  "perfect",
  "recipe",
  "recipes",
  "homemade",
  "ultimate",
  "favorite",
  "favourite",
  "classic",
  "how",
  "make",
]);

/** A name's content words, folded, de-pluralised, in order. */
export function nameWords(name: string): string[] {
  return fold(name)
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((word) => word && !FILLER.has(word))
    .map((word) =>
      word.length > 3 && word.endsWith("s") ? word.slice(0, -1) : word,
    );
}

/** Dice similarity at or above which two names are one dish. */
export const CLOSE_NAME_MIN = 0.85;

export function closeRecipeName(a: string, b: string): boolean {
  const left = nameWords(a);
  const right = nameWords(b);
  if (left.length === 0 || right.length === 0) return false;
  return wordDice(left, right) >= CLOSE_NAME_MIN;
}

/** Where a name gives another name for its dish: "(…)", "[…]", "|", " - ", ":". */
const NAME_PART_CUTS = /\s*[()[\]|:]\s*|\s+[-–—]\s+/;

/**
 * Whether two names read as one dish, a little looser than
 * `closeRecipeName` (53e, De1): close as a whole, or one name's other name
 * for itself — the part in brackets, or either side of a bar, a dash or a
 * colon, of two words or more — close to the other name whole. "Ham
 * Croquettes" and "Croquetas de Jamón (Ham Croquettes)" are one dish;
 * "Pulled Pork Tacos (Slow Cooker)" and "Pulled Pork Sandwiches (Slow
 * Cooker)" are not, since a part is only ever compared with the other whole
 * name. The online plan's picks use it among themselves; "already have"
 * keeps `closeRecipeName`.
 */
export function closeDishName(a: string, b: string): boolean {
  return closeRecipeName(a, b) || partClose(a, b) || partClose(b, a);
}

/** Whether a part of `name` (of two words or more) is close to `whole`. */
function partClose(name: string, whole: string): boolean {
  return name
    .split(NAME_PART_CUTS)
    .map((part) => part.trim())
    .filter((part) => part && part !== name.trim())
    .some(
      (part) => nameWords(part).length >= 2 && closeRecipeName(part, whole),
    );
}

/**
 * `closeDishName` one way, for a search title's dish before its page is
 * read (53e review, De1-1): close as a whole, or a part of the title close
 * to the read name whole — never a part of the read name. A kept
 * "Thanksgiving Leftovers: Mashed Potato Croquettes" would otherwise make
 * every "Thanksgiving Leftovers - …" title its dish, unread; a "Croquetas
 * de Jamón (Ham Croquettes)" title is still a kept "Ham Croquettes".
 */
export function closeDishTitle(title: string, name: string): boolean {
  return closeRecipeName(title, name) || partClose(title, name);
}
