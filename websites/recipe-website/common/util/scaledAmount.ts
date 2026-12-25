import Fraction from "fraction.js";
import {
  formatOunces,
  formatParts,
  ouncesToMl,
  type UnitMode,
} from "./barUnits";

/** The scale and units the reader has set. */
export interface AmountView {
  multiplier?: Fraction;
  mode?: UnitMode;
  /** The smallest ounce amount: "1 part". */
  base?: Fraction;
}

function readFraction(quantity: string | number | undefined) {
  if (quantity) {
    try {
      return new Fraction(quantity);
    } catch {
      console.error(`Given quantity ${quantity} couldn't be parsed!`);
    }
  }
  return undefined;
}

/**
 * One stored amount as the reader sees it: scaled, and in their unit where
 * `markOunces` gave it one. What `Multiplyable` draws, and what a recipe sent
 * as text says.
 */
export function scaledAmount(
  baseNumber: string | number,
  unit: string | undefined,
  { multiplier, mode = "oz", base }: AmountView,
): string {
  const fraction = readFraction(baseNumber);
  if (!fraction) return String(baseNumber);
  if (unit === "oz") {
    if (mode === "parts" && base) return formatParts(fraction, base);
    if (mode === "ml") {
      return `${ouncesToMl(multiplier ? multiplier.mul(fraction) : fraction)} ml`;
    }
  }
  let shown = String(baseNumber);
  if (multiplier) {
    const scaled = multiplier.mul(fraction).simplify(0.01);
    shown =
      typeof baseNumber === "string" && baseNumber.includes(".")
        ? scaled.round(3).toString()
        : formatOunces(scaled);
  }
  /* oz mode: the number, with the unit `markOunces` moved in beside it. */
  return unit === "oz" ? `${shown} oz` : shown;
}
