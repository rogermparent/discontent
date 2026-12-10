/**
 * Wishes as a construct (58d, D11; Roger's 57 d01 note): what an ask wants
 * of its recipes, each a `Wish` the person can see, edit and run again with
 * — chips on `/curator` (`src/curator/WishChips.tsx`).
 *
 * - **must** — every pick meets it (57e's rule for a follow-up's wishes);
 *   a page that misses one is left out and said.
 * - **nice** — weighed by the pick, and may be missed (53e's close pick,
 *   marked with what it misses). A first search's wishes are nice, a
 *   follow-up's own are must (Dd1, as 53e and 57e had it) — but a nutrient
 *   with a number ("at least 25 g protein", "under 400 calories") is must
 *   wherever it is read from words (58h, Dh1: `nutrientNumbersMust`), and a
 *   page's own label is checked against it in code (`pageMeetsNutrient`).
 * - 62j: a **quota** (`about: "set"`, "2 × standard") is how many of the
 *   set are of a kind — neither must nor nice for any one recipe: its kind
 *   (`kind`) is never read, and its chip has no Must toggle.
 *
 * The model reads an ask's wishes as short phrases; code settles the rest:
 * what each is about and, where it can read one, its value (`readWish`:
 * "at least 30 g protein", "under 600 calories", "no dairy", "vegetarian",
 * "skip breakfast"). Nutrients are read for 58e1's planner; the online
 * judge gets the text. `slot`, `days`, `leftovers` and `component` are for
 * 58e1's whole-day plans: online keeps them as text criteria.
 *
 * A follow-up's changes are proposals (`mergeWishes`): added, dropped
 * (struck through) or changed (was → now). The run already used them; the
 * person can flip one back and run again. A run given wishes
 * (`spec.wishes`, checked by `checkWishes` — never trusted) uses them as
 * written, without reading the ask's words for them again.
 *
 * Pure: the page imports it too.
 */
import { fold } from "recipe-website-common/util/fold";
import { mealsPerCookIn } from "./mealsPerCook";

export const WISH_KINDS = ["must", "nice"] as const;
export type WishKind = (typeof WISH_KINDS)[number];

export const WISH_ABOUTS = [
  "ingredient",
  "diet",
  "course",
  "nutrient",
  "slot",
  "days",
  "leftovers",
  "component",
  "count",
  /** 58e2: how many people a whole-day plan is for ("for 2"). */
  "people",
  /**
   * 62j: how many of the set are of a kind ("2 × standard", "at least two
   * traditional recipes"): a quota over the recipes, never one each meets.
   */
  "set",
  "other",
] as const;
export type WishAbout = (typeof WISH_ABOUTS)[number];

export const WISH_OPS = [
  "at least",
  "at most",
  "between",
  "is",
  "not",
] as const;
export type WishOp = (typeof WISH_OPS)[number];

/**
 * Who set a wish. 58e2: `settings` — Settings › My days, laid on a
 * whole-day plan whose ask didn't say ("from My days"). 59c: `default` —
 * the planner's own "about 2,000 calories a day", laid on a whole-day plan
 * when nothing else sets a calorie target (a chip marked "default").
 */
export const WISH_BY = [
  "ask",
  "you",
  "follow-up",
  "settings",
  "default",
] as const;
export type WishBy = (typeof WISH_BY)[number];

export const WISH_STATES = [
  "proposed-add",
  "proposed-drop",
  "proposed-change",
] as const;
export type WishState = (typeof WISH_STATES)[number];

/**
 * The nutrients a wish can name (D2's full label), as 58a's label keys
 * them.
 */
export const WISH_NUTRIENTS = [
  "kcal",
  "fat",
  "satFat",
  "cholesterol",
  "sodium",
  "carbs",
  "fiber",
  "sugar",
  "addedSugar",
  "protein",
  "potassium",
  "calcium",
  "iron",
] as const;
export type WishNutrient = (typeof WISH_NUTRIENTS)[number];

/** What code read of a wish's words (Dd2). */
export interface WishValue {
  op: WishOp;
  /** The number ("30" of "at least 30 g protein"); the lower one of `between`. */
  amount?: number;
  /** `between`'s upper number. */
  upTo?: number;
  /** "g", "mg", "kcal", "%", "days", "meals"… */
  unit?: string;
  nutrient?: WishNutrient;
  /** The thing it is about: "dairy", "breakfast", "vegetarian", "potatoes". */
  item?: string;
}

export interface Wish {
  /** Unique within its list ("w1", "w2", …). */
  id: string;
  text: string;
  kind: WishKind;
  about: WishAbout;
  value?: WishValue;
  /** Who set it: read from the ask, yours on a chip, or a follow-up's. */
  by: WishBy;
  /** A follow-up's change (Dd3), shown marked; the run used it. */
  state?: WishState;
  /** A changed wish's earlier words. */
  was?: string;
}

/** At most this many wishes a run takes. */
export const WISHES_MAX = 12;
/** At most this many characters a wish's words are. */
export const WISH_TEXT_MAX = 80;

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/** A wish's words, whitespace collapsed, or `undefined` when empty. */
function cleanWords(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.replace(/\s+/g, " ").trim();
  return text || undefined;
}

