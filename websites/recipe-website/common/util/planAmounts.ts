/**
 * A nutrient amount in words (58e1): "1,610 kcal", "92 g protein", "2,450
 * mg sodium". Its own small module so the plan page (a client component)
 * can say a day's totals without pulling the planner (`planDays.ts`) into
 * the browser's bundle.
 *
 * Pure, and safe in the browser.
 */
import type { Nutrient } from "./nutritionBank";

/** What a target counts: 58a's label keys (added sugars included). */
export type PlanNutrient = Nutrient | "addedSugars";

const thousands = (value: number) => Math.round(value).toLocaleString("en-US");

const NAMES: Record<PlanNutrient, string> = {
  kcal: "",
  fat: "fat",
  satFat: "saturated fat",
  cholesterol: "cholesterol",
  sodium: "sodium",
  carbs: "carbohydrate",
  fiber: "fiber",
  sugars: "sugars",
  addedSugars: "added sugars",
  protein: "protein",
  potassium: "potassium",
  calcium: "calcium",
  iron: "iron",
};

const MILLIGRAMS = new Set<PlanNutrient>([
  "cholesterol",
  "sodium",
  "potassium",
  "calcium",
  "iron",
]);

/** "1,610 kcal", "92 g protein", "2,450 mg sodium". */
export function amountWords(nutrient: PlanNutrient, value: number): string {
  const unit =
    nutrient === "kcal" ? "kcal" : MILLIGRAMS.has(nutrient) ? "mg" : "g";
  const shown =
    nutrient === "iron"
      ? String(Math.round(value * 10) / 10)
      : thousands(value);
  return `${shown} ${unit}${NAMES[nutrient] ? ` ${NAMES[nutrient]}` : ""}`;
}
