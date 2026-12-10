/**
 * A plan's **kind-of-dish wishes** (63f, Roger's F13): "fish twice", "a
 * bean or lentil dinner", "lots of greens" — what kind of dish a number of
 * the plan's meals should be, never a dish to find by name.
 *
 * - **A kind** is one of the collection's own tags — the main-ingredient
 *   facet (`seafood`, `beans`, `vegetables`, `chicken`, `beef`, `pork`,
 *   `turkey`, `tofu`, `eggs`, `pasta`, `vegetarian`) and two courses
 *   (`soup`, `salad`) — or a narrower word inside one, read from the
 *   recipe's name and lines (`salmon`, `shrimp`, `lentil`, `chickpea`, …;
 *   `greens`: a dish named for a leafy or green vegetable, or a vegetable
 *   dish or salad with one in its lines). `dishKinds` says which a recipe
 *   is; the planner's pool carries them (`PoolDish.kinds`).
 * - **The words** (`readPlanKind`): a kind (or several joined by "or") and
 *   how many meals — "twice", "3 times", "two fish dinners", "a bean or
 *   lentil dinner", "a couple of meatless nights" — a **quota**; or how
 *   much with no number — "lots of greens", "more vegetables", "mostly
 *   vegetarian" — a **weight** over every meal. Anything else in the words
 *   ("fish tacos twice", "fish on Friday", "no fish") is not a kind wish:
 *   it stays a dish, a placed dish or a diet as before.
 * - **Which part counts**: a main-ingredient kind is the meal's main; a
 *   vegetable kind (`vegetables`, `greens`, `salad`) its main or side;
 *   `vegetarian` its main and its side both.
 * - **A quota counts different dinners**: "fish twice" is two fish cooks of
 *   two different dishes — never one pot eaten again, nor one recipe cooked
 *   twice. "Twice a week" is a week's, for each week of the plan; "once or
 *   twice" asks one and hopes for two.
 *
 * Pure, and safe in the browser.
 */
import type { Recipe } from "../controller/types";
import { fold } from "./fold";
import { stripMarkup } from "./ingredientNames";
import type { PlanKindReport } from "./planDays";

/** What `readPlanKind` reads of a wish's words. */
export interface PlanKindRead {
  /** The kind as said: "fish", "bean or lentil", "greens". */
  label: string;
  /** The kinds a dish may be (any of them). */
  kinds: string[];
  /**
   * A quota: at least this many different dinners (cooks, not a pot eaten
   * again). Absent: a weight over every meal.
   */
  count?: number;
  /** "Once or twice": this many is hoped for past `count` (nice to have). */
  more?: number;
  /** "Twice a week": `count` is a week's, for each week of the plan. */
  perWeek?: true;
  /** The meal it is said of ("dinner"); absent: lunches and dinners. */
  meal?: string;
  /**
   * The meal's main; its main or side (a vegetable kind); or its main and
   * its side both (vegetarian: a meat side is no vegetarian dinner).
   */
  part: "main" | "any" | "all";
}

interface KindWord {
  /** The words that say it, as a regex source (no anchors). */
  words: string;
  kind: string;
  /** The tag its kind belongs to (its own, for a tag's kind). */
  family: string;
}

/**
 * The words an ask may say a kind by. A tag's kind first in each family,
 * then the narrower ones.
 */
