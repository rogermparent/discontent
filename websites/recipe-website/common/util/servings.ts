/**
 * A recipe's yield read as servings (51b Db11, Dg1; moved here from the
 * curator's `intents/text.ts` in 58a so the nutrition label and the plan
 * read servings one way). A stored yield's markup is stripped first:
 * `<Multiplyable baseNumber="6" /> servings` is 6 (58a's fix).
 *
 * Pure, and safe in the browser.
 */
import { fold } from "./fold";
import { stripMarkup } from "./ingredientNames";
import { drinkYieldBase, isDrinkRecipe } from "./drinkCount";

/** Number words a yield may spell ("Serves four"). */
const YIELD_NUMBER_WORDS: Readonly<Record<string, number>> = {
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
  twelve: 12,
};

const YIELD_NUMBER = `(\\d+(?:\\.\\d+)?|${Object.keys(YIELD_NUMBER_WORDS).join("|")})`;
const YIELD_RANGE = `(?:\\s*(?:-|–|to)\\s*\\d+(?:\\.\\d+)?)?`;

/** "8 servings", "6-8 people", "8 slices": a count of servings. */
const COUNTED = new RegExp(
  `\\b${YIELD_NUMBER}${YIELD_RANGE}\\s*(?:servings?|people|persons?|portions?|slices?|pieces?)\\b`,
);
/** "Serves 6", "feeds 8", "Servings: 4". */
const SERVES = new RegExp(
  `\\b(?:serves|feeds|servings?:?)\\s+${YIELD_NUMBER}\\b`,
);
/** A yield that is only a number ("8", "Yield: 8"): schema.org's servings. */
const BARE = new RegExp(`^(?:yields?:?\\s*)?${YIELD_NUMBER}${YIELD_RANGE}$`);

/**
 * A yield's count of **servings** (51b review 1): "Serves 6–8" → 6, "8
 * servings" → 8, "1 (9-inch) tart, 8 slices" → 8, a bare "8" → 8. Only a
 * number tied to servings, people, portions, slices or pieces, or after
 * "serves" or "feeds", counts: "1 9x13-inch pan", "4 dozen cookies",
 * "Makes 2 loaves" and "One 9-inch pie" are what a recipe makes, not how
 * many it serves; `yieldReading` (Dg1) reads those as counted pieces or
 * whole items. A range reads as its low end. `undefined` too for 0 or past
 * 200.
 */
function servingsCount(plain: string): number | undefined {
  const match =
    plain.match(COUNTED) ?? plain.match(SERVES) ?? plain.match(BARE);
  if (!match) return undefined;
  const value = YIELD_NUMBER_WORDS[match[1]] ?? Number(match[1]);
  return Number.isFinite(value) && value > 0 && value <= 200
    ? value
    : undefined;
}

/** Counted pieces: one is one serving (Dg1). */
const PIECE_NOUNS =
  "cookies?|cupcakes?|sandwich(?:es)?|bars?|muffins?|rolls?|buns?|biscuits?|pieces?|slices?|squares?|truffles?|balls?";
const PIECES = new RegExp(
  `\\b${YIELD_NUMBER}${YIELD_RANGE}\\s+(?:[a-z-]+\\s+){0,3}?(?:${PIECE_NOUNS})\\b`,
);
/** "a dozen", "4 dozen", "3 to 4 dozen" (its low end); never the end of "1/2". */
const DOZEN = new RegExp(
  `(?<![\\d/.])(?:${YIELD_NUMBER}${YIELD_RANGE}|an?)\\s+dozen\\b`,
);
/** "1/2 dozen", "1 1/2 dozen". */
const DOZEN_FRACTION = /(?<![\d/.])(?:(\d+)\s+)?(\d+)\/(\d+)\s+dozen\b/;
const DOZEN_HALF = /\bhalf\s+(?:a\s+)?dozen\b/;

/**
 * Whole items and the servings one is taken to make (Dg1): an estimate, kept
 * in this one table. Source: the usual home-baking cutting charts (a standard
 * loaf cuts to 10 slices, a 9-inch pie or tart to 8, a layer cake to 12, a
 * casserole to 8, a quiche to 6); a "batch" is a guess of 8. Change the
 * numbers here.
 */
