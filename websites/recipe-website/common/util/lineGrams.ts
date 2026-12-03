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
import { formatAmount, parseAmount, type Amount } from "./ingredientAmount";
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

/** The line's words, singular, lower case: what a size may be named by. */
function lineWords(stored: string): string[] {
  return fold(readableLine(stored))
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean)
    .map(singular);
}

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
  for (const word of words) {
    if (!SIZE_WORDS.includes(word) && each[word]) {
      return { word, grams: each[word] };
    }
  }
  const usual = match.usual;
  if (usual && each[usual]) return { word: usual, grams: each[usual] };
  if (each.medium) return { word: "medium", grams: each.medium };
  const first = Object.keys(each).find((word) => !PART_WORDS.has(word));
  return first ? { word: first, grams: each[first] } : undefined;
}

/** "1 (15-ounce) can", "2 14.5 oz cans": the size of one container, in grams. */
const CONTAINER_SIZE_RE =
  /(\d+(?:\.\d+)?)\s*-?\s*(ounces?|oz|pounds?|lbs?|grams?|g|kg|kilograms?)\b(?!\s*(?:fl|fluid))/i;

function containerSize(stored: string): number | undefined {
  const plain = readableLine(stored);
  if (/\bfl(?:uid)?\.?\s*oz/i.test(plain)) return undefined;
  const match = CONTAINER_SIZE_RE.exec(plain);
  if (!match) return undefined;
  const value = Number(match[1]);
  const unit = match[2].toLowerCase();
  const per = unit.startsWith("k")
    ? 1000
    : unit.startsWith("g")
      ? 1
      : /^(?:lb|pound)/.test(unit)
        ? GRAMS_PER_UNIT.lb
        : GRAMS_PER_UNIT.oz;
  return value > 0 ? value * per : undefined;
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
  const parts = amount.parts.filter((part) => part.qty > 0);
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
    return volumeGrams(stored, { parts }, gramsTable, found);
  }
  if (parts.some((part) => isVolume(part.family))) {
    return { status: "no-weight" };
  }

  /* Counts and containers. */
  let total = 0;
  const whys: string[] = [];
  let how: LineGramsHow = "each";
  for (const part of parts) {
    if (part.family === "container") {
      const size = containerSize(stored);
      if (size) {
        total += part.qty * size;
        whys.push(`${formatAmount({ parts: [part] })} of ${gramsText(size)}`);
        how = "weight";
        continue;
      }
      const grams = found?.each?.[part.unit];
      if (!grams) return { status: "no-weight" };
      total += part.qty * grams;
      whys.push(`${formatAmount({ parts: [part] })}, ${gramsText(grams)} each`);
      continue;
    }
    const piece = found ? pieceWeight(stored, found) : undefined;
    if (!piece) return { status: "no-weight" };
    total += part.qty * piece.grams;
    whys.push(`${part.qty} × ${piece.word}, ${gramsText(piece.grams)} each`);
  }
  return total > 0
    ? { grams: total, how, why: whys.join(" + ") }
    : { status: "no-weight" };
}
