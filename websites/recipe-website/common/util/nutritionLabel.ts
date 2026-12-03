/**
 * The Nutrition panel's data (58b): what the recipe page and the edit page
 * show, worked out on the server (`nutritionPanel.ts`) and handed to a
 * client component as plain numbers and words.
 *
 * **Seed-free.** Nothing here imports the nutrition bank or its ~127 KB
 * USDA seed, so a client component may import this module (its types and
 * `roundByUnit`) without shipping the seed to the browser.
 */

/** A label's units. */
export type LabelUnit = "kcal" | "g" | "mg";

/**
 * One value as a label prints it (58a's `roundLabel`, by unit): calories
 * to 5 under 50 and to 10 above, grams whole (to 0.5 under 5), milligrams
 * whole.
 */
export function roundByUnit(unit: LabelUnit, value: number): number {
  if (!(value > 0)) return 0;
  if (unit === "kcal") {
    if (value < 5) return 0;
    return value <= 50
      ? Math.round(value / 5) * 5
      : Math.round(value / 10) * 10;
  }
  if (unit === "g") {
    if (value < 0.5) return 0;
    return value < 5 ? Math.round(value * 2) / 2 : Math.round(value);
  }
  return Math.round(value);
}

/** One row of the label, in label order. */
export interface NutritionPanelRow {
  /** The nutrient (`kcal`, `satFat`…, or `addedSugars`). */
  key: string;
  label: string;
  unit: LabelUnit;
  /** Under its parent: saturated fat under fat; fibre and sugars under carbohydrate. */
  indent?: boolean;
  /** One serving, rounded as a label. */
  perServing: number;
  /** The whole recipe at 1×, unrounded: the page scales it, then rounds. */
  total: number;
}

/** How a line's grams were found, as the details say it. */
export type PanelLineHow = "stored" | "volume" | "weight" | "each";

/** One ingredient line in "How this was worked out". */
export interface NutritionPanelLine {
  /** 1-based, as a person counts. */
  line: number;
  text: string;
  status: "counted" | "as-needed" | "no-grams" | "not-in-bank" | "linked";
  /** "counted", "not in the bank", "to taste: not counted"… */
  statusText: string;
  grams?: number;
  how?: PanelLineHow;
  /** "213 g a cup × 2 cups (built in)", "2 × large, 50 g each". */
  why?: string;
  /** The bank key its nutrients came from. */
  key?: string;
  /** Matched without its preparation or colour words (58a Da3). */
  loose?: boolean;
  /** Weighed by a house estimate of one piece (58a Da7), not USDA's. */
  house?: boolean;
  /** The model's values, not yet in the bank (≈ Model). */
  estimate?: boolean;
  /** Where its nutrients came from: "USDA", "yours", "the model's, kept". */
  source?: string;
  /** Its sugars counted as added (a sweetener). */
  added?: boolean;
}

/** A line the label couldn't count, and why in a few words. */
export interface NotCounted {
  text: string;
  /** "no grams", "not in the bank", "a linked recipe"; none for "to taste". */
  why?: string;
}

/**
 * The source page's own label beside the worked-out one (58c): numbers
 * and words only, as the rest of the panel.
 */
export interface NutritionPagePanel {
  /** The page's own words for a serving ("1 piece (70g)"). */
  servingSize?: string;
  /** Per serving as the page states it, by row key (`kcal`, `fat`…); a nutrient it didn't state is absent. */
  values: Record<string, number>;
  /**
   * Calories a serving, the page's against the worked-out label's. None
   * when either side has none to compare.
   */
  compare?: {
    page: number;
    worked: number;
    /** A whole percent of the page's, the size of the gap. */
    percent: number;
    /** The worked-out label is the higher. */
    higher: boolean;
    /** More than 25% apart (Dc6): said, never settled for one. */
    differs: boolean;
  };
}

export interface NutritionPanelData {
  /** "serving", or "drink" on a drink. */
  noun: "serving" | "drink";
  servings: {
    count: number;
    /** "8 servings", "≈ 6 servings, worked out from 3,300 kcal at ~550 a main". */
    how: string;
    /** Worked out, not the yield's own (D4): the per-serving values are ≈. */
    estimate: boolean;
  };
  rows: NutritionPanelRow[];
  coverage: {
    counted: number;
    of: number;
    /** The counted lines' share of the known grams, a whole percent (rounded down). */
    percent: number;
    /** "From 14 of 16 lines (97% by weight)." */
    text: string;
    notCounted: NotCounted[];
  };
  /** The sweeteners whose sugars counted as added. */
  addedFrom: string[];
  /** Some line's values are the model's, not yet in the bank. */
  modelEstimate: boolean;
  /** A recipe with alternatives: counted with each set's first option. */
  firstOptions: boolean;
  lines: NutritionPanelLine[];
  /** The page's own label, when the recipe was imported with one (58c). */
  page?: NutritionPagePanel;
}

/** "1 serving", "6 drinks". */
export function countOf(count: number, noun: "serving" | "drink"): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}
