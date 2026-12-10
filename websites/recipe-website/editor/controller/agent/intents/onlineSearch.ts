/**
 * 58g: the online plan's readings for a degraded search engine, pure.
 *
 * 58f's three real runs (2026-12-03, claude-sonnet-5) met a SearXNG whose
 * DuckDuckGo was on a CAPTCHA and whose Brave was suspended, while Bing
 * matched only the first word of a long query: "high-protein breakfast
 * recipe at least 25g protein per serving make-ahead friendly" found
 * Merriam-Webster's "high", a dispensary and a school, and the plan spent
 * its whole read budget on them. These readings let the plan
 *
 * - drop a search result that is plainly not a recipe before any read
 *   (`junkResult`: a dictionary, an encyclopedia, a film, a shop, a map; or
 *   a title, snippet and path with no food word of the ask and no recipe
 *   word), so it never spends the read budget (Dg1);
 * - search for the dishes the ask names ("like chili mac, chili-stuffed
 *   baked potatoes or Frito pie": `namedDishes`, Dg4);
 * - pick the roundups ("10 Leftover Chili Recipes") worth following when
 *   the pages read come up short (`roundupsToFollow`, Dg5);
 * - 62e (De4): read a holiday or occasion in the ask ("Thanksgiving
 *   croquettes") as no food: history, calendar and news pages about the
 *   day are junk, and the subject is searched dish first too
 *   (`subjectQueries`).
 *
 * The query words themselves (Dg3) are read in `online.ts`
 * (`queryTerm`), beside the constraint readings they build on.
 */
import { nameWords } from "recipe-website-common/util/closeRecipeName";
import { fold } from "recipe-website-common/util/fold";
import { hostOf } from "./text";

/** Dg4: at most this many dishes the ask names get a search of their own. */
export const ONLINE_NAMED_DISHES_MAX = 4;

/** Dg5: at most this many roundups are followed in one run… */
export const ONLINE_ROUNDUPS_MAX = 2;
/**
 * 63d (Dd4): …beside at most this many whose site refused the read (HTTP
 * 401, 402, 403, 429), which use up none of those: on 2026-12-09 both
 * lists followed for "lentil dinner" were Serious Eats' and EatingWell's,
 * each answered 402, and the run stopped with five readable lists unread.
 */
export const ONLINE_ROUNDUPS_REFUSED_MAX = 3;
/** …and at most this many of each one's links are read. */
export const ONLINE_ROUNDUP_LINKS_MAX = 8;

/**
 * Dg2: fewer recipe-looking rows than this per search, across every search
 * of the run (and more junk than recipe rows), is a search that failed.
 */
export const ONLINE_RECIPE_ROWS_PER_SEARCH = 2;

/**
 * Dg1: sites whose pages are never a recipe, beside `notRecipeHost`'s
 * (forums, pins, shops, Wikipedia): dictionaries and thesauruses, films
 * and lyrics, grammar pages, shops and delivery, maps and local listings.
 * A host matches itself and its subdomains.
 */
const JUNK_HOSTS = [
  "merriam-webster.com",
  "wiktionary.org",
  "thesaurus.com",
  "vocabulary.com",
  "britannica.com",
  "imdb.com",
  "rottentomatoes.com",
  "genius.com",
  "azlyrics.com",
  "writingexplained.org",
  "grammarly.com",
  "walmart.com",
  "target.com",
  "ebay.com",
  "etsy.com",
  "instacart.com",
  "kroger.com",
  "costco.com",
  "samsclub.com",
  "doordash.com",
  "ubereats.com",
  "grubhub.com",
  "seamless.com",
  "opentable.com",
  "tripadvisor.com",
  "yellowpages.com",
  "mapquest.com",
  "linkedin.com",
  "spotify.com",
  "threads.net",
  /* 62e (De4): the history and dates of a holiday, never its food. */
  "history.com",
  "calendardate.com",
  "timeanddate.com",
  "officeholidays.com",
  "nationaltoday.com",
  /* 62f (Df4): sign-in and account pages — case k's first run read
   * microsoft.com and myaccount.microsoft.com/login. */
  "microsoft.com",
  "microsoftonline.com",
  "live.com",
];

