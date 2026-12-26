/**
 * What the scaler's "My pan" and "What I have" need of a recipe, worked out
 * where the page is rendered: its pan (`pans.ts`) and the lines with an
 * amount to scale by. A drink has neither; its scaler counts drinks.
 */
import type { Recipe } from "../controller/types";
import type { HaveLine } from "./haveScale";
import { parseAmount } from "./ingredientAmount";
import { storedGramsOf } from "./lineGrams";
import { recipePans, type RecipePans } from "./pans";
import { stepPlainText } from "./stepPlainText";

export interface ScaleHelp {
  pans: RecipePans;
  lines: HaveLine[];
  /** What goes in the pan, as a sentence starts: "The batter", "It". */
  food: string;
}

const KINDS = {
  "us-volume": "volume",
  "metric-volume": "volume",
  "us-weight": "weight",
  "metric-weight": "weight",
  count: "count",
  container: "count",
} as const;

/** `grams`: each line's grams from the bank, as "Show grams" has them. */
export function scaleHelpOf(
  recipe: Pick<Recipe, "ingredients" | "instructions" | "recipeYield">,
  grams: readonly (number | null | undefined)[] = [],
): ScaleHelp | undefined {
  const steps = (recipe.instructions ?? [])
    .flatMap((entry) =>
      "instructions" in entry ? (entry.instructions ?? []) : [entry],
    )
    .map(({ text }) => stepPlainText(text));
  const lines = (recipe.ingredients ?? []).flatMap(
    ({ ingredient, type }, line): HaveLine[] => {
      /* Only what the scaler changes: an amount in a scaling tag. */
      if (type === "heading" || !ingredient.includes("<Multiplyable")) {
        return [];
      }
      const parts = parseAmount(ingredient)?.parts ?? [];
      if (parts.length !== 1 || !(parts[0].qty > 0)) return [];
      const [{ qty, unit, family }] = parts;
      const kind = KINDS[family];
      const weighs =
        kind === "volume"
          ? (storedGramsOf(ingredient) ?? grams[line] ?? undefined)
          : undefined;
      return [
        {
          line,
          text: stepPlainText(ingredient),
          qty,
          unit,
          kind,
          ...(weighs ? { grams: weighs } : {}),
        },
      ];
    },
  );
  if (lines.length === 0) return undefined;
  return {
    pans: recipePans(steps, stepPlainText(recipe.recipeYield)),
    lines,
    food: steps.some((step) => /\bbatter\b/i.test(step)) ? "The batter" : "It",
  };
}
