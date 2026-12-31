/**
 * What each ingredient line adds to a kitchen scale, for a prep group's
 * running weight (`docs/prep-groups.md`). Worked out where the page is made,
 * as "Show grams" is, so neither the gram bank nor the line reader ships to
 * the browser; `bowlWeight.ts` adds a group up there.
 *
 * Only a weight the recipe gives, or "Show grams"' own estimate. A count, a
 * pinch and "to taste" have none and are said to have none: an average egg
 * would put every later number out by an unknown amount.
 */
import type { BowlWeights, LineWeight } from "./bowlWeight";
import { densityOf, type GramsTable } from "./gramsBank";
import { parseAmount } from "./ingredientAmount";
import { readableLine } from "./ingredientNames";
import { lineGrams, storedGramsOf } from "./lineGrams";
import { liquidKind, pouredAmount } from "./liquids";
import type { NutritionTable } from "./nutritionBank";
import { gramsOfVolume } from "./shoppingMerges";
import { pluralWord, shoppingNameOf } from "./shoppingView";
import { bankGramsOf } from "./suggestGrams";

/** No weight per piece is wanted, so none is given to `lineGrams`. */
const NO_PIECES: NutritionTable = new Map();

const SPOON_RE = /\b(?:teaspoons?|tablespoons?|tsps?|tbsps?|tbs)\b/i;
const HEDGED_RE = /~|≈|\b(?:about|approx\w*|around|roughly)\b/i;
/** "200-250 g", "1 to 1 1/2 lb": one number is a guess between the two. */
const RANGE_RE =
  /\d\s*(?:g|kg|oz|lbs?)?\s*(?:-|–|—|\bto\b)\s*\d[\d\s./]*\s*(?:g|grams?|kg|oz|ounces?|lbs?|pounds?)\b/i;
/** What follows the first weight in grams: "(200 g) plus 2 tablespoons (25 g)". */
const AFTER_GRAMS_RE =
  /\d\s*(?:g|grams?|kg)\b\)?\s*[^,;]*?(?:\bplus\b|\band\b|\+)\s+(?=\d)(.*)$/i;
/** More that goes somewhere else: "plus 2 tablespoons for the pan". */
const ELSEWHERE_RE =
  /\b(?:for|extra|more|to (?:taste|serve|garnish|finish))\b/i;
/** A can's label weighs the liquid too. */
const DRAINED_RE = /\b(?:drain|rins)(?:e|ed)?\b/i;

/** The name in the line's own words: "eggs" and "sugar", not "egg" and "granulated sugar". */
function saidName(label: string, plain: string): string {
  const words = new Set(plain.toLowerCase().split(/[^\p{L}\p{N}]+/u));
  const said = label
    .split(" ")
    .flatMap(
      (word) => [pluralWord(word), word].find((form) => words.has(form)) ?? [],
    );
  return said.join(" ") || label;
}

/**
 * The grams a line gives, all of them; null when some of it has none ("1 cup
 * (200 g) plus 2 tablespoons sugar"), undefined when it gives no grams.
 */
function gramsGiven(stored: string, plain: string): number | null | undefined {
  const own = storedGramsOf(stored);
  const more = own && AFTER_GRAMS_RE.exec(plain)?.[1];
  if (!more || ELSEWHERE_RE.test(more)) return own;
  const second = /(\d+(?:\.\d+)?)\s*(?:g|grams?)\b/i.exec(more);
  return second ? own + Number(second[1]) : null;
}

/** One line's weight, unscaled; the name alone when it has none. */
export function lineWeight(stored: string, table: GramsTable): LineWeight {
  const plain = readableLine(stored);
  const { key, label } = shoppingNameOf(stored);
  const named: LineWeight = {
    ...(key.startsWith("text:") ? {} : { name: saidName(label, plain) }),
    ...(SPOON_RE.test(plain) ? { spoon: true } : {}),
    ...(/\bdivided\b/i.test(plain) ? { divided: true } : {}),
  };
  const loose = HEDGED_RE.test(plain) || RANGE_RE.test(plain);

  const own = gramsGiven(stored, plain);
  if (own === null) return named;
  if (own) {
    return {
      ...named,
      grams: own,
      from: "grams",
      ...(loose && { about: true }),
    };
  }

  /* An ounce of milk is poured, not weighed. */
  const amount = parseAmount(stored);
  if (amount && liquidKind(key)) {
    const density = densityOf(table, stored);
    const poured =
      density && gramsOfVolume(pouredAmount(amount, key), density.gramsPerCup);
    return poured ? { ...named, grams: poured, about: true } : named;
  }

  const read = lineGrams(stored, table, NO_PIECES);
  if ("grams" in read && read.how === "weight") {
    const packed = amount?.parts.some(({ family }) => family === "container");
    if (packed && DRAINED_RE.test(plain)) return named;
    return {
      ...named,
      grams: read.grams,
      from: "ounces",
      ...((loose || packed) && { about: true }),
    };
  }

  const bank = bankGramsOf(stored, table);
  return bank ? { ...named, grams: bank.grams, about: true } : named;
}

/**
 * Every line's weight by its words, and each side's of an "X or Y" line, so
 * the line shown finds its own. Words that aren't here (a swap, a plan's
 * fill-in) have no weight.
 */
export function bowlWeights(
  ingredients: readonly { ingredient: string; type?: string }[],
  either: readonly {
    lines: readonly { line: number; texts: readonly string[] }[];
  }[],
  table: GramsTable,
): BowlWeights {
  const weights: Record<string, LineWeight> = {};
  for (const { ingredient, type } of ingredients) {
    if (type !== "heading") weights[ingredient] = lineWeight(ingredient, table);
  }
  for (const { lines } of either) {
    for (const { line, texts } of lines) {
      for (const text of texts) weights[text] = lineWeight(text, table);
      /* Nothing picked: the first one's weight, and it may be the other. */
      const both = weights[ingredients[line]?.ingredient];
      if (both?.grams) both.about = true;
    }
  }
  return weights;
}
