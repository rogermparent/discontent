/**
 * The tags an online ask states (63a, F1): the course and the main
 * ingredient its own words name, so an import the curator holds is one the
 * whole-day planner can see (`planRoles` reads a recipe's tags alone, and
 * the pool only the course tags).
 *
 * Read in code, from the person's words — never a model's guess:
 *
 * - **Course.** "dinners", "suppers", "mains", "entrées" → `main`; "sides",
 *   "side dishes" → `side`; `salad`, `soup` (stews and chowders too, as the
 *   term says), `sandwich` (burgers), `breakfast` (brunch), `snack`
 *   (appetizers), `dessert`. There is no lunch tag: the planner's lunch is
 *   a `salad`, `soup`, `sandwich` or `main`, so "lunches" and "lunch
 *   bowls" are `main` unless the ask names one of the other three.
 *   A meal named as the occasion ("sides for Thanksgiving dinner", "salads
 *   for lunch") is no course when the ask names another; alone ("something
 *   for dinner") it is the course.
 * - **Main ingredient / diet.** `seafood`, `turkey`, `tofu`, `beans`
 *   (lentils, chickpeas), `chicken`, `beef`, `pork`, `eggs`, `vegetarian`
 *   (vegan, meatless), `vegetables`.
 * - A word the ask rules out ("that aren't soup", "no beef", "egg-free")
 *   is no tag, and neither is one that names something else ("dinner
 *   rolls", "green beans", "fish sauce", "vanilla bean").
 *
 * Then, per page (`pageTags`): an ingredient tag stays only when the page's
 * name or ingredient lines show it — "salmon or tofu dinners" tags each
 * pick by what it is — and `vegetarian` goes when the lines name meat or
 * fish. And per content (`knownTags`): only a tag that is a term, or that a
 * recipe already carries, is ever written.
 *
 * Not read here (Roger to confirm): cuisine ("Thai", but "Thai basil"),
 * effort (`quick` is a promise about the page's time, not the ask's wish),
 * and the page's own `recipeCategory` / `recipeCuisine`.
 */
import { fold } from "recipe-website-common/util/fold";
import { listTerms } from "../../curation/terms";
import type { CurationContext } from "../../curation/context";

/** Course tags, in the order they are written. */
const COURSE_ORDER = [
  "breakfast",
  "main",
  "side",
  "salad",
  "soup",
  "sandwich",
  "snack",
  "dessert",
] as const;

/** Ingredient and diet tags, in the order they are written. */
const INGREDIENT_ORDER = [
  "seafood",
  "chicken",
  "turkey",
  "beef",
  "pork",
  "tofu",
  "beans",
  "eggs",
  "vegetarian",
  "vegetables",
] as const;

/** Every tag `askTags` can answer. */
export const ASK_TAGS: readonly string[] = [
  ...COURSE_ORDER,
  ...INGREDIENT_ORDER,
];

/**
 * Phrases whose words are not the tag they look like: a food named after a
 * course ("dinner rolls"), an ingredient that is not the main one ("fish
 * sauce"), and "that I don't already have", whose "don't" rules nothing
 * out.
 */
const NOT_THE_TAG = new RegExp(
  [
    "(?:that |which )?(?:i|we) (?:do not|dont|have not|havent) (?:already |yet )?(?:have|own|got)(?: yet| already)?",
    "not (?:already |yet )?in my (?:collection|recipes|bank|site)",
    "dinner (?:rolls?|part(?:y|ies)|guests?|table|plates?)",
    "lunch ?(?:box(?:es)?|meat)",
    "salad (?:dressings?|spinners?|bowls?)",
    "(?:on|to) the side",
    "side (?:of|by side)",
    "sunny side up",
    "(?:both|each|all|two|other|one|either) sides?",
    "soup (?:dumplings?|spoons?|mix(?:es)?|bones?)",
    "sandwich (?:bread|loaf|loaves)",
    "breakfast sausages?",
    "(?:green|string|wax|vanilla|coffee|cocoa|cacao|jelly) beans?",
    "bean sprouts?",
    "(?:fish|oyster) sauce",
    "(?:swedish|gold) ?fish",
    "(?:chicken|beef|turkey|pork|fish|seafood|vegetable|veggie) (?:stock|broth|bouillon)",
    "vegetable (?:oil|shortening)",
    "chicken fried",
    "egg (?:noodles?|wash|rolls?)",
    "eggplants?",
    "eggnog",
  ].join("|"),
  "g",
);

/** A word that rules out what follows it, in the same clause. */
const RULES_OUT = new Set([
  "no",
  "not",
  "non",
  "without",
  "never",
  "except",
  "excluding",
  "skip",
  "avoid",
  "than",
  "instead",
  "isnt",
  "arent",
  "dont",
  "doesnt",
  "cant",
  "wont",
  "hate",
  "hates",
  "allergic",
]);

