/**
 * 51b's small readings, pure: how many an ask wants, a web page's title as
 * a dish name, which results are not single recipes, a dish named in an ask
 * found among the recipes, a yield as a number, and servings as a scale.
 * Everything here is code, never a model's say (the brief: "never trust
 * model output"), and each is unit-tested on its own.
 */
import {
  closeRecipeName,
  nameWords,
} from "recipe-website-common/util/closeRecipeName";
import { fold } from "recipe-website-common/util/fold";

/** The most of anything an ask may ask for (the brief: N ≤ 10). */
export const INTENT_COUNT_MAX = 10;

/** The most people a plan scales for. */
export const SERVINGS_MAX = 50;

const NUMBER_WORDS: Readonly<Record<string, number>> = {
  one: 1,
  a: 1,
  two: 2,
  couple: 2,
  three: 3,
  few: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};

/** A whole number from 1 to `max`, else `undefined`. */
export function boundedCount(
  value: unknown,
  max = INTENT_COUNT_MAX,
): number | undefined {
  const number = typeof value === "string" ? Number(value) : value;
  return typeof number === "number" &&
    Number.isInteger(number) &&
    number >= 1 &&
    number <= max
    ? number
    : undefined;
}

/**
 * How many recipes an ask names ("3 pulled pork recipes", "five new soups"),
 * read from its words: a number, or a number word before "recipes",
 * "ones", "dishes" or the like, within a few words. `undefined` when it names
 * none (or more than `INTENT_COUNT_MAX`).
 */
export function askedCount(text: string): number | undefined {
  const words = fold(text)
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ");
  const nouns = /^(recipes?|ones?|dishes|dish|ideas?|kinds?|versions?|ways?)$/;
  for (const [index, word] of words.entries()) {
    const value = /^\d+$/.test(word)
      ? Number(word)
      : word in NUMBER_WORDS && word !== "a"
        ? NUMBER_WORDS[word]
        : undefined;
    if (value === undefined) continue;
    const ahead = words.slice(index + 1, index + 6);
    if (ahead.some((next) => nouns.test(next))) {
      return boundedCount(value);
    }
  }
  return undefined;
}

/**
 * A search result's title as a dish name: the site's name after a dash or
 * bar dropped ("Pulled Pork Recipe - The Modern Proper" → "Pulled Pork
 * Recipe"). `closeRecipeName` drops "recipe" itself.
 */
export function titleDish(title: string): string {
  const parts = title.split(/\s+[|–—-]\s+|\s+[|]\s*/);
  return (parts[0] ?? title).trim() || title.trim();
}

/**
 * How a recipe is cooked (53g review): never an ingredient line ("slow
 * cooker", "crock pot", "instant pot", "air fryer", "oven", "grilled") —
 * and (62e review) a word that makes a title's version of a dish its own
 * ("Pulled Pork (Slow Cooker)"), so `bareTitleDish` never drops it.
 */
export const METHOD_WORDS: ReadonlySet<string> = new Set(
  (
    "cooker crock crockpot pot instant instantpot instapot pressure air " +
    "airfryer fryer oven grill grilled grilling smoker smoked smoking " +
    "bake baked baking fry fried frying roast roasted roasting braise " +
    "braised braising slow sous vide skillet stovetop stove sheet pan " +
    "microwave bbq barbecue barbecued broil broiled steam steamed " +
    "poach poached saute sauteed dutch cast iron campfire"
  ).split(" "),
);

/**
 * 62e (De2): a possessive that is a dish's own name, never a cook's
 * ("Shepherd's Pie", "General Tso's Chicken", "Devil's Food Cake"):
 * `bareTitleDish` keeps it.
 */
const DISH_POSSESSIVES = new Set(
  (
    "shepherd shepherds hunter hunters baker bakers confectioner " +
    "confectioners devil devils angel angels tso gau gao bird birds pig " +
    "pigs lady ladies cottage farmer farmers king kings queen queens " +
    "monkey monkeys hermit miner miners fisherman fishermans sailor " +
    "sailors"
  ).split(" "),
);

/**
 * 62e review (De2-1): a cook's family name or title before a possessive
 * ("Grandma's", "Aunt Bee's", "Chef John's"): a person, so `bareTitleDish`
 * drops it.
 */
