/**
 * "What I have" beside the scaler: how much of a recipe one ingredient makes.
 * The lines are read on the server (`scaleHelp.ts`); this is the browser's
 * part, so the ingredient reader never ships with it.
 *
 * The scale is the largest usual one that doesn't ask for more than there is,
 * or for a twentieth more at most: 1.9 lb is enough for a recipe's 2.
 */
import Fraction from "fraction.js";
import { formatScale } from "./scale";

/** An ingredient line with an amount to scale by. */
export interface HaveLine {
  /** Its place in the recipe's list. */
  line: number;
  /** As the recipe has it, plain: "2 lb chicken thighs". */
  text: string;
  qty: number;
  /** `ingredientAmount`'s unit: "lb", "cup", "can"; "" for a count. */
  unit: string;
  kind: "volume" | "weight" | "count";
  /** The line's grams, where it is measured by volume and they are known. */
  grams?: number;
}

/** Millilitres, and grams. */
const VOLUME: Readonly<Record<string, number>> = {
  cup: 236.588,
  tbsp: 14.787,
  tsp: 4.929,
  "fl oz": 29.574,
  pint: 473.176,
  quart: 946.353,
  gallon: 3785.41,
  ml: 1,
  cl: 10,
  dl: 100,
  l: 1000,
};
const WEIGHT: Readonly<Record<string, number>> = {
  lb: 453.592,
  oz: 28.35,
  g: 1,
  kg: 1000,
};
const VOLUME_CHOICES = ["cup", "tbsp", "tsp", "fl oz", "ml", "l"];
const WEIGHT_CHOICES = ["lb", "oz", "g", "kg"];

/** The units an amount of this can be given in, the recipe's own first. */
export function haveUnits(line: HaveLine): string[] {
  const own =
    line.kind === "volume"
      ? [...VOLUME_CHOICES, ...(line.grams ? WEIGHT_CHOICES : [])]
      : line.kind === "weight"
        ? WEIGHT_CHOICES
        : [];
  return [...new Set([line.unit, ...own])];
}

const ABBREVIATED = new Set(["tbsp", "tsp", "fl oz", "ml", "cl", "dl", "l"]);

/** "cups", "bunches"; "lb" and "tbsp" stay as they are. */
export function unitText(unit: string, qty: number): string {
  return qty <= 1 || !unit || ABBREVIATED.has(unit) || WEIGHT[unit]
    ? unit
    : `${unit}${/(?:ch|x)$/.test(unit) ? "es" : "s"}`;
}

/** What the line asks for, in `unit`. */
function neededIn(line: HaveLine, unit: string): number | undefined {
  if (unit === line.unit) return line.qty;
  if (line.kind === "volume" && VOLUME[unit]) {
    return (line.qty * VOLUME[line.unit]) / VOLUME[unit];
  }
  if (line.kind === "weight" && WEIGHT[unit]) {
    return (line.qty * WEIGHT[line.unit]) / WEIGHT[unit];
  }
  return line.grams && WEIGHT[unit] ? line.grams / WEIGHT[unit] : undefined;
}

const GLYPHS: Readonly<Record<string, string>> = {
  "½": "1/2",
  "⅓": "1/3",
  "⅔": "2/3",
  "¼": "1/4",
  "¾": "3/4",
  "⅛": "1/8",
  "⅜": "3/8",
  "⅝": "5/8",
  "⅞": "7/8",
};

/** A typed amount: "1½", "1 1/2", "1.5", "1,5". */
export function typedAmount(text: string): number | undefined {
  const plain = text
    .replace(/[½⅓⅔¼¾⅛⅜⅝⅞]/g, (glyph) => ` ${GLYPHS[glyph]}`)
    .replace(/^(\s*\d+),(\d{3})\s*$/, "$1$2")
    .replace(",", ".")
    .replace(/\s+/g, " ")
    .trim();
  try {
    const value = plain ? new Fraction(plain).valueOf() : 0;
    return value > 0 ? value : undefined;
  } catch {
    return undefined;
  }
}

const SCALES = [
  ...["1/8", "1/6", "1/4", "1/3", "1/2", "2/3", "3/4", "7/8", "1"].map(
    (each) => new Fraction(each),
  ),
  ...Array.from({ length: 36 }, (_, i) => new Fraction(i + 5, 4)),
];
/** How much more than there is the scale may ask for. */
const NEAR = 1.05;

/** "1½", "0.35", "350": an amount as the panel says it. */
export function amountText(value: number): string {
  if (value >= 20) return String(Math.round(value));
  const near = new Fraction(Math.round(value * 24), 24);
  const text =
    near.valueOf() > 0 && Math.abs(near.valueOf() / value - 1) < 0.02
      ? formatScale(near)
      : formatScale(new Fraction(Math.round(value * 100), 100));
  return text.replace("×", "");
}

export interface HaveFit {
  scale: Fraction;
  /** What that takes, in the unit it was given in. */
  uses: number;
  /** What is over; 0 when it takes all of it, or a touch more. */
  left: number;
  /** It asks for a touch more than there is. */
  short: boolean;
}

/** The scale `qty` of a line allows; undefined under an eighth of the recipe. */
export function fitHave(
  line: HaveLine,
  qty: number,
  unit: string,
): HaveFit | undefined {
  const needed = neededIn(line, unit);
  if (!needed || !(qty > 0)) return undefined;
  const scale = SCALES.findLast(
    (each) => each.valueOf() * needed <= qty * NEAR,
  );
  if (!scale) return undefined;
  const uses = scale.valueOf() * needed;
  return {
    scale,
    uses,
    left: uses < qty * 0.98 ? qty - uses : 0,
    short: uses > qty * 1.005,
  };
}
