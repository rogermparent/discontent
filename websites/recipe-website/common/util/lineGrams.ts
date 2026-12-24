/**
 * A line's grams, for the nutrition label (58a, D1): worked out when shown,
 * never written into the line. In order:
 *
 * 1. **stored** — the grams the line gives (`2 cups (<M 400/>g) brown
 *    sugar`, `200 g flour`);
 * 2. **volume** — cups, spoons or millilitres through the grams bank
 *    (`gramsBank.ts`), else through USDA's own cup weight for the food
 *    (the nutrition seed's `cup`, Da5);
 * 3. **weight** — ounces, pounds, grams, kilograms converted (oz 28.35 g,
 *    lb 453.6 g); a container with its size written ("1 (15-ounce) can")
 *    is its count times that size (Da6);
 * 4. **each** — a count through a per-piece weight from the nutrition
 *    bank: a size word the line names (large, medium, small, jumbo, or any
 *    word the food has a weight for: "clove", "wedge", "breast"), else the
 *    food's usual size (eggs are large, Da7), else medium, else its first
 *    whole piece. A container ("3 cloves", "2 sticks", "4 slices") by its
 *    unit.
 *
 * What it can't weigh says why: `as-needed` (a pinch, to taste),
 * `no-amount` (numbers it can't read), `no-weight` (an amount with no
 * way to grams: no density, no piece weight), `heading`.
 *
 * Pure, and safe in the browser.
 */
import {
  formatAmount,
  parseAmount,
  withoutSizes,
  type Amount,
} from "./ingredientAmount";
import { cupsOfVolume, gramsOfVolume } from "./shoppingMerges";
import { densityOf, type GramsTable } from "./gramsBank";
import {
  hasStoredGrams,
  pastedGrams,
  readLine,
  roundGrams,
} from "./suggestGrams";
import { plainLine } from "../components/Form/Ingredients/ingredientRows";
import { readableLine } from "./ingredientNames";
import {
  nutritionOf,
  type NutritionMatch,
  type NutritionTable,
} from "./nutritionBank";
import { fold } from "./fold";

export type LineGramsHow = "stored" | "volume" | "weight" | "each";
export type LineGramsStatus =
  "as-needed" | "no-amount" | "no-weight" | "heading";

export type LineGrams =
  | {
      grams: number;
      how: LineGramsHow;
      /** "213 g a cup × 2 cups (built in)", "2 large at 50 g". */
      why: string;
      /** 60c: weighed by the person's own weight for the kind counted. */
      yours?: true;
    }
  | { status: LineGramsStatus };

/** Grams in each weight unit (the brief's: oz 28.35, lb 453.6). */
export const GRAMS_PER_UNIT: Readonly<Record<string, number>> = {
  oz: 28.35,
  lb: 453.6,
  g: 1,
  kg: 1000,
};

const isWeight = (family: string) =>
  family === "us-weight" || family === "metric-weight";
const isVolume = (family: string) =>
  family === "us-volume" || family === "metric-volume";

/** The grams a stored line gives itself, or none. */
export function storedGramsOf(stored: string): number | undefined {
  /* "2 (400 g) cans": the grams are one can's, not the line's (Da12). */
  if (sizeBeforeContainer(plainLine(stored))) return undefined;
  const house =
    /\(\s*<Multiplyable\s+baseNumber="(\d+(?:\.\d+)?)"\s*\/>\s*(kg|g|grams?)\s*\)/i.exec(
      stored,
    );
  if (house) {
    const value = Number(house[1]);
    return /^k/i.test(house[2]) ? value * 1000 : value;
  }
  if (!hasStoredGrams(stored)) return undefined;
  return pastedGrams(plainLine(stored));
}

/**
 * Grams (or ounces) written between the count and a container word — "2
 * (400 g) cans", "2 x 400g tins", "3 (100 g) bars" — are one container's
 * size, so the line is the count times it (Da12).
 */
