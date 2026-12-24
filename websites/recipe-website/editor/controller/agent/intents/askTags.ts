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
 *   A meal named as the occasion ("sides for Thanksgiving dinner",
 *   "Thanksgiving dinner sides", "dinner desserts", "salads for lunch") is
 *   no course when the ask names another; alone ("something for dinner")
 *   it is the course, and so it is before a course a dinner can be
 *   ("dinner salads", "dinner soups": `main` beside it) unless an occasion
 *   word leads ("Thanksgiving dinner salads").
 * - **Main ingredient / diet.** `seafood`, `turkey`, `tofu`, `beans`
 *   (lentils, chickpeas), `chicken`, `beef`, `pork`, `eggs`, `vegetarian`
 *   (vegan, meatless), `vegetables`. Not what a side is served with
 *   ("sides for pork chops").
 * - **Ruled out.** A word the ask rules out is no tag — "that aren't
 *   soup", "no beef", "egg-free", "anything but soup", "neither soup nor
 *   salad" — and the ruling carries along a list ("aren't soups, stews, or
 *   salads"). "No-bake", "no-fuss", "not too spicy", "less than 30
 *   minutes" rule nothing out. Nor is a word that names something else a
 *   tag: "dinner rolls", "green beans", "fish sauce", "turkey bacon",
 *   "oyster mushrooms", "skin-side down".
 * - **A follow-up** ("<first ask> — then: <follow-up>", 57d): what it rules
 *   out leaves the first ask's tags, a course it names replaces the first
 *   one's, and an ingredient it names is added.
 *
 * Then, per page (`pageTags`): an ingredient tag stays only when the page's
 * name or ingredient lines show it — "salmon or tofu dinners" tags each
 * pick by what it is — `vegetarian` goes when the lines name meat or fish,
 * and of several courses stated ("soup and salad lunches") a pick keeps
 * the one its name shows, or none. Per run (`importTags`): a quota's tags
 * go to its own picks, a missed wish's tags to none, and with the wishes
 * given as chips (58d) an ingredient or diet must still be in the dish or
 * a chip. And per content (`knownTags`): only a tag that is a term, or
 * that a recipe already carries, is ever written.
 *
 * 65b (Roger's answers on 63's a03–a05):
 *
 * - **Cuisine** the ask names ("Thai dinners" → `thai`), not where the word
 *   is part of a dish or an ingredient's name ("Thai basil", "French toast",
 *   "English muffins", "Italian sausage", "Greek yogurt"). Of several
 *   ("Thai or Vietnamese"), a pick keeps the one its name shows, or none.
 * - **`quick`** when the ask says "quick" and the page's own time is 30
 *   minutes or less (its total, else its prep and cook added up) — the
 *   term's definition. A page that states no time is not tagged quick.
 *   71d: "fast" and a time of 30 minutes or less ("15-minute dinners",
 *   "under 30 minutes") say it too.
 * - **The page's own category** (`recipeCategory`: "Main Course", "Side
 *   Dish", "Dessert"…) fills the course when the ask's words leave none
 *   (`categoryCourses`), marked as the page's (`TagReading.fromPage`).
 * - **Vegetarian alternatives** (`vegetarianReading`): a line that offers a
 *   vegetarian choice ("chicken or vegetable broth", "1 cup chicken broth
 *   (vegetable broth for vegetarian)", "bacon (optional)") or sits in an
 *   option of a set of alternatives that has a meatless option does not
 *   count against `vegetarian`, and the card says which lines it read so.
 *   A meat in the name still does.
 */
import { fold } from "recipe-website-common/util/fold";
import { listTerms } from "../../curation/terms";
import { timeWords, type PageTime } from "./onlineFacts";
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
 * 65b (a03): course terms a page's own category can name but no ask word
 * reads ("Bread", "Sauces", "Pizza").
 */
const PAGE_COURSE_ORDER = ["bread", "sauce", "pizza"] as const;

/**
 * 65b (a04): the cuisines an ask can name, each its term's slug and the
 * words that say it. `knownTags` keeps only those the content has, so a
 * word here with no term writes nothing.
 */
const CUISINE_RULES: readonly { tag: string; ask: string }[] = [
  { tag: "american", ask: "american" },
  { tag: "new-england", ask: "new england" },
  { tag: "mexican", ask: "mexican|tex mex" },
  { tag: "caribbean", ask: "caribbean" },
  { tag: "cuban", ask: "cuban" },
  { tag: "jamaican", ask: "jamaican" },
  { tag: "puerto-rican", ask: "puerto rican" },
  { tag: "trinidadian", ask: "trinidadian" },
  { tag: "british", ask: "british|english" },
  { tag: "irish", ask: "irish" },
  { tag: "french", ask: "french" },
  { tag: "italian", ask: "italian" },
  { tag: "spanish", ask: "spanish" },
  { tag: "german", ask: "german" },
  { tag: "greek", ask: "greek" },
  { tag: "eastern-european", ask: "eastern european" },
  { tag: "jewish", ask: "jewish" },
  { tag: "middle-eastern", ask: "middle eastern" },
  { tag: "indian", ask: "indian" },
  { tag: "chinese", ask: "chinese" },
  { tag: "japanese", ask: "japanese" },
  { tag: "korean", ask: "korean" },
  { tag: "thai", ask: "thai" },
  { tag: "vietnamese", ask: "vietnamese" },
  { tag: "filipino", ask: "filipino" },
];

const CUISINE_ORDER: readonly string[] = CUISINE_RULES.map((rule) => rule.tag);

/** 65b (a04): the effort tag an ask's "quick" writes, on the page's time. */
const QUICK = "quick";

/** 65b (a04): the `quick` term — total time 30 minutes or less. */
export const QUICK_MINUTES = 30;

/**
 * 71d (65b's b03): the words that ask for something quick — "quick", "fast",
 * and a time within `QUICK_MINUTES`, as `words` spells it ("15 minute", "30
 * min"). Not the minutes of a longer time ("1 hour 15 minutes") or of a
 * floor ("more than 20 minutes").
 */
const QUICK_ASK = [
  "quick",
  "fast",
  String.raw`(?<![\d.])(?<!\b(?:hours?|hrs?|h)(?: and)? )(?<!\b(?:more than|longer than|at least|over) )(?:[5-9]|[12]\d|30) min(?:ute)?s?`,
].join("|");

/**
 * Every tag an import can carry from 65b on, in the order they are written:
 * course, main ingredient or diet, cuisine, effort.
 */
export const IMPORT_TAGS: readonly string[] = [
  ...COURSE_ORDER,
  ...PAGE_COURSE_ORDER,
  ...INGREDIENT_ORDER,
  ...CUISINE_ORDER,
  QUICK,
];

const COURSES: ReadonlySet<string> = new Set([
  ...COURSE_ORDER,
  ...PAGE_COURSE_ORDER,
]);
const CUISINES: ReadonlySet<string> = new Set(CUISINE_ORDER);

/** Courses a dish can be beside being a main ("soup dinners"). */
const WITH_MAIN: ReadonlySet<string> = new Set(["salad", "soup", "sandwich"]);

/** Where a follow-up begins in an online run's ask text (57d). */
const FOLLOW_UP = /\s+—\s+then:\s+/;

/** The verbs of "that I don't already have": no ruling out of what follows. */
const HAVE = "have|own|got|made|make|tried|cooked|had|eaten";

/**
 * Phrases whose words are not the tag they look like: a food named after a
 * course ("dinner rolls"), an ingredient that is not the main one ("fish
 * sauce"), and "that I don't already have", whose "don't" rules nothing
 * out. Each is cut, and ends its clause.
 */
const NOT_THE_TAG = new RegExp(
  [
    `(?:that |which )?(?:i|we) (?:do not|dont|have not|havent) (?:already |yet |ever )?(?:${HAVE})(?: yet| already| before)?`,
    "not (?:already |yet )?in my (?:collection|recipes|bank|site)",
    "dinner (?:rolls?|part(?:y|ies)|guests?|table|plates?)",
    "lunch ?(?:box(?:es)?|meat)",
    "salad (?:dressings?|spinners?|bowls?)",
    "(?:on|to) the side",
    "side (?:of|by side|down|up)",
    "skin side",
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
    /* 65b: a "quick bread" is a kind of bread, a quick pickle a method. */
    "quick (?:breads?|pickle[sd]?|pickling|oats|cooking oats|rise|rising)",
    /* 71d: fast food, a fast to break, and fast yeast are not fast dishes. */
    "fast (?:foods?|acting|rise|rising)",
    "(?:break|breaking|intermittent|yom kippur|ramadan) (?:the |my |our |a )?fast",
  ].join("|"),
  "g",
);

/** A word that rules out the tag word after it, in the same clause. */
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
  "otherthan",
  "instead",
  "neither",
  "nor",
  "nothing",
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

/** A clause's end, so "not heavy, chicken dinners" keeps chicken. */
const CLAUSE_END = /[,.;:!?()]| but | then | just | only /g;

/**
 * What sits between a ruled-out tag word and the next one of its list:
 * nothing ("turkey dinners"), a comma, "or" / "nor" / "and", an article.
 */
const LIST_GAP = /^\s*(?:,\s*)?(?:(?:or|nor|and)\s+)?(?:(?:a|an|any|the)\s+)?$/;

/** What follows an item of a list: a comma, a conjunction, or the end. */
const LIST_ITEM_END = /^\s*(?:,|(?:or|nor|and)\b|$)/;

/** A meal named after one of these is the occasion ("for Thanksgiving dinner"). */
const OCCASION_BEFORE =
  /\b(?:for|with|at|after|before|alongside|beside)\s+(?:[a-z']+\s+){0,3}$/;

/**
 * …and so is a meal named right before a course that is never the meal's
 * centre ("dinner sides", "dinner desserts").
 */
const NO_MAIN_AFTER =
  /^\s*(?:sides?|side dish(?:es)?|desserts?|snacks?|appetizers?|breakfasts?)\b/;

/** A course a dinner can be: "dinner salads", "dinner soups" are mains too. */
const MAIN_TOO_AFTER =
  /^\s*(?:salads?|soups?|stews?|chowders?|sandwich(?:es)?|burgers?)\b/;

/**
 * …unless the meal is an occasion's ("Thanksgiving dinner salads", "Sunday
 * dinner soups", "date night dinner salads"): a holiday, a day, a
 * gathering.
 */
const OCCASION_WORD =
  /\b(?:thanksgiving|christmas|xmas|easter|passover|hanukkah|halloween|new year s?|valentine s?|mother s day|father s day|fourth of july|4th of july|super bowl|game day|holiday|birthday|anniversary|sunday|saturday|friday|weekend|party|potluck|picnic|cookout|barbecue|bbq|date night|family|company|guests?)\s+$/;

/**
 * What a side, salad, snack or dessert goes with, not what it is made of:
 * "sides for pork chops", "a salad to go with salmon" (but "salads for
 * lunch with chicken" is made with it).
 */
const SERVED_WITH =
  /\b(?:for|go(?:es)? with|serve[ds]? with|pairs? with|alongside|beside|next to)\s+(?:(?!with\b)[a-z]+\s+){0,2}$/;

/** The courses that are served with something. */
const SERVED_COURSES = ["side", "salad", "snack", "dessert"];

interface Rule {
  tag: string;
  ask: string;
  /** What a page's name or lines say when it is so (ingredient tags). */
  page?: string;
}

const SEAFOOD =
  "seafood|fish|shellfish|salmon|shrimps?|prawns?|cod|tilapia|halibut|haddock|tuna|trout|scallops?|crab|crabmeat|lobsters?|clams?|mussels?|sardines?|mahi mahi|swordfish|catfish|pollock|flounder|snapper|sea bass|calamari|squid|oysters?|anchov(?:y|ies)";
const BEANS =
  "beans?|lentils?|chickpeas?|garbanzos?|split peas?|black eyed peas?";
const EGGS = "eggs?|frittatas?|omelet(?:te)?s?|quiches?|shakshuka";

const RULES: readonly Rule[] = [
  { tag: "side", ask: "sides?|side dish(?:es)?" },
  { tag: "salad", ask: "salads?" },
  { tag: "soup", ask: "soups?|stews?|chowders?|bisques?" },
  { tag: "sandwich", ask: "sandwich(?:es)?|burgers?|paninis?" },
  { tag: "breakfast", ask: "breakfasts?|brunch(?:es)?" },
  { tag: "snack", ask: "snacks?|appetizers?|finger foods?" },
  { tag: "dessert", ask: "desserts?" },
  { tag: "seafood", ask: SEAFOOD, page: SEAFOOD },
  { tag: "chicken", ask: "chicken", page: "chicken" },
  { tag: "turkey", ask: "turkey", page: "turkey" },
  {
    tag: "beef",
    ask: "beef|brisket|oxtails?|short ribs?",
    page: "beef|brisket|oxtails?|short ribs?|sirloin|ribeye|rib eye|chuck roast|flank steak|skirt steak",
  },
  {
    tag: "pork",
    ask: "pork|ham|bacon|carnitas|pernil",
    page: "pork|ham|bacon|sausages?|prosciutto|pancetta|chorizo|carnitas|pernil",
  },
  { tag: "tofu", ask: "tofu", page: "tofu" },
  { tag: "beans", ask: BEANS, page: BEANS },
  { tag: "eggs", ask: EGGS, page: EGGS },
  {
    tag: "vegetarian",
    ask: "vegetarian|vegan|meatless|meatfree|plant based",
  },
  { tag: "vegetables", ask: "vegetables?|veggies?" },
  /* 65b (a04): the cuisines, and "quick" (kept on the page's time). */
  ...CUISINE_RULES,
  { tag: QUICK, ask: QUICK_ASK },
  /* The meals: `main`, or the occasion (see `read`). */
  {
    tag: "dinner",
    ask: "dinners?|suppers?|mains|main dish(?:es)?|main courses?|entrees?",
  },
  { tag: "lunch", ask: "lunch(?:es)?" },
];

const whole = (source: string, flags = "") =>
  new RegExp(`\\b(?:${source})\\b`, flags);

/** Meat or fish on a page's lines: the page is not vegetarian. */
const MEAT_OR_FISH = whole(
  `${SEAFOOD}|chicken|turkey|beef|steaks?|brisket|pork|ham|bacon|sausages?|prosciutto|pancetta|chorizo|lamb|veal|duck|gelatin|meat|meats|meatballs?|meatloaf|venison|bison|goat|mutton|rabbit|worcestershire|lard|suet|schmaltz|tallow|guanciale|pepperoni|salamis?|kielbasa|andouille|pastrami|dashi|bonito|katsuobushi|bone broth|livers?|giblets`,
);

/**
 * 65b (a04): a cuisine's word that is part of a dish's or an ingredient's
 * name, not the cuisine of what is asked for: the word goes, the rest stays
 * ("thai basil chicken" is a basil chicken). As `words` spells them:
 * lowercase, apostrophes and hyphens as spaces.
 */
const CUISINE_IN_A_NAME: readonly [string, string][] = [
  [
    "thai",
    "basil|chil(?:i|e|li)(?:e?s)?|peppers?|bird s eye|birds eye|sweet chil(?:i|e|li)",
  ],
  [
    "french",
    "toast|fries|fry|fried|bread|baguettes?|dressing|vanilla|press|onion(?! soup)|lentils?|mustard|macarons?|martini|75|kiss|silk|crullers?|horns?",
  ],
  ["english", "muffins?|peas|cucumbers?|toffee|mustard|breakfast tea|walnuts?"],
  ["spanish", "rice|onions?|paprika|olives?|chorizo|peanuts?"],
  [
    "italian",
    "sausages?|seasoning|dressing|bread(?:crumbs)?|style breadcrumbs|parsley|meringue|ice|beef|herbs?|plum tomatoes",
  ],
  ["greek", "yog(?:h)?urt|seasoning|dressing|olives|oregano"],
  [
    "mexican",
    "oregano|chocolate|crema|cheese|mule|chorizo|hot chocolate|blend",
  ],
  [
    "chinese",
    "five spice|5 spice|sausages?|cabbage|broccoli|eggplants?|cooking wine|chicken salad|black vinegar|chil(?:i|e|li) oil",
  ],
  [
    "japanese",
    "mayo(?:nnaise)?|eggplants?|sweet potato(?:e?s)?|cucumbers?|breadcrumbs|whisky|whiskey",
  ],
  ["korean", "chil(?:i|e|li)(?: flakes| powder| paste)?|pears?|red pepper"],
  ["vietnamese", "coriander|mint|cinnamon"],
  ["indian", "corn"],
  ["jamaican", "(?:jerk )?seasoning|allspice"],
  ["american", "cheese"],
  ["german", "chocolate"],
  ["irish", "cream|coffee|whiskey|soda bread|butter"],
];

const CUISINE_NAMES = new RegExp(
  CUISINE_IN_A_NAME.map(
    ([cuisine, tails]) => `\\b${cuisine} (?=(?:${tails})\\b)`,
  ).join("|"),
  "g",
);

/**
 * Lowercase words, accents folded, and the spellings that would mislead
 * read as what they mean:
 * - "n't" spelled out; "no-bake" and its kind one word, no ruling out;
 * - "egg-free", "meat-less": a joined suffix that rules its word out;
 * - "not too", "no more than": no ruling out; "other than", "anything
 *   but": one;
 * - a meat's name on something else ("turkey bacon", "veggie burgers",
 *   "oyster mushrooms", "egg salad sandwiches") is the something else.
 */
function words(text: string): string {
  return ` ${fold(text)
    .replace(/n[’'`]t\b/g, " not")
    .replace(/[’'`]/g, " ")
    .replace(/\bmeat[- ]free\b/g, "meatfree")
    .replace(
      /\bno[- ](bake|knead|cook|fuss|churn|fail|stir|boil|chill)\b/g,
      "no$1",
    )
    .replace(/-(?:free|less)\b/g, " ~free")
    .replace(/[-–—/]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/\b(?:not|never) (?:too|very|overly|super|so|that|as)\b/g, " ")
    .replace(/\bno (?:more|less|fewer) than\b/g, " ")
    .replace(/\b(?:other|rather) than\b/g, " otherthan ")
    .replace(/\b(?:anything|everything|all) but\b/g, " except ")
    .replace(
      /\bveggie (burgers?|dogs?|patt(?:y|ies)|sausages?|bacon|meatballs?)\b/g,
      "vegetarian $1",
    )
    .replace(
      /\b(turkey|chicken|vegan|vegetarian|beef|soy|tofu|plant based) (?:bacon|sausages?|ham|chorizo|pepperoni|meatballs?)\b/g,
      "$1",
    )
    .replace(
      /\b(?:king )?oyster mushrooms?\b|\b(?:hen|chicken) of the woods\b|\blobster mushrooms?\b/g,
      "mushrooms",
    )
    .replace(/\bsalad (sandwich(?:es)?|burgers?|wraps?)\b/g, "$1")
    /* 65b (a05): a vegan Worcestershire or fish sauce is none. */
    .replace(
      /\b(vegan|vegetarian|plant based) (?:worcestershire(?: sauce)?|fish sauce)\b/g,
      "$1",
    )
    /* 65b (a04): a cuisine's word in a dish's or ingredient's name. */
    .replace(/\bfrench (?:green )?beans?\b/g, "green beans")
    .replace(
      /\b(south|latin|central|north|native|asian|african|filipino|korean|chinese|japanese|mexican|italian|indian|cuban) american\b/g,
      "$1",
    )
    .replace(/\bwest indian\b/g, "caribbean")
    .replace(CUISINE_NAMES, "")
    .replace(/\s+/g, " ")} `;
}

/** `words`, with the phrases that mislead cut (each a clause's end). */
function plain(text: string): string {
  return words(text).replace(NOT_THE_TAG, " , ");
}

interface Hit {
  tag: string;
  at: number;
  end: number;
  out: boolean;
}

/**
 * Every tag word of `text`, in order, each marked ruled out or not: by a
 * word before it (in its clause, since the tag word before), a "-free"
 * after it, or the ruled-out tag word it follows in a list.
 */
function hits(text: string): Hit[] {
  const found: Hit[] = RULES.flatMap((rule) =>
    [...text.matchAll(whole(rule.ask, "g"))].map((match) => ({
      tag: rule.tag,
      at: match.index ?? 0,
      end: (match.index ?? 0) + match[0].length,
      out: false,
    })),
  ).sort((a, b) => a.at - b.at || b.end - a.end);
  let prevEnd = 0;
  let prevOut = false;
  for (const hit of found) {
    if (hit.at < prevEnd) {
      /* Inside the tag word before ("main dishes"): as it is. */
      hit.out = prevOut;
      continue;
    }
    const before = text.slice(0, hit.at);
    let clause = 0;
    for (const cut of before.matchAll(CLAUSE_END)) {
      clause = (cut.index ?? 0) + cut[0].length;
    }
    const said = before
      .slice(Math.max(clause, prevEnd))
      .replace(/[^a-z0-9 ]/g, " ")
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    const direct = said
      .slice(-RULES_OUT_REACH)
      .some((word) => RULES_OUT.has(word));
    const suffix = /^ (?:~free|free(?! range))(?= |$)/.test(
      text.slice(hit.end),
    );
    const gap = text.slice(prevEnd, hit.at);
    /* A comma alone carries only into a list's item ("soups, stews, or
     * salads"), never into what the ask goes on to want ("no eggs, tofu
     * dinners"). */
    const carried: boolean =
      prevOut &&
      LIST_GAP.test(gap) &&
      (!/^\s*,\s*$/.test(gap) || LIST_ITEM_END.test(text.slice(hit.end)));
    hit.out = direct || suffix || carried;
    prevEnd = hit.end;
    prevOut = hit.out;
  }
  return found;
}

/** What one ask (or one follow-up) states, and what it rules out. */
function read(ask: string): { stated: Set<string>; ruledOut: Set<string> } {
  const text = plain(ask);
  const all = hits(text);
  const meals = new Set(["dinner", "lunch"]);
  const said = all.filter((hit) => !hit.out);
  const stated = new Set(
    said.filter((hit) => !meals.has(hit.tag)).map((hit) => hit.tag),
  );
  /* What a side goes with is not what it is made of. */
  if (SERVED_COURSES.some((tag) => stated.has(tag))) {
    for (const tag of [...INGREDIENT_ORDER, ...CUISINE_ORDER]) {
      const own = said.filter((hit) => hit.tag === tag);
      if (
        own.length > 0 &&
        own.every((hit) => SERVED_WITH.test(text.slice(0, hit.at)))
      ) {
        stated.delete(tag);
      }
    }
  }
  /* A meal: the course, unless it is the occasion of another course. */
  const others = COURSE_ORDER.some((tag) => stated.has(tag));
  const meal = (tag: string) => {
    const own = said.filter((hit) => hit.tag === tag);
    return {
      any: own.length > 0,
      asCourse: own.some(
        (hit) =>
          !OCCASION_BEFORE.test(text.slice(0, hit.at)) &&
          !NO_MAIN_AFTER.test(text.slice(hit.end)) &&
          !(
            MAIN_TOO_AFTER.test(text.slice(hit.end)) &&
            OCCASION_WORD.test(text.slice(0, hit.at))
          ),
      ),
    };
  };
  const dinner = meal("dinner");
  const lunch = meal("lunch");
  if (dinner.asCourse || (dinner.any && !others)) stated.add("main");
  /* The planner's lunch is a salad, soup, sandwich or main. */
  const lunchAlready = ["salad", "soup", "sandwich", "main"].some((tag) =>
    stated.has(tag),
  );
  if (!lunchAlready && (lunch.asCourse || (lunch.any && !others))) {
    stated.add("main");
  }
  const ruledOut = new Set(
    all
      .filter((hit) => hit.out)
      .map((hit) => (hit.tag === "dinner" ? "main" : hit.tag))
      .filter((tag) => tag !== "lunch" && !stated.has(tag)),
  );
  return { stated, ruledOut };
}

/** What an ask states and rules out, a follow-up's words applied. */
function readAsk(ask: string): {
  stated: Set<string>;
  ruledOut: Set<string>;
} {
  const [first, ...followUps] = ask.split(FOLLOW_UP);
  const { stated: tags, ruledOut } = read(first ?? "");
  for (const followUp of followUps) {
    const next = read(followUp);
    for (const tag of next.ruledOut) {
      tags.delete(tag);
      ruledOut.add(tag);
    }
    if ([...next.stated].some((tag) => COURSES.has(tag))) {
      for (const tag of COURSE_ORDER) tags.delete(tag);
    }
    for (const tag of next.stated) {
      tags.add(tag);
      ruledOut.delete(tag);
    }
  }
  return { stated: tags, ruledOut };
}

/**
 * The course and main-ingredient tags the words of an ask state, courses
 * first; a follow-up's words ("… — then: …") change the first ask's (see
 * the module note). Pure: the vocabulary check is `knownTags`, the page's
 * `pageTags`.
 */
export function askTags(ask: string): string[] {
  const { stated } = readAsk(ask);
  return ASK_TAGS.filter((tag) => stated.has(tag));
}

/**
 * 65b: every tag the words of an ask state — `askTags`' course and main
 * ingredient, and the cuisine it names and its "quick" (a04), which a page
 * must still earn (`pageTags`).
 */
export function statedTags(ask: string): string[] {
  const { stated } = readAsk(ask);
  return IMPORT_TAGS.filter((tag) => stated.has(tag));
}

/** A page (or a stored recipe) as its tags are read against it. */
export interface TagPage {
  name?: string;
  lines?: readonly string[];
  /** 65b (a04): its time, start to finish (`draftTime`), for `quick`. */
  time?: PageTime;
  /** 65b (a03): its own `recipeCategory` entries, as the page gives them. */
  categories?: readonly string[];
  /**
   * 65b (a05): lines (indexes into `lines`) of an option of a set of
   * alternatives that has a meatless option (`choiceFreeLines`), and the
   * words that say so ("the “Tofu” option of “Protein”"): what is on them
   * never counts against `vegetarian`.
   */
  choiceFree?: { lines: ReadonlySet<number>; because: string };
}

/** Why a page keeps a tag code can't take from the ask's words alone. */
export interface TagReading {
  tags: string[];
  /** 65b (a03): the course read off the page's own category. */
  fromPage: string[];
  /**
   * 65b: what each page-read tag rests on, in words the card shows —
   * "main from the page's “Main Course”", "vegetarian: “1 cup chicken or
   * vegetable broth” leaves a vegetarian choice", "quick: 25 min".
   */
  notes: string[];
}

/**
 * 65b (a05): a meatless stand-in, named right after the "or", "/" or
 * "instead" that follows a meat. Not bare "water" (review: "water or
 * chicken stock" is the stock's line).
 */
const MEATLESS_STAND_IN = whole(
  "vegetables?|veggies?|vegetarian|vegan|mushrooms?|soy sauce|tamari|coconut aminos|tofu|tempeh|seitan|plant based|meatless|meatfree|miso|jackfruit|beans?|chickpeas?|lentils?",
);

/**
 * What offers the next thing as the meat's alternative: "or", a "/" that is
 * no fraction's, "instead", "use", "substitute", "swap", "replace with".
 */
const CHOICE_MARKER =
  /\bor\b|\/|\binstead(?: of)?\b|\buse\b|\bsubstitute\b|\bsub\b|\bswap(?: in)?\b|\breplace with\b/g;

/** Where the alternative a marker opens ends: a comma, bracket, ";", another marker. */
const SEGMENT_END = /[,;()]|\bor\b|\//;

/**
 * "bacon (optional)", "Optional: bacon", "2 slices bacon, if using": the
 * qualifier is the item's — leading, right after the item, or at the very
 * end. "pounded thin if desired", "(optional: save for stock)" are not.
 */
const OPTIONAL_LEADING = /^\s*optional\b\s*:?/;
const OPTIONAL_AFTER_ITEM =
  /^[^,(]*(?:\(\s*(?:optional|if using)\s*\)|,\s*(?:optional|if using)\s*(?:,|$))/;
const OPTIONAL_AT_END =
  /(?:\(\s*(?:optional|if using)\s*\)|,\s*(?:optional|if using))\s*\.?\s*$/;

/** 65b (a05): whether `text` names meat or fish (chicken broth counts). */
export function namesMeatOrFish(text: string): boolean {
  return MEAT_OR_FISH.test(words(text));
}

/** Whether the item itself is optional (`OPTIONAL_*`). */
function optionalItem(text: string): boolean {
  return (
    OPTIONAL_LEADING.test(text) ||
    OPTIONAL_AFTER_ITEM.test(text) ||
    OPTIONAL_AT_END.test(text)
  );
}

/** A piece of a line names a meatless stand-in and no meat. */
function meatlessStandIn(piece: string): boolean {
  const read = words(piece);
  return MEATLESS_STAND_IN.test(read) && !MEAT_OR_FISH.test(read);
}

/**
 * 65g review: words that say the meat word after them is none —
 * "vegetarian oyster sauce", "vegan fish sauce", "plant based chicken",
 * "Beyond Meat", "Impossible beef", "mock duck", "faux chicken", "meatless
 * meatballs" — as `words` spells them. Never "imitation": imitation crab
 * is fish.
 */
const MEATLESS_MARK = whole(
  "vegetarian|vegan|plant based|meatless|meatfree|mock|faux|veggie|beyond|impossible",
);

/** 65g review: a stand-in a dish's name puts before the meat it stands for
 * ("Chickpea Tuna Salad", "Tofu Chicken Nuggets", "Lentil Meatballs").
 * Not "mushroom" or "vegetable": "Mushroom Chicken" and "Vegetable Beef
 * Soup" are meat dishes (their lines still count). */
const NAME_STAND_IN = whole(
  "chickpeas?|lentils?|tofu|tempeh|seitan|jackfruit|tvp",
);

/**
 * 65g review: `read` (as `words` spells it) with each meat word right after
 * a meatless mark — and in a name, right after a stand-in — taken out: what
 * is left names meat only if a real meat is there. "vegan bacon and 4
 * slices bacon" keeps the second.
 */
function meatlessVersions(read: string, name = false): string {
  const marks = name
    ? `${MEATLESS_MARK.source}|${NAME_STAND_IN.source}`
    : MEATLESS_MARK.source;
  return read.replace(
    new RegExp(`((?:${marks}) )(?:${MEAT_OR_FISH.source})`, "g"),
    "$1",
  );
}

/**
 * 65g review: what a name or line says of meat — `"meat"`; `"version"`, a
 * meat word that is a meatless version's ("Vegetarian Meatballs", "vegan
 * Worcestershire", "Beyond Meat crumbles", "Chickpea Tuna Salad" — `words`
 * already reads some as their mark, the rest `meatlessVersions`); or
 * `"none"`. A meat word `words` reads as something else ("oyster
 * mushrooms") is a version too: no meat, but no proof of none.
 */
function meatRead(text: string, name = false): "meat" | "version" | "none" {
  const read = words(text);
  if (MEAT_OR_FISH.test(read)) {
    return MEAT_OR_FISH.test(meatlessVersions(read, name)) ? "meat" : "version";
  }
  const raw = fold(text)
    .replace(/[’'`]/g, " ")
    .replace(/[-–—/]/g, " ");
  return MEAT_OR_FISH.test(raw) ? "version" : "none";
}