const PERSON_WORDS = new Set(
  (
    "grandma grandmas granny gran nana nanna nonna nonno oma opa abuela " +
    "abuelita mom moms mommy mama mamma momma mother dad dads daddy papa " +
    "pop pops grandpa grandad granddad aunt auntie aunty uncle chef cousin " +
    "sister brother wife husband"
  ).split(" "),
);

/** 62e (De2): praise a title adds to its dish ("Best Damn", "Amazing"). */
const PRAISE_WORDS =
  /\b(?:damn|amazing|awesome|incredible|outstanding|famous|delicious|fantastic|insanely|ridiculously|seriously|truly|absolutely|really)\b/gi;

/**
 * 62e review (De2-1): the words of a title's aside or tail that say
 * nothing of which version of the dish it is: filler, praise, how the page
 * shows it ("with Pictures", "Video", "8 Steps") and how it eats ("Tender
 * and Easy").
 */
const IDLE_WORDS = new Set(
  (
    "a an the and or with for of to in on my your our best easy easier " +
    "simple perfect perfectly recipe recipes homemade ultimate favorite " +
    "favourite classic how make made ever good great tender juicy moist " +
    "quick quicker fast faster video videos picture pictures photo photos " +
    "pic pics step steps print printable guide tutorial updated new no " +
    "without damn amazing awesome incredible outstanding famous " +
    "delicious fantastic insanely ridiculously seriously truly absolutely " +
    "really so very super"
  ).split(" "),
);

/**
 * Whether an aside or a tail of a title ("{Oven or Slow Cooker}", "8
 * Steps", "Korean Style") says nothing of which version of the dish it is
 * (62e review, De2-1): every word idle (`IDLE_WORDS`, a number), or a
 * method word in a choice ("Oven or Slow Cooker": either way, one dish) or
 * after "no" ("No Smoker", but never "No Bake": a no-bake cake is its own
 * version). "Slow Cooker", "Birria Style" and "Apple Cranberry" are not.
 */
function idleWords(text: string): boolean {
  const words: string[] = fold(text).match(/[a-z0-9]+/g) ?? [];
  const choice = words.includes("or");
  return words.every((word, index) => {
    if (/^\d+$/.test(word) || IDLE_WORDS.has(word)) return true;
    if (!METHOD_WORDS.has(word)) return false;
    if (choice) return true;
    const before = words[index - 1];
    return (
      (before === "no" || before === "without") &&
      !/^(?:bake|baked|baking)$/.test(word)
    );
  });
}

/**
 * Whether a tail of a title holds what makes its version of the dish its
 * own (62e review, De2-1): a method word ("… That Is Slow Cooked") or a
 * style ("… Korean Style"), outside a choice or a "no".
 */
function versionWords(text: string): boolean {
  const words: string[] = fold(text).match(/[a-z0-9]+/g) ?? [];
  const choice = words.includes("or");
  return words.some(
    (word, index) =>
      /^styled?$/.test(word) ||
      (METHOD_WORDS.has(word) &&
        !choice &&
        words[index - 1] !== "no" &&
        words[index - 1] !== "without"),
  );
}

/**
 * Whether a possessive's owner (its one or two words) is a person (62e
 * review, De2-1): a family word or a title ("Grandma's", "Aunt Bee's",
 * "Chef John's"); a first and last name, each capitalised ("Ree
 * Drummond's"); or a name the title says again after its dish ("Ree's
 * Pulled Pork Recipe | Ree Drummond | Food Network"). Never a dish's own
 * (`DISH_POSSESSIVES`: "Shepherd's", "General Tso's", "Sailor's").
 */
function personOwner(owner: string[], rest: string): boolean {
  const last = fold(owner.at(-1) ?? "").toLowerCase();
  if (DISH_POSSESSIVES.has(last)) return false;
  if (owner.some((word) => PERSON_WORDS.has(fold(word).toLowerCase()))) {
    return true;
  }
  if (owner.length === 2 && owner.every((word) => /^\p{Lu}/u.test(word))) {
    return true;
  }
  const restWords: string[] =
    fold(rest)
      .toLowerCase()
      .match(/[\p{L}.-]+/gu) ?? [];
  return restWords.includes(last);
}