const KIND_WORDS: readonly KindWord[] = [
  {
    words: "(?:white |oily |fresh )?fish|seafood|shellfish",
    kind: "seafood",
    family: "seafood",
  },
  { words: "salmon", kind: "salmon", family: "seafood" },
  { words: "shrimps?|prawns?", kind: "shrimp", family: "seafood" },
  { words: "cod", kind: "cod", family: "seafood" },
  { words: "haddock", kind: "haddock", family: "seafood" },
  { words: "tuna", kind: "tuna", family: "seafood" },
  { words: "scallops?", kind: "scallop", family: "seafood" },
  { words: "tilapia", kind: "tilapia", family: "seafood" },
  { words: "halibut", kind: "halibut", family: "seafood" },
  { words: "trout", kind: "trout", family: "seafood" },
  { words: "crab", kind: "crab", family: "seafood" },
  { words: "lobster", kind: "lobster", family: "seafood" },
  { words: "clams?", kind: "clam", family: "seafood" },
  { words: "mussels?", kind: "mussel", family: "seafood" },
  { words: "beans?|legumes?|pulses", kind: "beans", family: "beans" },
  { words: "lentils?|dal|dahl|dhal", kind: "lentil", family: "beans" },
  { words: "chickpeas?|garbanzos?", kind: "chickpea", family: "beans" },
  { words: "black beans?", kind: "black-bean", family: "beans" },
  { words: "white beans?", kind: "white-bean", family: "beans" },
  {
    words: "vegetables?|veg|veggies",
    kind: "vegetables",
    family: "vegetables",
  },
  {
    words: "(?:leafy |dark leafy |dark )?greens|green veg(?:etables?|gies)?",
    kind: "greens",
    family: "vegetables",
  },
  { words: "chicken", kind: "chicken", family: "chicken" },
  { words: "beef", kind: "beef", family: "beef" },
  { words: "pork", kind: "pork", family: "pork" },
  { words: "turkey", kind: "turkey", family: "turkey" },
  { words: "tofu", kind: "tofu", family: "tofu" },
  { words: "eggs?", kind: "eggs", family: "eggs" },
  { words: "pasta|noodles?", kind: "pasta", family: "pasta" },
  {
    words: "vegetarian|veggie|meatless|meat-free|meat free",
    kind: "vegetarian",
    family: "vegetarian",
  },
  { words: "soups?|stews?", kind: "soup", family: "soup" },
  { words: "salads?", kind: "salad", family: "salad" },
];

/** The tags that are kinds themselves. */
export const PLAN_KIND_TAGS: readonly string[] = [
  ...new Set(KIND_WORDS.map((each) => each.family)),
];

/** A kind's tag ("salmon" is under `seafood`); its own when it is a tag. */
export function kindFamily(kind: string): string {
  return KIND_WORDS.find((each) => each.kind === kind)?.family ?? kind;
}

/** The kinds a side meets as well as a main. */
const ANY_PART = new Set(["vegetables", "greens", "salad"]);

/* Longest first, so "black beans" is read before "beans". */
const KIND_RE = new RegExp(
  `\\b(?:${[...KIND_WORDS]
    .sort((a, b) => b.words.length - a.words.length)
    .map((each) => `(${each.words})`)
    .join("|")})\\b`,
  "g",
);
const KIND_ORDER = [...KIND_WORDS].sort(
  (a, b) => b.words.length - a.words.length,
);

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
const NUMBER = `\\d{1,2}|${Object.keys(NUMBERS).join("|")}`;
const SOME = "a couple of|a couple|couple of|a few|several";
const numberOf = (word: string): number =>
  /^\d+$/.test(word)
    ? Number(word)
    : /couple/.test(word)
      ? 2
      : word === "a few" || word === "several"
        ? 3
        : NUMBERS[word];

/**
 * "Twice", "3 times", "1 time", "on two nights" — never "for 5 days", which
 * is the plan's span.
 */
const TIMES = new RegExp(
  `\\b(once|twice|thrice)\\b|\\b(?:on )?(${SOME}|${NUMBER}) (times?|nights|evenings)\\b`,
);
/** "Once or twice", "two or three times": the lower is asked, the upper hoped for. */
const TIMES_RANGE = new RegExp(
  `\\b(once|twice|${NUMBER}) or (twice|thrice|${NUMBER})(?: (times|nights|evenings))?\\b`,
);
const ADVERBS: Readonly<Record<string, number>> = {
  once: 1,
  twice: 2,
  thrice: 3,
};
const timesOf = (word: string): number => ADVERBS[word] ?? numberOf(word);
/** How much, with no number: a weight. */
const AMOUNT =
  /\b(?:lots of|lots|a lot of|plenty of|plenty|loads of|tons of|more|extra|mostly|mainly|heavy on|big on|as much|as many|many)\b/;