const CONTAINER_WORD_RE =
  /^(?:[a-z-]+\s+)?(?:cans?|tins?|jars?|bars?|packages?|packets?|pkgs?|bottles?|boxes|box|bags?|cartons?|tubs?|sticks?|blocks?|containers?|pouch(?:es)?|sleeves?|tubes?)\b/i;

function sizeBeforeContainer(plain: string): boolean {
  const match = CONTAINER_SIZE_RE.exec(plain);
  if (!match) return false;
  return (
    /^[\s\d./,x×-]*\(?\s*$/i.test(plain.slice(0, match.index)) &&
    CONTAINER_WORD_RE.test(
      plain.slice(match.index + match[0].length).replace(/^[\s)]+/, ""),
    )
  );
}

/** Size words a count may carry, the most specific first. */
const SIZE_WORDS = [
  "extra large",
  "jumbo",
  "large",
  "medium",
  "small",
  "extra small",
];

/** Piece words that are a part of one, never the whole: not a count's default. */
const PART_WORDS = new Set([
  "slice",
  "wedge",
  "strip",
  "ring",
  "pat",
  "package",
  "sprig",
  "leaf",
  "inch",
]);

function singular(word: string): string {
  if (/(?:lea|loa|hal)ves$/.test(word)) return word.replace(/ves$/, "f");
  if (/ies$/.test(word)) return word.replace(/ies$/, "y");
  if (/(?:ch|sh|ss|x)es$/.test(word)) return word.replace(/es$/, "");
  if (/oes$/.test(word)) return word.replace(/es$/, "");
  if (/[^s]s$/.test(word) && word.length > 3) return word.slice(0, -1);
  return word;
}

/**
 * The line's words, singular, lower case: what a size may be named by. Only
 * the name counts — up to the first comma, " - " or bracket — so a prep
 * note ("cut into wedges", "sliced into slices") never picks a weight (Da13).
 */
function lineWords(stored: string): string[] {
  const name = fold(readableLine(stored)).split(/,|\s[-–—]\s|\s\(/)[0];
  return name
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean)
    .map(singular);
}

/** Words that sit between the count and its unit: not the unit themselves. */
const BEFORE_UNIT = new Set([
  ...SIZE_WORDS.flatMap((size) => size.split(" ")),
  "a",
  "an",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "about",
  "half",
  "each",
  "x",
]);

/** One piece's weight for a count line, and the word it went by. */
function pieceWeight(
  stored: string,
  match: NutritionMatch,
): { word: string; grams: number } | undefined {
  const each = match.each;
  if (!each) return undefined;
  const words = lineWords(stored);
  const text = ` ${words.join(" ")} `;
  for (const size of SIZE_WORDS) {
    if (text.includes(` ${size} `) && each[size]) {
      return { word: size, grams: each[size] };
    }
  }
  /* A part ("wedge", "slice") counts only as the line's unit or its last word: "1 lime wedge". */
  const unit = words.find((word) => !BEFORE_UNIT.has(word));
  for (const word of words) {
    if (SIZE_WORDS.includes(word) || !each[word]) continue;
    if (
      PART_WORDS.has(word) &&
      word !== unit &&
      word !== words[words.length - 1]
    ) {
      continue;
    }
    return { word, grams: each[word] };
  }
  const usual = match.usual;
  if (usual && each[usual]) return { word: usual, grams: each[usual] };
  if (each.medium) return { word: "medium", grams: each.medium };
  const first = Object.keys(each).find((word) => !PART_WORDS.has(word));
  return first ? { word: first, grams: each[first] } : undefined;
}

/** "1 (15-ounce) can", "2 14.5 oz cans": the size of one container, in grams. */
const CONTAINER_SIZE_RE =
  /(\d+(?:\.\d+)?)\s*-?\s*(ounces?|oz|pounds?|lbs?|grams?|g|kg|kilograms?|millilit(?:er|re)s?|ml)\b(?!\s*(?:fl|fluid))/i;

