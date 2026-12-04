/**
 * 60a (Da4): the words that say how many meals one cook feeds — "cook
 * once, eat three times", "leftovers for 3 days", "each cook should last 2
 * meals", "no more than 2 meals from one pot", "4 meals per cook". One
 * module, so the plan's read (`intents/planDays.ts`) and a wish's
 * (`wishes.ts`, a typed chip, a follow-up) agree on them: "one pot meals"
 * or "a batch of soup for weekday meals" say no number of meals a cook
 * feeds, and are not a cap.
 *
 * Pure: the page imports it too (through `wishes.ts`).
 */
import { fold } from "recipe-website-common/util/fold";

const NUMBERS: Readonly<Record<string, number>> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
};
const numberOf = (word: string): number =>
  /^\d+$/.test(word) ? Number(word) : (NUMBERS[word] ?? NaN);
const NUMBER_RE =
  "(\\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen)";
const TIMES_RE = `(${NUMBER_RE.slice(1, -1)}|twice|thrice)`;

/** On folded text; group 1 is the number of meals. */
const MEALS_PER_COOK_WORDS: readonly RegExp[] = [
  new RegExp(
    `\\bcook(?:ing)? once\\b[ ,;:-]*(?:and |to |then )?eat (?:it |them |each |every )?(?:up to |at most |no more than )?${TIMES_RE}(?: times)?\\b`,
  ),
  new RegExp(`\\bleft ?overs? for ${NUMBER_RE} days?\\b`),
  new RegExp(
    `\\b(?:each|every|one|a) (?:cook|pot|batch)(?: should| must| can| will| to| that)? (?:lasts?|feeds?|covers?|makes?|does|stretch(?:es)? (?:to|over|across)|goes? (?:for|over|to)) (?:up to |at most |no more than |for )?${NUMBER_RE} meals?\\b`,
  ),
  new RegExp(
    `\\b(?:no more than|not more than|at most|up to|max(?:imum)?(?: of)?) ${NUMBER_RE} meals? (?:from|out of|per|a|each|of) (?:one |a |each |every |the same )?(?:cook|pot|batch|recipe)\\b`,
  ),
  new RegExp(
    `\\b${NUMBER_RE} meals? (?:from|out of|per|a|each) (?:one |a |each |every |the same )?(?:cook|pot|batch)\\b`,
  ),
];

/** 60a: the chip a cap read from the ask shows, and Run again reads back. */
export function mealsPerCookWords(meals: number): string {
  return `cook once, eat up to ${meals} times`;
}

/**
 * 60a (Da4): how many meals one cook feeds, as `text` says it — the number
 * said (2 or more; "eat twice" is 2) and the words that said it (folded) —
 * or `undefined`. One meal a cook is "no leftovers", not a cap.
 */
export function mealsPerCookIn(
  text: string,
): { meals: number; words: string } | undefined {
  const folded = fold(text).replace(/[’‘]/g, "'");
  for (const pattern of MEALS_PER_COOK_WORDS) {
    const match = pattern.exec(folded);
    if (!match) continue;
    const word = match[1];
    const meals =
      word === "twice" ? 2 : word === "thrice" ? 3 : numberOf(word ?? "");
    if (!Number.isFinite(meals) || meals < 2) continue;
    return { meals, words: match[0] };
  }
  return undefined;
}
