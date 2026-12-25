"use client";
import type { ReactNode } from "react";
import { useMultiplier } from "../Provider";
import { useUnits } from "../../Units";
import { scaledAmount } from "../../../../util/scaledAmount";
import { withCapturedLine } from "./capturedLine";

/**
 * An amount that scales with the multiplier.
 *
 * `unit="oz"` (27c) is added at render time by `markOunces`, never stored: an
 * amount that carries it renders its unit too, in the reader's unit mode —
 * `1 1/2 oz`, `45 ml`, or `2 parts` (ratios ignore the multiplier, since a
 * ratio does not scale). Without `unit` this renders exactly what it always
 * did.
 *
 * `children` is never written; it is the rest of the line when the tag starts
 * a list item or a quote (markdown-to-jsx ≥ 9.7, see `withCapturedLine`).
 */
export function Multiplyable({
  baseNumber,
  unit,
  children,
}: {
  baseNumber: string | number;
  unit?: string;
  children?: ReactNode;
}) {
  const [{ multiplier }] = useMultiplier();
  const { mode, base } = useUnits();
  return withCapturedLine(
    scaledAmount(baseNumber, unit, { multiplier, mode, base }),
    children,
  );
}
