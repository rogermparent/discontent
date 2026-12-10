/**
 * Which pages the online search holds (63c), read in code from the real
 * runs of 2026-12-09. Pure: `online.ts` calls these.
 *
 * - **A subject that names alternatives** ("salmon or white fish dinner",
 *   "black bean or chickpea burger, taco or bowl": `subjectChoices`): each
 *   alternative gets a search of its own (`choiceQueries`); a page is
 *   checked against both the main food and the form (`choiceFit`: a chicken
 *   bowl is no black bean or chickpea dish, a bean salad no burger, taco or
 *   bowl); and with two or more asked for, the picks cover each alternative
 *   the pages read can give (`coverOrder`). The first run held three salmon
 *   dinners for "salmon or white fish".
 * - **One dish once, by what the dish is** (`sameDishCore`): 53e's
 *   `closeDishName` compares whole names at 0.85, so "Smoky Red Lentil Stew
 *   with Chickpeas" and "Red Lentil and Chickpea Soup" (0.67), or the
 *   Times' "Braised White Beans and Greens With Parmesan" and Roger's
 *   "Creamy Skillet White Beans with Greens and Parmesan" (0.73), read as
 *   different dishes. Here a name's dressing ("smoky", "creamy", "easy"),
 *   its soft method words ("braised", "skillet", "pan-seared") and the
 *   soup/stew difference are left out first. A twin only the ingredients
 *   show ("Easy Salmon Florentine" and "Pan Seared Salmon with Creamy
 *   Spinach and Tomatoes") is the judge's to say (`ONLINE_PICK_SAME_LINE`).
 * - **A list page** by its address (`listPageUrl`: bbc.co.uk/food/
 *   collections/…) is followed or dropped, never held as one recipe.
 * - **A kind of the dish** ("savory stuffed aebleskiver", "vegetarian
 *   lentil dinners": `kindMusts`) is a must, never a wish a pick may miss.
 */
import { nameWords } from "recipe-website-common/util/closeRecipeName";
import { wordDice } from "recipe-website-common/util/wordDice";
import type { Wish } from "../wishes";
import { setText } from "./onlineSets";

/* ------------------------------------------------------------------ */
/* Words                                                                */
/* ------------------------------------------------------------------ */

/** A word's singular, for matching ("tacos" → "taco", "berries" → "berry"). */
function singular(word: string): string {
  if (word.length <= 3) return word;
  if (/ies$/.test(word)) return `${word.slice(0, -3)}y`;
  if (/(?:ss|sh|ch|x)es$/.test(word)) return word.slice(0, -2);
  if (/oes$/.test(word)) return word.slice(0, -2);
  if (/[^s]s$/.test(word)) return word.slice(0, -1);
  return word;
}

