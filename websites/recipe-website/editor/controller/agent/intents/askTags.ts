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

const COURSES: ReadonlySet<string> = new Set(COURSE_ORDER);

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
  `${SEAFOOD}|chicken|turkey|beef|steaks?|brisket|pork|ham|bacon|sausages?|prosciutto|pancetta|chorizo|lamb|veal|duck|gelatin|meat|meats|meatballs?|meatloaf|venison|bison|goat|mutton|rabbit|worcestershire`,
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
    for (const tag of INGREDIENT_ORDER) {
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

/**
 * The tags the words of an ask state, courses first; a follow-up's words
 * ("… — then: …") change the first ask's (see the module note). Pure: the
 * vocabulary check is `knownTags`, the page's `pageTags`.
 */
export function askTags(ask: string): string[] {
  const [first, ...followUps] = ask.split(FOLLOW_UP);
  const tags = read(first ?? "").stated;
  for (const followUp of followUps) {
    const next = read(followUp);
    for (const tag of next.ruledOut) tags.delete(tag);
    if ([...next.stated].some((tag) => COURSES.has(tag))) {
      for (const tag of COURSE_ORDER) tags.delete(tag);
    }
    for (const tag of next.stated) tags.add(tag);
  }
  return ASK_TAGS.filter((tag) => tags.has(tag));
}

/**
 * `tags` as one page earns them:
 * - an ingredient tag only when the page's name or ingredient lines show
 *   it, `vegetarian` only when they name no meat or fish (a page with no
 *   lines is checked by its name alone);
 * - of several courses stated, the ones the page's name shows ("soup and
 *   salad lunches": a soup is a soup), or none; `main` stays beside a
 *   salad, soup or sandwich ("soup dinners"), never beside a side, snack,
 *   dessert or breakfast, which a name can't settle.
 */
export function pageTags(
  tags: readonly string[],
  page: { name?: string; lines?: readonly string[] },
): string[] {
  const all = [page.name ?? "", ...(page.lines ?? [])].join(" , ");
  const text = plain(all);
  /* Every word counts against vegetarian: chicken broth, fish sauce. */
  const raw = words(all);
  const name = plain(page.name ?? "");
  const courses = tags.filter((tag) => COURSES.has(tag));
  const several = courses.length > 1;
  const mainStays = courses.every(
    (tag) => tag === "main" || WITH_MAIN.has(tag),
  );
  return tags.filter((tag) => {
    if (tag === "vegetarian") return !MEAT_OR_FISH.test(raw);
    const rule = RULES.find((each) => each.tag === tag);
    if (COURSES.has(tag)) {
      if (!several) return true;
      if (tag === "main") return mainStays;
      return !!rule && whole(rule.ask).test(name);
    }
    return !rule?.page || whole(rule.page).test(text);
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
    given,
  }: {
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
  } = {},
): string[] {
  const own = new Set(group ? askTags(group) : []);
  const others = new Set(
    groups.filter((label) => label !== group).flatMap(askTags),
  );
  const missed = new Set(misses.flatMap(askTags));
  const still = given
    ? new Set([given.subject, ...given.wishes].flatMap(askTags))
    : undefined;
  return pageTags(
    askTags(ask).filter(
      (tag) =>
        !missed.has(tag) &&
        (own.has(tag) || !others.has(tag)) &&
        (!still || COURSES.has(tag) || still.has(tag)),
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
