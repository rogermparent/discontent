/**
 * A recipe name without its page's SEO dressing (63a, F9). Deterministic
 * and conservative; four rules, in this order:
 *
 * 1. **A pipe-joined title that repeats itself is its first part**:
 *    "Kuzhi Paniyaram Recipe | Chettinad Kuzhi Paniyaram Recipe" is "Kuzhi
 *    Paniyaram Recipe" (a later part holds every word of the first: the
 *    same name again, for a search engine). A second name stays —
 *    "Croquetas de Jamón | Ham Croquettes", "Authentic Thai Coconut Rice
 *    Pancakes | Khanom Krok": both are the dish's, and the curator's
 *    same-dish check reads both (53e).
 * 2. **What follows "Recipe" and a dash goes**: "South Indian Paniyaram
 *    Recipe - 3 types - Classic, Carrot & Spinach" is "South Indian
 *    Paniyaram". A dash with no "Recipe" before it stays ("Chili - Texas
 *    Style").
 * 3. **The word "Recipe" goes** wherever it is not the first word:
 *    "Lebanese chickpea stew recipe", "Pan-Seared Salmon Recipe with Beurre
 *    Blanc Sauce", "Southern Mixed Greens Recipe (Mess O' Greens)". The
 *    plural stays ("Grandma's Recipes Chili" is someone's wording), so does
 *    the name's case, and so does a name that is nothing without it ("The
 *    Best Recipe").
 * 4. **A trailing marketing aside goes**: "Mediterranean Orzo and Beans
 *    (Healthy One-Pot Dinner)". Only a bracketed aside at the very end,
 *    and only when
 *    - every word of it is praise ("easy", "healthy", "best ever"), a meal
 *      or filler word ("dinner", "meal", "video"), a count or a time ("30
 *      minute"), or one of "one pot" / "one pan"; and
 *    - at least one of them is praise, a meal word or filler — so "(One
 *      Pot)" alone stays, as any aside that says what the dish is does:
 *      "(Danish Pancake Balls)", "(Mini Dutch Pancakes)", "(Phở Bò)",
 *      "(Mess O' Greens)", "(Slow Cooker)", "(Instant Pot)", "(Vegan)",
 *      "(Gluten-Free)", "(Copycat)", "(Small Batch)".
 *
 * A rule that would leave nothing (or one letter) leaves the name as it
 * was.
 *
 * Pure, and safe in the browser.
 */
import { fold } from "./fold";

/** Words that sell the recipe and say nothing of the dish. */
const PRAISE = new Set(
  (
    "easy easiest quick quickest fast simple simplest healthy healthier " +
    "best perfect delicious tasty yummy amazing incredible ultimate " +
    "favorite favourite famous foolproof fail proof awesome great good " +
    "super really so very ever family kid kids friendly approved " +
    "weeknight weeknights busy budget cheap hearty cozy cosy comforting " +
    "comfort flavorful flavourful crowd pleaser pleasing must try"
  ).split(" "),
);

/** Meal and filler words: what the page is, not the dish. */
const MEAL_OR_FILLER = new Set(
  (
    "dinner dinners supper lunch lunches breakfast brunch meal meals " +
    "recipe recipes idea ideas video videos tutorial"
  ).split(" "),
);

/** Words that count for nothing either way. */
const GLUE = new Set(
  (
    "a an the and or with for in of to my our your this that is its " +
    "one pot pan minute minutes min mins hour hours ingredient ingredients"
  ).split(" "),
);

/** A bracketed aside at the end of a name: "(…)", "[…]", "{…}". */
const TRAILING_ASIDE = /\s*[([{]([^()[\]{}]*)[)\]}]\s*$/;

/** Is this aside marketing alone (see the module note)? */
export function marketingAside(aside: string): boolean {
  const words = fold(aside)
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
  if (words.length === 0) return false;
  let sells = false;
  for (const word of words) {
    if (PRAISE.has(word) || MEAL_OR_FILLER.has(word)) sells = true;
    else if (!GLUE.has(word) && !/^\d+$/.test(word)) return false;
  }
  return sells;
}

/** `next` when it still names something, else `name` as it was. */
function kept(name: string, next: string): string {
  const text = next.replace(/\s+/g, " ").trim();
  return /[\p{L}\p{N}]{2}/u.test(text) ? text : name;
}

/** A name's words, folded, "recipe" aside. */
function nameWords(text: string): string[] {
  return fold(text)
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(" ")
    .filter((word) => word && word !== "recipe");
}

/** Rule 1: the first part of a pipe-joined title a later part repeats. */
function firstPart(name: string): string {
  if (!name.includes("|")) return name;
  const [first, ...rest] = name
    .split("|")
    .map((part) => part.trim())
    .filter(Boolean);
  if (!first || rest.length === 0) return name;
  const words = nameWords(first);
  const repeated =
    words.length > 0 &&
    rest.some((part) => {
      const other = new Set(nameWords(part));
      return words.every((word) => other.has(word));
    });
  return repeated ? kept(name, first) : name;
}

/** Rule 2: what follows "Recipe" and a dash. */
function beforeRecipeDash(name: string): string {
  const match = /^(.*?\S)\s+recipe\s+[-–—:]\s+.*$/i.exec(name);
  return match ? kept(name, match[1]) : name;
}

/** Rule 3: the word "Recipe", unless it leads. */
function withoutRecipeWord(name: string): string {
  const next = name
    .replace(/(?<=\S\s+)recipe(?![\p{L}\p{N}'’-])/giu, " ")
    .replace(/\s+([,;:!?)\]}])/g, "$1");
  if (next === name) return name;
  /* "The Best Recipe": what is left must still name a dish. */
  const names = nameWords(next.replace(TRAILING_ASIDE, " ")).some(
    (word) => !PRAISE.has(word) && !MEAL_OR_FILLER.has(word) && !GLUE.has(word),
  );
  return names ? kept(name, next) : name;
}

/** Rule 4: a trailing marketing aside. */
function withoutMarketingAside(name: string): string {
  const match = TRAILING_ASIDE.exec(name);
  if (!match || !marketingAside(match[1])) return name;
  return kept(name, name.slice(0, match.index));
}

/**
 * `name` without its SEO dressing (see the module note); the name as it
 * was when no rule applies.
 */
export function tidyRecipeName(name: string): string {
  return withoutMarketingAside(
    withoutRecipeWord(beforeRecipeDash(firstPart(name))),
  );
}
