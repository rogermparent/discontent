import {
  INTENT_COUNT_MAX,
  askedCount,
} from "recipe-editor/controller/agent/intents/text";

/** The words `askedCount` reads as a number, with what goes along ("a few"). */
const NUMBER =
  /\b(?:\d+|(?:a )?(?:couple(?: of)?|few)|one|two|three|four|five|six|seven|eight|nine|ten)\b/gi;

/** How many an ask may name. */
export const COUNT_MIN = 1;
export const COUNT_MAX = INTENT_COUNT_MAX;

/**
 * The same ask for another number of recipes: "3 new lentil soups" with 5 is
 * "5 new lentil soups". Only the word the curator itself reads as the count
 * changes (`askedCount`, read back here to be sure), so "a 30 minute dinner"
 * keeps its 30. `undefined` when the ask names no count: there is then no
 * count to change.
 */
export function recount(ask: string, count: number): string | undefined {
  const now = askedCount(ask);
  if (now === undefined) return undefined;
  if (count === now) return ask;
  for (const match of ask.matchAll(NUMBER)) {
    const next =
      ask.slice(0, match.index) +
      String(count) +
      ask.slice(match.index + match[0].length);
    /* The first number that moves the count is the one it was read from. */
    if (askedCount(next) === count) return next;
  }
  return undefined;
}
