/**
 * Two recipe names the same dish (De17, 58e1), apart from the planner so
 * a follow-up's reader (`planFollowRead.ts`, 58e2) needs no planner.
 */
import { fold } from "./fold";

/** Two names are the same dish when their word sets overlap this much (De17). */
export const SAME_DISH_JACCARD = 0.6;

/** Words a recipe's name carries that don't make it another dish. */
const NAME_NOISE = new Set([
  "a",
  "an",
  "and",
  "authentic",
  "best",
  "classic",
  "easy",
  "favorite",
  "favourite",
  "homemade",
  "my",
  "of",
  "perfect",
  "quick",
  "recipe",
  "simple",
  "the",
  "ultimate",
  "with",
]);

/**
 * A name's words for `sameDish`: folded, the parentheses dropped ("Gyudon
 * (Japanese Beef Rice Bowl)" is "gyudon"), the noise words off, a plural's
 * "s" off.
 */
export function dishWords(name: string): Set<string> {
  const text = fold(name)
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^a-z0-9]+/g, " ");
  return new Set(
    text
      .split(" ")
      .filter((word) => word && !NAME_NOISE.has(word))
      .map((word) =>
        word.length > 3 && word.endsWith("s") && !word.endsWith("ss")
          ? word.slice(0, -1)
          : word,
      ),
  );
}

/**
 * Two recipes' names the same dish (De17): their word sets equal, or a
 * Jaccard overlap of at least `SAME_DISH_JACCARD` — so "Gyudon" and
 * "Gyudon (Japanese Beef Rice Bowl)" are one dish, "Chicken Tacos" and
 * "Fish Tacos" two.
 */
export function sameDish(a: string, b: string): boolean {
  const x = dishWords(a);
  const y = dishWords(b);
  if (x.size === 0 || y.size === 0) return fold(a).trim() === fold(b).trim();
  return sameDishWords(x, y);
}

/** `sameDish` on words already read (`dishWords`); none is no dish. */
export function sameDishWords(
  x: ReadonlySet<string>,
  y: ReadonlySet<string>,
): boolean {
  if (x.size === 0 || y.size === 0) return false;
  let both = 0;
  for (const word of x) if (y.has(word)) both++;
  return both / (x.size + y.size - both) >= SAME_DISH_JACCARD;
}
