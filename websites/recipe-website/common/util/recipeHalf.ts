/**
 * Whether a reading holds a whole recipe, or only half of one: the
 * ingredients with no steps, or the steps with no ingredients. Apart from
 * `pageBody.ts`, which reads the other half off the page, so that asking
 * loads no page parser. Pure and browser-safe.
 */
import type { Recipe } from "../controller/types";

/** A recipe's two halves, as its fields. */
export type BodyHalf = "ingredients" | "instructions";

/** "ingredients", "steps": a half as a person says it. */
export const HALF_WORDS: Record<BodyHalf, string> = {
  ingredients: "ingredients",
  instructions: "steps",
};

/** What `missingHalf` looks at. */
export type RecipeBody = Pick<
  Partial<Recipe>,
  "ingredients" | "instructions"
> & { partial?: boolean };

/**
 * The half `recipe` lacks when it has the other: `undefined` for a whole one,
 * for one with neither, and for a `partial` (a page with no recipe data).
 */
export function missingHalf(
  recipe: RecipeBody | undefined,
): BodyHalf | undefined {
  if (!recipe || recipe.partial) return undefined;
  const ingredients = (recipe.ingredients?.length ?? 0) > 0;
  const steps = (recipe.instructions?.length ?? 0) > 0;
  if (ingredients === steps) return undefined;
  return ingredients ? "instructions" : "ingredients";
}
