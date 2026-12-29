/**
 * A recipe's nutrition label (58a, D1–D4): the full label per serving,
 * worked out when shown from each line's grams (`lineGrams`) and the
 * nutrition bank (`nutritionBank.ts`), never stored in the recipe.
 *
 * **Which lines count.**
 * - On a recipe with alternatives (45e), the options `picks` choose — the
 *   first of each set when it names none, or "All" (59a; 58b counted only
 *   the first): the other options' lines are `choice-skipped`, as an `OR:`
 *   line is.
 * - A line that links another recipe (38d's sub-recipe form, `[pie
 *   crust](/recipe/…)`) is `linked`: named, not counted, since its
 *   nutrients are that recipe's (58a Da4).
 * - As-needed lines (salt to taste) are named, not counted (D3).
 * - A line with grams but no bank entry is `not-in-bank`; one the bank
 *   knows but no grams reach is `no-grams`, with why.
 *
 * **Coverage** (D3): `counted` of `of` lines (every ingredient line on the
 * path, headings and other options' lines aside), and `byWeight`, the
 * counted lines' share of the grams the recipe's lines are known to weigh
 * — a line with no grams can't be weighed into it.
 *
 * **Added sugars** (D2) aren't in USDA's data: a line whose key is a
 * sweetener (`isSweetenerKey`) has its sugars counted as added.
 *
 * **Rounding** as a label does (`roundLabel`): calories to 5 under 50 and
 * to 10 above, grams whole (to 0.5 under 5), milligrams whole. `exact`
 * keeps the unrounded sums for a planner to add up.
 *
 * Pure, and safe in the browser (but see `nutritionBank.ts` on the seed's
 * size).
 */
import type { Recipe } from "../controller/types";
import { cookPicks, shownPath, type Picks } from "./alternatives";
import { readChoices } from "./readChoices";
import { stripMarkup, stripOrLabel } from "./ingredientNames";
import { subRecipeLink } from "./shoppingLines";
import type { GramsTable } from "./gramsBank";
import {
  lineGrams,
  type LineGramsHow,
  type LineGramsStatus,
} from "./lineGrams";
import {
  NUTRIENTS,
  NUTRIENT_UNITS,
  nutritionOf,
  type Nutrient,
  type NutritionTable,
} from "./nutritionBank";
import { COUNTED_COVERAGE_MIN, servingsOf, type Servings } from "./servings";
import { roundGrams } from "./suggestGrams";
import { roundByUnit } from "./nutritionLabel";

/** The label: every nutrient, and added sugars (g). */
export type Label = Record<Nutrient, number> & { addedSugars: number };

export type LineStatus =
  | "counted"
  | "as-needed"
  | "no-grams"
  | "not-in-bank"
  | "heading"
  | "choice-skipped"
  | "linked";

export interface NutritionLine {
  /** Its place in the recipe's ingredients. */
  index: number;
  /** As a reader sees it, markup off. */
  text: string;
  /** The bank key it went by (a loose match's is the key found). */
  key?: string;
  /** Matched without its preparation or colour words (Da3). */
  loose?: boolean;
  grams?: number;
  how?: LineGramsHow;
  /** How the grams were worked out: "213 g a cup × 2 cups (built in)". */
  why?: string;
  status: LineStatus;
  /** For `no-grams`: no amount it can read, or no way from it to grams. */
  reason?: Exclude<LineGramsStatus, "heading" | "as-needed">;
  /** For `linked`: the recipe it links. */
  linked?: string;
  /** Its facts are the model's, not yet in the bank (≈ Model; 58b: `tables.pending`). */
  estimate?: boolean;
  /** Where its facts came from: "usda:173430", "usda:mix", "you", "model". */
  from?: string;
  /** Its sugars count as added (a sweetener). */
  added?: boolean;
  /** 59a: a counted line's own nutrients, unrounded (an option's share of the label). */
  amounts?: Label;
  /** 59a: counted as a plain name's kind ("butter" as unsalted), the choice or the line's own word. */
  plain?: { name: string; option: string; yours: boolean; named?: boolean };
  /** 60c: weighed by the person's own weight for that kind (its `why` says "your weight"). */
  yourWeight?: boolean;
}