/**
 * 63d (Dd2): sites about what a food does for your body — the 2026-12-09
 * runs spent their reads on Healthline's "Lentils: Nutrition, Benefits,
 * and How to Cook Them" and Cleveland Clinic's "Health Benefits of Swiss
 * Chard". Review: some of them publish recipes too (Verywell Fit,
 * Health.com, Mayo Clinic), so a page of theirs is junk only when neither
 * its path nor its title says "recipe" (`healthPage`).
 */
const HEALTH_HOSTS = [
  "healthline.com",
  "verywellhealth.com",
  "verywellfit.com",
  "health.com",
  "clevelandclinic.org",
  "mayoclinic.org",
  "webmd.com",
  "medicalnewstoday.com",
  "emedihealth.com",
];

/**
 * 63d (Dd2): whether a URL is a health site's page that is no recipe: its
 * host is one of `HEALTH_HOSTS` and neither its path nor `title` says
 * "recipe".
 */
export function healthPage(url: string, title = ""): boolean {
  const host = hostOf(url);
  if (!host) return false;
  if (
    !HEALTH_HOSTS.some((each) => host === each || host.endsWith(`.${each}`))
  ) {
    return false;
  }
  return (
    !/recipe/i.test(new URL(url).pathname) && !/\brecipes?\b/.test(fold(title))
  );
}

/**
 * 63d (Dd2): a title that explains a food rather than cooks it, each
 * pattern anchored at its start (review: "What's for Dinner: Lentil
 * Bolognese", "Three Types of Cheese Lasagna", "Health Benefits Salad" and
 * "Why You Should Be Making Sheet-Pan Gnocchi" are recipes):
 *
 * - "What Is Swiss Chard and How to Cook It", "What Are Lentils?
 *   Varieties, …", "What Is Escarole, Anyway?" — "what is/are", up to
 *   four words of the food, then the end, "?", "," or "and how/what";
 * - "What Happens to Your Body When You Eat Lentils Regularly?";
 * - "Health Benefits of Swiss Chard", "9 Health Benefits of Kale";
 * - "9 Types of Lentils (And How To Use Them!)", "7 Types of Lentils and
 *   the Best Way To Cook Each One" — a number, "types of", one food;
 * - "Lentils: Nutrition, Benefits, and How to Cook Them", "Kale: Health
 *   benefits, nutrition, eating, and risks", "Kale: What It Is, …", "Kale
 *   | Description, Nutrition, & Facts" — a food, then its facts.
 *
 * On 2026-12-09 an engine reading a query's first word answered these for
 * "lentil dinner recipe" and "chard recipe", and every read of two real
 * runs went to them.
 */