/**
 * A search result's title as the dish it names, its dressing gone (62e,
 * De2): `titleDish`, then
 * - asides in braces, brackets or parentheses that say nothing of which
 *   version of the dish it is ("{Oven or Slow Cooker}", "(with Video)",
 *   "{Tender and Easy, No Smoker …": `idleWords`), one the title cuts off
 *   included — never one that does ("(Slow Cooker)", "(Birria Style)",
 *   "(Apple Cranberry)");
 * - a cook's possessive at the start ("Ree's", "Ree Drummond's",
 *   "Grandma's": `personOwner`), never a dish's own ("Shepherd's",
 *   "Sailor's");
 * - leading "This", "My", "Our", "Your" and praise ("Best Damn",
 *   "Amazing": `PRAISE_WORDS`);
 * - what the title says of it after "Recipe" and a colon when it is idle
 *   ("Pulled Pork Recipe : 8 Steps", never "… Recipe: Korean Style"), or
 *   after a verb when it names no method or style ("This Pulled Pork
 *   Recipe is Outstanding", "… That Are Perfect").
 *
 * The title's dish whole when what would stay is one word of a dish or
 * none ("Sailor's Soup", "Pie (Apple Cranberry)", "Grandma's Meatloaf"):
 * one word says too little to call a page yours unread (62e review).
 *
 * Case e's 2026-12-06 rerun read "Ree's Pulled Pork Recipe", "Best Pulled
 * Pork {Oven or Slow Cooker}" and "This Pulled Pork Recipe is
 * Outstanding", each a page close to Roger's own "Pulled Pork", and spent
 * its reads on them. Used beside `titleDish` for the close-to-yours check
 * before a read only: a kept dish's twin (`closeDishTitle`, which reads a
 * title's brackets), the preferred-site filter and `videoDish` keep the
 * title's own words.
 */