export interface Coverage {
  /** Lines counted. */
  counted: number;
  /** Ingredient lines on the path. */
  of: number;
  /** The counted lines' share of the grams the recipe's lines are known to weigh, 0–1. */
  byWeight: number;
}

export interface RecipeNutrition {
  /** The whole recipe, rounded as a label. */
  total: Label;
  /** One serving, rounded as a label. */
  perServing: Label;
  /** Unrounded, for sums across a day (58e1). */
  exact: { total: Label; perServing: Label };
  servings: Servings;
  lines: NutritionLine[];
  coverage: Coverage;
  /** The keys whose sugars counted as added. */
  addedSugars: { keys: string[] };
}

/** Sweeteners by key, beyond any key naming a sugar or a syrup (D2). */
const SWEETENERS = new Set([
  "honey",
  "molasses",
  "agave nectar",
  "grenadine",
  "maple sugar",
]);

/**
 * A key whose sugars are added (D2): a sugar ("granulated sugar", "light
 * brown sugar", "cinnamon sugar"), a syrup ("maple syrup", "simple
 * syrup"), honey, molasses, agave, grenadine. Not "sugar snap pea".
 */
export function isSweetenerKey(key: string): boolean {
  if (SWEETENERS.has(key)) return true;
  if (/\bsugar snap\b/.test(key)) return false;
  return /\b(?:sugar|syrup)\b/.test(key);
}

const zeroLabel = (): Label =>
  Object.fromEntries(
    [...NUTRIENTS, "addedSugars"].map((key) => [key, 0]),
  ) as Label;

/** One value as a label prints it (`roundByUnit`, which the browser may import). */
export function roundLabel(
  nutrient: Nutrient | "addedSugars",
  value: number,
): number {
  return roundByUnit(
    nutrient === "addedSugars" ? "g" : NUTRIENT_UNITS[nutrient],
    value,
  );
}

function rounded(label: Label): Label {
  const out = zeroLabel();
  for (const key of Object.keys(label) as (keyof Label)[]) {
    out[key] = roundLabel(key, label[key]);
  }
  return out;
}

function divided(label: Label, by: number): Label {
  const out = zeroLabel();
  for (const key of Object.keys(label) as (keyof Label)[]) {
    out[key] = label[key] / by;
  }
  return out;
}

/**
 * The one path `picks` choose: each set's pick, its first option where it
 * names none or "All" (G2's default; one path is counted).
 */
function pathOf(
  recipe: Pick<Recipe, "ingredients" | "instructions">,
  picks?: Picks,
) {
  const choices = readChoices(recipe);
  if (choices.sets.length === 0) return undefined;
  return shownPath(choices, cookPicks(choices, picks));
}

export interface NutritionTables {
  grams: GramsTable;
  nutrition: NutritionTable;
  /**
   * 58b: keys whose facts in `nutrition` are the model's, laid over the
   * bank on the edit page and not saved to it yet: their lines are marked
   * `estimate` (≈ Model). An entry in the bank was kept by a click (D6),
   * whatever its `from`, so it is not an estimate.
   */
  pending?: ReadonlySet<string>;
}

/**
 * The label for `recipe` (see the module note): each line read, the
 * counted ones summed, divided by its servings (`servingsOf`, the chosen
 * options' yield first; with no yield, the source page's own serving, when
 * enough of the recipe is counted). `picks` choose among its alternatives
 * (59a); none is each set's first option.
 */