export const WHOLE_SERVINGS: readonly {
  pattern: RegExp;
  servings: number;
}[] = [
  { pattern: /\b(?:loaf|loaves)\b/, servings: 10 },
  { pattern: /\bpies?\b/, servings: 8 },
  { pattern: /\btarts?\b/, servings: 8 },
  { pattern: /\bcakes?\b/, servings: 12 },
  { pattern: /\bcasseroles?\b/, servings: 8 },
  { pattern: /\bquiches?\b/, servings: 6 },
  { pattern: /\bbatch(?:es)?\b/, servings: 8 },
];

/** A pan by its size (longer side first): a 9x13 cuts to 12, an 8x8 to 9. */
export const PAN_SERVINGS: Readonly<Record<string, number>> = {
  "13x9": 12,
  "9x9": 9,
  "8x8": 9,
};

const SIZE =
  /(\d+)\s*(?:x|×|by)\s*(\d+)(?:[- ]?(?:inch(?:es)?|in\b|"))?|\d+[- ]?(?:inch(?:es)?|in\b|")/g;

/** What a yield says it makes, and how many servings that counts as. */
export interface YieldReading {
  /** Servings the plan scales by. */
  count: number;
  /**
   * How it was read when the yield is not servings: "12 cookies, 1 a
   * serving", "1 9x13-inch pan, about 12 servings". Absent for servings.
   */
  how?: string;
  /** True when the count is an estimate (a whole item), not the yield's own. */
  estimate: boolean;
}

/**
 * A yield read as servings (Db11, amended by Dg1), in order:
 * 1. **Servings**: a number tied to servings, people, portions, slices or
 *    pieces, or after "serves" / "feeds", or a bare number.
 * 2. **Counted pieces**: "12 cookies", "24 bars": one piece is one serving;
 *    "N dozen" is N × 12.
 * 3. **Whole items**: "2 loaves", "One 9-inch pie", "1 9x13-inch pan": a
 *    per-kind estimate (`WHOLE_SERVINGS`, `PAN_SERVINGS`), marked as one. A
 *    pan counts only with a size it knows.
 * `undefined` when none reads, or for 0 or past 200.
 */
export function yieldReading(
  text: string | undefined,
): YieldReading | undefined {
  if (!text) return undefined;
  /* 58a: a stored yield's `<Multiplyable baseNumber="6" />` and emphasis
   * off first — "<M 6/> servings" read as nothing before. */
  const written = stripMarkup(text)
    .replace(/[*_`]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!written) return undefined;
  const folded = fold(written);
  const plain = folded
    .replace(/\(.*?\)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const sane = (n: number) => Number.isFinite(n) && n > 0 && n <= 200;
  const number = (word: string) => YIELD_NUMBER_WORDS[word] ?? Number(word);
  const piecesHow = `${written}, 1 a serving`;

  const servings = servingsCount(plain);
  if (servings !== undefined) return { count: servings, estimate: false };

  const fraction = plain.match(DOZEN_FRACTION);
  const dozen = fraction ? null : plain.match(DOZEN);
  const dozens = fraction
    ? Number(fraction[1] ?? 0) + Number(fraction[2]) / Number(fraction[3])
    : DOZEN_HALF.test(plain)
      ? 0.5
      : dozen
        ? dozen[1]
          ? number(dozen[1])
          : 1
        : undefined;
  if (dozens !== undefined) {
    const value = Math.round(dozens * 12);
    return sane(value)
      ? { count: value, how: piecesHow, estimate: false }
      : undefined;
  }
  const pieces = plain.match(PIECES);
  if (pieces) {
    const value = number(pieces[1]);
    return sane(value)
      ? { count: value, how: piecesHow, estimate: false }
      : undefined;
  }

  /* Whole items: sizes are read first, then dropped so "9-inch" is no count. */
  const sizes: string[] = [];
  const bare = folded
    .replace(SIZE, (_all, a?: string, b?: string) => {
      if (a && b) {
        sizes.push([Number(a), Number(b)].sort((x, y) => y - x).join("x"));
      }
      return " ";
    })
    .replace(/\(.*?\)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const quantity = (noun: RegExp): number | undefined => {
    const match = bare.match(
      new RegExp(
        `(?:\\b${YIELD_NUMBER}\\s+)?(?:[a-z-]+\\s+){0,2}?${noun.source}`,
      ),
    );
    if (!match) return undefined;
    return match[1] ? number(match[1]) : 1;
  };
  const whole = (qty: number, each: number): YieldReading | undefined => {
    /* "12 cakes", "24 cupcakes": a big count is pieces, not 12 x 12. */
    if (qty > 4) {
      return sane(qty)
        ? { count: qty, how: piecesHow, estimate: false }
        : undefined;
    }
    const value = qty * each;
    return sane(value)
      ? {
          count: value,
          how: `${written}, about ${value} servings`,
          estimate: true,
        }
      : undefined;
  };
  for (const kind of WHOLE_SERVINGS) {
    const qty = quantity(kind.pattern);
    if (qty !== undefined) return whole(qty, kind.servings);
  }
  const pans = quantity(/\b(?:pans?|dish(?:es)?)\b/);
  if (pans !== undefined) {
    const each = sizes.map((size) => PAN_SERVINGS[size]).find(Boolean);
    if (each) return whole(pans, each);
  }
  return undefined;
}

/**
 * Whether a yield was read as **counted pieces** ("36 cookies", "24 egg
 * rolls", "4 dozen", "12 cupcakes"): `yieldReading` says how it read it
 * (`how`) and the count is the yield's own, not an estimate. A whole item
 * ("one 9-inch pie", "a 9x13 pan", "1 loaf", "Makes 1 batch") is an
 * estimate, so not this: it cuts, and scales down like servings. "8
 * slices" and "24 pieces" read as servings, so not this either. The scale
 * rule never takes counted pieces under one batch (`servingsScale`'s
 * `pieces`, 68s); the export's baked `SuggestExtra.pieces` is this same
 * reading.
 */
export function countedPieces(reading: YieldReading | undefined): boolean {
  return reading?.how !== undefined && !reading.estimate;
}

/** A yield's count of servings (`yieldReading`'s `count`). */
export function yieldCount(text: string | undefined): number | undefined {
  return yieldReading(text)?.count;
}

// --- servings for the nutrition label (58a, D4) ------------------------------

/**
 * Calories one serving of each course is taken to hold (D4), for a recipe
 * with no yield to read: its total calories over this is its servings,
 * marked as an estimate. The first tag in this order that a recipe has
 * wins (bread, sauce and pizza are epic 33's course terms). A salad counts as a side, a sandwich as a main, and a drink whose
 * yield counts no drinks ("1 pitcher") at 150 (58a Da8). Change the
 * numbers here.
 */
export const COURSE_SERVING_KCAL: readonly {
  tag: string;
  kcal: number;
  /** "a main", "a side". */
  name: string;
}[] = [
  { tag: "dessert", kcal: 300, name: "a dessert" },
  { tag: "breakfast", kcal: 400, name: "a breakfast" },
  { tag: "snack", kcal: 200, name: "a snack" },
  { tag: "soup", kcal: 300, name: "a soup" },
  /* A slice of homemade bread, buttered: ~200 (Da8). */
  { tag: "bread", kcal: 200, name: "a slice" },
  { tag: "sauce", kcal: 80, name: "a sauce" },
  { tag: "pizza", kcal: 600, name: "a pizza serving" },
  { tag: "side", kcal: 200, name: "a side" },
  { tag: "salad", kcal: 200, name: "a side" },
  { tag: "sandwich", kcal: 550, name: "a main" },
  { tag: "main", kcal: 550, name: "a main" },
];

const DRINK_COURSE = { tag: "drink", kcal: 150, name: "a drink" };
/** With no course tag: a main's. */
const DEFAULT_COURSE = { tag: "main", kcal: 550, name: "a main" };

export interface Servings {
  count: number;
  /** "8 servings", "12 cookies, 1 a serving", "≈ 6 servings, worked out from 3,300 kcal at ~550 a main". */
  how: string;
  /** True when the count is worked out, not the yield's own (D4: shown ≈). */
  estimate: boolean;
  /** Worked out from the source page's own serving, not a course's usual calories. */
  fromPage?: true;
}

/**
 * The least share of a recipe's known grams that must be counted before its
 * calories say anything: under it a dish stays out of a plan's totals
 * (`PLAN_COVERAGE_MIN`) and its servings aren't counted by its page.
 */
export const COUNTED_COVERAGE_MIN = 0.6;

/**
 * 65c (f06): a page's serving under this many kcal is a piece (a dumpling,
 * a kofta, a slice of a sheet pizza), not a serving to divide a recipe by.
 */
export const PAGE_SERVING_KCAL_MIN = 150;

/**
 * 65c: the page's serving is one serving — none named, or "1 serving" /
 * "1 portion" / "1 bowl" — not a count of pieces ("2 rolls") or a weight
 * ("100 g"), which a recipe's own servings can't be measured by.
 */
export function servingSizeIsOne(size: string | undefined): boolean {
  if (!size || !size.trim()) return true;
  return /^(?:1|one|a)?\s*(?:serving|portion|plate|bowl|person)s?\b/i.test(
    fold(size).trim(),
  );
}

/** What a source page's label says of one serving (`Recipe.nutrition`). */
export interface PageServing {
  perServing?: { kcal?: number };
  servingSize?: string;
}

const thousands = (value: number) => Math.round(value).toLocaleString("en-US");

/**
 * How many servings a recipe makes (D4), one reader for the label and the
 * plan:
 * 1. a drink: its yield's drinks (`drinkYieldBase`; no yield is 1 drink);
 * 2. its yield, markup stripped (`yieldReading`: servings, pieces, dozens,
 *    or a whole item's estimate);
 * 3. none readable, and its source page's label (`page`) is of one serving
 *    of at least `PAGE_SERVING_KCAL_MIN`: its total calories over the
 *    page's, marked as an estimate (`fromPage`);
 * 4. else its total calories over a serving of its course
 *    (`COURSE_SERVING_KCAL`), at least 1, marked as an estimate — never
 *    stored unasked.
 * `totalKcal` is the whole recipe's; without it an unread yield is 1
 * serving, an estimate.
 */
export function servingsOf(
  recipe: {
    recipeYield?: string;
    tags?: readonly string[];
    drink?: unknown;
  },
  totalKcal?: number,
  page?: PageServing,
): Servings {
  const drink = isDrinkRecipe(recipe);
  if (drink) {
    const drinks = drinkYieldBase(recipe.recipeYield);
    if (drinks !== undefined) {
      return {
        count: drinks,
        how: `${drinks} ${drinks === 1 ? "drink" : "drinks"}`,
        estimate: false,
      };
    }
  }
  const reading = yieldReading(recipe.recipeYield);
  if (reading) {
    return {
      count: reading.count,
      how:
        reading.how ??
        `${reading.count} ${reading.count === 1 ? "serving" : "servings"}`,
      estimate: reading.estimate,
    };
  }
  const tags = new Set((recipe.tags ?? []).map((tag) => tag.toLowerCase()));
  const course = drink
    ? DRINK_COURSE
    : (COURSE_SERVING_KCAL.find((entry) => tags.has(entry.tag)) ??
      DEFAULT_COURSE);
  if (!totalKcal || !(totalKcal > 0)) {
    return {
      count: 1,
      how: "≈ 1 serving: no yield, and no calories to work one out from",
      estimate: true,
    };
  }
  const pageKcal = page?.perServing?.kcal ?? 0;
  if (
    pageKcal >= PAGE_SERVING_KCAL_MIN &&
    servingSizeIsOne(page?.servingSize)
  ) {
    /* Under half a page's serving, the lines are too far short to count by. */
    const count = Math.round(totalKcal / pageKcal);
    if (count >= 1) {
      return {
        count,
        how: `≈ ${count} ${count === 1 ? "serving" : "servings"}, worked out from ${thousands(totalKcal)} kcal at the source page's ${thousands(pageKcal)} a serving`,
        estimate: true,
        fromPage: true,
      };
    }
  }
  const count = Math.max(1, Math.round(totalKcal / course.kcal));
  return {
    count,
    how: `≈ ${count} ${count === 1 ? "serving" : "servings"}, worked out from ${thousands(totalKcal)} kcal at ~${course.kcal} ${course.name}`,
    estimate: true,
  };
}
