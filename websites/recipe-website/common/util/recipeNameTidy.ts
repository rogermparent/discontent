/**
 * A recipe name without its page's SEO dressing (63a, F9). Deterministic
 * and conservative; the rules run in this order, again until nothing
 * changes (so the tidy of a tidy name is itself):
 *
 * 1. **A pipe-joined title that repeats itself is its first part**:
 *    "Kuzhi Paniyaram Recipe | Chettinad Kuzhi Paniyaram Recipe" is "Kuzhi
 *    Paniyaram Recipe" — a later part holds every word of the first, and
 *    the first is two words or more, or the later part adds no dish word
 *    ("Chicken | Chicken and Rice Casserole" stays: the second part is
 *    another dish). A second name stays — "Croquetas de Jamón | Ham
 *    Croquettes", "Authentic Thai Coconut Rice Pancakes | Khanom Krok":
 *    both are the dish's, and the curator's same-dish check reads both
 *    (53e).
 * 2. **"Recipe" and a dash split the name; the half that names the dish
 *    stays**: "South Indian Paniyaram Recipe - 3 types - Classic, Carrot &
 *    Spinach" is "South Indian Paniyaram"; "Best Recipe - Chicken
 *    Parmesan" and "Instant Pot Recipe - Chicken Tikka Masala" are their
 *    tails. A dash with no "Recipe" before it stays ("Chili - Texas
 *    Style").
 * 3. **The word "Recipe" goes** only where it is the name's own filler: at
 *    the end, before a trailing aside, before "with", a comma or a colon —
 *    "Lebanese chickpea stew recipe", "Pan-Seared Salmon Recipe with
 *    Beurre Blanc Sauce", "Southern Mixed Greens Recipe (Mess O' Greens)"
 *    — and "<praise> Recipe for X" is X ("The Best Recipe for Chocolate
 *    Chip Cookies"). It stays inside a phrase ("The Recipe Critic's
 *    Lasagna", "Secret Recipe Club Brownies", "Mom's Recipe for Chili"),
 *    inside an aside ("Chili (My Mom's Recipe)"), as the first word, as a
 *    plural, and where nothing that names a dish would be left ("The Best
 *    Recipe"). The name's case is never changed.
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

/** How a dish is cooked: beside "Recipe", no dish's name ("Instant Pot Recipe - …"). */
const METHOD = new Set(
  (
    "instant instantpot slow cooker crock crockpot pressure air fryer " +
    "airfryer oven stovetop skillet sheet grill grilled baked microwave " +
    "homemade copycat"
  ).split(" "),
);

/** A bracketed aside at the end of a name: "(…)", "[…]", "{…}". */
const TRAILING_ASIDE = /\s*[([{]([^()[\]{}]*)[)\]}]\s*$/;

/** How many times the rules run again at most (each pass shortens the name). */
const PASSES_MAX = 6;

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

/** A word that could name a dish: not praise, filler, glue or a number. */
function dishWord(word: string): boolean {
  return (
    !PRAISE.has(word) &&
    !MEAL_OR_FILLER.has(word) &&
    !GLUE.has(word) &&
    !/^\d+$/.test(word)
  );
}

/** Does `text` name a dish: a dish word that is no cooking method? */
function namesDish(text: string): boolean {
  return nameWords(text).some((word) => dishWord(word) && !METHOD.has(word));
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
  if (words.length === 0) return name;
  const own = new Set(words);
  const repeated = rest.some((part) => {
    const other = nameWords(part);
    if (!words.every((word) => other.includes(word))) return false;
    /* One word repeated inside a longer dish is that other dish's. */
    return (
      words.length >= 2 ||
      !other.some((word) => !own.has(word) && dishWord(word))
    );
  });
  return repeated ? kept(name, first) : name;
}

/** Rule 2: "Recipe" and a dash — the half that names the dish. */
function aroundRecipeDash(name: string): string {
  const match = /^(.*?\S)\s+recipe\s+[-–—:]\s+(.*\S)\s*$/i.exec(name);
  if (!match) return name;
  const [, head, tail] = match;
  if (namesDish(head)) return kept(name, head);
  return namesDish(tail) ? kept(name, tail) : name;
}

/** Where "Recipe" is the name's own filler: its end, or before these. */
const FILLER_RECIPE =
  /(?<=\S\s+)recipe(?=\s*$|\s*[,:]|\s+[([{][^()[\]{}]*[)\]}]\s*$|\s+with\s)/giu;

/** Rule 3: the word "Recipe", where it is filler. */
function withoutRecipeWord(name: string): string {
  /* "<praise> Recipe for X" is X; any other "Recipe for" stays. */
  const forDish = /^(.*?\S)\s+recipe\s+for\s+(.*\S)\s*$/i.exec(name);
  if (forDish) {
    const lead = nameWords(forDish[1]);
    return lead.every((word) => PRAISE.has(word) || GLUE.has(word)) &&
      namesDish(forDish[2])
      ? kept(name, forDish[2])
      : name;
  }
  const next = name
    .replace(FILLER_RECIPE, " ")
    .replace(/\s+([,;:!?)\]}])/g, "$1");
  if (next === name) return name;
  /* "The Best Recipe": what is left must still name a dish. */
  return nameWords(next.replace(TRAILING_ASIDE, " ")).some(dishWord)
    ? kept(name, next)
    : name;
}

/** Rule 4: a trailing marketing aside. */
function withoutMarketingAside(name: string): string {
  const match = TRAILING_ASIDE.exec(name);
  if (!match || !marketingAside(match[1])) return name;
  return kept(name, name.slice(0, match.index));
}

/**
 * `name` without its SEO dressing (see the module note); the name as it
 * was when no rule applies. Idempotent: the rules run until a pass changes
 * nothing.
 */
export function tidyRecipeName(name: string): string {
  let text = name;
  for (let pass = 0; pass < PASSES_MAX; pass += 1) {
    const next = withoutMarketingAside(
      withoutRecipeWord(aroundRecipeDash(firstPart(text))),
    );
    if (next === text) break;
    text = next;
  }
  return text;
}