/** A wish's text as a key: folded words only ("No dairy." = "no dairy"). */
export function wishKey(text: string): string {
  return fold(text)
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/* ------------------------------------------------------------------ */
/* Reading a wish's words in code                                       */
/* ------------------------------------------------------------------ */

const NUMBER_WORDS: Readonly<Record<string, number>> = {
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
};
const NUMBER =
  "(\\d+(?:\\.\\d+)?|one|two|three|four|five|six|seven|eight|nine|ten)";

function numberOf(word: string): number {
  return /^\d/.test(word) ? Number(word) : NUMBER_WORDS[word];
}

/** Each nutrient's words, most specific first (added sugar before sugar). */
const NUTRIENT_WORDS: readonly [WishNutrient, RegExp][] = [
  ["addedSugar", /\badded sugars?\b/],
  ["satFat", /\bsat(?:urated)?\.? fats?\b/],
  ["kcal", /\b(?:k?cals?|calories?|energy)\b/],
  ["protein", /\bproteins?\b/],
  ["carbs", /\b(?:carbs?|carbohydrates?)\b/],
  ["fiber", /\bfib(?:er|re)s?\b/],
  ["sugar", /\bsugars?\b/],
  ["sodium", /\b(?:sodium|salt)\b/],
  ["cholesterol", /\bcholesterol\b/],
  ["potassium", /\bpotassium\b/],
  ["calcium", /\bcalcium\b/],
  ["iron", /(?<!cast[- ])\biron\b/],
  ["fat", /\bfats?\b/],
];

/**
 * Whether words name a nutrient (`NUTRIENT_WORDS`): "calories", "added
 * sugar", "protein" — 62j's split count stops a group's kind before one.
 */
export function namesNutrient(words: string): boolean {
  const folded = fold(words);
  return NUTRIENT_WORDS.some(([, pattern]) => pattern.test(folded));
}

const AT_LEAST =
  /\b(?:at least|min(?:imum)?|over|more than|above|no less than|or more|plus)\b|>=?|≥|\d\s*\+/;
const AT_MOST =
  /\b(?:at most|max(?:imum)?|under|less than|below|no more than|up to|fewer than|or less|or fewer|tops)\b|<=?|≤/;
const HIGH = /\b(?:high|rich|packed|loaded)\b/;
const LOW = /\b(?:low|light|reduced)\b/;
const NONE = /\b(?:no|zero|without|free)\b/;

/** A nutrient's unit right after a number: "30 g", "600 calories", "10%". */
const UNIT_SOURCE = String.raw`(k?cal(?:orie)?s?|kcals?|calories?|g\b|grams?|gr\b|mg\b|milligrams?|%)`;
const UNIT_AFTER = new RegExp(String.raw`^\s*-?\s*${UNIT_SOURCE}`);
/** Any nutrient's words (`NUTRIENT_WORDS`), for a number beside one. */
const NUTRIENT_WORD_SOURCE = NUTRIENT_WORDS.map(
  ([, pattern]) => `(?:${pattern.source})`,
).join("|");
/** "25 protein": a nutrient's words right after a number. */
const NUTRIENT_AFTER = new RegExp(
  String.raw`^\s*-?\s*(?:${NUTRIENT_WORD_SOURCE})`,
);
/**
 * "protein of 25 g", "calories under 400", "protein: 25": a nutrient's
 * words, then at most a few linking words, right before a number.
 */
const NUTRIENT_BEFORE = new RegExp(
  String.raw`(?:${NUTRIENT_WORD_SOURCE})(?:\s*(?:of|at|is|under|over|below|above|least|most|less|more|than|no|max|min|maximum|minimum|up|to|around|about|approx|approximately|[<>=≤≥~]+)){0,4}\s*$`,
);
/**
 * 58h review: a number that counts something else — "30 minutes",
 * "5 ingredients", "4 people", "2 servings", "3 days", "4 recipes" — is
 * never a nutrient's, though the wish names one ("low calorie, ready in 30
 * minutes").
 */
const NOT_NUTRIENT_AFTER =
  /^\s*-?\s*(?:minutes?|mins?\b|hours?|hrs?\b|ingredients?|people|persons?|servings?|serves|days?|recipes?|meals?|weeks?|items?)\b/;
/** The rest of a range after its first number: "-30", " to 30". */
const RANGE_REST = /^\s*(?:-|–|to)\s*\d+(?:[.,]\d+)*\+?/;
/** A nutrient's unit after a range's first number ("20 g and 30 g"). */
const UNIT_INSIDE = new RegExp(String.raw`\d\s*${UNIT_SOURCE}`);
/** A number: "30", "2,300", "1.5". */
const NUTRIENT_NUMBER = /(\d+(?:[.,]\d+)*)\+?/g;
/** "between 20 and 30", "20-30", "20 to 30" (a unit may follow the first). */
const BETWEEN =
  /\bbetween\s+(\d+(?:[.,]\d+)?)\s*[a-z%]*\s+and\s+(\d+(?:[.,]\d+)?)\+?|(\d+(?:[.,]\d+)?)\s*(?:-|–|to)\s*(\d+(?:[.,]\d+)?)\+?/g;

function unitOf(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  if (/^(?:k?cal|calor)/.test(raw)) return "kcal";
  if (/^(?:mg|milli)/.test(raw)) return "mg";
  if (raw === "%") return "%";
  return "g";
}

const amountNumber = (raw: string) => Number(raw.replace(/,/g, ""));

/**
 * Whether the number at `start`–`end` of `words` is a nutrient's (58h
 * review): a unit or a nutrient's words right after it ("25 g", "400
 * calories", "25 protein"), or a nutrient's words right before it
 * ("protein of 25 g") — never one a count of something else follows ("30
 * minutes", "5 ingredients", "4 people"). The unit after it, if any.
 */
function nutrientNumberAt(
  words: string,
  start: number,
  end: number,
): { unit?: string } | undefined {
  const after = words.slice(end);
  if (NOT_NUTRIENT_AFTER.test(after)) return undefined;
  /* A range's first number goes with what follows the range: "20-30 minutes". */
  const range = RANGE_REST.exec(after);
  if (range && NOT_NUTRIENT_AFTER.test(after.slice(range[0].length))) {
    return undefined;
  }
  const unit = UNIT_AFTER.exec(after);
  if (unit) return { unit: unit[1] };
  if (NUTRIENT_AFTER.test(after)) return {};
  if (NUTRIENT_BEFORE.test(words.slice(0, start))) return {};
  return undefined;
}

/** The first number in `words` that is a nutrient's (`nutrientNumberAt`). */
function nutrientAmount(
  words: string,
): { amount: number; unit?: string } | undefined {
  for (const match of words.matchAll(NUTRIENT_NUMBER)) {
    const start = match.index ?? 0;
    const at = nutrientNumberAt(words, start, start + match[0].length);
    if (at) return { amount: amountNumber(match[1]), ...at };
  }
  return undefined;
}

/** The first range in `words` that is a nutrient's: "between 20 and 30 g protein". */
function nutrientRange(
  words: string,
): { low: number; high: number; unit?: string } | undefined {
  for (const match of words.matchAll(BETWEEN)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    /* A unit after the first number counts too: "between 20 g and 30 g". */
    const inside = UNIT_INSIDE.exec(match[0]);
    const at =
      nutrientNumberAt(words, start, end) ??
      (inside && !NOT_NUTRIENT_AFTER.test(words.slice(end)) ? {} : undefined);
    if (!at) continue;
    const low = amountNumber(match[1] ?? match[3]);
    const high = amountNumber(match[2] ?? match[4]);
    const unit = at.unit ?? inside?.[1];
    return {
      low: Math.min(low, high),
      high: Math.max(low, high),
      ...(unit ? { unit } : {}),
    };
  }
  return undefined;
}

/**
 * A nutrient wish's value, if the words name a nutrient and say how much.
 * 58h review: a number counts only beside a nutrient's unit or words
 * (`nutrientNumberAt`) — "low calorie, ready in 30 minutes" is "low
 * calorie", never "at most 30 kcal" — and with none, the words' "low" or
 * "high" decide before "or fewer" ("high protein, 5 ingredients or fewer"
 * is high protein).
 */
function nutrientValue(words: string): WishValue | undefined {
  const found = NUTRIENT_WORDS.find(([, pattern]) => pattern.test(words));
  if (!found) return undefined;
  const nutrient = found[0];
  const plain = words.replace(/\b(\d+)\s*(?:-|–)\s*day\b/g, "");
  const between = nutrientRange(plain);
  const amount = between ? undefined : nutrientAmount(plain);
  /* "-free" and "no …" say none of it ("no added sugar", "sugar-free"). */
  if (
    !amount &&
    !between &&
    (/\bfree\b/.test(words) || /^(?:no|zero|without)\b/.test(words))
  ) {
    return { op: "not", nutrient };
  }
  if (between) {
    const unit = unitOf(between.unit);
    return {
      op: "between",
      amount: between.low,
      upTo: between.high,
      ...(unit ? { unit } : nutrient === "kcal" ? { unit: "kcal" } : {}),
      nutrient,
    };
  }
  const op: WishOp | undefined = amount
    ? AT_MOST.test(words)
      ? "at most"
      : AT_LEAST.test(words)
        ? "at least"
        : LOW.test(words)
          ? "at most"
          : HIGH.test(words)
            ? "at least"
            : NONE.test(words)
              ? "not"
              : "is"
    : LOW.test(words)
      ? "at most"
      : HIGH.test(words)
        ? "at least"
        : NONE.test(words)
          ? "not"
          : AT_MOST.test(words)
            ? "at most"
            : AT_LEAST.test(words)
              ? "at least"
              : undefined;
  if (!op) return undefined;
  const unit =
    unitOf(amount?.unit) ??
    (amount && nutrient === "kcal" ? "kcal" : undefined);
  return {
    op,
    ...(amount ? { amount: amount.amount } : {}),
    ...(unit ? { unit } : {}),
    nutrient,
  };
}

/** Diets, and the words that say each. */
const DIETS: readonly [string, RegExp][] = [
  ["vegan", /\b(?:vegan|plant[- ]based)\b/],
  ["vegetarian", /\b(?:vegetarian|veggie|meatless|meat[- ]free)\b/],
  ["pescatarian", /\bpesc[ae]tarian\b/],
  ["keto", /\bketo(?:genic)?\b/],
  ["paleo", /\bpaleo\b/],
  ["whole30", /\bwhole ?30\b/],
  ["kosher", /\bkosher\b/],
  ["halal", /\bhalal\b/],
];

/** What a "free" or "no …" diet leaves out, as its singular. */
const FREE_OF: Readonly<Record<string, string>> = {
  dairy: "dairy",
  gluten: "gluten",
  nut: "nuts",
  nuts: "nuts",
  peanut: "peanuts",
  peanuts: "peanuts",
  egg: "eggs",
  eggs: "eggs",
  soy: "soy",
  shellfish: "shellfish",
  meat: "meat",
  pork: "pork",
  alcohol: "alcohol",
  lactose: "lactose",
  grain: "grains",
  grains: "grains",
};

function dietValue(words: string): WishValue | undefined {
  const free = /\b([a-z]+)[- ]free\b/.exec(words);
  if (free && FREE_OF[free[1]]) return { op: "not", item: FREE_OF[free[1]] };
  const no = /^(?:no|without|avoid|not?|zero)\s+([a-z]+)$/.exec(words);
  if (no && FREE_OF[no[1]]) return { op: "not", item: FREE_OF[no[1]] };
  const diet = DIETS.find(([, pattern]) => pattern.test(words));
  return diet ? { op: "is", item: diet[0] } : undefined;
}

/** Meals and courses, singular. */
const COURSES: Readonly<Record<string, string>> = {
  breakfast: "breakfast",
  breakfasts: "breakfast",
  brunch: "brunch",
  brunches: "brunch",
  lunch: "lunch",
  lunches: "lunch",
  dinner: "dinner",
  dinners: "dinner",
  supper: "dinner",
  suppers: "dinner",
  snack: "snack",
  snacks: "snack",
  dessert: "dessert",
  desserts: "dessert",
  side: "side",
  sides: "side",
  main: "main",
  mains: "main",
  entree: "main",
  entrees: "main",
  appetizer: "appetizer",
  appetizers: "appetizer",
  starter: "appetizer",
  starters: "appetizer",
  soup: "soup",
  soups: "soup",
  salad: "salad",
  salads: "salad",
  drink: "drink",
  drinks: "drink",
};
const COURSE_WORD = new RegExp(`\\b(${Object.keys(COURSES).join("|")})\\b`);

/** A course word's course ("soups" → "soup"), else `undefined` (62j). */
export function courseOf(word: string): string | undefined {
  return Object.hasOwn(COURSES, word) ? COURSES[word] : undefined;
}
const MEAL_SLOTS = new Set(["breakfast", "brunch", "lunch", "dinner", "snack"]);

function slotValue(words: string): WishValue | undefined {
  const meals = new RegExp(`\\b${NUMBER} meals? (?:a|per) day\\b`).exec(words);
  if (meals) return { op: "is", amount: numberOf(meals[1]), unit: "meals" };
  const course = COURSE_WORD.exec(words);
  const slot = course ? COURSES[course[1]] : undefined;
  if (!slot || !MEAL_SLOTS.has(slot)) return undefined;
  if (
    /\b(?:skip|skips|skipping|no|without|never|don'?t (?:eat|have|want))\b/.test(
      words,
    )
  ) {
    return { op: "not", item: slot };
  }
  if (
    /\b(?:only|just|on weekends?|on weekdays?|every day|daily)\b/.test(words)
  ) {
    return { op: "is", item: slot };
  }
  return undefined;
}

const LEFTOVERS =
  /\bleft ?overs?\b|\bcook once\b|\beat (?:it )?twice\b|\bbatch[- ]cook|\bmeal[- ]prep\b/;
const COMPONENT =
  /\bcomponents?\b|\bbig batch\b|\bbase (?:for|recipe)\b|\buse (?:it|that|them|the [a-z]+) (?:in|for|as)\b|\bin (?:two|three|four|several|multiple|\d+) (?:dishes|meals|recipes)\b/;

function daysValue(words: string): WishValue | undefined {
  const days = new RegExp(`\\b${NUMBER}[- ]days?\\b`).exec(words);
  if (days) return { op: "is", amount: numberOf(days[1]), unit: "days" };
  if (
    /\b(?:a|the|this|next|whole|full) week\b|\bweekly\b|\b7 days\b/.test(words)
  ) {
    return { op: "is", amount: 7, unit: "days" };
  }
  if (/\bweekdays?\b|\bwork ?week\b/.test(words)) {
    return { op: "is", amount: 5, unit: "days", item: "weekdays" };
  }
  if (/\bweekends?\b/.test(words)) {
    return { op: "is", amount: 2, unit: "days", item: "weekend" };
  }
  return undefined;
}

/**
 * 58e2: a people count said alone — "for 2", "for 2 people", "for four of
 * us", "2 people", "serves 4", "for 2 now" — never "for 2 days" (a span).
 */
function peopleValue(words: string): WishValue | undefined {
  const match =
    new RegExp(
      `^(?:for|serves?|feeds?|cook for)\\s+${NUMBER}(?:\\s+(?:people|persons|of us|adults|servings))?(?:\\s+now)?$`,
    ).exec(words) ??
    new RegExp(`^${NUMBER}\\s+(?:people|persons|adults)$`).exec(words);
  if (!match) return undefined;
  const amount = numberOf(match[1]);
  return Number.isInteger(amount) && amount >= 1
    ? { op: "is", amount, unit: "people" }
    : undefined;
}

function countValue(words: string): WishValue | undefined {
  const match = new RegExp(
    `^(?:(at least|at most|no more than|up to|under)\\s+)?${NUMBER}\\s+(recipes?|dishes|dish|cooks?|meals?|picks?)\\b`,
  ).exec(words);
  if (!match) return undefined;
  const op: WishOp = !match[1]
    ? "is"
    : match[1] === "at least"
      ? "at least"
      : "at most";
  return {
    op,
    amount: numberOf(match[2]),
    unit: match[3] === "dishes" ? "dish" : match[3].replace(/s$/, ""),
  };
}

/** 62j: a quota's words as the online plan writes them: "2 × standard". */
const QUOTA_TIMES = /^\s*(\d{1,2})\s*[×x]\s+(\S.*)$/i;

/** What counts a quota's number when it is no kind: "2 cups", "3 days". */
const QUOTA_NOT_KIND =
  /^(?:cups?|tbsp|tsp|tablespoons?|teaspoons?|oz|ounces?|lbs?|pounds?|g|grams?|kg|ml|minutes?|mins?|hours?|days?|weeks?|nights?|people|persons?|servings?|portions?|meals?|ingredients?|steps?|calories?|kcal|of|to|or|more|less|fewer)\b/;

/** At most this many characters a quota's kind keeps (`valueProblem`'s 40). */
const QUOTA_KIND_MAX = 40;

/** A kind cut to `QUOTA_KIND_MAX` at a word's end. */
function quotaKind(words: string): string {
  const text = words.replace(/\s+/g, " ").trim();
  if (text.length <= QUOTA_KIND_MAX) return text;
  const cut = text.slice(0, QUOTA_KIND_MAX + 1);
  const space = cut.lastIndexOf(" ");
  return (
    space > 0 ? cut.slice(0, space) : cut.slice(0, QUOTA_KIND_MAX)
  ).trim();
}

/**
 * 62j: a quota over the set in the plan's own words — "2 × standard" — as
 * `{op, amount, item}`, the item its kind. A number that counts a unit ("2
 * × cups") or a kind past ten is none. 62j review: a read's "at least two
 * traditional recipes" is no quota here (`readWish` reads it as before);
 * the online plan reads a split in the ask's words itself.
 */
function quotaValue(raw: string): WishValue | undefined {
  const times = QUOTA_TIMES.exec(raw.replace(/\s+/g, " "));
  if (!times) return undefined;
  const amount = Number(times[1]);
  const item = quotaKind(
    fold(times[2])
      .replace(/[^a-z0-9'\s-]+/g, " ")
      .replace(/\s+/g, " ")
      .trim(),
  );
  return amount >= 1 && amount <= 10 && item && !QUOTA_NOT_KIND.test(item)
    ? { op: "at least", amount, item }
    : undefined;
}

/**
 * 62j: a wish's quota over the set — its number and kind — when it is one
 * (`about: "set"`: "2 × standard", the plan's own words), else `undefined`.
 */
export function quotaOf(
  text: string,
): { amount: number; kind: string } | undefined {
  const read = readWish(text);
  return read.about === "set" && read.value?.amount && read.value.item
    ? { amount: read.value.amount, kind: read.value.item }
    : undefined;
}

const INGREDIENT_WITH =
  /^(?:uses?|using|includes?|including|with|made with|contains?|has|have|featuring|features?)\s+(.+)$/;
const INGREDIENT_WITHOUT =
  /^(?:no|without|avoids?|not?|skip|skips|hold the)\s+(.+)$/;

/**
 * What a wish's words are about, and the value code reads of them (D11;
 * 58d's Dd2). Nutrients first ("no added sugar", "under 600 calories",
 * "high protein"), then diets ("vegetarian", "dairy-free", "no dairy"),
 * meal slots ("skip breakfast", "two meals a day"), leftovers and
 * components, days, counts, courses, ingredients ("uses chicken thighs",
 * "no mushrooms"); anything else is `other`, its text the criterion.
 */
export function readWish(text: string): {
  about: WishAbout;
  value?: WishValue;
} {
  const words = fold(text)
    /* 60a: "600–800 calories" is a range, as "600-800" is. */
    .replace(/–/g, "-")
    .replace(/[^a-z0-9%.,+<>=≤≥'\s-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.,]+$/, "");
  /* 62j: "2 × standard" is a quota whatever its kind says. */
  if (QUOTA_TIMES.test(text)) {
    const quota = quotaValue(text);
    if (quota) return { about: "set", value: quota };
  }
  const nutrient = nutrientValue(words);
  /* "uses brown sugar" is an ingredient; "with at least 30 g protein" not
   * (58h review: a number only when it is the nutrient's). */
  if (
    nutrient &&
    !(INGREDIENT_WITH.test(words) && nutrient.amount === undefined)
  ) {
    return { about: "nutrient", value: nutrient };
  }
  const diet = dietValue(words);
  if (diet) return { about: "diet", value: diet };
  const slot = slotValue(words);
  if (slot) return { about: "slot", value: slot };
  /* 60a: how many meals one cook feeds is leftovers too ("each cook
   * should last 3 meals", "no more than 2 meals from one pot") — only as
   * the plan's read says it (`mealsPerCookIn`), so "one pot meals" is not. */
  if (LEFTOVERS.test(words) || mealsPerCookIn(words)) {
    return { about: "leftovers" };
  }
  if (COMPONENT.test(words)) return { about: "component" };
  const days = daysValue(words);
  if (days) return { about: "days", value: days };
  const people = peopleValue(words);
  if (people) return { about: "people", value: people };
  const count = countValue(words);
  if (count) return { about: "count", value: count };
  const course = COURSE_WORD.exec(words);
  if (course && words.split(" ").length <= 4) {
    return { about: "course", value: { op: "is", item: COURSES[course[1]] } };
  }
  const without = INGREDIENT_WITHOUT.exec(words);
  if (without) {
    return { about: "ingredient", value: { op: "not", item: without[1] } };
  }
  const withIt = INGREDIENT_WITH.exec(words);
  if (withIt) {
    return { about: "ingredient", value: { op: "is", item: withIt[1] } };
  }
  return { about: "other" };
}

/* ------------------------------------------------------------------ */
/* Nutrient numbers (58h, Dh1)                                          */
/* ------------------------------------------------------------------ */

/**
 * Whether a wish names a nutrient with a number — "at least 25 g protein a
 * serving", "under 400 calories", "between 20 and 30 g protein", "25 g
 * protein" (58h, Dh1). Read from an ask's words, such a wish is a **must**
 * even in a first search: a number is not a nice-to-have (58h's breakfast
 * run held a 12 g pick for "at least 25 g protein").
 */
export function nutrientWithNumber(wish: {
  about: WishAbout;
  value?: WishValue;
}): boolean {
  return (
    wish.about === "nutrient" &&
    wish.value?.nutrient !== undefined &&
    wish.value.amount !== undefined
  );
}

/**
 * 58h (Dh1): wishes read from words (`by` ask or follow-up), each nutrient
 * number made a must (`nutrientWithNumber`). A chip's kind is the person's
 * (`by: "you"`, and Settings' `settings`), so those are left as they are.
 */
export function nutrientNumbersMust(list: readonly Wish[]): Wish[] {
  return list.map((wish): Wish =>
    wish.kind === "nice" &&
    (wish.by === "ask" || wish.by === "follow-up") &&
    nutrientWithNumber(wish)
      ? { ...wish, kind: "must" }
      : wish,
  );
}

/* ------------------------------------------------------------------ */
/* "Ones that use X" (60b, Db1)                                         */
/* ------------------------------------------------------------------ */

/**
 * Words that attach what follows to the recipe (60b, Db1): "ones that use
 * X", "recipes which have X", "that call for X", "made with X", "made from
 * X". `with` and `using` are read apart (`WITH`, `USING`).
 */
const ATTACHES =
  /\b(?:(?:that|which)\s+(?:all\s+|also\s+|both\s+|each\s+)?(?:use|uses|have|has|include|includes|contain|contains|feature|features|call for|calls for|(?:are|is) (?:made|cooked|built) (?:with|from|using|on)|(?:are|is) based on)|(?:made|cooked|built|baked|prepared)\s+(?:with|from|using))\b/g;

/** "with X" — "ones with potatoes", "croquettes with a roux". */
const WITH = /\bwith\b/g;
/** A word before `with` that makes it no recipe's: "serve with", "help me with". */
const NOT_WITH_BEFORE = new Set(
  (
    "help helps serve serves served serving pair pairs paired pairing go " +
    "goes going went well along together me us deal start started do " +
    "share sharing eat eating"
  ).split(" "),
);
/**
 * What after `with` is no ingredient of the recipe: "with my family",
 * "with friends", "with or without nuts", "with a side of soup".
 */
const NOT_WITH_AFTER =
  /^\s*(?:my|our|your|me|us|them|him|her|friends?|family|kids|guests|company|someone|people|it|that|this|what|or without|or not|(?:an?\s+)?sides?\s+of)\b/;

/** "using X" — the dish's ("croquettes using leftover turkey"). */
const USING = /\busing\b/g;
/**
 * A word before `using` that makes it what the person means to do, not
 * what the dish is (60b, Db2): "interested in using", "thinking of using",
 * "try using", "like using".
 */
const NOT_USING_BEFORE = new Set(
  (
    "in about of on for by try trying tried like liked love loved prefer " +
    "consider considering enjoy into start started keep avoid without not " +
    "no against i'd id i'm im we'd we're also"
  ).split(" "),
);

/** "X-based": X is what the dish is built on. */
const BASED = /\b([a-z0-9]+)[\s-]based\b/g;

/**
 * A hedge (60b, Db2): a wish said beside one is a preference, never a must
 * — "maybe with X", "ideally ones that use X", "with X if possible", "with
 * X would be a bonus", "with nuts or not", "with or without sausage",
 * "with cilantro, if you have any" (58g's soft words, read here too).
 */
const HEDGE =
  /\b(?:maybe|ideally|preferably|perhaps|possibly|optional(?:ly)?|bonus|if possible|if you (?:have any|like|want|prefer|can)|nice to have|would be (?:nice|great|a plus)|is a plus|a plus|or not|with or without|not (?:a must|required|necessary|essential)|(?:doesn'?t|don'?t) have to)\b/;

/** Words a hedge may stand with and still be nothing but a hedge. */
const HEDGE_ONLY =
  /^(?:\s|\b(?:and|or|but|if|you|have|any|some|it|is|its|it's|are|they|them|would|be|of|course|ok|okay|fine|too|also|though)\b)*$/;

/**
 * Where a list after the attaching words stops (60b, Db1): a part that
 * starts a new clause or names examples — "…, I'd like…", "…, but…",
 * "…, like chili mac", "…, with or without …" — or a hedge.
 */
const LIST_STOP =
  /^(?:but|i|i'm|im|i'd|id|i've|i'll|we|we're|we'd|you|it|it's|its|they|this|these|those|there|if|though|although|because|since|so|please|also|like|such as|e g|eg|for example|for instance|which|that|ones?|who|where|when|while|with|without|grab|find|get|give|show|make|need|want|something|anything|nothing|preferably|ideally|maybe|perhaps|possibly|optionally|bonus)\b/;

/**
 * 63d (Dd1): examples named inside a list item, after its own words —
 * "leafy greens like kale, spinach …", "white fish such as cod or haddock"
 * (`LIST_STOP` reads only an item that starts with them: "…, like chili
 * mac").
 */
const INLINE_EXAMPLES =
  /(?<=[a-z0-9'"]\s+)(?:like|such as|e\.?\s?g\.?|for example|for instance|including)\s/;

/**
 * 63d review: words before "like" that make it a verb, not examples — "a
 * sauce my kids like and noodles", "walnuts if you like", "whatever we
 * like".
 */
const LIKE_IS_VERB =
  /\b(?:i|we|you|they|he|she|kids?|children|family|folks|guests|friends|everyone|everybody|people|would|i'd|we'd|you'd|they'd|really|also|do|don't|dont|might|may|will|to|who|that)\s*$/;

/** A relative clause ends a list: "with tomato sauce that are quick". */
const RELATIVE = /\b(?:that|which|who)\b/;

/** An ask's words folded for reading spans: lowercase, plain quotes. */
function spanWords(text: string): string {
  return fold(text).replace(/[‘’`]/g, "'").replace(/[“”]/g, '"');
}

/**
 * One thing the ask attaches to the recipe (60b, Db1): its alternatives
 * ("a bechamel" | "roux gravy"; one when the ask names no "or"), and the
 * list item it stands in ("and a variety of different mix ins and
 * methods"), which `aboutTheSet` reads.
 */
export interface BoundGroup {
  alternatives: string[];
  item: string;
  /**
   * 63d review: the item is a kind the ask gave examples of ("leafy greens
   * like kale …", "seeds like chia or flax"), with the examples as said —
   * a page lists a kind by its members, so no line need name the word
   * (`kindInAsk`).
   */
  kind?: true;
  examples?: string;
}

/** A list's items: and-parts of a comma part, each its "or" alternatives. */
function groupsOf(parts: readonly string[]): BoundGroup[] {
  const lead = /^\s*(?:and|or|plus)\b\s*/;
  /* "pumpkin, cinnamon, or nutmeg" (or "pumpkin, cinnamon or nutmeg", with
   * no "and" in the list): the whole list is one choice (Db9). */
  const last = parts.at(-1)?.trim() ?? "";
  const oneChoice =
    parts.length > 1 &&
    (/^or\b/.test(last) ||
      (/\bor\b/.test(last) &&
        !parts.some((part) => /\band\b/.test(part)) &&
        !parts.slice(0, -1).some((part) => /\bor\b/.test(part))));
  if (oneChoice) {
    const item = parts.join(",").trim();
    return [
      {
        alternatives: parts.flatMap((part) =>
          part.replace(lead, "").split(/\bor\b/),
        ),
        item,
      },
    ];
  }
  return parts.flatMap((part) =>
    part
      .replace(lead, "")
      .split(/\b(?:and|plus)\b/)
      .map((piece) => ({
        alternatives: piece.split(/\bor\b/),
        item: part.trim(),
      })),
  );
}

/**
 * The list that follows attaching words, up to where it stops (`LIST_STOP`,
 * a relative clause, a hedge): its comma parts, each cut where an "and"
 * starts a new clause ("lentils and I'd love fennel"). A part that is only
 * a hedge ("…, if you have any", "…, optional") takes the part before it
 * with it.
 */
function listAfter(rest: string): { parts: string[]; examples?: string } {
  const relative = RELATIVE.exec(rest);
  const whole = relative ? rest.slice(0, relative.index) : rest;
  /* 63d (Dd1): examples said inside an item end the list where they start
   * — "packed with leafy greens like kale, spinach, chard or collards"
   * binds the leafy greens, not one of the four. Review: never where the
   * list holds a hedge ("with walnuts if you like or pecans" is 60b's),
   * nor where "like" is a verb ("a sauce my kids like and noodles"). */
  const found = HEDGE.test(whole) ? null : INLINE_EXAMPLES.exec(whole);
  const examples =
    found &&
    !(
      found[0].startsWith("like") &&
      LIKE_IS_VERB.test(whole.slice(0, found.index))
    )
      ? found
      : null;
  const text = examples ? whole.slice(0, examples.index) : whole;
  const said = examples
    ? whole
        .slice(examples.index + examples[0].length)
        .replace(/\s+/g, " ")
        .trim()
    : "";
  const kept: string[] = [];
  for (const [index, raw] of text.split(",").entries()) {
    const head = raw.trim().replace(/^(?:and|or|plus)\b\s*/, "");
    if (!head) continue;
    const hedge = HEDGE.test(raw);
    if (hedge) {
      const left = raw.replace(new RegExp(HEDGE.source, "g"), " ");
      if (HEDGE_ONLY.test(left)) kept.pop();
      break;
    }
    if (index > 0 && LIST_STOP.test(head)) break;
    const pieces = raw.split(/(\band\b|\bplus\b)/);
    let part = pieces[0];
    let cut = false;
    for (let at = 1; at < pieces.length; at += 2) {
      if (LIST_STOP.test(pieces[at + 1]?.trim() ?? "")) {
        cut = true;
        break;
      }
      part += pieces[at] + (pieces[at + 1] ?? "");
    }
    if (part.trim()) kept.push(part);
    if (cut) break;
  }
  /* The examples are the last item's only when the list ran to them. */
  const ranOn = examples && kept.join(",").trim() === text.trim();
  return { parts: kept, ...(ranOn && said ? { examples: said } : {}) };
}

/**
 * The lists of an ask that say what the recipe itself has (60b, Db1): what
 * follows "ones / recipes that use", "that have", "that call for", "made
 * with", "with", "using" when it is the dish's (not "interested in using",
 * Db2), and the X of "X-based" — each list continued by commas, "and" and
 * "or" to the end of its sentence, a new clause, a relative clause,
 * examples ("like …") or a hedge, and read into its groups (`BoundGroup`).
 * A trigger with a hedge before it in its clause ("ideally ones that use
 * X", "maybe with X") gives none: that is a preference. A 57a list after a
 * ":" ("soups that use:\n- white beans") is lines of its own, so binds
 * nothing (Db11).
 */
export function boundLists(ask: string): BoundGroup[][] {
  const lists: BoundGroup[][] = [];
  const seen = new Set<string>();
  const add = ({ parts, examples }: ReturnType<typeof listAfter>) => {
    const key = parts.join(",");
    if (parts.length === 0 || seen.has(key)) return;
    seen.add(key);
    const groups = groupsOf(parts);
    /* 63d review: the item the examples follow is a kind. */
    const last = groups.at(-1);
    if (examples && last) {
      groups[groups.length - 1] = { ...last, kind: true, examples };
    }
    lists.push(groups);
  };
  for (const sentence of spanWords(ask).split(/[.!?;\n]+|\bbut\b/)) {
    const starts: number[] = [];
    for (const match of sentence.matchAll(ATTACHES)) {
      starts.push((match.index ?? 0) + match[0].length);
    }
    for (const match of sentence.matchAll(WITH)) {
      const at = match.index ?? 0;
      const before = /([a-z']+)\s*$/.exec(sentence.slice(0, at))?.[1];
      const end = at + match[0].length;
      if (before && NOT_WITH_BEFORE.has(before)) continue;
      if (NOT_WITH_AFTER.test(sentence.slice(end))) continue;
      starts.push(end);
    }
    for (const match of sentence.matchAll(USING)) {
      const at = match.index ?? 0;
      const before = /([a-z']+)\s*$/.exec(sentence.slice(0, at))?.[1];
      if (!before || NOT_USING_BEFORE.has(before)) continue;
      starts.push(at + match[0].length);
    }
    for (const start of starts) {
      /* The clause before the trigger: a hedge there makes it a preference. */
      const clause = sentence.slice(0, start).split(",").at(-1) ?? "";
      if (HEDGE.test(clause)) continue;
      add(listAfter(sentence.slice(start)));
    }
    for (const match of sentence.matchAll(BASED)) {
      const clause = sentence
        .slice(0, match.index ?? 0)
        .split(",")
        .at(-1);
      if (HEDGE.test(clause ?? "")) continue;
      add({ parts: [match[1]] });
    }
  }
  return lists;
}

/** Each list `boundLists` reads, as the ask's words: for a look. */
export function boundSpans(ask: string): string[] {
  return boundLists(ask).map((groups) =>
    [...new Set(groups.map((group) => group.item))].join(", "),
  );
}

/** Words of a wish that only frame it, beside `CORE_FILLER`'s. */
const BOUND_FILLER = new Set(
  "or either based for into like such as all both each".split(" "),
);

/** A word's stem for matching an ask's words: "potatoes" = "potato". */
function stemWord(word: string): string {
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.length > 4 && /(?:o|ch|sh|x|ss|z)es$/.test(word)) {
    return word.slice(0, -2);
  }
  if (word.length > 3 && /[^s]s$/.test(word)) return word.slice(0, -1);
  return word;
}

/** A text's words to match: folded, filler gone, stemmed. */
function matchWords(text: string): string[] {
  return wishKey(spanWords(text))
    .split(" ")
    .filter(
      (word) =>
        word &&
        !CORE_FILLER.has(word) &&
        !BOUND_FILLER.has(word) &&
        (word.length > 2 || /\d/.test(word)),
    )
    .map(stemWord);
}

/**
 * Whether a wish's words are what the ask attaches to the recipe (60b,
 * Db1, Db9, Db10), in one list `boundLists` reads:
 *
 * - every one of the wish's own words is in the groups it touches
 *   ("bechamel or roux gravy" → bechamel, roux, gravy);
 * - each group it touches is covered whole: a wish that names only some of
 *   a choice ("beans" of "beans or lentils", "roux gravy" of "a bechamel or
 *   roux gravy", "pumpkin" of "pumpkin, cinnamon, or nutmeg") is not bound
 *   — the ask lets a recipe have the other (Db9);
 * - no list item it touches is about the set (`aboutTheSet`: "a variety of
 *   different mix ins and methods" — so "mix-ins" alone is not bound, Db3).
 *
 * A wish with no words of its own is never bound.
 */
export function boundInAsk(
  text: string,
  ask: string,
  aboutTheSet?: (text: string) => boolean,
): boolean {
  const own = new Set(matchWords(text));
  if (own.size === 0) return false;
  return boundLists(ask).some((groups) => {
    const read = groups.map((group) => ({
      group,
      alternatives: group.alternatives
        .map((alternative) => matchWords(alternative))
        .filter((words) => words.length > 0),
    }));
    const touched = read.filter(({ alternatives }) =>
      alternatives.some((words) => words.some((word) => own.has(word))),
    );
    if (touched.length === 0) return false;
    const words = new Set(
      touched.flatMap(({ alternatives }) => alternatives.flat()),
    );
    return (
      [...own].every((word) => words.has(word)) &&
      touched.every(({ alternatives }) =>
        alternatives.every((alternative) =>
          alternative.some((word) => own.has(word)),
        ),
      ) &&
      !touched.some(({ group }) => aboutTheSet?.(group.item))
    );
  });
}

/**
 * 63d review: whether a wish's words, its framing and any "(like …)"
 * aside, are a kind the ask gave examples of (`BoundGroup.kind`): "seeds"
 * of "made with seeds like chia or flax", "lots of greens" of "soups with
 * lots of greens like kale, escarole or chard". Such a must is no word a
 * line must name — a page lists a kind by its members — so the code reads
 * it only where it knows the kind (leafy greens), else the judge does.
 */
export function kindInAsk(text: string, ask: string): boolean {
  const own = matchWords(text.replace(/\([^)]*\)/g, " ")).filter(
    (word) => !WISH_FRAMING.has(word),
  );
  if (own.length === 0) return false;
  return boundLists(ask).some((groups) =>
    groups.some((group) => {
      if (!group.kind) return false;
      const words = new Set(group.alternatives.flatMap(matchWords));
      return own.every((word) => words.has(word));
    }),
  );
}

/**
 * 60b (Db1; Roger's 59 k01): a wish read from the ask (`by: "ask"`, nice)
 * that the ask attaches to the recipe — "ones that use a bechamel or roux
 * gravy, potatoes …", "made with X", "with X", "croquettes using X", "X-
 * based" — is a **must**, as a follow-up's own wish is (57e): the answer
 * says "2 of 3" rather than hold a pick that misses it. One the person
 * means to do or would like ("I'm also interested in using saltine crumbs
 * for the coating", "I'd like to try X", "maybe X") stays nice (Db2), and
 * so does one alternative of a choice (Db9). A wish about the set
 * (`aboutTheSet`: "a variety of different mix ins and methods", 53e's De2)
 * stays nice — no one recipe meets it (Db3) — read on its own words and on
 * the list item it matched. A chip's kind (`by: "you"`, Settings', the
 * default) and a follow-up's are left as they are; so is a dropped
 * proposal.
 */
export function askBoundMust(
  list: readonly Wish[],
  ask: string,
  { aboutTheSet }: { aboutTheSet?: (text: string) => boolean } = {},
): Wish[] {
  return list.map((wish): Wish =>
    wish.kind === "nice" &&
    wish.by === "ask" &&
    wish.state !== "proposed-drop" &&
    /* 62j: a quota over the set is never one each recipe meets. */
    wish.about !== "set" &&
    !aboutTheSet?.(wish.text) &&
    boundInAsk(wish.text, ask, aboutTheSet)
      ? { ...wish, kind: "must" }
      : wish,
  );
}

/** 62f (Df2): a bound item's framing of what it is in the dish: "as an ingredient". */
const ITEM_FRAMING =
  /\s+as\s+(?:an?\s+|the\s+)?(?:main\s+|key\s+)?ingredients?\b.*$|\s+ingredients?\s*$/;

/** 62f review: a bound item that rules a food out ("with no chicken"). */
const BOUND_NEGATION = /\b(?:no|not|nor|never|without)\b/i;

/**
 * 62f review: words of a food that say how it comes, not what it is — "uses
 * chili" already names "leftover chili" (as `matchWords` stems them).
 */
const HOW_IT_COMES = new Set(
  "leftover leftovers cooked canned extra remaining day-old"
    .split(" ")
    .flatMap((word) => [word, stemWord(word)]),
);

/** Words that frame a food in a wish rather than name it ("uses X"). */
const WISH_FRAMING = new Set(
  "use uses using used with made contain contains containing ingredient ingredients"
    .split(" ")
    .flatMap((word) => [word, stemWord(word)]),
);

/** A food's words without how it comes; all of them when that is all. */
function coreOf(words: readonly string[]): string[] {
  const core = words.filter((word) => !HOW_IT_COMES.has(word));
  return core.length > 0 ? core : [...words];
}

/**
 * 62f (Df2): the ask's own food, when it binds the subject to the recipe —
 * "Find 3 recipes … that use leftover chili as an ingredient, like chili
 * mac …" (case x), "croquette recipes with potatoes" read as the subject
 * "potato croquettes" (case k2) — as a must "uses <it>", by the ask
 * (60b's patterns, `boundLists`): the model's read named only the dishes
 * of the examples (all nice), so nothing held a pick to the chili. Added
 * for each bound item that is one thing (not a choice: Db9), not about the
 * set (`aboutTheSet`), not negated ("with no chicken": 62f review), whose
 * words are all the subject's, and that no wish already names — by its
 * core words, how it comes aside ("uses chili" names "leftover chili":
 * `HOW_IT_COMES`); never past `WISHES_MAX`.
 */
export function subjectBoundMust(
  list: readonly Wish[],
  ask: string,
  subject: string,
  { aboutTheSet }: { aboutTheSet?: (text: string) => boolean } = {},
): Wish[] {
  const own = new Set(matchWords(subject));
  const out = [...list];
  if (own.size === 0) return out;
  const ids = new Set(out.map((wish) => wish.id));
  for (const groups of boundLists(ask)) {
    for (const group of groups) {
      if (group.alternatives.length !== 1) continue;
      if (aboutTheSet?.(group.item)) continue;
      /* 62f review: "recipes with no chicken" binds no "uses no chicken". */
      if (BOUND_NEGATION.test(group.item)) continue;
      const text = group.alternatives[0]
        .replace(ITEM_FRAMING, "")
        .replace(/^\s*(?:a|an|the|some)\s+/, "")
        .replace(/\s+/g, " ")
        .trim();
      const words = matchWords(text);
      if (words.length === 0 || !words.every((word) => own.has(word))) {
        continue;
      }
      const core = coreOf(words);
      /* A wish names this food only when, its framing aside ("uses",
       * "with"), its core is the same food: "uses chili" names "leftover
       * chili", but "chili mac" (an example dish) does not (62f CI). */
      const named = out.some((wish) => {
        const have = coreOf(matchWords(wish.text)).filter(
          (word) => !WISH_FRAMING.has(word),
        );
        return (
          have.length > 0 &&
          have.length === core.length &&
          core.every((word) => have.includes(word))
        );
      });
      if (named || out.length >= WISHES_MAX) continue;
      let n = out.length + 1;
      while (ids.has(`w${n}`)) n += 1;
      ids.add(`w${n}`);
      /* 63d review: a kind keeps its examples for the judge ("uses seeds
       * (like chia or flax)"), unless a wish already names them or the
       * text would run long. */
      const first = matchWords(group.examples ?? "")[0];
      const withExamples =
        group.kind &&
        first &&
        !out.some((wish) => matchWords(wish.text).includes(first))
          ? `uses ${text} (like ${group.examples})`
          : "";
      out.push(
        makeWish(
          withExamples && withExamples.length <= WISH_TEXT_MAX
            ? withExamples
            : `uses ${text}`.slice(0, WISH_TEXT_MAX),
          {
            id: `w${n}`,
            kind: "must",
            by: "ask",
          },
        ),
      );
    }
  }
  return out;
}

/**
 * A chip's Must toggled by the person (58h review): its kind flipped, and
 * the chip theirs from then on (`by: "you"`, as an edit makes it), so a
 * later follow-up's reading never lifts it back (`nutrientNumbersMust`
 * leaves "you" alone). A Settings wish stays Settings'; 59c: the default
 * calorie chip, toggled, is the person's (no longer the default).
 */
export function toggledWishKind<W extends Wish>(wish: W): W {
  return {
    ...wish,
    kind: wish.kind === "must" ? "nice" : "must",
    by: wish.by === "settings" ? "settings" : "you",
  };
}

/** A nutrient's unit on a label (58a's ids; the page's label keeps them). */
const NUTRIENT_UNIT: Readonly<Record<WishNutrient, "kcal" | "g" | "mg">> = {
  kcal: "kcal",
  fat: "g",
  satFat: "g",
  cholesterol: "mg",
  sodium: "mg",
  carbs: "g",
  fiber: "g",
  sugar: "g",
  addedSugar: "g",
  protein: "g",
  potassium: "mg",
  calcium: "mg",
  iron: "mg",
};

/** A nutrient in words, for "12 g protein". */
const NUTRIENT_WORDS_SHORT: Readonly<Record<WishNutrient, string>> = {
  kcal: "",
  fat: "fat",
  satFat: "saturated fat",
  cholesterol: "cholesterol",
  sodium: "sodium",
  carbs: "carbohydrate",
  fiber: "fiber",
  sugar: "sugars",
  addedSugar: "added sugars",
  protein: "protein",
  potassium: "potassium",
  calcium: "calcium",
  iron: "iron",
};

/**
 * The key a page's own label (58c's `PageNutrition.perServing`) holds a
 * wish's nutrient under, or none: the page states "sugars", never added
 * sugars.
 */
const PAGE_KEY: Readonly<Partial<Record<WishNutrient, string>>> = {
  kcal: "kcal",
  fat: "fat",
  satFat: "satFat",
  cholesterol: "cholesterol",
  sodium: "sodium",
  carbs: "carbs",
  fiber: "fiber",
  sugar: "sugars",
  protein: "protein",
  potassium: "potassium",
  calcium: "calcium",
  iron: "iron",
};

/** `amount` in `unit` as the nutrient's own unit, or none (a % or kcal of a gram). */
function inNutrientUnit(
  amount: number,
  unit: string | undefined,
  nutrient: WishNutrient,
): number | undefined {
  const own = NUTRIENT_UNIT[nutrient];
  if (!unit || unit === own) return amount;
  if (own === "mg" && unit === "g") return amount * 1000;
  if (own === "g" && unit === "mg") return amount / 1000;
  return undefined;
}

/**
 * Whether a page's own label meets a nutrient number (58h, Dh1), checked in
 * code: "at least", "at most" or "between" a number, against the page's
 * value a serving (`perServing`, 58c). `undefined` — the judge's word
 * stands — when the wish is no such number (an "is", a %), or the page
 * states no value for its nutrient. A whole-number ask is compared with the
 * value rounded, as labels print it (24.6 g is "25 g"). `stated` is the
 * page's value in words ("12 g protein", "520 kcal").
 */
export function pageMeetsNutrient(
  wish: { about: WishAbout; value?: WishValue },
  perServing: Readonly<Record<string, number | undefined>> | undefined,
): { meets: boolean; stated: string } | undefined {
  const value = wish.value;
  if (!nutrientWithNumber(wish) || !value?.nutrient || !perServing) {
    return undefined;
  }
  const nutrient = value.nutrient;
  const key = PAGE_KEY[nutrient];
  const found = key ? perServing[key] : undefined;
  if (typeof found !== "number" || !Number.isFinite(found)) return undefined;
  const low = inNutrientUnit(value.amount!, value.unit, nutrient);
  const high =
    value.upTo !== undefined
      ? inNutrientUnit(value.upTo, value.unit, nutrient)
      : undefined;
  if (low === undefined) return undefined;
  const near = (limit: number) =>
    Number.isInteger(limit) ? Math.round(found) : found;
  let meets: boolean;
  if (value.op === "at least") meets = near(low) >= low;
  else if (value.op === "at most") meets = near(low) <= low;
  else if (value.op === "between" && high !== undefined) {
    meets = near(low) >= low && near(high) <= high;
  } else return undefined;
  return { meets, stated: statedWords(nutrient, found) };
}

/** "12 g protein", "520 kcal", "380 mg sodium". */
function statedWords(nutrient: WishNutrient, found: number): string {
  const unit = NUTRIENT_UNIT[nutrient];
  const shown = Math.round(found * 10) / 10;
  const words = NUTRIENT_WORDS_SHORT[nutrient];
  return unit === "kcal"
    ? `${shown} kcal`
    : `${shown} ${unit}${words ? ` ${words}` : ""}`;
}

/**
 * A serving size that is the whole recipe (58h review): "1 recipe", "whole
 * batch", "1 pan", "entire loaf", "total" — never "1 slice (1/12 of the
 * cake)" or "1 whole egg", which name a serving first.
 */
const WHOLE_RECIPE =
  /^(?:per\s+)?(?:the\s+)?(?:1|one|a|an)?\s*(?:(?:whole|entire|full|total)\s+)?(?:recipes?|batch(?:es)?|pans?|loaf|loaves|pies?|pots?|trays?|casseroles?|yield)\b|^(?:whole|entire|total|all|everything)$/;

/** Calories a whole recipe holds at most: past this, a label is no serving's. */
export const WHOLE_RECIPE_KCAL_MAX = 20_000;

/**
 * Why a page's label can't be taken as one serving's (58h review), or
 * `undefined` when it can. A label is read as a serving's (58c), but a page
 * may state the whole recipe's: its serving size says so ("1 recipe",
 * "whole batch"), or is the recipe's whole yield ("12 cookies" of a recipe
 * that makes 12), or its calories times the recipe's servings pass
 * `WHOLE_RECIPE_KCAL_MAX`. Such a label is not checked against a nutrient
 * number — the judge decides, as for a page with none — and the run says so.
 */
export function labelNotPerServing(
  label: {
    perServing: Readonly<Record<string, number | undefined>>;
    servingSize?: string;
  },
  recipeYield?: string,
): string | undefined {
  const size = fold(label.servingSize ?? "")
    .replace(/\s+/g, " ")
    .trim();
  if (size && WHOLE_RECIPE.test(size)) {
    return `its serving size is “${label.servingSize}”`;
  }
  const yielded = Number(/\d+/.exec(recipeYield ?? "")?.[0] ?? NaN);
  const servings = Number.isInteger(yielded) && yielded >= 2 ? yielded : 0;
  const sized = Number(/^\d+(?=\s|$)/.exec(size)?.[0] ?? NaN);
  if (servings > 0 && sized === servings) {
    return `its serving size is the whole recipe (“${label.servingSize}”)`;
  }
  const kcal = label.perServing.kcal;
  if (
    servings > 0 &&
    typeof kcal === "number" &&
    kcal * servings > WHOLE_RECIPE_KCAL_MAX
  ) {
    return `${Math.round(kcal)} kcal a serving for ${servings} servings is more than a recipe holds`;
  }
  return undefined;
}

/**
 * 58h (Dh1): what a page's own label says of the nutrients `wishes` name
 * ("high protein", "at least 25 g protein", "under 400 calories"), for the
 * judge: "the page's label: 12 g protein, 250 kcal a serving". `""` when
 * no wish names a nutrient, or the label states none of them.
 */
export function labelFacts(
  perServing: Readonly<Record<string, number | undefined>>,
  wishes: readonly string[],
): string {
  const parts: string[] = [];
  const seen = new Set<WishNutrient>();
  for (const text of wishes) {
    const read = readWish(text);
    const nutrient =
      read.about === "nutrient" ? read.value?.nutrient : undefined;
    if (!nutrient || seen.has(nutrient)) continue;
    seen.add(nutrient);
    const key = PAGE_KEY[nutrient];
    const found = key ? perServing[key] : undefined;
    if (typeof found === "number" && Number.isFinite(found)) {
      parts.push(statedWords(nutrient, found));
    }
  }
  return parts.length > 0
    ? `the page's label: ${parts.join(", ")} a serving`
    : "";
}

/** The next free id of `list` ("w4" after "w1"–"w3"). */
function idMaker(list: readonly { id: string }[]): () => string {
  let most = 0;
  for (const wish of list) {
    const match = /^w(\d+)$/.exec(wish.id);
    if (match) most = Math.max(most, Number(match[1]));
  }
  return () => `w${++most}`;
}

/** A wish from words, its `about` and `value` read in code. */
export function makeWish(
  text: string,
  { id, kind, by }: { id: string; kind: WishKind; by: WishBy },
): Wish {
  const read = readWish(text);
  return {
    id,
    text,
    kind,
    about: read.about,
    ...(read.value ? { value: read.value } : {}),
    by,
  };
}

/* ------------------------------------------------------------------ */
/* Words that state no constraint (63b, F3)                             */
/* ------------------------------------------------------------------ */

/** Words around an either-or that add nothing: "can be", "is fine", "both". */
const NO_CONSTRAINT_FILLER = new Set(
  (
    "can could may be it they them that those these is are either both " +
    "fine ok okay good great works work welcome too of the a an one ones " +
    "recipe recipes kind kinds type types style styles sort " +
    "sorts way ways whichever whatever any anything goes all"
  ).split(" "),
);

/** Two sides of one question: naming both asks for neither. */
const OPPOSITES: readonly (readonly [RegExp, RegExp])[] = [
  [/^savou?ry$/, /^sweet$/],
  [/^salty$/, /^sweet$/],
  [/^hot$/, /^cold$/],
  [/^warm$/, /^cold$/],
  [/^spicy$/, /^(?:mild|not spicy)$/],
  [
    /^(?:meat|meaty|with meat)$/,
    /^(?:vegetarian|veggie|meatless|without meat)$/,
  ],
];

/** "No preference", "doesn't matter", "open to anything", "not picky". */
const NO_PREFERENCE =
  /^(?:no (?:real |particular |strong )?preferences?|(?:it )?(?:does ?n'?t|does not) matter|not (?:picky|fussy)|open to (?:anything|either|both|any)|up to you|your (?:choice|pick|call)|surprise me)$/;

/**
 * 63b (F3): whether a wish's words state no constraint — both sides of an
 * either-or ("savory or sweet", "sweet or savory", "can be hot or cold"),
 * or no preference at all ("either", "any kind", "doesn't matter"). Such
 * words are no wish: no chip, nothing for a recipe to meet or miss (R4's
 * dessert takoyaki "missed" “savory or sweet”). "Sweet and savory" is a
 * flavour, and "chicken or beef" a choice a recipe does meet: both stay.
 */
export function statesNoConstraint(text: string): boolean {
  const words = fold(text)
    .replace(/[‘’]/g, "'")
    .replace(/[^a-z0-9'\s-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!words) return false;
  if (NO_PREFERENCE.test(words)) return true;
  const kept = words
    .split(" ")
    .filter((word) => !NO_CONSTRAINT_FILLER.has(word));
  /* Nothing but "either", "any kind", "both are fine". */
  if (kept.length === 0) {
    return /\b(?:either|any|anything|whichever|whatever|both)\b/.test(words);
  }
  const sides = kept.join(" ").split(/\s+or\s+/);
  if (sides.length !== 2) return false;
  const [first, second] = sides;
  return OPPOSITES.some(
    ([one, other]) =>
      (one.test(first) && other.test(second)) ||
      (other.test(first) && one.test(second)),
  );
}

/**
 * The model's wishes (its `constraints`) as Wish objects (D11): words
 * cleaned, deduped, at most `WISHES_MAX` of `WISH_TEXT_MAX` characters,
 * each read in code (`readWish`). 63b (F3): words that state no constraint
 * (`statesNoConstraint`: "savory or sweet", "any kind") are no wish.
 */
export function readWishes(
  texts: unknown,
  { by, kind }: { by: WishBy; kind: WishKind },
): Wish[] {
  if (!Array.isArray(texts)) return [];
  const out: Wish[] = [];
  const seen = new Set<string>();
  for (const item of texts) {
    let text = cleanWords(item);
    if (!text || statesNoConstraint(text)) continue;
    if (text.length > WISH_TEXT_MAX) {
      text = `${text.slice(0, WISH_TEXT_MAX - 1).trimEnd()}…`;
    }
    const key = wishKey(text);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(makeWish(text, { id: `w${out.length + 1}`, kind, by }));
    if (out.length >= WISHES_MAX) break;
  }
  return out;
}

/**
 * Before 58d, wishes were words (the migration): an online outcome's
 * `constraints` were weighed — nice, from the ask — and its `wishes` (57e)
 * were the follow-up's, which every pick met — must.
 */
export function wishesFromStrings({
  constraints,
  wishes,
}: {
  constraints?: unknown;
  wishes?: unknown;
}): Wish[] {
  const strings = (value: unknown) =>
    (Array.isArray(value) ? value : []).flatMap((item) => {
      const text = cleanWords(item);
      return text ? [text.slice(0, WISH_TEXT_MAX)] : [];
    });
  const must = new Set(strings(wishes).map(wishKey));
  const out: Wish[] = [];
  const seen = new Set<string>();
  for (const text of [...strings(constraints), ...strings(wishes)]) {
    const key = wishKey(text);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const binds = must.has(key);
    out.push(
      makeWish(text, {
        id: `w${out.length + 1}`,
        kind: binds ? "must" : "nice",
        by: binds ? "follow-up" : "ask",
      }),
    );
    if (out.length >= WISHES_MAX) break;
  }
  return out;
}

/**
 * A stored outcome's wishes, whichever shape it has: 58d's Wish objects
 * (each checked — a run's own record, but read back), or the words before
 * it (`wishesFromStrings`). Old runs still read.
 */
export function outcomeWishes(outcome: {
  constraints?: unknown;
  wishes?: unknown;
}): Wish[] {
  const list = outcome.wishes;
  /* An empty list is a run that used none (58d review): its `constraints`
   * were all framing, not chips. Before 58d it was never stored empty. */
  if (Array.isArray(list) && list.every(isObject)) {
    const checked = checkWishes(list, { keepStates: true });
    return checked.ok ? checked.wishes : [];
  }
  return wishesFromStrings(outcome);
}

/** The wishes a run uses: none dropped, no proposal marks. */
export function activeWishes(list: readonly Wish[]): Wish[] {
  return list
    .filter((wish) => wish.state !== "proposed-drop")
    .map(({ state: _state, was: _was, ...wish }) => wish);
}

/** The words of the wishes every pick must meet. */
export function mustTexts(list: readonly Wish[] | undefined): string[] {
  return activeWishes(list ?? [])
    .filter((wish) => wish.kind === "must")
    .map((wish) => wish.text);
}

/** Words that only frame a wish's own ("uses", "with"), and plurals, gone. */
const CORE_FILLER = new Set(
  (
    "uses use using used includes include including included with made " +
    "contains contain containing has have having the a an of in on and its " +
    "their some that which is are be"
  ).split(" "),
);

/** A wish's own words, as a set to compare (Dd3: "uses potatoes" = "includes potatoes"). */
function wishCore(text: string): string {
  return [
    ...new Set(
      wishKey(text)
        .split(" ")
        .filter((word) => word && !CORE_FILLER.has(word))
        .map((word) =>
          word.length > 3 && /[^s]s$/.test(word) ? word.slice(0, -1) : word,
        ),
    ),
  ]
    .sort()
    .join(" ");
}

/**
 * A follow-up's wishes as proposals beside the earlier ones (D11; 58d's
 * Dd3), from what `mergeFollowRead` settled (57d's Dd4, 57e's De1/De6):
 *
 * - `constraints` are what the run uses, in order; each is **must** when it
 *   is in `wishes` (the follow-up's own, and those earlier follow-ups
 *   added), else **nice** (the first ask's, weighed).
 * - One the earlier wishes did not have (`added`) is **proposed-add** — or,
 *   when it rewords an earlier one ("uses potatoes" for "includes
 *   potatoes": the same words but for framing), **proposed-change** with the
 *   earlier words as `was`, in its place: the run uses the new words alone.
 * - An earlier wish the run no longer uses ("… instead", a new dish, the
 *   cap) is **proposed-drop**, listed after the rest.
 * - The rest keep their id and who set them; "dairy is fine now" is not
 *   read as a drop (57d's Dd4), so "no dairy" stays — the chip is where to
 *   remove it.
 */
export function mergeWishes(
  earlier: readonly Wish[],
  merged: {
    constraints: readonly string[];
    added: readonly string[];
    wishes: readonly string[];
  },
): Wish[] {
  const before = activeWishes(earlier);
  const byKey = new Map(before.map((wish) => [wishKey(wish.text), wish]));
  const addedKeys = new Set(merged.added.map(wishKey));
  const mustKeys = new Set(merged.wishes.map(wishKey));
  const used = new Set<string>();
  /* A reworded earlier wish is replaced by its new words (`was`). */
  const changed = new Map<string, Wish>();
  for (const text of merged.added) {
    const core = wishCore(text);
    if (!core) continue;
    const old = before.find(
      (wish) =>
        wishCore(wish.text) === core &&
        wishKey(wish.text) !== wishKey(text) &&
        ![...changed.values()].includes(wish),
    );
    if (old) changed.set(wishKey(text), old);
  }
  const replaced = new Set([...changed.values()].map((wish) => wish.id));
  const nextId = idMaker(before);
  const out: Wish[] = [];
  for (const text of merged.constraints) {
    const key = wishKey(text);
    if (used.has(key)) continue;
    const old = byKey.get(key);
    if (old && replaced.has(old.id)) continue;
    used.add(key);
    const kind: WishKind = mustKeys.has(key) ? "must" : "nice";
    const was = changed.get(key);
    if (was) {
      out.push({
        ...makeWish(text, { id: was.id, kind, by: "follow-up" }),
        state: "proposed-change",
        was: was.text,
      });
    } else if (addedKeys.has(key) || !old) {
      out.push({
        ...makeWish(text, {
          id: nextId(),
          kind,
          by: addedKeys.has(key) ? "follow-up" : "ask",
        }),
        ...(addedKeys.has(key) ? { state: "proposed-add" as const } : {}),
      });
    } else {
      out.push({ ...old, kind });
    }
  }
  for (const wish of before) {
    if (used.has(wishKey(wish.text)) || replaced.has(wish.id)) continue;
    out.push({ ...wish, state: "proposed-drop" });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Checking wishes sent by a client                                     */
/* ------------------------------------------------------------------ */

const WISH_KEYS = new Set([
  "id",
  "text",
  "kind",
  "about",
  "value",
  "by",
  "state",
  "was",
]);
const VALUE_KEYS = new Set([
  "op",
  "amount",
  "upTo",
  "unit",
  "nutrient",
  "item",
]);

const among = <T extends string>(
  list: readonly T[],
  value: unknown,
): value is T =>
  typeof value === "string" && (list as readonly string[]).includes(value);

/** Why a sent value is not a wish's `value`, or `undefined` when it is one. */
function valueProblem(value: unknown): string | undefined {
  if (!isObject(value)) return "is not an object";
  for (const key of Object.keys(value)) {
    if (!VALUE_KEYS.has(key)) return `has an unknown key "${key}"`;
  }
  if (!among(WISH_OPS, value.op)) {
    return `op is ${WISH_OPS.map((op) => `"${op}"`).join(", ")}`;
  }
  for (const key of ["amount", "upTo"] as const) {
    const number = value[key];
    if (
      number !== undefined &&
      (typeof number !== "number" || !Number.isFinite(number) || number < 0)
    ) {
      return `${key} is a number, 0 or more`;
    }
  }
  if (value.nutrient !== undefined && !among(WISH_NUTRIENTS, value.nutrient)) {
    return `nutrient is one of ${WISH_NUTRIENTS.join(", ")}`;
  }
  for (const key of ["unit", "item"] as const) {
    const text = value[key];
    if (text !== undefined && (typeof text !== "string" || text.length > 40)) {
      return `${key} is text of at most 40 characters`;
    }
  }
  return undefined;
}

/**
 * Wishes sent by a client (`spec.wishes`, the page's chips, the CLI's
 * `--wish`), checked on the server — never trusted (D11; 58d's Dd5): a list
 * of at most `WISHES_MAX`, each an object of known keys with `text` (1–80
 * characters, no control characters) and `kind` (`must` | `nice`); `by`,
 * `about`, `value`, `state`, `id` and `was`, when sent, of the known
 * shapes. Then code reads each wish's `about` and `value` again from its
 * words (the client's are not used), a dropped proposal (`proposed-drop`)
 * is left out — the run does not use it — the other marks are cleared
 * (`keepStates` keeps them: a stored outcome read back), duplicate words go,
 * and ids are made unique.
 */
export function checkWishes(
  input: unknown,
  { keepStates = false }: { keepStates?: boolean } = {},
): { ok: true; wishes: Wish[] } | { ok: false; error: string } {
  if (!Array.isArray(input)) {
    return {
      ok: false,
      error: `wishes is a list of at most ${WISHES_MAX} wishes.`,
    };
  }
  /* A stored outcome also holds a follow-up's dropped proposals, so it may
   * pass the cap of the wishes a run takes (58d review). */
  const cap = keepStates ? WISHES_MAX * 2 : WISHES_MAX;
  if (input.length > cap) {
    return {
      ok: false,
      error: `wishes has ${input.length} wishes, over the ${cap} a run takes.`,
    };
  }
  const out: Wish[] = [];
  const seenText = new Set<string>();
  const seenIds = new Set<string>();
  const pending: { wish: Wish; id?: string }[] = [];
  for (const [index, item] of input.entries()) {
    const where = `wish ${index + 1}`;
    if (!isObject(item))
      return { ok: false, error: `${where} is not an object.` };
    for (const key of Object.keys(item)) {
      if (!WISH_KEYS.has(key)) {
        return { ok: false, error: `${where} has an unknown key "${key}".` };
      }
    }
    if (typeof item.text !== "string") {
      return { ok: false, error: `${where} has no text.` };
    }
    if (/[\u0000-\u001f\u007f]/.test(item.text.replace(/[\t\n\r]/g, " "))) {
      return { ok: false, error: `${where} has a control character.` };
    }
    const text = cleanWords(item.text);
    if (!text) return { ok: false, error: `${where} is empty.` };
    if (text.length > WISH_TEXT_MAX) {
      return {
        ok: false,
        error: `${where} is ${text.length} characters, over the ${WISH_TEXT_MAX}-character cap.`,
      };
    }
    if (!among(WISH_KINDS, item.kind)) {
      return { ok: false, error: `${where}'s kind is "must" or "nice".` };
    }
    if (item.by !== undefined && !among(WISH_BY, item.by)) {
      return {
        ok: false,
        error: `${where}'s by is ${WISH_BY.map((by) => `"${by}"`).join(", ")}.`,
      };
    }
    if (item.about !== undefined && !among(WISH_ABOUTS, item.about)) {
      return {
        ok: false,
        error: `${where}'s about is one of ${WISH_ABOUTS.join(", ")}.`,
      };
    }
    if (item.value !== undefined) {
      const problem = valueProblem(item.value);
      if (problem) return { ok: false, error: `${where}'s value ${problem}.` };
    }
    if (item.state !== undefined && !among(WISH_STATES, item.state)) {
      return {
        ok: false,
        error: `${where}'s state is one of ${WISH_STATES.join(", ")}.`,
      };
    }
    if (
      item.was !== undefined &&
      (typeof item.was !== "string" || item.was.length > WISH_TEXT_MAX)
    ) {
      return {
        ok: false,
        error: `${where}'s was is text of at most ${WISH_TEXT_MAX} characters.`,
      };
    }
    if (
      item.id !== undefined &&
      (typeof item.id !== "string" || !/^[A-Za-z0-9_-]{1,32}$/.test(item.id))
    ) {
      return {
        ok: false,
        error: `${where}'s id is 1–32 letters, digits, "-" or "_".`,
      };
    }
    if (item.state === "proposed-drop" && !keepStates) continue;
    const key = wishKey(text);
    if (!key || seenText.has(key)) continue;
    seenText.add(key);
    const wish = makeWish(text, {
      id: "",
      kind: item.kind,
      by: among(WISH_BY, item.by) ? item.by : "you",
    });
    if (keepStates && among(WISH_STATES, item.state)) {
      wish.state = item.state;
      const was = cleanWords(item.was);
      if (item.state === "proposed-change" && was) wish.was = was;
    }
    pending.push({
      wish,
      ...(typeof item.id === "string" ? { id: item.id } : {}),
    });
  }
  for (const { wish, id } of pending) {
    if (id && !seenIds.has(id)) {
      wish.id = id;
      seenIds.add(id);
    }
  }
  const nextId = idMaker(pending.map(({ wish }) => wish));
  for (const { wish } of pending) {
    if (!wish.id) {
      let id = nextId();
      while (seenIds.has(id)) id = nextId();
      wish.id = id;
      seenIds.add(id);
    }
    out.push(wish);
  }
  return { ok: true, wishes: out };
}

/**
 * A `--wish` as the CLI takes it: "must: no dairy", "nice: under 30
 * minutes", or bare words (must: a wish you name is one you mean).
 */
export function wishFromFlag(flag: string): { text: string; kind: WishKind } {
  const match = /^\s*(must|nice)\s*:\s*(.*)$/is.exec(flag);
  return match
    ? { text: match[2].trim(), kind: match[1].toLowerCase() as WishKind }
    : { text: flag.trim(), kind: "must" };
}
