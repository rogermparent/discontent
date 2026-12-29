/**
 * The USDA's number for a piece of meat, in words, and the chart it is from.
 * Apart from `doneTemps.ts`, which finds the step, so the page's scripts carry
 * the words and not the matching.
 */

/**
 * "USDA Recommended Safe Minimum Internal Temperatures", page 22 of the
 * USDA's "Food Safety: A Need-to-Know Guide for Those at Risk", slightly
 * revised March 2025. Read 25 December 2026, and the same in its "Kitchen
 * Companion" (page 19), which gives the Celsius.
 */
export const DONE_SOURCE = {
  name: "USDA temperature chart",
  href: "https://www.fsis.usda.gov/sites/default/files/media_file/2021-04/at-risk-booklet.pdf",
} as const;

export type DoneKind = "poultry" | "ground" | "cut" | "fish";

export interface DoneTemp {
  /** Degrees inside, by a food thermometer. */
  f: number;
  c: number;
  /** Minutes to rest once off the heat: part of the USDA's number. */
  rest?: number;
}

/** One piece of meat or fish, on the step it finishes cooking in. */
export interface DoneWhen {
  /** As its line names it: "chicken thighs", "flank steak". */
  food: string;
  kind: DoneKind;
  temp: DoneTemp;
  /** The recipe's own temperature for it. */
  page?: {
    /** "130°F", "125–130°F". */
    text: string;
    /** It is under the USDA's. */
    lower: boolean;
  };
}

const restWords = ({ rest }: DoneTemp) =>
  rest ? `, then ${rest} minutes’ rest` : "";

/**
 * The note as one sentence: "USDA says 165°F inside for chicken thighs."
 * Always the USDA's word, beside the recipe's own where they differ.
 */
export function doneWords({ food, temp, page }: DoneWhen): string {
  const celsius = page?.text.endsWith("C") ?? false;
  const degrees = celsius ? `${temp.c}°C` : `${temp.f}°F`;
  if (page?.lower) {
    return `This recipe says ${page.text} for the ${food}. USDA says ${degrees} inside${restWords(temp)}.`;
  }
  return `USDA says ${degrees} inside for ${food}${restWords(temp)}.`;
}