function containerSize(stored: string): number | undefined {
  const plain = readableLine(stored);
  if (/\bfl(?:uid)?\.?\s*oz/i.test(plain)) return undefined;
  const match = CONTAINER_SIZE_RE.exec(plain);
  if (!match) return undefined;
  const value = Number(match[1]);
  const unit = match[2].toLowerCase();
  const per = unit.startsWith("k")
    ? 1000
    : /^(?:g|ml|milli)/.test(unit)
      ? 1
      : /^(?:lb|pound)/.test(unit)
        ? GRAMS_PER_UNIT.lb
        : GRAMS_PER_UNIT.oz;
  return value > 0 ? value * per : undefined;
}

/**
 * A range reads as its low end, as a yield does (Da11): "2-3 eggs" is 2.
 * `parseAmount` takes the high end (shopping buys enough), so the label
 * scales the parts back by low over high.
 */
const RANGE_RE =
  /^\s*(\d+(?:\.\d+)?(?:\s+\d+\/\d+)?|\d+\/\d+)\s*(?:-|–|—|to)\s*(\d+(?:\.\d+)?(?:\s+\d+\/\d+)?|\d+\/\d+)(?!\s*\/)/i;

function numberOf(text: string): number {
  const mixed = /^(\d+)\s+(\d+)\/(\d+)$/.exec(text);
  if (mixed) return Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]);
  const fraction = /^(\d+)\/(\d+)$/.exec(text);
  if (fraction) return Number(fraction[1]) / Number(fraction[2]);
  return Number(text);
}

/** Low end over high end of a leading range, else 1. */
function rangeScale(stored: string): number {
  const range = RANGE_RE.exec(readableLine(stored));
  if (!range) return 1;
  const low = numberOf(range[1]);
  const high = numberOf(range[2]);
  return low > 0 && high > low ? low / high : 1;
}

/** "(6 oz)" after a volume: what the measured amount weighs, in grams (Da14). */
const BRACKET_WEIGHT_RE =
  /\(\s*(\d+(?:\.\d+)?)\s*-?\s*(ounces?|oz|pounds?|lbs?)\s*\)(?!\s*fl)/i;

function bracketWeight(stored: string): number | undefined {
  const match = BRACKET_WEIGHT_RE.exec(readableLine(stored));
  if (!match) return undefined;
  const per = /^(?:lb|pound)/i.test(match[2])
    ? GRAMS_PER_UNIT.lb
    : GRAMS_PER_UNIT.oz;
  const grams = Number(match[1]) * per;
  return grams > 0 ? grams : undefined;
}

const gramsText = (grams: number) =>
  `${grams < 1 ? Math.round(grams * 10) / 10 : roundGrams(grams)} g`;
const perCupText = (grams: number) => `${Math.round(grams * 10) / 10} g a cup`;

function volumeGrams(
  stored: string,
  amount: Amount,
  gramsTable: GramsTable,
  match: NutritionMatch | undefined,
): LineGrams {
  const cups = cupsOfVolume(amount);
  /* 60c: a kind's own cup is the person's, for that kind: over the grams bank's. */
  if (match?.yourWeights?.cup && match.cup && cups !== undefined) {
    const grams = gramsOfVolume(amount, match.cup);
    if (grams !== undefined && grams > 0) {
      return {
        grams,
        how: "volume",
        why: `${perCupText(match.cup)} × ${formatAmount(amount)} (your weight)`,
        yours: true,
      };
    }
  }
  const density = densityOf(gramsTable, stored);
  if (density) {
    const grams = gramsOfVolume(amount, density.gramsPerCup);
    if (grams !== undefined && grams > 0) {
      return {
        grams,
        how: "volume",
        why: `${perCupText(density.gramsPerCup)} × ${formatAmount(amount)} (${density.origin === "built-in" ? "built in" : "yours"})`,
      };
    }
  }
  if (match?.cup && cups !== undefined) {
    const grams = gramsOfVolume(amount, match.cup);
    if (grams !== undefined && grams > 0) {
      return {
        grams,
        how: "volume",
        why: `${perCupText(match.cup)} × ${formatAmount(amount)} (USDA)`,
      };
    }
  }
  return { status: "no-weight" };
}