const MEAL = /\b(dinners?|suppers?|nights?|lunch(?:es)?|breakfasts?)\b/;
const DISH = /\b(?:meals?|dish(?:es)?|mains?|recipes?)\b/g;
const COUNT = new RegExp(`\\b(${SOME}|${NUMBER})\\b`);
const ARTICLE = /\b(?:a|an)\b/;
/** "Twice a week": a week's quota, for each week of the plan. */
const PER_WEEK = /\b(?:(?:a|per|each|every) week|weekly)\b/;
/** A span said with the wish ("this week", "for two weeks"): the plan's own. */
const PER_SPAN = new RegExp(
  `\\b(?:(?:this|next|that|in the|during the|over the|for the) week|(?:this|next) week's|for (?:${NUMBER}|a couple of|a few) weeks)\\b`,
  "g",
);
/** "A few more vegetables": how much, said softly — no number. */
const SOFT = /\b(?:a few|a little|a bit|some|several|even|much|way|far)\b/g;
/** Words that say nothing of the kind. */
const FILLER =
  /\b(?:with|and|or|the|of|some|include|including|includes|i|we|i'd|we'd|id|want|would|like|love|to|have|eat|please|on|in|it|for|also|too|at least|at minimum|make|makes|sure|there|is|are|be|should|as|possible|based|that|them|us|me|get|need|needs|try|let's|lets|do|kind|sort|type)\b/g;

const MEAL_OF: Readonly<Record<string, string>> = {
  dinner: "dinner",
  supper: "dinner",
  night: "dinner",
  lunch: "lunch",
  lunche: "lunch",
  breakfast: "breakfast",
};

/** A wish's words, folded for the read. */
function kindWords(text: string): string {
  return fold(text)
    .replace(/[’‘]/g, "'")
    .replace(/[^a-z0-9'/\s-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * A wish's kind of dish, when its words are one and nothing else (see the
 * module note); else `undefined`. `bare`: a kind said alone, or with only
 * its meal ("bean or lentil dinner", as a model names it), is one meal.
 */
export function readPlanKind(
  text: string,
  { bare = false }: { bare?: boolean } = {},
): PlanKindRead | undefined {
  const words = kindWords(text);
  if (
    !words ||
    /\b(?:no|not|without|never|skip|avoid|less|fewer)\b/.test(words)
  ) {
    return undefined;
  }
  const matches = [...words.matchAll(KIND_RE)];
  if (matches.length === 0) return undefined;
  /* Several kinds are joined ("bean or lentil", "fish / seafood"), never
   * run together: "chicken soup" is a dish. */
  for (let i = 1; i < matches.length; i++) {
    const before = matches[i - 1];
    const between = words.slice(
      before.index + before[0].length,
      matches[i].index,
    );
    /* "Or" joins kinds; "and" names a dish ("pork and beans") or two
     * wishes ("beans and greens"), never one either-kind wish. */
    if (!/^\s*(?:\/|or)\s*$/.test(between)) return undefined;
  }
  const kinds: string[] = [];
  for (const match of matches) {
    const at = match.slice(1).findIndex((group) => group !== undefined);
    const kind = KIND_ORDER[at]?.kind;
    if (kind && !kinds.includes(kind)) kinds.push(kind);
  }
  const first = matches[0];
  const last = matches[matches.length - 1];
  const label = words
    .slice(first.index, last.index + last[0].length)
    .replace(/\s*\/\s*/g, " or ");
  let rest = `${words.slice(0, first.index)} ${words.slice(last.index + last[0].length)}`;
  const perWeek = PER_WEEK.test(rest);
  rest = rest.replace(PER_WEEK, " ").replace(PER_SPAN, " ");

  let count: number | undefined;
  let more: number | undefined;
  let counted = false;
  let nights = false;
  const range = TIMES_RANGE.exec(rest);
  const times = range ? null : TIMES.exec(rest);
  if (range) {
    const low = timesOf(range[1]);
    const high = timesOf(range[2]);
    count = Math.min(low, high);
    if (high > low) more = high - low;
    counted = true;
    nights = range[3] === "nights" || range[3] === "evenings";
    rest = rest.replace(range[0], " ");
  } else if (times) {
    count = times[1] ? ADVERBS[times[1]] : numberOf(times[2]);
    counted = true;
    nights = times[3] === "nights" || times[3] === "evenings";
    rest = rest.replace(times[0], " ");
  }
  const amount = AMOUNT.exec(rest);
  if (amount) rest = rest.replace(amount[0], " ");
  /* "A few more vegetables" is how much, not three. */
  if (amount && !counted) rest = rest.replace(SOFT, " ");
  const mealWord = MEAL.exec(rest);
  const meal = mealWord
    ? MEAL_OF[mealWord[1].replace(/s$/, "")]
    : nights
      ? "dinner"
      : undefined;
  if (mealWord) rest = rest.replace(mealWord[0], " ");
  const dishWord = DISH.test(rest);
  DISH.lastIndex = 0;
  rest = rest.replace(DISH, " ");
  if (!counted) {
    const number = COUNT.exec(rest);
    if (number) {
      count = numberOf(number[1]);
      counted = true;
      rest = rest.replace(number[0], " ");
    }
  }
  const article = ARTICLE.test(rest);
  rest = rest.replace(/\b(?:a|an)\b/g, " ").replace(FILLER, " ");
  if (rest.replace(/[\s'/-]+/g, "")) return undefined;

  if (!counted && !amount) {
    /* "A bean or lentil dinner": one meal. "A fish" or "fish" alone says
     * no number of meals (unless `bare`). */
    if ((article && (mealWord || dishWord)) || bare) count = 1;
    else return undefined;
  }
  if (count !== undefined && (!Number.isFinite(count) || count < 1)) {
    return undefined;
  }
  return {
    label,
    kinds,
    ...(count !== undefined ? { count: Math.min(14, Math.floor(count)) } : {}),
    ...(count !== undefined && more ? { more } : {}),
    ...(count !== undefined && perWeek ? { perWeek: true as const } : {}),
    ...(meal ? { meal } : {}),
    part: kinds.every((kind) => ANY_PART.has(kind))
      ? "any"
      : kinds.includes("vegetarian")
        ? "all"
        : "main",
  };
}

/**
 * 63f: a kind-of-dish wish's count, as the answer and the card say it:
 * "fish twice: 2 of 2 dinners (Mon, Thu)", "lots of greens: 5 of 7 dinners
 * (…)", "a bean dinner: 2 dinners, asked for 1 (…)", and "— short" when it
 * isn't met.
 */
export function kindReportLine(kind: PlanKindReport): string {
  const meals = (n: number) =>
    n === 1 ? kind.meal : kind.meal === "lunch" ? "lunches" : `${kind.meal}s`;
  /* A wish over a meal the plan has none of. */
  if (kind.of === 0) return `${kind.text}: the plan has no ${meals(2)}`;
  const total = kind.wanted ?? kind.of;
  const where = kind.where.length > 0 ? ` (${kind.where.join(", ")})` : "";
  /* More than a quota asked: "2 dinners, asked for 1". */
  const count =
    kind.met > total
      ? `${kind.met} ${meals(kind.met)}, asked for ${total}`
      : `${kind.met} of ${total} ${meals(total)}`;
  return `${kind.text}: ${count}${where}${kind.ok ? "" : kind.kind === "nice" ? " — short (nice to have)" : " — short"}`;
}

/* ------------------------------------------------------------------ */
/* A recipe's kinds                                                     */
/* ------------------------------------------------------------------ */

/** A narrower kind's words in a recipe's name or lines. */
const NARROW: readonly { kind: string; family: string; words: RegExp }[] = [
  { kind: "salmon", family: "seafood", words: /\bsalmon\b/ },
  { kind: "shrimp", family: "seafood", words: /\b(?:shrimps?|prawns?)\b/ },
  { kind: "cod", family: "seafood", words: /\bcod\b/ },
  { kind: "haddock", family: "seafood", words: /\bhaddock\b/ },
  { kind: "tuna", family: "seafood", words: /\btuna\b/ },
  { kind: "scallop", family: "seafood", words: /\bscallops?\b/ },
  { kind: "tilapia", family: "seafood", words: /\btilapia\b/ },
  { kind: "halibut", family: "seafood", words: /\bhalibut\b/ },
  { kind: "trout", family: "seafood", words: /\btrout\b/ },
  { kind: "crab", family: "seafood", words: /\bcrab(?:meat)?\b/ },
  { kind: "lobster", family: "seafood", words: /\blobsters?\b/ },
  { kind: "clam", family: "seafood", words: /\bclams?\b/ },
  { kind: "mussel", family: "seafood", words: /\bmussels?\b/ },
  { kind: "lentil", family: "beans", words: /\b(?:lentils?|dal|dahl|dhal)\b/ },
  { kind: "chickpea", family: "beans", words: /\b(?:chickpeas?|garbanzos?)\b/ },
  { kind: "black-bean", family: "beans", words: /\bblack beans?\b/ },
  {
    kind: "white-bean",
    family: "beans",
    words: /\b(?:white beans?|cannellini|navy beans?|great northern)\b/,
  },
];

/** Leafy and green vegetables, as a name or an ingredient line says them. */
const GREENS =
  /\b(?:spinach|florentine|kale|chard|collards?|arugula|greens|bok choy|pak choi|escarole|watercress|rapini|broccoli rabe|broccolini|broccoli|green beans?|asparagus|brussels sprouts?|cabbage|lettuce|romaine)\b/;

/**
 * The kinds a recipe is (see the module note): its kind tags; a narrower
 * kind when its tag's family is on it, or its name says it, and its name
 * or lines name it; `greens` when its name names a leafy or green
 * vegetable, or it is tagged `vegetables` or `salad` and its lines do.
 */
export function dishKinds(
  recipe: Pick<Recipe, "name" | "tags" | "ingredients">,
): string[] {
  const tags = new Set((recipe.tags ?? []).map((tag) => tag.toLowerCase()));
  const out = PLAN_KIND_TAGS.filter((tag) => tags.has(tag));
  const name = ` ${fold(recipe.name ?? "").replace(/[^a-z0-9]+/g, " ")} `;
  const lines = (recipe.ingredients ?? [])
    .filter((line) => line.type !== "heading")
    .map(
      (line) =>
        ` ${fold(stripMarkup(line.ingredient ?? "")).replace(/[^a-z0-9]+/g, " ")} `,
    )
    .join("\n");
  for (const narrow of NARROW) {
    const named = narrow.words.test(name);
    if (named || (tags.has(narrow.family) && narrow.words.test(lines))) {
      out.push(narrow.kind);
    }
  }
  /* Greens are the point of the dish: its name says one, or it is a
   * vegetable dish or a salad whose lines do — a handful of cabbage in a
   * pork bun is no greens dinner. */
  if (
    GREENS.test(name) ||
    ((tags.has("vegetables") || tags.has("salad")) && GREENS.test(lines))
  ) {
    out.push("greens");
  }
  return [...new Set(out)];
}

/**
 * Whether a recipe keeps poorly: fish and seafood are cooked for the meal
 * that eats them, never planned as leftovers (63f).
 */
export function cooksFresh(tags: readonly string[] | undefined): boolean {
  return (tags ?? []).some((tag) => tag.toLowerCase() === "seafood");
}