/** How many words back a ruling-out word reaches. */
const RULES_OUT_REACH = 4;

/** Words of a clause's end, so "not too heavy, chicken dinners" keeps chicken. */
const CLAUSE_END = /[,.;:!?()]| but | then /g;

/** A meal named after one of these is the occasion ("for Thanksgiving dinner"). */
const OCCASION_BEFORE =
  /\b(?:for|with|at|after|before|alongside|beside)\s+(?:[a-z']+\s+){0,3}$/;

interface Rule {
  tag: string;
  ask: RegExp;
  /** What a page's name or lines say when it is so (ingredient tags). */
  page?: RegExp;
}

const SEAFOOD =
  "seafood|fish|shellfish|salmon|shrimps?|prawns?|cod|tilapia|halibut|haddock|tuna|trout|scallops?|crab|crabmeat|lobsters?|clams?|mussels?|sardines?|mahi mahi|swordfish|catfish|pollock|flounder|snapper|sea bass|calamari|squid|oysters?|anchov(?:y|ies)";
const BEANS =
  "beans?|lentils?|chickpeas?|garbanzos?|split peas?|black eyed peas?";
const EGGS = "eggs?|frittatas?|omelet(?:te)?s?|quiches?|shakshuka";

const RULES: readonly Rule[] = [
  { tag: "side", ask: /\bsides?\b|\bside dish(?:es)?\b/g },
  { tag: "salad", ask: /\bsalads?\b/g },
  { tag: "soup", ask: /\b(?:soups?|stews?|chowders?|bisques?)\b/g },
  { tag: "sandwich", ask: /\b(?:sandwich(?:es)?|burgers?|paninis?)\b/g },
  { tag: "breakfast", ask: /\b(?:breakfasts?|brunch(?:es)?)\b/g },
  { tag: "snack", ask: /\b(?:snacks?|appetizers?|finger foods?)\b/g },
  { tag: "dessert", ask: /\bdesserts?\b/g },
  {
    tag: "seafood",
    ask: new RegExp(`\\b(?:${SEAFOOD})\\b`, "g"),
    page: new RegExp(`\\b(?:${SEAFOOD})\\b`),
  },
  { tag: "chicken", ask: /\bchicken\b/g, page: /\bchicken\b/ },
  { tag: "turkey", ask: /\bturkey\b/g, page: /\bturkey\b/ },
  {
    tag: "beef",
    ask: /\b(?:beef|brisket|oxtails?|short ribs?)\b/g,
    page: /\b(?:beef|brisket|oxtails?|short ribs?|sirloin|ribeye|rib eye|chuck roast|flank steak|skirt steak)\b/,
  },
  {
    tag: "pork",
    ask: /\b(?:pork|ham|bacon|carnitas|pernil)\b/g,
    page: /\b(?:pork|ham|bacon|sausages?|prosciutto|pancetta|chorizo|carnitas|pernil)\b/,
  },
  { tag: "tofu", ask: /\btofu\b/g, page: /\btofu\b/ },
  {
    tag: "beans",
    ask: new RegExp(`\\b(?:${BEANS})\\b`, "g"),
    page: new RegExp(`\\b(?:${BEANS})\\b`),
  },
  {
    tag: "eggs",
    ask: new RegExp(`\\b(?:${EGGS})\\b`, "g"),
    page: new RegExp(`\\b(?:${EGGS})\\b`),
  },
  {
    tag: "vegetarian",
    ask: /\b(?:vegetarian|vegan|meatless|meat free|plant based)\b/g,
  },
  { tag: "vegetables", ask: /\b(?:vegetables?|veggies?)\b/g },
];

/** The meals that are a main: plural or named as a dish, the course. */
const MAIN_MEAL =
  /\b(?:dinners?|suppers?|mains|main dish(?:es)?|main courses?|entrees?)\b/g;
const LUNCH_MEAL = /\blunch(?:es)?\b/g;

/** Meat or fish on a page's lines: the page is not vegetarian. */
const MEAT_OR_FISH = new RegExp(
  `\\b(?:${SEAFOOD}|chicken|turkey|beef|steaks?|brisket|pork|ham|bacon|sausages?|prosciutto|pancetta|chorizo|lamb|veal|duck|gelatin)\\b`,
);

/** Lowercase words, accents folded, "n't" spelled out, hyphens opened. */
function words(text: string): string {
  return ` ${fold(text)
    .replace(/n[’'`]t\b/g, " not")
    .replace(/[’'`]/g, " ")
    .replace(/[-–—/]/g, " ")
    .replace(/\s+/g, " ")} `;
}

/** `words`, with the phrases that mislead cut (each a clause's end). */
function plain(text: string): string {
  return words(text).replace(NOT_THE_TAG, " , ");
}

/** Is the match at `at` ruled out by a word before it, or "-free" after? */
function ruledOut(text: string, at: number, end: number): boolean {
  if (/^\s*(?:free|less)\b/.test(text.slice(end))) return true;
  const before = text.slice(0, at);
  let from = 0;
  for (const cut of before.matchAll(CLAUSE_END)) {
    from = (cut.index ?? 0) + cut[0].length;
  }
  const said = before
    .slice(from)
    .replace(/[^a-z0-9 ]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return said.slice(-RULES_OUT_REACH).some((word) => RULES_OUT.has(word));
}

/** The matches of `pattern` in `text` that nothing rules out. */
function stated(text: string, pattern: RegExp): { at: number }[] {
  return [...text.matchAll(pattern)]
    .map((match) => ({
      at: match.index ?? 0,
      end: (match.index ?? 0) + match[0].length,
    }))
    .filter(({ at, end }) => !ruledOut(text, at, end));
}

/**
 * The tags the words of an ask state, courses first. Pure: the vocabulary
 * check is `knownTags`, the page's `pageTags`.
 */
export function askTags(ask: string): string[] {
  const text = plain(ask);
  const found = new Set<string>();
  for (const rule of RULES) {
    if (stated(text, rule.ask).length > 0) found.add(rule.tag);
  }
  /* A meal: the course, unless it is the occasion of another course. */
  const course = () => COURSE_ORDER.some((tag) => found.has(tag));
  const meal = (pattern: RegExp) => {
    const hits = stated(text, pattern);
    const asCourse = hits.some(
      ({ at }) => !OCCASION_BEFORE.test(text.slice(0, at)),
    );
    return { any: hits.length > 0, asCourse };
  };
  const dinner = meal(MAIN_MEAL);
  const lunch = meal(LUNCH_MEAL);
  const others = course();
  if (dinner.asCourse || (dinner.any && !others)) found.add("main");
  /* The planner's lunch is a salad, soup, sandwich or main. */
  const lunchAlready = ["salad", "soup", "sandwich", "main"].some((tag) =>
    found.has(tag),
  );
  if (!lunchAlready && (lunch.asCourse || (lunch.any && !others))) {
    found.add("main");
  }
  return ASK_TAGS.filter((tag) => found.has(tag));
}

/**
 * `tags` as one page earns them: an ingredient tag only when the page's
 * name or ingredient lines show it, `vegetarian` only when they name no
 * meat or fish. A page with no lines is checked by its name alone.
 */
export function pageTags(
  tags: readonly string[],
  page: { name?: string; lines?: readonly string[] },
): string[] {
  const all = [page.name ?? "", ...(page.lines ?? [])].join(" , ");
  const text = plain(all);
  /* Every word counts against vegetarian: chicken broth, fish sauce. */
  const raw = words(all);
  return tags.filter((tag) => {
    if (tag === "vegetarian") return !MEAT_OR_FISH.test(raw);
    const rule = RULES.find((each) => each.tag === tag);
    return !rule?.page || rule.page.test(text);
  });
}

/**
 * The tags one held import carries (F1): the ask's, without those its quota
 * groups name for other picks ("2 vegetarian and 1 with chicken") and those
 * of a wish the pick was judged to miss, as its page earns them.
 */
export function importTags(
  ask: string,
  page: { name?: string; lines?: readonly string[] },
  {
    group,
    groups = [],
    misses = [],
  }: {
    /** 62j: the quota this pick is held for. */
    group?: string;
    /** 62j: every quota of the ask. */
    groups?: readonly string[];
    /** 53e: the wishes the pick said this page misses. */
    misses?: readonly string[];
  } = {},
): string[] {
  const own = new Set(group ? askTags(group) : []);
  const others = new Set(
    groups.filter((label) => label !== group).flatMap(askTags),
  );
  const missed = new Set(misses.flatMap(askTags));
  return pageTags(
    askTags(ask).filter(
      (tag) => !missed.has(tag) && (own.has(tag) || !others.has(tag)),
    ),
    page,
  );
}

/**
 * The tags of `tags` this content knows: a term's slug, or a tag a recipe
 * or group carries already. A vocabulary that can't be read knows none, so
 * nothing new is ever coined here.
 */
export async function knownTags(
  ctx: CurationContext,
  tags: readonly string[],
): Promise<string[]> {
  if (tags.length === 0) return [];
  const known = await listTerms(ctx).then(
    (answer) =>
      new Set(
        answer.terms
          .filter((term) => term.record || term.count > 0)
          .map((term) => term.slug),
      ),
    () => new Set<string>(),
  );
  return tags.filter((tag) => known.has(tag));
}

/** "main, seafood" — "main and seafood" for two. */
export function tagWords(tags: readonly string[]): string {
  return tags.length === 2 ? tags.join(" and ") : tags.join(", ");
}