export function bareTitleDish(title: string): string {
  const dish = titleDish(title);
  const rest = title.slice(title.indexOf(dish) + dish.length);
  let text = dish
    .replace(/\s*([{([])([^})\]]*)(?:[})\]]|$)/g, (aside, _open, inner) =>
      idleWords(inner) ? " " : aside,
    )
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
  const possessive = text.match(/^((?:[\p{L}.-]+\s+)??)([\p{L}.-]+)'s?\s+/u);
  if (
    possessive &&
    personOwner([possessive[1].trim(), possessive[2]].filter(Boolean), rest) &&
    nameWords(text.slice(possessive[0].length)).length > 0
  ) {
    text = text.slice(possessive[0].length);
  }
  text = text
    .replace(/^(?:(?:this|that|my|our|your)\s+)+/i, "")
    .replace(PRAISE_WORDS, " ")
    .replace(/\s+/g, " ")
    .trim();
  /* What the title says of the dish: after "Recipe" and a colon, idle; or
   * after "Recipe is", "… That", a verb, naming no method or style. */
  const colon = text.match(/\s+recipes?\s*:\s*(.*)$/i);
  if (colon?.index !== undefined && idleWords(colon[1])) {
    text = text.slice(0, colon.index);
  } else {
    const said = text.match(
      /\s+(?:recipes?\s+(?:is|are|was|that|which|you|will|i|we|ever)\b|(?:is|are|that|which|will|you'll)\s)/i,
    );
    if (said?.index !== undefined && !versionWords(text.slice(said.index))) {
      text = text.slice(0, said.index);
    }
  }
  return nameWords(text).length >= 2 ? text.trim() : dish;
}

/** "25 Best Pulled Pork Recipes", "Pulled pork recipes": a list, not a recipe. */
export function looksLikeRoundup(title: string): boolean {
  const text = fold(title);
  return (
    /^\s*(?:the\s+)?\d+\+?\s/.test(text) ||
    /\b\d+\+?\s+(?:\w+\s+){0,4}(?:recipes|ideas|ways|dishes)\b/.test(text) ||
    /\b(?:recipes|ideas)\s*$/.test(titleDish(text)) ||
    /\b(?:roundup|round-up|collection of)\b/.test(text)
  );
}

/**
 * Hosts whose pages are not a recipe to import (a forum, a pin, a shop, an
 * encyclopedia): skipped before any page is read.
 */
const NOT_RECIPE_HOSTS = [
  "pinterest.",
  "reddit.com",
  "facebook.com",
  "instagram.com",
  "tiktok.com",
  "x.com",
  "twitter.com",
  "amazon.",
  "wikipedia.org",
  "quora.com",
  "yelp.com",
];

/**
 * The site a URL is on: its host without `www.` (with a port only when the
 * URL names one); `undefined` for a bad URL.
 */
export function hostOf(url: string): string | undefined {
  if (!URL.canParse(url)) return undefined;
  const parsed = new URL(url);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return undefined;
  }
  return parsed.host.replace(/^www\./, "").toLowerCase() || undefined;
}

/** Whether a URL is on a host whose pages are never a recipe. */
export function notRecipeHost(url: string): boolean {
  const host = hostOf(url);
  if (!host) return true;
  return NOT_RECIPE_HOSTS.some((skip) =>
    skip === "x.com"
      ? host === skip || host.endsWith(`.${skip}`)
      : host === skip.replace(/\.$/, "") || host.includes(skip),
  );
}

/**
 * Whether a URL is a file, not a page (53e): a PDF, a document, an e-book,
 * a sheet or an archive. Roger's croquettes run read a 34 MB scan of a 1913
 * cookbook for 15 s and found no recipe in it.
 */
export function notRecipeFile(url: string): boolean {
  if (!URL.canParse(url)) return true;
  return /\.(?:pdf|docx?|odt|rtf|epub|mobi|txt|xlsx?|csv|pptx?|zip)$/i.test(
    new URL(url).pathname,
  );
}

/** A recipe row as the plans read it. */
export interface NamedRecipe {
  slug: string;
  name: string;
  tags?: string[];
}

/**
 * One of `recipes` whose name is close to `name` (`closeRecipeName`), if
 * any: D2's "Close to yours".
 */
export function closeTo(
  name: string,
  recipes: readonly NamedRecipe[],
): NamedRecipe | undefined {
  return recipes.find((recipe) => closeRecipeName(name, recipe.name));
}

/** How a dish named in an ask was found among the recipes. */
export interface ResolvedDish {
  slug: string;
  name: string;
  how: "name" | "words" | "close";
  /**
   * The other recipes that answered the dish as well, when nothing settled
   * which one it is (the menu, the dish's course): the plan says so in a
   * Heads up rather than picking silently (51b review 2).
   */
  others?: NamedRecipe[];
}

/** What a dish's resolution may prefer: the menu's recipes, its course. */
export interface ResolvePreference {
  /** The holiday menu's recipe slugs. */
  menu?: ReadonlySet<string>;
  /** The course the dish is ("dessert"), when the ask or its words say. */
  course?: string;
  /** A recipe's course (the menu's grouping, else its course tag). */
  courseOf?: (recipe: NamedRecipe) => string | undefined;
}

/**
 * Among recipes that all answer a dish, the one to take: the one recipe on
 * the menu of the dish's course, else the one on the menu, else the one of
 * its course — `settled` when one of those singles one out. Otherwise the
 * best guess, flagged: a name whose last word is the dish's ("the turkey"
 * is "Roast Turkey", not "Turkey Gravy"), then fewer extra words, then the
 * shorter name, then the order given.
 */
function pickAmong(
  list: readonly NamedRecipe[],
  wanted: readonly string[],
  { menu = new Set(), course, courseOf }: ResolvePreference,
): { pick: NamedRecipe; others: NamedRecipe[]; settled: boolean } {
  const others = (pick: NamedRecipe) =>
    list.filter((recipe) => recipe.slug !== pick.slug);
  if (list.length === 1) return { pick: list[0], others: [], settled: true };
  const onMenu = (recipe: NamedRecipe) => menu.has(recipe.slug);
  const ofCourse = (recipe: NamedRecipe) =>
    course !== undefined && courseOf?.(recipe) === course;
  const narrowings = [
    ...(course ? [list.filter((r) => onMenu(r) && ofCourse(r))] : []),
    list.filter(onMenu),
    ...(course ? [list.filter(ofCourse)] : []),
  ];
  for (const narrowed of narrowings) {
    if (narrowed.length === 1) {
      return { pick: narrowed[0], others: others(narrowed[0]), settled: true };
    }
  }
  const pool = narrowings.find((narrowed) => narrowed.length > 1) ?? list;
  const head = wanted[wanted.length - 1];
  const score = (recipe: NamedRecipe) => {
    const words = nameWords(recipe.name);
    return {
      head: words[words.length - 1] === head ? 0 : 1,
      extra: words.length - wanted.length,
      length: recipe.name.length,
    };
  };
  const ranked = [...pool].sort((a, b) => {
    const left = score(a);
    const right = score(b);
    return (
      left.head - right.head ||
      left.extra - right.extra ||
      left.length - right.length
    );
  });
  return { pick: ranked[0], others: others(ranked[0]), settled: false };
}

/**
 * The recipe a dish named in an ask is (the plan's "named dishes are
 * resolved by name in code", 51b): the folded name itself first; then a
 * recipe whose name holds every word of the dish ("the pernil" → "Pernil
 * (Puerto Rican Roast Pork)"); then `closeRecipeName`. Several at one stage
 * go to `pickAmong`, and when nothing settles which, the result carries
 * the `others`. `undefined` when none is.
 */
export function resolveDish(
  dish: string,
  recipes: readonly NamedRecipe[],
  prefer: ResolvePreference = {},
): ResolvedDish | undefined {
  const wanted = nameWords(dish);
  if (wanted.length === 0) return undefined;
  const key = wanted.join(" ");
  const stages: [ResolvedDish["how"], NamedRecipe[]][] = [
    [
      "name",
      recipes.filter((recipe) => nameWords(recipe.name).join(" ") === key),
    ],
    [
      "words",
      recipes.filter((recipe) => {
        const words = new Set(nameWords(recipe.name));
        return wanted.every((word) => words.has(word));
      }),
    ],
    ["close", recipes.filter((recipe) => closeRecipeName(dish, recipe.name))],
  ];
  for (const [how, list] of stages) {
    if (list.length === 0) continue;
    const { pick, others, settled } = pickAmong(list, wanted, prefer);
    return {
      slug: pick.slug,
      name: pick.name,
      how,
      ...(!settled && others.length > 0 ? { others } : {}),
    };
  }
  return undefined;
}

/* 58a: the yield readers moved to `common/util/servings.ts`, which strips
 * a stored yield's markup first; re-exported here for the intents. */
export {
  PAN_SERVINGS,
  WHOLE_SERVINGS,
  yieldCount,
  yieldReading,
  type YieldReading,
} from "recipe-website-common/util/servings";

/** The scales under one a plan writes, as the group page reads them. */
const SMALL_SCALES: readonly [number, string][] = [
  [1 / 8, "1/8"],
  [1 / 6, "1/6"],
  [1 / 4, "1/4"],
  [1 / 3, "1/3"],
  [1 / 2, "1/2"],
  [2 / 3, "2/3"],
  [3 / 4, "3/4"],
];

/**
 * A group item's `scale` for `servings` of a recipe that yields
 * `yieldServings`: under one, the nearest of 1/8 … 3/4; from one, the
 * nearest quarter ("1.5", "2"), at most 10. `undefined` when it is about
 * one (within 10%), or either number is missing or not sane.
 */
export function servingsScale(
  servings: number | undefined,
  yieldServings: number | undefined,
): string | undefined {
  if (
    servings === undefined ||
    yieldServings === undefined ||
    !(servings > 0) ||
    !(yieldServings > 0)
  ) {
    return undefined;
  }
  const ratio = servings / yieldServings;
  if (Math.abs(ratio - 1) <= 0.1) return undefined;
  if (ratio < 1) {
    let best = SMALL_SCALES[0];
    for (const candidate of SMALL_SCALES) {
      if (Math.abs(candidate[0] - ratio) < Math.abs(best[0] - ratio)) {
        best = candidate;
      }
    }
    return best[1];
  }
  const quarter = Math.min(10, Math.round(ratio * 4) / 4);
  return quarter === 1 ? undefined : String(quarter);
}

/** A model's string, trimmed and cut to `max`, or `undefined` when blank. */
export function cleanText(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.replace(/\s+/g, " ").trim();
  if (!text) return undefined;
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/** A model's list of strings, each cleaned, deduped (folded), at most `count`. */
export function cleanList(
  value: unknown,
  { count, max }: { count: number; max: number },
): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    const text = cleanText(item, max);
    if (!text) continue;
    const key = fold(text);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(text);
    if (out.length >= count) break;
  }
  return out;
}
