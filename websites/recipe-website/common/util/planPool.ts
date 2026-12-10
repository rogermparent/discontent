/**
 * The whole-day planner's pool (58e1): a recipe as `planDays` reads it —
 * the roles its tags give it, its nutrition per serving (58a's
 * `recipeNutrition`, the exact sums), its coverage, its servings and the
 * components its lines use. One reader for the curator's days mode and the
 * dry-run script (`scripts/plan-days-dry.ts`).
 *
 * **Roles by tag** (there is no lunch or dinner tag):
 * - breakfast: `breakfast`, and an `eggs` dish that is not a main, side or
 *   dessert (frittatas, egg bites — breakfast-adjacent; De9);
 * - lunch: `salad`, `soup`, `sandwich` and `main`;
 * - dinner: `main`, and (59c, Dc2) that egg dish too — marked `eggs`, so the
 *   planner takes it at a cost and a main comes first;
 * - side: `side` and `salad`;
 * - snack: `snack`.
 * Drinks and desserts are left out unless asked (`include`).
 *
 * **Kinds** (63f, `planKinds.ts`): what kind of dish it is — its
 * main-ingredient tags, narrower words in its name and lines, greens — for
 * a plan's kind-of-dish wishes; and `fresh` for fish and seafood, which a
 * plan cooks for one meal.
 *
 * **Batch** (De14): a breakfast or snack whose recipe makes at least
 * `BATCH_SERVINGS_MIN` servings, or is a bread (muffins, loaves, scones),
 * keeps for days: the planner may make it once for the same meal on the
 * next days. The collection has no make-ahead tag to read instead.
 *
 * Pure, and safe in the browser (but see `nutritionBank.ts` on the seed).
 */
import type { Recipe } from "../controller/types";
import { isDrinkRecipe } from "./drinkCount";
import { fold } from "./fold";
import { stripMarkup } from "./ingredientNames";
import { recipeNutrition, type NutritionTables } from "./nutrition";
import {
  PLAN_COVERAGE_MIN,
  type PlanNutrients,
  type PlanRole,
  type PoolDish,
} from "./planDays";
import { cooksFresh, dishKinds } from "./planKinds";
import { subRecipeLink } from "./shoppingLines";

/** A breakfast or snack making this many servings is a batch cook (De14). */
export const BATCH_SERVINGS_MIN = 6;

/**
 * A component the pool checks every line for: its slug, and the names a
 * line may call it by (the ask's word, "chili", and its recipe's name).
 */
export interface PoolComponent {
  slug: string;
  names: string[];
}

/** Words after a dish's name that make it something else ("chili powder"). */
const NOT_THE_DISH =
  /^(?:powder|flakes?|peppers?|sauce|oil|paste|crisp|seasoning|spice|blend|garlic|lime|salt|threads|de arbol|verde|colorado|in adobo)\b/;

/** Words before it that make it the pepper ("1 red chili", "2 dried chilies"). */
const A_FRESH_ONE =
  / (?:red|green|fresh|dried|thai|serrano|birds eye|bird s eye|hot|chipotle|ancho|guajillo|pasilla|poblano|jalapeno|sweet)\s$/;

function words(text: string): string {
  return ` ${fold(text)
    .replace(/[^a-z0-9]+/g, " ")
    .trim()} `;
}

/**
 * Does an ingredient line use the dish `component` — link its recipe, or
 * name it as a dish ("2 cups leftover chili", "1 batch of chili")? Not
 * when the name goes on to be something else ("chili powder", "chili
 * flakes", "chili sauce").
 */
export function lineUsesDish(line: string, component: PoolComponent): boolean {
  const link = subRecipeLink(line);
  if (link) return link.slug === component.slug;
  const text = words(stripMarkup(line));
  return component.names.some((raw) => {
    const name = words(raw)
      .replace(/^ (?:the|a|an|my|our|big|easy|best|classic|homemade) /, " ")
      .trim();
    if (!name) return false;
    let at = text.indexOf(` ${name} `);
    while (at >= 0) {
      const after = text.slice(at + name.length + 2);
      const before = text.slice(0, at + 1);
      if (!NOT_THE_DISH.test(after) && !A_FRESH_ONE.test(before)) return true;
      at = text.indexOf(` ${name} `, at + 1);
    }
    return false;
  });
}