/** A text's words as these readings take them, singular, in order. */
function wordsOf(text: string): string[] {
  return (setText(text).match(/[a-z0-9']+/g) ?? []).map(singular);
}

/** Words of a subject that say it is a meal, never which dish. */
const MEAL_WORDS = new Set(
  (
    "dinner supper lunch meal dish main entree recipe idea night weeknight " +
    "thing food course"
  ).split(" "),
);

/**
 * The forms a dish takes (singular): what "burger, taco or bowl" chooses
 * between, and what a name says a page is ("… Salad").
 */
const FORM_WORDS = new Set(
  (
    "burger taco bowl salad soup stew chili chowder curry sandwich wrap " +
    "burrito quesadilla enchilada casserole pasta pizza pie skillet " +
    "stir-fry stirfry meatball meatloaf kebab skewer nacho dip tostada " +
    "fajita slider panini flatbread noodle risotto frittata omelet omelette " +
    "pancake waffle muffin lasagna dumpling patty fritter hash"
  ).split(" "),
);

/**
 * The main foods a name may say a dish is made of (singular): a page whose
 * name names one the ask did not choose is another dish ("Southwest Chicken
 * Bowls" for "black bean or chickpea …").
 */
const MAIN_FOODS = new Set(
  (
    "chicken beef pork turkey lamb steak sausage bacon ham chorizo brisket " +
    "meatball shrimp prawn salmon tuna cod tilapia halibut haddock trout " +
    "fish crab lobster scallop clam mussel tofu tempeh seitan lentil " +
    "chickpea bean egg duck venison bison"
  ).split(" "),
);

/** What a kind of food covers, beside its own words (singular). */
const KIND_MEMBERS: Readonly<Record<string, readonly string[]>> = {
  "white fish": (
    "whitefish cod haddock tilapia halibut pollock sole flounder snapper " +
    "grouper bass hake whiting perch walleye catfish swai basa mahi " +
    "barramundi branzino fish"
  ).split(" "),
  fish: (
    "salmon tuna trout cod haddock tilapia halibut pollock sole flounder " +
    "snapper grouper bass hake whiting perch walleye catfish mahi sardine " +
    "mackerel whitefish"
  ).split(" "),
  bean: ["chickpea", "lentil", "cannellini", "pinto", "edamame", "garbanzo"],
  chickpea: ["garbanzo"],
};

/** What is made from a food is not the food ("fish sauce", "bean sprouts"). */
const NOT_THE_FOOD_AFTER =
  "sauce|stock|broth|bouillon|oil|paste|powder|flour|seasoning|sprouts?|extract";

/** Where `phrase` (singular words) stands in `text` as whole words. */
function phrasePattern(phrase: string, derived = false): RegExp {
  const words = phrase.split(" ").map((word) => {
    const plain = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    /* "taco" also "tacos"; "berry" also "berries"; "bass" stays. */
    return /y$/.test(word)
      ? `(?:${plain}|${plain.slice(0, -1)}ies)`
      : `${plain}(?:e?s)?`;
  });
  return new RegExp(
    `(?<![a-z0-9])${words.join("[\\s-]+")}(?![a-z0-9])${derived ? `(?!\\s+(?:${NOT_THE_FOOD_AFTER})\\b)` : ""}`,
  );
}

/* ------------------------------------------------------------------ */
/* A subject that names alternatives                                    */
/* ------------------------------------------------------------------ */

/** The alternatives a subject names (63c). */
export interface SubjectChoices {
  /** The main foods to choose between ("salmon", "white fish"), or none. */
  foods: string[];
  /** The forms to choose between ("burger", "taco", "bowl"), or none. */
  forms: string[];
  /** The subject's meal word, if any ("dinner"). */
  meal?: string;
  /** The one form every alternative shares ("taco" of "chicken or beef tacos"). */
  form?: string;
}

/** Words before a food that say how it comes, never which food. */
const OPTION_LEAD = new Set(
  (
    "a an the some any easy quick simple healthy best baked roasted grilled " +
    "fried seared pan crispy creamy spicy fresh canned frozen leftover " +
    "homemade weeknight"
  ).split(" "),
);

/**
 * The alternatives a subject names (63c, F5 and F14): "salmon or white fish
 * dinner" → foods salmon, white fish; "black bean or chickpea burger, taco
 * or bowl" → foods black bean, chickpea and forms burger, taco, bowl;
 * "soup or stew" → forms soup, stew. Only a list joined by "or" (and its
 * commas) is a choice, and only with two or more alternatives of a kind;
 * `undefined` when the subject names none ("chicken and rice", "pulled
 * pork"). Each alternative is at most three words: a longer one is a
 * phrase the code can't read.
 */
export function subjectChoices(subject: string): SubjectChoices | undefined {
  const text = setText(subject);
  if (!/\bor\b/.test(text)) return undefined;
  const segments = text
    .split(/\s*(?:,|\bor\b)\s*/)
    .map((segment) => (segment.match(/[a-z0-9'-]+/g) ?? []).map(singular))
    .filter((words) => words.length > 0);
  const foods: string[] = [];
  const forms: string[] = [];
  let meal: string | undefined;
  for (const words of segments) {
    const kept = [...words];
    while (kept.length > 0 && MEAL_WORDS.has(kept.at(-1)!)) {
      meal ??= kept.at(-1);
      kept.pop();
    }
    /* The form is the last word when it is one ("chickpea burger"). */
    const last = kept.at(-1);
    const form = last && FORM_WORDS.has(last) ? last : undefined;
    const food = (form ? kept.slice(0, -1) : kept).filter(
      (word, index, all) =>
        !(OPTION_LEAD.has(word) && index < all.length - 1) &&
        !MEAL_WORDS.has(word),
    );
    if (food.length > 3) return undefined;
    if (form && !forms.includes(form)) forms.push(form);
    const name = food.join(" ");
    if (name && !foods.includes(name)) foods.push(name);
  }
  const chosenFoods = foods.length >= 2 ? foods : [];
  const chosenForms = forms.length >= 2 ? forms : [];
  if (chosenFoods.length === 0 && chosenForms.length === 0) return undefined;
  return {
    foods: chosenFoods,
    forms: chosenForms,
    ...(meal ? { meal } : {}),
    ...(forms.length === 1 ? { form: forms[0] } : {}),
  };
}

/** How an alternative is said: "black bean or chickpea", "burger, taco or bowl". */
export function choiceWords(options: readonly string[]): string {
  if (options.length <= 1) return options.join("");
  return `${options.slice(0, -1).join(", ")} or ${options.at(-1)}`;
}

/** The most searches the alternatives add. */
export const CHOICE_SEARCHES_MAX = 4;

/**
 * A search for each alternative (63c): "salmon dinner recipe", "white fish
 * dinner recipe"; with foods and forms, each food with a form in turn
 * ("black bean burger recipe", "chickpea taco recipe", "black bean bowl
 * recipe"). At most `CHOICE_SEARCHES_MAX`. The subject's own search, which
 * an engine reading a query's first words answers with the first
 * alternative alone, stays the first.
 */
export function choiceQueries(choices: SubjectChoices): string[] {
  const { foods, forms } = choices;
  const tail = choices.form ?? choices.meal;
  const out: string[] = [];
  if (foods.length > 0 && forms.length > 0) {
    const turns = Math.max(foods.length, forms.length);
    for (let at = 0; at < turns; at++) {
      out.push(
        `${foods[at % foods.length]} ${forms[at % forms.length]} recipe`,
      );
    }
  } else {
    for (const option of foods.length > 0 ? foods : forms) {
      out.push([option, ...(tail ? [tail] : []), "recipe"].join(" "));
    }
  }
  return [...new Set(out)].slice(0, CHOICE_SEARCHES_MAX);
}

/** A page as the alternatives are read on it. */
export interface ChoicePage {
  name: string;
  /** Its ingredient lines, when it was read. */
  lines?: readonly string[];
}

/** What a page is, of the alternatives the subject names. */
export interface ChoiceFit {
  /** The foods it is (indexes into `foods`). */
  foods: number[];
  /** The forms it is (indexes into `forms`). */
  forms: number[];
  /**
   * Set when the page is surely none of an axis's alternatives: what it is
   * instead, or that it names none ("chicken", "a salad", "none of them").
   */
  off?: { axis: "food" | "form"; asked: string; is?: string };
}

/** Whether `text` names `option`, or a member of its kind. */
function namesOption(text: string, option: string, derived = false): boolean {
  if (phrasePattern(option, derived).test(text)) return true;
  return (KIND_MEMBERS[option] ?? []).some((member) =>
    phrasePattern(member, derived).test(text),
  );
}

/**
 * What a page is, of the alternatives its ask names (63c, F14).
 *
 * **The food**: the alternatives its name names; failing any, a name that
 * names another main food is that food's dish — "Southwest Chicken Bowls"
 * lists black beans, and is a chicken dish all the same (`off`); a name
 * that names no main food is read on its ingredient lines, and is `off`
 * when readable lines name none of them. With no lines to read it is left
 * unsure (no food, no `off`): the judge's to say. Only a choice between
 * main foods ("black bean or chickpea", "salmon or white fish") is ever
 * `off`: for "kale or chard" or "cookies or bars" a page that names
 * neither is left unsure.
 *
 * **The form**: the alternatives its name names; a name that says another
 * form ("Chickpea and Black Bean Salad" for "burger, taco or bowl") is
 * `off`; one that says no form is left unsure.
 */
export function choiceFit(
  page: ChoicePage,
  choices: SubjectChoices,
): ChoiceFit {
  const name = setText(page.name);
  const nameWordList = wordsOf(page.name);
  const fit: ChoiceFit = { foods: [], forms: [] };
  if (choices.foods.length > 0) {
    const asked = choiceWords(choices.foods);
    const named = choices.foods.flatMap((option, index) =>
      namesOption(name, option) ? [index] : [],
    );
    /* "Another main food" only tells when the ask chose between main
     * foods: a white bean soup is still a kale dinner. */
    const mains = choices.foods.every((option) => {
      const head = option.split(" ").at(-1) ?? option;
      return MAIN_FOODS.has(head) || option in KIND_MEMBERS;
    });
    if (named.length > 0) {
      fit.foods = named;
    } else {
      const other = mains
        ? nameWordList.find((word) => MAIN_FOODS.has(word))
        : undefined;
      if (other) {
        fit.off = { axis: "food", asked, is: other };
      } else {
        const lines = (page.lines ?? []).map((line) => setText(line));
        const listed = choices.foods.flatMap((option, index) =>
          lines.some((line) => namesOption(line, option, true)) ? [index] : [],
        );
        if (listed.length > 0) {
          fit.foods = listed;
        } else if (mains && lines.some((line) => /[a-z]{3}/.test(line))) {
          /* Lines that name none of them tell only of a main food: a
           * blondie is no miss for "cookies or bars". */
          fit.off = { axis: "food", asked };
        }
      }
    }
  }
  if (choices.forms.length > 0 && !fit.off) {
    const named = choices.forms.flatMap((option, index) =>
      phrasePattern(option).test(name) ? [index] : [],
    );
    if (named.length > 0) {
      fit.forms = named;
    } else {
      const other = nameWordList.find((word) => FORM_WORDS.has(word));
      if (other) {
        fit.off = {
          axis: "form",
          asked: choiceWords(choices.forms),
          is: other,
        };
      }
    }
  }
  return fit;
}

/** "it is a chicken dish, not black bean or chickpea". */
export function offWords(off: NonNullable<ChoiceFit["off"]>): string {
  if (off.axis === "form") {
    return `it is ${/^[aeiou]/.test(off.is ?? "") ? "an" : "a"} ${off.is}, not a ${off.asked}`;
  }
  return off.is
    ? `it is a ${off.is} dish, not ${off.asked}`
    : `its ingredients name no ${off.asked}`;
}

/**
 * The picks in an order that covers the alternatives (63c, F5): with two or
 * more asked for, the first `count` take each alternative in turn — its
 * best-placed page not yet taken — for as long as a page of one not yet
 * covered is there, then the rest in their order. `optionsOf` gives the
 * alternatives an entry is (indexes below `options`; none when unsure).
 * The order within an alternative, and of everything past the first
 * `count`, is the judge's.
 */
export function coverOrder<T>(
  entries: readonly T[],
  optionsOf: (entry: T) => readonly number[],
  options: number,
  count: number,
): T[] {
  if (options < 2 || count < 2 || entries.length < 2) return [...entries];
  const taken = new Set<number>();
  const first: number[] = [];
  /* One of each alternative, in the order its best page stands. */
  const covered = new Set<number>();
  const bestOf = (option: number) =>
    entries.findIndex(
      (entry, index) => !taken.has(index) && optionsOf(entry).includes(option),
    );
  while (first.length < count) {
    const open = Array.from({ length: options }, (_, option) => option)
      .filter((option) => !covered.has(option))
      .map((option) => ({ option, at: bestOf(option) }))
      .filter(({ at }) => at >= 0)
      .sort((a, b) => a.at - b.at)[0];
    if (!open) break;
    covered.add(open.option);
    /* A page of two alternatives covers both. */
    for (const option of optionsOf(entries[open.at])) covered.add(option);
    taken.add(open.at);
    first.push(open.at);
  }
  if (first.length === 0) return [...entries];
  /* The covering picks keep their own order among the first `count`. */
  const rest = entries.map((_, index) => index).filter((i) => !taken.has(i));
  const head = [...first, ...rest.slice(0, count - first.length)].sort(
    (a, b) => a - b,
  );
  const inHead = new Set(head);
  return [
    ...head.map((index) => entries[index]),
    ...entries.filter((_, index) => !inHead.has(index)),
  ];
}

/* ------------------------------------------------------------------ */
/* One dish once, by what the dish is                                   */
/* ------------------------------------------------------------------ */

/** Words a name dresses its dish in: how it tastes, how good or fast it is. */
const DRESSING_WORDS = new Set(
  (
    "creamy smoky smokey crispy crunchy cheesy hearty cozy comforting " +
    "healthy quick weeknight minute min authentic traditional original " +
    "famous delicious amazing tasty flavorful fresh light super extra " +
    "style restaurant vegan vegetarian"
  ).split(" "),
);

/**
 * Method words that make no other version of a dish — "Braised White
 * Beans" and "Skillet White Beans" are one dish. The words that do ("slow
 * cooker", "instant pot", "air fryer", "grilled", "smoked", "baked",
 * "fried": `METHOD_WORDS`) stay in the name.
 */
const SOFT_METHOD_WORDS = new Set(
  (
    "braised braise skillet seared sear sauteed saute stovetop simmered " +
    "simmer stewed"
  ).split(" "),
);

/** Kinds of dish a name may swap without being another dish. */
const DISH_FAMILY: Readonly<Record<string, string>> = { stew: "soup" };

/**
 * A name's dish (63c): `nameWords` (filler gone, singular) without its
 * dressing and soft method words ("pan" only when not "sheet pan"), a stew
 * read as a soup, numbers gone. "Smoky Red Lentil Stew with Chickpeas" →
 * red, lentil, soup, chickpea.
 */
export function dishCore(name: string): string[] {
  const words = nameWords(setText(name).replace(/\bone[\s-]+(pot|pan)\b/g, ""));
  return words
    .filter(
      (word, index) =>
        !DRESSING_WORDS.has(word) &&
        !SOFT_METHOD_WORDS.has(word) &&
        !/^\d+$/.test(word) &&
        !(word === "pan" && words[index - 1] !== "sheet"),
    )
    .map((word) => DISH_FAMILY[word] ?? word);
}

/** A dish needs this many words for its dressing to be left out. */
export const DISH_CORE_MIN = 3;

/**
 * Whether two names are one dish by what the dish is (63c, F5 and F12):
 * their cores (`dishCore`) are close (`CLOSE_NAME_MIN`'s 0.85), each of
 * `DISH_CORE_MIN` words or more, and each says something beside the ask's
 * own subject — "Slow Cooker Pulled Pork" and "Pulled Pork" for "pulled
 * pork" differ only in what 53e keeps apart, and stay apart.
 */
export function sameDishCore(a: string, b: string, subject = ""): boolean {
  const left = dishCore(a);
  const right = dishCore(b);
  if (left.length < DISH_CORE_MIN || right.length < DISH_CORE_MIN) return false;
  const own = new Set([...dishCore(subject), ...MEAL_WORDS, "or"]);
  const beside = (words: readonly string[]) =>
    words.some((word) => !own.has(word));
  if (!beside(left) || !beside(right)) return false;
  return wordDice(left, right) >= 0.85;
}

/* ------------------------------------------------------------------ */
/* The judge's twins                                                    */
/* ------------------------------------------------------------------ */

/**
 * 63c (F5): the pick's line when it only checks the pages read (no more of
 * them than asked for, so it can't leave a twin out by not picking it).
 */
export const ONLINE_PICK_SAME_LINE =
  'Never two of one dish: when a page is the same dish as an earlier-numbered one under another name (the same main ingredients, made the same way: a salmon florentine and a pan-seared salmon in creamy spinach sauce), give it "same": that page\'s number. Two different dishes of one main ingredient are not the same dish: leave "same" out, or 0.';

/** A pick schema with each pick's optional `same` beside its fields. */
export function withSameField(
  schema: Record<string, unknown>,
): Record<string, unknown> {
  const properties = schema.properties as {
    picks: { items: { properties: Record<string, unknown> } };
  };
  const items = properties.picks.items;
  return {
    ...schema,
    properties: {
      picks: {
        ...properties.picks,
        items: {
          ...items,
          properties: { ...items.properties, same: { type: "integer" } },
        },
      },
    },
  };
}

/**
 * The judge's twins, checked (63c): for each pick `n` whose `same` names
 * another page shown, earlier in the picks, that is itself no twin — the
 * page it is the same dish as. Anything else is no twin.
 */
export function checkSame(value: unknown, shown: number): Map<number, number> {
  const list =
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as { picks?: unknown }).picks
      : undefined;
  const out = new Map<number, number>();
  const seen: number[] = [];
  for (const item of Array.isArray(list) ? list : []) {
    if (!item || typeof item !== "object") continue;
    const { n, same } = item as { n?: unknown; same?: unknown };
    if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > shown) {
      continue;
    }
    if (seen.includes(n)) continue;
    const twin =
      typeof same === "number"
        ? same
        : typeof same === "string" && /^\s*\d+\s*$/.test(same)
          ? Number(same)
          : 0;
    if (twin !== n && seen.includes(twin) && !out.has(twin)) out.set(n, twin);
    seen.push(n);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* A list page, by its address                                          */
/* ------------------------------------------------------------------ */

/** Path words that say a page lists recipes. */
const LIST_PATH =
  /^(?:collections?|categor(?:y|ies)|tags?|topics?|roundups?|galler(?:y|ies)|cuisines?|courses?|occasions?|recipe-(?:index|collections?)|recipes-by-[a-z-]+)$/;

/**
 * Whether an address is a list of recipes, not one (63c, F7): a path part
 * that says so — bbc.co.uk/food/collections/great_green_vegetable_sides,
 * tasteofhome.com/collection/…, recipetineats.com/category/…,
 * cooking.nytimes.com/topics/side-dishes. The BBC's collection page states
 * a Recipe with a name and no ingredients, and was held as one. Such a
 * page is a list to follow (58g), never read or held as a recipe.
 */
export function listPageUrl(url: string): boolean {
  if (!URL.canParse(url)) return false;
  const parts = new URL(url).pathname.toLowerCase().split("/").filter(Boolean);
  /* The last part is the page's own name ("/recipes/collection-cake"). */
  return parts.slice(0, -1).some((part) => LIST_PATH.test(part));
}

/* ------------------------------------------------------------------ */
/* A kind of the dish is a must                                         */
/* ------------------------------------------------------------------ */

/** Words that name the kind of a dish when said before it. */
const KIND_WORDS =
  /^(?:savou?ry|sweet|vegetarian|vegan|meatless|meat-free|gluten[\s-]free|dairy[\s-]free|pescatarian|plant[\s-]based)$/;

/** What softens a wish in the ask ("ideally savory", "savory if possible"). */
const HEDGE =
  /\b(?:ideally|preferably|maybe|perhaps|possibly|if possible|or not|or sweet|or savou?ry|optional(?:ly)?)\b/;

/**
 * 63c (F12): a wish read from the ask that names the kind of the dish —
 * "2 savory stuffed aebleskiver recipes", "3 vegetarian lentil or chickpea
 * dinners" — is a **must**: the ask says it right before the dish, as what
 * the dish is, so a pick that misses it is not what was asked for (two
 * sweet stuffed aebleskiver were held as "misses savory"). Only a kind
 * word (`KIND_WORDS`) the ask says before a word of the subject, within
 * its clause, unhedged; a chip's kind, a follow-up's and any other wish
 * stay as they are.
 */
export function kindMusts(
  list: readonly Wish[],
  ask: string,
  subject: string,
): Wish[] {
  const text = setText(ask);
  const subjectWords = wordsOf(subject).filter(
    (word) => word.length > 2 && !MEAL_WORDS.has(word) && word !== "or",
  );
  if (subjectWords.length === 0) return [...list];
  return list.map((wish): Wish => {
    if (wish.kind !== "nice" || wish.by !== "ask") return wish;
    if (wish.state === "proposed-drop" || wish.about === "set") return wish;
    const words = setText(wish.text).trim();
    if (!KIND_WORDS.test(words)) return wish;
    const kind = words.replace(/[\s-]+/g, "[\\s-]+");
    /* Before the dish, in its clause: "savory stuffed aebleskiver". */
    const found = new RegExp(
      `(?<![a-z])${kind}(?![a-z])([^.,;!?\\n]{0,60})`,
    ).exec(text);
    if (!found) return wish;
    const clause = text.slice(
      Math.max(0, text.lastIndexOf(",", found.index) + 1),
      found.index + found[0].length,
    );
    if (HEDGE.test(clause)) return wish;
    const after = wordsOf(found[1]).slice(0, 5);
    return after.some((word) => subjectWords.includes(word))
      ? { ...wish, kind: "must" }
      : wish;
  });
}
