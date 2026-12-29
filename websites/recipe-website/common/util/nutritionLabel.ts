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
  /** 59a: what its plain name was counted as: "plain “butter” is salted (built in)". */
  plain?: string;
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
   * The row keys the page gave as a bound, "<1 g" (59b): the value is half
   * the bound, and the column shows the bound as the page wrote it.
   */
  lessThan?: string[];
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
    /** Worked out from the page's own serving: the two calories are close by that. */
    fromPage?: true;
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
  /**
   * A recipe with alternatives: this label is counted with each set's
   * first option (the server's default path; `choices` has the others).
   */
  firstOptions: boolean;
  lines: NutritionPanelLine[];
  /** The page's own label, when the recipe was imported with one (58c). */
  page?: NutritionPagePanel;
  /**
   * 59a (Roger's b02): a recipe with alternatives, the label on each path
   * of picks, so the panel follows the reader's pick and compares the
   * options without the seed.
   */
  choices?: NutritionChoicesData;
}

/** The nutrients "Compare options" shows: calories and the three macros. */
export const COMPARE_NUTRIENTS = ["kcal", "protein", "fat", "carbs"] as const;
export type CompareNutrient = (typeof COMPARE_NUTRIENTS)[number];

/** One option's own lines, a serving's worth on its path (59a). */
export interface NutritionOptionShare {
  /** Per serving, rounded as a label: kcal, protein, fat, carbs. */
  perServing: Record<CompareNutrient, number>;
  /** Its lines counted, of its ingredient lines. */
  counted: number;
  of: number;
}

/** The label on one path of picks (59a): what changes with the pick. */
export interface NutritionPathLabel {
  servings: NutritionPanelData["servings"];
  /** By row key: one serving, rounded as a label. */
  perServing: Record<string, number>;
  /** By row key: the whole recipe at 1×, unrounded. */
  total: Record<string, number>;
  coverage: NutritionPanelData["coverage"];
  addedFrom: string[];
  modelEstimate: boolean;
  /** The 1-based lines on this path, for "How this was worked out". */
  lines: number[];
  /** The page label's calorie comparison against this path's (58c). */
  pageCompare?: NutritionPagePanel["compare"];
  /** By set key: the picked option's own share. */
  options: Record<string, NutritionOptionShare>;
}

/** A recipe's sets of alternatives as the panel needs them, and the label on each path. */
export interface NutritionChoicesData {
  sets: {
    key: string;
    label: string;
    options: { slug: string; label: string }[];
  }[];
  /** By `nutritionPathKey`. */
  paths: Record<string, NutritionPathLabel>;
  /**
   * Every combination of picks is worked out. When there are too many
   * (`NUTRITION_PATHS_MAX`), each set's options are, with the other sets on
   * their first option.
   */
  every: boolean;
  /** The lines on no default path's details, so another path can show them. */
  lines: NutritionPanelLine[];
}

/** The most paths a recipe's panel carries (59a): past it, one set at a time. */
export const NUTRITION_PATHS_MAX = 32;

/**
 * A path's key: each set's pick, its first option where the pick is none,
 * "All" or not one of its options (one path is counted, G2).
 */
export function nutritionPathKey(
  sets: NutritionChoicesData["sets"],
  picks: Readonly<Record<string, string>> = {},
): string {
  return sets
    .map((set) => {
      const pick = picks[set.key];
      const slug = set.options.some((option) => option.slug === pick)
        ? pick
        : set.options[0].slug;
      return `${set.key}=${slug}`;
    })
    .join("&");
}

/**
 * The path "Compare options" reads a row's label from (59a): `optionSlug` of
 * set `setKey`, the other sets as picked. Past the combination cap that
 * path may not be worked out; the row then reads the option with the other
 * sets on their first option, and `onFirstOptions` says so only when that
 * differs from what the reader picked (so the panel can say it).
 */
export function comparePathOf(
  choices: Pick<NutritionChoicesData, "sets" | "paths">,
  picks: Readonly<Record<string, string>> | undefined,
  setKey: string,
  optionSlug: string,
): { path?: NutritionPathLabel; onFirstOptions: boolean } {
  const asPicked = nutritionPathKey(choices.sets, {
    ...picks,
    [setKey]: optionSlug,
  });
  const found = choices.paths[asPicked];
  if (found) return { path: found, onFirstOptions: false };
  const alone = nutritionPathKey(choices.sets, { [setKey]: optionSlug });
  const path = choices.paths[alone];
  return { path, onFirstOptions: !!path && alone !== asPicked };
}

/**
 * The panel's data on the path `picks` choose (59a): the rows, servings,
 * coverage and details of that path, from `data.choices`. The default
 * path, or a recipe without choices, is `data` itself; a path not worked
 * out (too many combinations) is `undefined`.
 */
export function panelForPicks(
  data: NutritionPanelData,
  picks: Readonly<Record<string, string>> | undefined,
): NutritionPanelData | undefined {
  const choices = data.choices;
  if (!choices) return data;
  const key = nutritionPathKey(choices.sets, picks);
  if (key === nutritionPathKey(choices.sets)) return data;
  const path = choices.paths[key];
  if (!path) return undefined;
  const shown = new Set(path.lines);
  const lines = [...data.lines, ...choices.lines]
    .filter((line) => shown.has(line.line))
    .sort((a, b) => a.line - b.line);
  const page = data.page;
  return {
    ...data,
    servings: path.servings,
    rows: data.rows.map((row) => ({
      ...row,
      perServing: path.perServing[row.key] ?? 0,
      total: path.total[row.key] ?? 0,
    })),
    coverage: path.coverage,
    addedFrom: path.addedFrom,
    modelEstimate: path.modelEstimate,
    firstOptions: false,
    lines,
    ...(page
      ? {
          page: {
            ...(page.servingSize ? { servingSize: page.servingSize } : {}),
            values: page.values,
            ...(page.lessThan ? { lessThan: page.lessThan } : {}),
            ...(path.pageCompare ? { compare: path.pageCompare } : {}),
          },
        }
      : {}),
  };
}

/** "1 serving", "6 drinks". */
export function countOf(count: number, noun: "serving" | "drink"): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}