export function recipeNutrition(
  recipe: Pick<
    Recipe,
    "ingredients" | "instructions" | "recipeYield" | "tags" | "drink"
  > &
    Partial<Pick<Recipe, "nutrition">>,
  tables: NutritionTables,
  picks?: Picks,
): RecipeNutrition {
  const path = pathOf(recipe, picks);
  const total = zeroLabel();
  const lines: NutritionLine[] = [];
  const addedKeys = new Set<string>();
  let countedGrams = 0;
  let knownGrams = 0;

  (recipe.ingredients ?? []).forEach((line, index) => {
    const stored = line.ingredient ?? "";
    const text = stripMarkup(stored).replace(/\s+/g, " ").trim();
    const base = { index, text };
    if (line.type === "heading") {
      lines.push({ ...base, status: "heading" });
      return;
    }
    if (path && !path.lines[index]) {
      lines.push({ ...base, status: "choice-skipped" });
      return;
    }
    if (stripOrLabel(text) !== null) {
      lines.push({ ...base, status: "choice-skipped" });
      return;
    }
    const link = subRecipeLink(stored);
    if (link) {
      lines.push({ ...base, status: "linked", linked: link.slug });
      return;
    }
    const match = nutritionOf(tables.nutrition, stored);
    const weighed = lineGrams(stored, tables.grams, tables.nutrition, {
      match,
    });
    const keyed = match
      ? {
          key: match.key,
          ...(match.loose ? { loose: true } : {}),
          from: match.from,
          ...(tables.pending?.has(match.key) ? { estimate: true } : {}),
          ...(match.plain ? { plain: match.plain } : {}),
        }
      : {};
    if ("status" in weighed) {
      if (weighed.status === "heading") {
        lines.push({ ...base, status: "heading" });
      } else if (weighed.status === "as-needed") {
        lines.push({ ...base, ...keyed, status: "as-needed" });
      } else {
        lines.push({
          ...base,
          ...keyed,
          status: "no-grams",
          reason: weighed.status as "no-amount" | "no-weight",
        });
      }
      return;
    }
    const grams = weighed.grams;
    knownGrams += grams;
    const shown = {
      grams: roundGrams(grams),
      how: weighed.how,
      why: weighed.why,
      ...(weighed.yours ? { yourWeight: true } : {}),
    };
    if (!match) {
      lines.push({ ...base, ...shown, status: "not-in-bank" });
      return;
    }
    countedGrams += grams;
    const share = grams / 100;
    const amounts = zeroLabel();
    for (const nutrient of NUTRIENTS) {
      amounts[nutrient] = share * match.per100g[nutrient];
      total[nutrient] += amounts[nutrient];
    }
    const added = isSweetenerKey(match.key);
    if (added) {
      amounts.addedSugars = share * match.per100g.sugars;
      total.addedSugars += amounts.addedSugars;
      addedKeys.add(match.key);
    }
    lines.push({
      ...base,
      ...keyed,
      ...shown,
      status: "counted",
      ...(added ? { added: true } : {}),
      amounts,
    });
  });

  const counted = lines.filter((line) => line.status === "counted").length;
  const byWeight = knownGrams > 0 ? countedGrams / knownGrams : 0;
  let servings = servingsOf(
    {
      ...recipe,
      ...(path?.yield ? { recipeYield: path.yield } : {}),
    },
    total.kcal,
    counted > 0 && byWeight >= COUNTED_COVERAGE_MIN
      ? recipe.nutrition
      : undefined,
  );
  if (path && picks && servings.estimate && recipe.nutrition) {
    /* The page's label is of the recipe as written: a richer option makes a
     * richer serving, not more of them. */
    const asWritten = recipeNutrition(recipe, tables).servings;
    if (asWritten.fromPage) servings = asWritten;
  }
  const perServing = divided(total, servings.count);
  const of = lines.filter(
    (line) => line.status !== "heading" && line.status !== "choice-skipped",
  ).length;
  return {
    total: rounded(total),
    perServing: rounded(perServing),
    exact: { total, perServing },
    servings,
    lines,
    coverage: {
      counted,
      of,
      byWeight,
    },
    addedSugars: { keys: [...addedKeys].sort() },
  };
}