/** An egg dish that is no main, side or dessert (De9): a breakfast, and a dinner at a cost (59c). */
export function isEggDish(tags: readonly string[] | undefined): boolean {
  const has = new Set((tags ?? []).map((tag) => tag.toLowerCase()));
  return (
    has.has("eggs") &&
    !has.has("main") &&
    !has.has("side") &&
    !has.has("dessert")
  );
}

/** The roles a recipe's tags give it (see the module note). */
export function planRoles(
  tags: readonly string[] | undefined,
  include: { desserts?: boolean } = {},
): PlanRole[] {
  const has = new Set((tags ?? []).map((tag) => tag.toLowerCase()));
  if (has.has("dessert") && !include.desserts) return [];
  const roles = new Set<PlanRole>();
  if (has.has("breakfast")) roles.add("breakfast");
  if (isEggDish(tags)) {
    roles.add("breakfast");
    roles.add("dinner");
  }
  if (["salad", "soup", "sandwich", "main"].some((tag) => has.has(tag))) {
    roles.add("lunch");
  }
  if (has.has("main")) roles.add("dinner");
  if (has.has("side") || has.has("salad")) roles.add("side");
  if (has.has("snack")) roles.add("snack");
  if (has.has("dessert") && include.desserts) roles.add("snack");
  return [...roles];
}

/**
 * One recipe as the planner reads it, or `undefined` when it fills no role
 * (a drink, a dessert not asked for, a sauce). `counted` when at least
 * `PLAN_COVERAGE_MIN` of its known grams are counted (D: under 60%, a dish
 * stays out of the target maths but may still be picked).
 */
export function planPoolDish(
  slug: string,
  recipe: Recipe,
  tables: NutritionTables,
  {
    components = [],
    desserts = false,
    keep = false,
  }: {
    components?: readonly PoolComponent[];
    desserts?: boolean;
    /**
     * In the pool whatever its tags: a dish the ask names, or one a
     * component's search found (a main and a lunch when no tag says).
     */
    keep?: boolean;
  } = {},
): PoolDish | undefined {
  const isComponent = keep || components.some((each) => each.slug === slug);
  if (isDrinkRecipe(recipe) && !isComponent) return undefined;
  const roles = planRoles(recipe.tags, { desserts });
  const uses = components
    .filter(
      (component) =>
        component.slug !== slug &&
        (recipe.ingredients ?? []).some(
          (line) =>
            line.type !== "heading" &&
            lineUsesDish(line.ingredient ?? "", component),
        ),
    )
    .map((component) => component.slug);
  if (roles.length === 0 && !isComponent && uses.length === 0) return undefined;
  const label = recipeNutrition(recipe, tables);
  const per: PlanNutrients = { ...label.exact.perServing };
  const counted =
    label.coverage.counted > 0 && label.coverage.byWeight >= PLAN_COVERAGE_MIN;
  const servings = label.servings.count;
  const kinds = dishKinds(recipe);
  const batch =
    (roles.includes("breakfast") || roles.includes("snack")) &&
    (servings >= BATCH_SERVINGS_MIN ||
      (recipe.tags ?? []).some((tag) => tag.toLowerCase() === "bread"));
  return {
    slug,
    name: recipe.name,
    roles: roles.length > 0 ? roles : ["dinner", "lunch"],
    per,
    counted,
    coverage: label.coverage.byWeight,
    servings,
    ...(uses.length > 0 ? { uses } : {}),
    ...(batch ? { batch: true as const } : {}),
    ...(roles.includes("dinner") && isEggDish(recipe.tags)
      ? { eggs: true as const }
      : {}),
    ...(kinds.length > 0 ? { kinds } : {}),
    ...(cooksFresh(recipe.tags) ? { fresh: true as const } : {}),
  };
}