const EXPLAINER_TITLES = [
  /^what (?:is|are) (?:an? |the )?(?:[a-z'-]+ ){0,3}[a-z'-]+(?:$|\?|,| and (?:how|what)\b)/,
  /^what happens to your body\b/,
  /^(?:\d+ )?(?:[a-z]+ )?(?:health |nutritional? )?benefits of\b/,
  /^\d+ types of [a-z'-]+(?:$| \(| and\b)/,
  /^(?:[a-z'-]+ ){0,2}[a-z'-]+\s?[:|] (?:nutrition\b|health benefits\b|what it is\b|description, nutrition\b)/,
];

/** Words that say a title makes the dish, whatever else it says. */
const MAKES_IT = /\brecipes?\b|\bhow to make\b|\bmade\b|\bhomemade\b/;

/**
 * 63d (Dd2): whether a search title explains a food (`EXPLAINER_TITLES`)
 * and nowhere says it is a recipe or makes the dish: "What Is Chimichurri?
 * - An Easy Recipe" and "Lentil Soup (Nutrition, Benefits & How to Make
 * It)" stay rows to read; "What to Make in a Takoyaki Pan" and "What's
 * Cooking: One-Pan Chard and Sausage Pasta" are no explainers at all.
 */
export function explainerTitle(title: string): boolean {
  const text = fold(title)
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
  /* The site's own name after the last " - " or " | " says "recipe" only
   * in the singular ("- An Easy Recipe", never "- Simply Recipes"). */
  const cut = text.search(/\s[-|\u2013\u2014]\s[^-|\u2013\u2014]*$/);
  const own = cut > 0 ? text.slice(0, cut) : text;
  const tail = cut > 0 ? text.slice(cut) : "";
  if (MAKES_IT.test(own) || /\brecipe\b/.test(tail)) return false;
  return EXPLAINER_TITLES.some((pattern) => pattern.test(text));
}

/**
 * Dg1: paths that are never a recipe on any site: a dictionary's entry, a
 * thesaurus's, lyrics, a map, a shop's product or listing, a film's title.
 */
const JUNK_PATH =
  /\/(?:dictionary|thesaurus|definition|define|lyrics|maps|dp|gp\/product|products?|listing|title\/tt\d+)(?:\/|$)/i;

/**
 * 62f (Df4): a sign-in or account page — its host ("login.", "signin.",
 * "accounts.", "myaccount.", "auth.") or its path ("/login", "/signin",
 * "/sign-in", "/account", "/auth", "/oauth2") — never a recipe.
 */
const SIGN_IN_HOST =
  /^(?:login|signin|sign-in|auth|account|accounts|myaccount|sso|secure)\./;
const SIGN_IN_PATH =
  /\/(?:log-?in|sign-?in|sign-?on|sign-?up|register|my-?account|accounts?|auth|oauth2?|sso)(?:\/|$|\.)/i;

/**
 * Whether a URL is on a site, or at a path, whose pages are never a recipe
 * (Dg1): `JUNK_HOSTS`, any host that is a dictionary ("dictionary.com",
 * "dictionary.cambridge.org", "thefreedictionary.com",
 * "collinsdictionary.com"), a maps host, or `JUNK_PATH`.
 */
export function junkUrl(url: string): boolean {
  const host = hostOf(url);
  if (!host) return true;
  if (/dictionar/.test(host) || /^maps\./.test(host)) return true;
  if (SIGN_IN_HOST.test(host)) return true;
  if (JUNK_HOSTS.some((junk) => host === junk || host.endsWith(`.${junk}`))) {
    return true;
  }
  /* 63d (Dd2): a health site's page with no "recipe" in its path. */
  if (healthPage(url)) return true;
  const path = new URL(url).pathname;
  return JUNK_PATH.test(path) || SIGN_IN_PATH.test(path);
}

/**
 * 62e (De4): the holidays and occasions an ask may name — the day, not a
 * food — as a pattern over the ask's own words (case and the apostrophe's
 * shape aside): "Thanksgiving", "Christmas Eve", "New Year's", "Super
 * Bowl", "Fourth of July", "St. Patrick's Day", "game day", "holiday".
 */
const OCCASION = new RegExp(
  `\\b(?:${[
    "thanksgiving",
    "friendsgiving",
    "christmas(?:\\s+eve)?",
    "xmas",
    "easter",
    "halloween",
    "hanukkah",
    "chanukah",
    "passover",
    "diwali",
    "kwanzaa",
    "ramadan",
    "eid",
    "purim",
    "rosh\\s+hashanah",
    "yom\\s+kippur",
    "(?:lunar\\s+|chinese\\s+)?new\\s+year(?:['\u2019]s)?(?:\\s+(?:eve|day))?",
    "super\\s*bowl",
    "game\\s+day",
    "(?:fourth|4th)\\s+of\\s+july",
    "july\\s+(?:fourth|4th)",
    "independence\\s+day",
    "memorial\\s+day",
    "labor\\s+day",
    "valentine(?:['\u2019]?s)?(?:\\s+day)?",
    "(?:st\\.?|saint)\\s+patrick(?:['\u2019]?s)?(?:\\s+day)?",
    "cinco\\s+de\\s+mayo",
    "mardi\\s+gras",
    "mother(?:['\u2019]?s)?\\s+day",
    "father(?:['\u2019]?s)?\\s+day",
    "holidays?",
  ].join("|")})\\b`,
  "gi",
);

/**
 * The holidays and occasions a text names (62e, De4), as written, each
 * once: "Thanksgiving croquettes" → ["Thanksgiving"].
 */
export function occasionWords(text: string): string[] {
  const out: string[] = [];
  for (const match of text.matchAll(new RegExp(OCCASION))) {
    const said = match[0].replace(/\s+/g, " ");
    if (!out.some((item) => item.toLowerCase() === said.toLowerCase())) {
      out.push(said);
    }
  }
  return out;
}

/**
 * A text without the holidays and occasions it names (62e, De4):
 * "Thanksgiving croquettes" → "croquettes". The text itself when nothing
 * of a dish would stay ("Thanksgiving", "Christmas recipes").
 */
export function withoutOccasion(text: string): string {
  const rest = text
    .replace(new RegExp(OCCASION), " ")
    .replace(/\s+/g, " ")
    .trim();
  return rest && nameWords(rest).length > 0 ? rest : text;
}

/**
 * The subject with its dish first, then the occasion (62e, De4) —
 * "Thanksgiving croquettes" → "croquettes Thanksgiving". On 2026-12-06
 * SearXNG's Bing matched a query's first word, and every search that led
 * with "Thanksgiving" answered history, calendar and news pages about the
 * day. The subject itself when it names no occasion, or nothing else. 62e
 * review (De4-1): a second wording, never the only one — "Christmas
 * pudding" is a dish of its own, and "pudding Christmas" alone finds plain
 * puddings on such an engine (`subjectQueries`).
 */
export function searchSubject(subject: string): string {
  const dish = withoutOccasion(subject);
  if (dish === subject) return subject;
  return [dish, ...occasionWords(subject)].join(" ");
}

/** The open-web queries of an ask's subject (62e review, De4-1). */
export interface SubjectQueries {
  /** The subject as the ask says it: "Christmas pudding recipe". */
  query: string;
  /** 53g (Dg4): the second query, asked when the pages fall short. */
  best: string;
  /**
   * Its dish first when the subject names an occasion: "pudding Christmas
   * recipe". Asked as the first search for more, in place of the first
   * query's next page (`ONLINE_MORE_SEARCHES` stays the bound).
   */
  dishFirst?: string;
}

/**
 * The open-web queries of an ask's subject (62e review, De4-1): the
 * subject as said, its "best" query, and — when it names an occasion — its
 * dish first (`searchSubject`), a wording beside them, never instead.
 */
export function subjectQueries(
  subject: string,
  modifier?: string,
): SubjectQueries {
  const tail = modifier ? [modifier] : [];
  const query = [subject, "recipe", ...tail].join(" ");
  const dish = searchSubject(subject);
  return {
    query,
    best: `best ${subject} recipe`,
    ...(dish !== subject
      ? { dishFirst: [dish, "recipe", ...tail].join(" ") }
      : {}),
  };
}

/**
 * Words of an ask's subject that say what kind of dish, not what food
 * ("high", "quick", "leftover"): a dictionary's page for "high" or
 * "leftover" names them too, so they never make a row look like food (Dg1).
 * 62e (De4): nor a holiday or an occasion ("thanksgiving", "christmas"):
 * history, calendar and news pages about the day name it too. Stemmed as
 * `rowWords` gives them.
 */
const NOT_FOOD_WORDS = new Set(
  (
    "high low quick fast easy simple best healthy healthier leftovers new " +
    "fresh good great classic favorite favourite perfect ultimate light " +
    "lighter big small mini little hot cold free friendly ahead make " +
    "homemade one two three four five six seven eight nine ten " +
    "thanksgiving friendsgiving christmas xmas easter halloween hanukkah " +
    "chanukah passover diwali kwanzaa ramadan eid purim holiday holidays " +
    "valentine valentines"
  )
    .split(" ")
    .map(stem),
);

/** 62e (De4): the words of `OCCASION`'s days, stemmed as `rowWords` gives them. */
const OCCASION_ROW_WORDS = new Set(
  (
    "thanksgiving friendsgiving christmas xmas easter halloween hanukkah " +
    "chanukah passover diwali kwanzaa ramadan purim holiday holidays"
  )
    .split(" ")
    .map(stem),
);

/**
 * Words that say a row is about cooking or food (Dg1), as `rowWords` gives
 * them: "recipe", "ingredients", "dinner", "baked", "casserole", and the
 * foods pages are made of ("pork", "cheese", "flour"), so a page whose title
 * is a dish's other name ("Croquetas de Jamón") is kept by its snippet. A
 * dictionary's entry, a film, a school or a shop names none of them.
 */
const RECIPE_WORDS = new Set(
  (
    "recipe ingredient cook cooking cooked bake baked baking meal dinner " +
    "lunch breakfast brunch dessert snack dish kitchen food foodie eat " +
    "eating menu delicious tasty yummy flavor flavour serve serving prep " +
    "homemade casserole soup stew salad sauce chili curry taco burger " +
    "sandwich pizza pasta noodle rice bread tortilla flour sugar butter " +
    "cheese milk cream yogurt egg pork beef chicken turkey ham bacon " +
    "sausage lamb steak fish salmon tuna shrimp tofu bean lentil potato " +
    "tomato onion garlic carrot spinach mushroom corn apple banana berry " +
    "lemon lime chocolate cookie cookies cake pie muffin pancake waffle " +
    "biscuit brownie brownies smoothie smoothies oat oatmeal granola " +
    "cocktail drink gin rum vodka whiskey whisky tequila bourbon liqueur " +
    "syrup juice tea coffee punch nog spritz bun dumpling bao receta " +
    "ricetta recette rezept"
  )
    .split(" ")
    .map(stem),
);

/**
 * 62e review: a meal's parts and gatherings, as `rowWords` gives them —
 * no food on their own, but a title that names the day and one of them
 * ("The Best Thanksgiving Sides") is about its food, so its snippet is
 * read (`junkResult`).
 */
const MEAL_WORDS = new Set(
  (
    "side sides appetizer appetizers starter starters main mains entree " +
    "entrees platter bite bites leftover leftovers feast potluck spread " +
    "party treat treats idea ideas table"
  )
    .split(" ")
    .map(stem),
);

/**
 * A word, folded, with a plural's ending off ("dishes" → "dish",
 * "potatoes" → "potato", "berries" → "berry").
 */
function stem(word: string): string {
  if (/oes$/.test(word) && word.length > 4) return word.slice(0, -2);
  if (/(?:ch|sh|x|ss)es$/.test(word)) return word.slice(0, -2);
  if (/ies$/.test(word) && word.length > 4) return `${word.slice(0, -3)}y`;
  if (/[^s]s$/.test(word) && word.length > 3) return word.slice(0, -1);
  return word;
}

/** A text's words, folded and stemmed. */
function rowWords(text: string): string[] {
  return (fold(text).match(/[a-z0-9]+/g) ?? []).map(stem);
}

/**
 * The food words of an ask (Dg1): the subject's words that name a food —
 * "chili" of "leftover chili", "protein" and "breakfast" of
 * "high-protein breakfast" — and those of the dishes it names. When the
 * subject has none but kind words, all of its words.
 */
export function foodWords(
  subject: string,
  dishes: readonly string[] = [],
): string[] {
  /* A name's words without its filler ("the", "recipe": `nameWords`'s),
   * stemmed as a row's are (`rowWords`). */
  const contentWords = (text: string) =>
    (fold(text).match(/[a-z0-9]+/g) ?? [])
      .filter((word) => nameWords(word).length > 0)
      .map(stem);
  const words = contentWords(subject);
  /* 62e (De4): a holiday's words ("New Year's", "Super Bowl") are none. */
  const food = contentWords(withoutOccasion(subject)).filter(
    (word) => !NOT_FOOD_WORDS.has(word),
  );
  const dishWords = dishes
    .flatMap(contentWords)
    .filter((word) => !NOT_FOOD_WORDS.has(word));
  return [...new Set([...(food.length > 0 ? food : words), ...dishWords])];
}

/**
 * The first five letters of a word of five or more, else the word: a
 * recipe word matches its other forms ("croqueta" for "croquette", "dumpling"
 * for "dumplings") by this (Dg1).
 */
function stemKey(word: string): string {
  return word.length >= 5 ? word.slice(0, 5) : word;
}

const RECIPE_KEYS = new Set([...RECIPE_WORDS].map(stemKey));

/**
 * 62f (Df3): whether a search title names one of the ask's food words
 * (`foodWords` of the subject and the musts) — a word, its plural, or its
 * other form by `stemKey` ("croqueta" for "croquette"). "Good Eats Roast
 * Turkey" names none of "Thanksgiving potato croquettes"; "Loaded Potato
 * Croquettes" does.
 */
export function titleNamesFood(
  title: string,
  food: readonly string[],
): boolean {
  const wanted = new Set(food);
  const wantedKeys = new Set(food.map(stemKey));
  return rowWords(title).some(
    (word) =>
      wanted.has(word) || (word.length >= 5 && wantedKeys.has(stemKey(word))),
  );
}

/** A search result row as the junk check reads it. */
export interface SearchRow {
  title: string;
  url: string;
  snippet?: string;
}

/**
 * Whether a search result is plainly not a recipe (Dg1), and why: its site
 * or path never is one (`junkUrl`: "site"), or its title, snippet and
 * path hold no food word of the ask (`foodWords`) and no recipe word
 * ("words"). `undefined` when it may be a recipe. With no food words at
 * all, only the site is checked. 62e (De4): a title that names a holiday
 * ("Thanksgiving: History, Firsts, Facts and Trivia") is read without its
 * snippet — a page about the day tells of its turkey and its dinner — so
 * its title or path must name the food or a recipe word; review: unless
 * the title names a meal's part or a food beside the day ("The Best
 * Thanksgiving Sides", `MEAL_WORDS`). 63d (Dd2): "about" for a title
 * that explains the food (`explainerTitle`).
 */
export function junkResult(
  row: SearchRow,
  food: readonly string[],
  { explainers = true }: { explainers?: boolean } = {},
): "site" | "words" | "about" | undefined {
  /* 63d review: a health site's page whose title says "recipe" is one. */
  const titledRecipe = healthPage(row.url) && !healthPage(row.url, row.title);
  if (junkUrl(row.url) && !titledRecipe) return "site";
  /* 63d (Dd2): a page about the food — what it is, its kinds, what it
   * does for you — is no recipe, though its title names the food. Not for
   * an equipment ask ("What Is a Takoyaki Pan and What to Make in It"). */
  if (explainers && explainerTitle(row.title)) return "about";
  if (food.length === 0) return undefined;
  /* A title in another script (Hangul, kana, Cyrillic…) says nothing to
   * words of ours: only its site was checked. */
  if (rowWords(row.title).length === 0) return undefined;
  const path = URL.canParse(row.url) ? new URL(row.url).pathname : "";
  const wanted = new Set(food);
  const wantedKeys = new Set(food.map(stemKey));
  /* 62e review: a title that names the day and a meal's part or a food
   * ("The Best Thanksgiving Sides", "Thanksgiving Leftover Ideas") is
   * judged with its snippet, as any other. */
  const titleWords = rowWords(row.title);
  const aboutDay =
    titleWords.some((word) => OCCASION_ROW_WORDS.has(word)) &&
    !titleWords.some(
      (word) =>
        !OCCASION_ROW_WORDS.has(word) &&
        (MEAL_WORDS.has(word) || wanted.has(word) || RECIPE_WORDS.has(word)),
    );
  const words = new Set(
    rowWords(`${row.title} ${aboutDay ? "" : (row.snippet ?? "")} ${path}`),
  );
  for (const word of words) {
    if (wanted.has(word) || RECIPE_WORDS.has(word)) return undefined;
    if (word.length >= 5) {
      const key = stemKey(word);
      if (wantedKeys.has(key) || RECIPE_KEYS.has(key)) return undefined;
    }
  }
  return "words";
}

/**
 * A marker that starts a list of dishes: "like", "such as", "e.g.",
 * "for example", "for instance", "including".
 */
const LIST_MARKER =
  "(?:\\b(?:like|such as|eg|for example|for instance|including)\\b|\\be\\.\\s?g\\.)";

/**
 * Where an ask starts naming dishes (group 1 the marker, group 2 the list):
 * to the end of the sentence (". ; ! ? ( ) newline, em and en dash), or the
 * next marker, which starts its own list.
 */
const DISH_LIST = new RegExp(
  `(${LIST_MARKER})[\\s:,]*((?:(?!${LIST_MARKER})[^.;!?()\\n\u2014\u2013])+)`,
  "g",
);

/** A "like" that is a wish, not a list: "I'd like", "would like", "looks like". */
const LIKE_VERB =
  /\b(?:i|we|you|they|he|she|i'd|we'd|you'd|they'd|id|would|do|don't|dont|also|really|just|might|may|feel|feels|look|looks|sound|sounds|seem|seems|more|much|anything|something|taste|tastes|tasted|smell|smells|smelled|nothing|who|kid|kids|people|folks|friends|family|everyone|everybody|guys|nobody|anyone|someone|looked|felt)\s+$/;

/** Words a dish never has: the ask's own framing, verbs, pronouns. */
const NOT_DISH_WORDS = new Set(
  (
    "i me my we our you your it its they them their this that these those " +
    "what which who ones one is are was were be been can could would will " +
    "do does did have has had used use uses make makes made want get find " +
    "etc so on similar something anything"
  ).split(" "),
);

/**
 * Leading words a dish is said with: "a", "the", "some", "maybe", and the
 * last item's "and" ("…, and Frito pie").
 */
const DISH_LEAD = /^(?:(?:and|a|an|the|some|maybe|perhaps|even|also)\s+)+/;

/**
 * The dishes an ask names as examples (Dg4): "recipes that use leftover
 * chili, like chili mac, chili-stuffed baked potatoes or Frito pie" →
 * "chili mac", "chili-stuffed baked potatoes", "frito pie". Read after
 * "like", "such as", "e.g.", "for example", "for instance" or "including"
 * to the end of the sentence, split on commas, "or" and "/" — never "and",
 * which dishes hold ("mac and cheese"), though the last item's leading
 * "and" goes; each one to five words, none a pronoun, a verb or the ask's framing, and
 * none the subject itself. "I'd like ones…", "more like that" and "looks
 * like" name none. At most `ONLINE_NAMED_DISHES_MAX`, each once.
 */
export function namedDishes(ask: string, subject = ""): string[] {
  const text = fold(ask)
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\s+/g, " ");
  const own = nameWords(subject).join(" ");
  const out: string[] = [];
  const list = new RegExp(DISH_LIST);
  for (let match = list.exec(text); match; match = list.exec(text)) {
    const before = text.slice(0, match.index);
    if (match[1] === "like" && LIKE_VERB.test(before)) {
      /* Not a list: look again just after this "like" ("I'd really like,
       * like hummus", "dinners we'd like, e.g. tacos"). */
      list.lastIndex = match.index + match[1].length;
      continue;
    }
    for (const part of match[2].split(/\s*(?:,|\bor\b|\/)\s*/)) {
      const dish = part
        .replace(/[^a-z0-9'&\s-]+/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .replace(DISH_LEAD, "")
        .trim();
      const words = dish.split(" ").filter(Boolean);
      if (
        words.length === 0 ||
        words.length > 5 ||
        words.every((word) => /^\d+$/.test(word)) ||
        words.some((word) => NOT_DISH_WORDS.has(word)) ||
        nameWords(dish).length === 0 ||
        nameWords(dish).join(" ") === own ||
        out.includes(dish)
      ) {
        continue;
      }
      out.push(dish);
      if (out.length >= ONLINE_NAMED_DISHES_MAX) return out;
    }
  }
  return out;
}

/**
 * 63d (Dd6): the examples of an ask that are what the dish has in it, not
 * dishes of their own — "soups with lots of greens like kale, escarole or
 * chard", "pasta dinners with greens such as broccoli rabe": group 1 is
 * what they are examples of ("lots of greens"), said after "with", "use",
 * "have", "contain", "of" or "in" and right before the marker, no comma
 * between ("… as an ingredient, like chili mac" names dishes).
 */
const HAS_EXAMPLES =
  /\b(?:with|uses?|using|have|has|contains?|of|in)\s+([^,.;!?\n]*?)\s(?:like|such as|including|e\.?\s?g\.?)\s/;

/**
 * 63d review: kinds of ingredient an ask gives examples of ("greens like
 * kale", "white fish such as cod", "seeds like chia"), as `rowWords` gives
 * them. "Mexican dishes made with pork like carnitas or pozole" names
 * dishes: pork is no kind.
 */
const INGREDIENT_KIND_WORDS = new Set(
  (
    "greens green vegetable veggie fish seafood shellfish bean legume " +
    "lentil pulse grain nut seed herb spice cheese fruit berry mushroom " +
    "squash citrus pepper chile allium root tuber brassica melon"
  )
    .split(" ")
    .map(stem),
);

/** Words of a subject that only join it: "pasta with greens". */
const SUBJECT_JOINERS = new Set("with and of for in a an the".split(" "));

/**
 * 63d (Dd6): the dish an ask's example ingredients are searched with — the
 * subject without what they are examples of: "soup" for "3 soups with lots
 * of greens like kale, escarole or chard" (so "kale soup recipe", not "kale
 * recipe"), "pasta" for "pasta with greens" and "… lots of greens like
 * broccoli rabe, kale or spinach". `undefined` when the examples are
 * dishes ("…, like chili mac or Frito pie"), or nothing but a plain meal
 * word would stay ("dinners with leafy greens like kale": "kale recipe" as
 * before). On 2026-12-09 the soup ask searched "soup recipe", "soup lots
 * greens recipe", "kale recipe" and "escarole recipe", and read three
 * soups with no greens.
 */
export function exampleDish(ask: string, subject: string): string | undefined {
  const text = fold(ask).replace(/[\u2018\u2019]/g, "'");
  const found = HAS_EXAMPLES.exec(text);
  if (!found) return undefined;
  /* Review: only examples of a kind of ingredient — its last word. */
  const kind = rowWords(found[1]).at(-1);
  if (!kind || !INGREDIENT_KIND_WORDS.has(kind)) return undefined;
  const of = new Set(rowWords(found[1]));
  const rest = subject
    .split(/\s+/)
    .filter(Boolean)
    .filter((word) => {
      const words = rowWords(word);
      return (
        !SUBJECT_JOINERS.has(fold(word)) &&
        words.length > 0 &&
        !words.every((each) => of.has(each))
      );
    });
  if (
    rest.length === 0 ||
    rest.every((word) =>
      rowWords(word).every((each) => PLAIN_MEAL_WORDS.has(each)),
    )
  ) {
    return undefined;
  }
  return rest.join(" ");
}

/**
 * 63d (Dd3): words of a subject that say only that it is a meal — "lentil
 * dinner", "weeknight chicken meals", "bean dishes" — as `rowWords` gives
 * them. A list of the food alone ("31 Easy Lentil Recipes") is worth
 * following for it; "breakfast", "lunch", "side" and "dessert" say which
 * part of the day or the table, and stay words a list must name.
 */
const PLAIN_MEAL_WORDS = new Set(
  "dinner supper meal main entree dish weeknight".split(" ").map(stem),
);

/**
 * The roundups worth following (Dg5), in search order: those whose title
 * names every food word of the subject (`foodWords(subject)`: "10 Leftover
 * Chili Recipes" for "leftover chili", never "25 Best Thanksgiving Leftover
 * Ideas"), at most `limit` (`ONLINE_ROUNDUPS_MAX`).
 *
 * 63d (Dd3), after those: a list of the subject's food without its plain
 * meal word ("31 Easy Lentil Recipes" for "lentil dinner":
 * `PLAIN_MEAL_WORDS`), then a list of a food the ask names as an example
 * ("22 Delicious Kale Recipes" for "dinners with leafy greens like kale,
 * spinach …": every word of one of `dishes`). On 2026-12-09 "3 lentil
 * dinners that aren't soup" found Taste of Home's, Rainbow Plant Life's
 * and BBC Good Food's lentil lists and followed none of them.
 */
export function roundupsToFollow<T extends { title: string }>(
  rows: readonly T[],
  subject: string,
  {
    dishes = [],
    limit = ONLINE_ROUNDUPS_MAX,
    withDish,
  }: { dishes?: readonly string[]; limit?: number; withDish?: string } = {},
): T[] {
  const food = foodWords(subject);
  if (food.length === 0) return [];
  const core = food.filter((word) => !PLAIN_MEAL_WORDS.has(word));
  const examples = dishes
    .map((dish) => foodWords(dish))
    .filter((words) => words.length > 0);
  const dishWords = withDish
    ? foodWords(withDish).filter((word) => !PLAIN_MEAL_WORDS.has(word))
    : [];
  const tier = (row: T): number | undefined => {
    const words = new Set(rowWords(row.title));
    if (food.every((word) => words.has(word))) return 0;
    if (
      core.length > 0 &&
      core.length < food.length &&
      core.every((word) => words.has(word))
    ) {
      return 1;
    }
    /* Review: an example searched with its dish ("kale soup recipe",
     * `exampleDish`) is a list worth following only when the title names
     * the dish too — "22 Delicious Kale Recipes" is none for a soup ask. */
    if (
      examples.some((each) => each.every((word) => words.has(word))) &&
      dishWords.every((word) => words.has(word))
    ) {
      return 2;
    }
    return undefined;
  };
  return rows
    .flatMap((row, index) => {
      const at = tier(row);
      return at === undefined ? [] : [{ row, index, at }];
    })
    .sort((a, b) => a.at - b.at || a.index - b.index)
    .slice(0, limit)
    .map(({ row }) => row);
}