/**
 * The grams of one stored line (D1): stored, then volume, weight, or a
 * count. `heading` marks a stored heading (pass `heading`) or a line
 * `readLine` reads as none. Unrounded; `why` rounds for showing.
 */
export function lineGrams(
  stored: string,
  gramsTable: GramsTable,
  nutritionTable: NutritionTable,
  {
    heading = false,
    match,
  }: { heading?: boolean; match?: NutritionMatch } = {},
): LineGrams {
  const read = readLine(stored, heading);
  if (read.kind === "none") return { status: "heading" };
  const own = storedGramsOf(stored);
  if (own !== undefined && own > 0) {
    return {
      grams: own,
      how: "stored",
      why: `the line's own ${gramsText(own)}`,
    };
  }
  const amount = read.amount ?? parseAmount(stored);
  if (!amount) return { status: "no-amount" };
  const scale = rangeScale(stored);
  const parts = amount.parts
    .filter((part) => part.qty > 0)
    .map((part) => (scale === 1 ? part : { ...part, qty: part.qty * scale }));
  if (parts.length === 0) return { status: "as-needed" };
  const found = match ?? nutritionOf(nutritionTable, stored);

  /* A weight anywhere wins: it was weighed ("1 cup (8 oz) cream cheese"). */
  const weights = parts.filter((part) => isWeight(part.family));
  if (weights.length) {
    const grams = weights.reduce(
      (sum, part) => sum + part.qty * (GRAMS_PER_UNIT[part.unit] ?? 0),
      0,
    );
    if (grams > 0) {
      return {
        grams,
        how: "weight",
        why: `${formatAmount({ parts: weights })} is ${gramsText(grams)}`,
      };
    }
  }
  if (parts.every((part) => isVolume(part.family))) {
    /* "1 cup (6 oz) shredded cheddar": the bracket was weighed, so it wins. */
    const weighed = bracketWeight(stored);
    if (weighed !== undefined) {
      return {
        grams: weighed,
        how: "weight",
        why: `${formatAmount({ parts })} weighed ${gramsText(weighed)}`,
      };
    }
    return volumeGrams(stored, { parts }, gramsTable, found);
  }
  if (parts.some((part) => isVolume(part.family))) {
    return { status: "no-weight" };
  }

  /* Counts and containers. */
  let total = 0;
  const whys: string[] = [];
  let how: LineGramsHow = "each";
  let yours = false;
  /* 60c: " (your weight)" after a piece the person weighed for the kind. */
  const yourWord = (word: string) => {
    const own = found?.yourWeights?.each?.includes(word) === true;
    yours ||= own;
    return own ? " (your weight)" : "";
  };
  for (const part of parts) {
    if (part.family === "container") {
      const size = containerSize(stored);
      if (size) {
        total += part.qty * size;
        whys.push(
          `${formatAmount(withoutSizes({ parts: [part] }))} of ${gramsText(size)}`,
        );
        how = "weight";
        continue;
      }
      const grams = found?.each?.[part.unit];
      if (!grams) return { status: "no-weight" };
      total += part.qty * grams;
      whys.push(
        `${formatAmount(withoutSizes({ parts: [part] }))}, ${gramsText(grams)} each${yourWord(part.unit)}`,
      );
      continue;
    }
    const piece = found ? pieceWeight(stored, found) : undefined;
    if (!piece) return { status: "no-weight" };
    total += part.qty * piece.grams;
    whys.push(
      `${part.qty} × ${piece.word}, ${gramsText(piece.grams)} each${yourWord(piece.word)}`,
    );
  }
  return total > 0
    ? {
        grams: total,
        how,
        why: whys.join(" + "),
        ...(yours ? { yours: true as const } : {}),
      }
    : { status: "no-weight" };
}