/**
 * 65g (z16): whether the words before a line's first meat end in an "or",
 * "(or" or a "/" (a fraction's is gone) right after a meatless stand-in —
 * "4 cups vegetable broth (or", "vegetable broth, or", "vegetable or" — the
 * stand-in being the last piece before the marker, back to a comma,
 * bracket, ";" or another marker ("1 cup vegetable broth, divided, or"
 * offers none; nor "1 cup water or": water is no stand-in).
 */
function standInFirst(before: string): boolean {
  const marker = /(?:\bor|\/)\s*$/.exec(before);
  if (!marker) return false;
  const prior = before.slice(0, marker.index).replace(/[(,]\s*$/, "");
  const pieces = prior.split(SEGMENT_END);
  const piece = pieces[pieces.length - 1];
  return piece.trim() !== "" && meatlessStandIn(piece);
}

/**
 * 65b (a05): whether a line that names meat or fish leaves a vegetarian
 * free of it, read conservatively:
 * - the item itself is optional ("bacon (optional)", "Optional: bacon",
 *   "2 slices bacon, if using");
 * - right after the first meat, an "or", a "/" (not a fraction's),
 *   "instead", "use" or "substitute" opens an alternative that names a
 *   meatless stand-in and no meat ("chicken or vegetable broth", "fish
 *   sauce (or soy sauce)"), and no meat follows it;
 * - or the meat's own bracketed aside, before any comma, names "vegetarian"
 *   or "vegan" and a stand-in ("chicken broth (vegetable broth for
 *   vegetarian)");
 * - 65g (z16): or the stand-in comes first and the meat is its
 *   alternative ("4 cups vegetable broth (or chicken broth)", "vegetable or
 *   chicken broth": `standInFirst`), and no meat follows it.
 *
 * "ground beef or turkey", "2 chicken breasts, or 4 thighs", "1 lb ground
 * beef (or turkey), browned with onions and mushrooms" and "1/2 lb bacon,
 * diced, fat reserved for the beans" offer none.
 */
export function leavesVegetarianChoice(line: string): boolean {
  const text = fold(line).replace(/(\d)\s*\/\s*(\d)/g, "$1 $2");
  if (optionalItem(text)) return true;
  const meat = new RegExp(MEAT_OR_FISH.source).exec(text);
  if (!meat) return false;
  const after = text.slice(meat.index + meat[0].length);
  /* 65g (z16): the stand-in first, the meat its alternative — "4 cups
   * vegetable broth (or chicken broth + 1 cup / 250 ml if needed)",
   * "vegetable or chicken broth" — when no meat follows. */
  if (standInFirst(text.slice(0, meat.index)) && !namesMeatOrFish(after)) {
    return true;
  }
  /* The meat's own aside: "(vegetable broth for vegetarian)". */
  const aside = /^[^,;(]*\(([^)]*)\)/.exec(after);
  if (
    aside &&
    /\b(?:vegetarian|vegan)\b/.test(aside[1]) &&
    meatlessStandIn(aside[1]) &&
    !namesMeatOrFish(after.slice(aside.index + aside[0].length))
  ) {
    return true;
  }
  /* The alternative right after it: "or vegetable broth". */
  CHOICE_MARKER.lastIndex = 0;
  const marker = CHOICE_MARKER.exec(after);
  if (!marker) return false;
  /* Only the meat's own words between it and the marker ("broth (or",
   * "pancetta, or"): no clause of its own. */
  if (/[,;]/.test(after.slice(0, marker.index).replace(/,\s*$/, ""))) {
    return false;
  }
  const rest = after.slice(marker.index + marker[0].length);
  const end = SEGMENT_END.exec(rest);
  const segment = end ? rest.slice(0, end.index) : rest;
  return (
    meatlessStandIn(segment) && !namesMeatOrFish(rest.slice(segment.length))
  );
}

/**
 * 65b (a05): whether a page or recipe is vegetarian by its name and lines,
 * and the lines that are only because of a vegetarian choice they offer.
 * A meat or fish in the name always counts; one on a line counts unless the
 * line leaves a vegetarian choice (`leavesVegetarianChoice`) or sits in an
 * option of a set that has a meatless one (`page.choiceFree`).
 */
export function vegetarianReading(page: TagPage): {
  vegetarian: boolean;
  /** The lines (as written) kept only by the choice they offer. */
  choices: string[];
  /** The set of alternatives that kept it (`choiceFree.because`). */
  options?: string;
  /** Not vegetarian: the name or the first line that says why. */
  against?: string;
  /**
   * 65g review: the name and lines (as written) whose meat word is a
   * meatless version's ("Vegetarian Meatballs", "1 tbsp vegetarian oyster
   * sauce", "Beyond Meat crumbles"): no meat, but the judge's to vouch for.
   */
  versions?: string[];
} {
  const versions: string[] = [];
  const name = meatRead(page.name ?? "", true);
  if (name === "meat") {
    return { vegetarian: false, choices: [], against: page.name };
  }
  if (name === "version") versions.push(page.name ?? "");
  const choices: string[] = [];
  let options = false;
  for (const [index, line] of (page.lines ?? []).entries()) {
    const read = meatRead(line);
    if (read === "none") continue;
    if (read === "version") {
      versions.push(line);
      continue;
    }
    if (page.choiceFree?.lines.has(index)) {
      options = true;
      continue;
    }
    if (!leavesVegetarianChoice(line)) {
      return { vegetarian: false, choices: [], against: line };
    }
    choices.push(line);
  }
  return {
    vegetarian: true,
    choices,
    ...(options && page.choiceFree ? { options: page.choiceFree.because } : {}),
    ...(versions.length > 0 ? { versions } : {}),
  };
}

/** "“a”", "“a” and “b”", "“a” and 2 more lines". */
function linesWords(lines: readonly string[]): string {
  const quoted = lines.map((line) => `“${line.trim().slice(0, 80)}”`);
  if (quoted.length <= 2) return quoted.join(" and ");
  return `${quoted[0]} and ${quoted.length - 1} more lines`;
}

/** 65b (a05): why a vegetarian page is so, in words, or `undefined`. */
export function vegetarianNote(
  reading: ReturnType<typeof vegetarianReading>,
): string | undefined {
  const parts = [
    ...(reading.choices.length > 0
      ? [
          `${linesWords(reading.choices)} ${reading.choices.length === 1 ? "leaves" : "leave"} a vegetarian choice`,
        ]
      : []),
    ...(reading.options ? [reading.options] : []),
  ];
  return parts.length > 0
    ? `vegetarian if you take the meatless choice: ${parts.join("; ")}`
    : undefined;
}

/** 65b (a04): whether a page's own time earns `quick`. */
export function quickByTime(time: PageTime | undefined): boolean {
  return !!time && !time.atLeast && time.minutes <= QUICK_MINUTES;
}

/**
 * 65b (a03): a page's category words that map cleanly to a course term,
 * each as the page writes it ("Main Course", "Dinner", "Entrée" → `main`;
 * "Side Dish" → `side`; "Dessert", "Breakfast", "Soup", "Salad", "Snack",
 * "Appetizer"…). Trailing "recipes" / "ideas" go. "Lunch" maps to none (a
 * lunch page is a salad, a sandwich or a main), nor does a drink.
 */
const CATEGORY_COURSES: readonly [RegExp, string][] = [
  [
    /^(?:mains?|main courses?|main dish(?:es)?|main meals?|entrees?|dinners?|suppers?|dinner mains?)$/,
    "main",
  ],
  [/^(?:sides?|side dish(?:es)?|sides? and salads?)$/, "side"],
  [/^salads?$/, "salad"],
  [
    /^(?:soups?|stews?|chowders?|chili|soups? (?:and|&) stews?|stews? (?:and|&) soups?)$/,
    "soup",
  ],
  [
    /^(?:sandwich(?:es)?|burgers?|sandwich(?:es)? (?:and|&) wraps?)$/,
    "sandwich",
  ],
  [
    /^(?:breakfasts?|brunch(?:es)?|breakfast (?:and|&) brunch|brunch (?:and|&) breakfast)$/,
    "breakfast",
  ],
  [
    /^(?:snacks?|appeti[sz]ers?|starters?|hors d ?oeuvres?|finger foods?|appeti[sz]ers? (?:and|&) snacks?|snacks? (?:and|&) appeti[sz]ers?)$/,
    "snack",
  ],
  [
    /^(?:desserts?|sweets?|cookies?|cakes?|desserts? (?:and|&) sweets?)$/,
    "dessert",
  ],
  [
    /^(?:breads?|breads? (?:and|&) rolls?|yeast breads?|quick breads?)$/,
    "bread",
  ],
  [/^(?:sauces?|condiments?|sauces? (?:and|&) condiments?)$/, "sauce"],
  [/^pizzas?$/, "pizza"],
];

/**
 * 65b (a03): the course terms a page's own `recipeCategory` names, in
 * `IMPORT_TAGS` order — none when its entries name more than two (a list
 * of every course is no category).
 */
export function categoryCourses(categories: readonly string[]): string[] {
  const found = new Set<string>();
  for (const entry of categories) {
    const said = fold(entry)
      .replace(/[’'`]/g, " ")
      .replace(/[^a-z& ]+/g, " ")
      .replace(/\s+(?:recipes?|ideas)$/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/\s+(?:recipes?|ideas)$/, "");
    for (const [pattern, course] of CATEGORY_COURSES) {
      if (pattern.test(said)) found.add(course);
    }
  }
  if (found.size > 2) return [];
  return IMPORT_TAGS.filter((tag) => found.has(tag));
}

/**
 * `tags` as one page earns them:
 * - an ingredient tag only when the page's name or ingredient lines show
 *   it, `vegetarian` only when they name no meat or fish but where a line
 *   leaves a vegetarian choice (65b: `vegetarianReading`; a page with no
 *   lines is checked by its name alone);
 * - of several courses stated, the ones the page's name shows ("soup and
 *   salad lunches": a soup is a soup), or none; `main` stays beside a
 *   salad, soup or sandwich ("soup dinners"), never beside a side, snack,
 *   dessert or breakfast, which a name can't settle;
 * - 65b: of several cuisines stated, the one the page's name shows, or
 *   none; `quick` only on a page whose own time is 30 minutes or less.
 */
export function pageTags(tags: readonly string[], page: TagPage): string[] {
  return pageReading(tags, page).tags;
}

function pageReading(tags: readonly string[], page: TagPage): TagReading {
  const all = [page.name ?? "", ...(page.lines ?? [])].join(" , ");
  const text = plain(all);
  const name = plain(page.name ?? "");
  const courses = tags.filter((tag) => COURSES.has(tag));
  const several = courses.length > 1;
  const mainStays = courses.every(
    (tag) => tag === "main" || WITH_MAIN.has(tag),
  );
  const cuisines = tags.filter((tag) => CUISINES.has(tag));
  const notes: string[] = [];
  const kept = tags.filter((tag) => {
    if (tag === "vegetarian") {
      const reading = vegetarianReading(page);
      const note = reading.vegetarian ? vegetarianNote(reading) : undefined;
      if (note) notes.push(note);
      return reading.vegetarian;
    }
    if (tag === QUICK) {
      if (!quickByTime(page.time)) return false;
      notes.push(`quick: the page's ${timeWords(page.time!)}`);
      return true;
    }
    const rule = RULES.find((each) => each.tag === tag);
    if (COURSES.has(tag)) {
      if (!several) return true;
      if (tag === "main") return mainStays;
      return !!rule && whole(rule.ask).test(name);
    }
    if (CUISINES.has(tag)) {
      return cuisines.length < 2 || (!!rule && whole(rule.ask).test(name));
    }
    return !rule?.page || whole(rule.page).test(text);
  });
  return { tags: kept, fromPage: [], notes };
}

/**
 * The tags one held import carries (F1): the ask's, without those its quota
 * groups name for other picks ("2 vegetarian and 1 with chicken") and those
 * of a wish the pick was judged to miss, as its page earns them.
 */
export function importTags(
  ask: string,
  page: TagPage,
  options: ImportTagOptions = {},
): string[] {
  return importTagReading(ask, page, options).tags;
}

export interface ImportTagOptions {
  /** 62j: the quota this pick is held for. */
  group?: string;
  /** 62j: every quota of the ask. */
  groups?: readonly string[];
  /** 53e: the wishes the pick said this page misses. */
  misses?: readonly string[];
  /**
   * 58d: the run was given its wishes as chips (Run again): the dish and
   * the chips as they are now. An ingredient or diet the ask's words
   * state stays only while one of these still does — a "vegetarian" chip
   * taken off takes the tag with it.
   */
  given?: { subject: string; wishes: readonly string[] };
  /**
   * 65b review: the tags this content knows (`knownTags`). Given, every
   * tag — the ask's and the page's — is kept to them before the notes are
   * written, so a note never goes with a tag left out.
   */
  known?: ReadonlySet<string>;
}

/**
 * `importTags`, with where each tag came from (65b): the ask's words as the
 * page earns them, and — when they leave the pick no course — the course
 * the page's own category names (a03), among the ask's courses when it
 * stated several, never one it rules out. Said in `notes`.
 */
export function importTagReading(
  ask: string,
  page: TagPage,
  { group, groups = [], misses = [], given, known }: ImportTagOptions = {},
): TagReading {
  const knows = (tag: string) => !known || known.has(tag);
  const own = new Set(group ? statedTags(group) : []);
  const others = new Set(
    groups.filter((label) => label !== group).flatMap(statedTags),
  );
  const missed = new Set(misses.flatMap(statedTags));
  const still = given
    ? new Set([given.subject, ...given.wishes].flatMap(statedTags))
    : undefined;
  const asked = statedTags(ask).filter(
    (tag) =>
      knows(tag) &&
      !missed.has(tag) &&
      (own.has(tag) || !others.has(tag)) &&
      (!still || COURSES.has(tag) || still.has(tag)),
  );
  const reading = pageReading(asked, page);
  if (reading.tags.some((tag) => COURSES.has(tag))) return reading;
  /* a03: no course from the ask's words — the page's own category. */
  const statedCourses = asked.filter((tag) => COURSES.has(tag));
  const { ruledOut } = readAsk(ask);
  const fromPage = categoryCourses(page.categories ?? []).filter(
    (tag) =>
      knows(tag) &&
      !ruledOut.has(tag) &&
      !missed.has(tag) &&
      !others.has(tag) &&
      (statedCourses.length === 0 || statedCourses.includes(tag)),
  );
  if (fromPage.length === 0) return reading;
  const said = (page.categories ?? [])
    .map((entry) => `“${entry.trim()}”`)
    .slice(0, 3)
    .join(", ");
  return {
    tags: IMPORT_TAGS.filter(
      (tag) => reading.tags.includes(tag) || fromPage.includes(tag),
    ),
    fromPage,
    notes: [
      `${tagWords(fromPage)} from the page's category ${said}`,
      ...reading.notes,
    ],
  };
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
