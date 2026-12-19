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
 * **Servings and the page's label** (65c, Roger's f06 and f07). A recipe
 * whose yield reads as nothing gets its servings guessed from its calories
 * at ~550 a main (`servingsOf`), so a light main always reads as one
 * dinner's share and is cooked ×4 for two people's two meals. When its
 * source page gave a label of one serving (no serving size, or "1
 * serving" — never pieces or grams: `servingSizeIsOne`) of at least
 * `PAGE_SERVING_KCAL_MIN` kcal (under it, a page's "serving" is a piece),
 * its counted calories are divided by the page's instead
 * (`pageServings`); with no such label the guess is marked
 * (`servingsEstimate`) and the scale cap leaves it alone. And a dish whose
 * yield is a plain count of servings ("Serves 8", never "12 egg rolls"),
 * whose own count comes to under `UNDER_WEIGHED_SHARE` of the page's
 * calories a serving, counts by the page's label (`pageLabel`): the
 * nutrients the page states, and the rest uncounted (`uncountedFor`: a
 * plan with a target on one takes the dish as uncounted). Both are said in
 * the plan's notes (58c: never silently).
 *
 * **Starch** (65c): rice, potatoes, bread, pasta, noodles or grains (its
 * tags or its name): a side that is one may go beside a light main as its
 * starch; a main that is one takes none (`PoolDish.starch`).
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
import { NUTRIENTS } from "./nutritionBank";
import { countedPieces, yieldReading } from "./servings";
import {
  PLAN_COVERAGE_MIN,
  type PlanNutrient,
  type PlanNutrients,
  type PlanRole,
  type PoolDish,
} from "./planDays";
import { cooksFresh, dishKinds } from "./planKinds";
import { subRecipeLink } from "./shoppingLines";

/** A breakfast or snack making this many servings is a batch cook (De14). */
export const BATCH_SERVINGS_MIN = 6;

/**
 * 65c (f06): a page's serving under this many kcal is a piece (a dumpling,
 * a kofta, a slice of a sheet pizza), not a serving to divide a recipe by.
 */
export const PAGE_SERVING_KCAL_MIN = 150;

/**
 * 65c (f07): a dish whose worked-out calories a serving are under this
 * share of its page label's is under-weighed: it counts by the page's
 * label (mujadara: 127 against 386 kcal).
 */
export const UNDER_WEIGHED_SHARE = 0.5;

/** 65c: a side that is a starch, by its tags. */
const STARCH_TAGS = new Set([
  "potatoes",
  "potato",
  "rice",
  "pasta",
  "noodles",
  "bread",
  "grains",
  "stuffing",
]);

/** 65c: a side that is a starch, by its name. */
const STARCH_NAME =
  /\b(?:rice|potato(?:es)?|mash(?:ed)?|fries|hash ?browns?|cornbread|bread(?:sticks)?|biscuits?|rolls?|stuffing|dressing|pasta|noodles?|orzo|couscous|quinoa|polenta|grits|farro|bulgur|barley|mac(?:aroni)? and cheese|jonnycakes?|tostones|plantains?|pancakes|gnocchi|risotto|pilaf|tortillas?)\b/;

/** 65c: is a side a starch — rice, potatoes, bread, pasta, grains (by tag or name)? */
export function isStarch(
  name: string,
  tags: readonly string[] | undefined,
): boolean {
  if ((tags ?? []).some((tag) => STARCH_TAGS.has(tag.toLowerCase()))) {
    return true;
  }
  return STARCH_NAME.test(fold(name).replace(/[^a-z0-9]+/g, " "));
}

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
  let per: PlanNutrients = { ...label.exact.perServing };
  let counted =
    label.coverage.counted > 0 && label.coverage.byWeight >= PLAN_COVERAGE_MIN;
  let servings = label.servings.count;
  const page = recipe.nutrition?.perServing;
  const pageKcal = page?.kcal !== undefined && page.kcal > 0 ? page.kcal : 0;
  /* The page's serving is one serving, not a piece or a weight. */
  const onePageServing = servingSizeIsOne(recipe.nutrition?.servingSize);
  /* No yield read at all: the count is a guess from the calories (a pie,
   * a loaf or a 9x13 pan is read as whole items, not guessed). */
  const yieldRead = yieldReading(recipe.recipeYield);
  const guessed = label.servings.estimate && yieldRead === undefined;
  const total = label.exact.total.kcal ?? 0;
  let pageServings: PoolDish["pageServings"];
  let pageLabel: PoolDish["pageLabel"];
  let uncountedFor: PlanNutrient[] | undefined;
  if (
    guessed &&
    counted &&
    onePageServing &&
    pageKcal >= PAGE_SERVING_KCAL_MIN
  ) {
    /* f06: no yield — the page's serving, not ~550 a main. */
    const count = Math.round(total / pageKcal);
    if (count >= 1 && count !== servings) {
      pageServings = { from: servings, page: pageKcal };
      per = dividedBy(label.exact.total, count);
      servings = count;
    }
  } else if (
    /* f07, only on a plain count of servings ("Serves 8"): a yield in
     * pieces ("12 egg rolls") or a page serving of pieces or grams
     * would multiply the page's label by the wrong count. */
    !label.servings.estimate &&
    yieldRead !== undefined &&
    yieldRead.how === undefined &&
    onePageServing &&
    page &&
    pageKcal > 0 &&
    (per.kcal ?? 0) < UNDER_WEIGHED_SHARE * pageKcal
  ) {
    /* f07: under-weighed on the recipe's own yield — the page's label for
     * what it states; what it doesn't state is uncounted (the bank's
     * numbers for it are as short as its calories). */
    pageLabel = { weighed: per.kcal ?? 0, page: pageKcal };
    const fromPage: PlanNutrients = {};
    uncountedFor = [];
    for (const key of [...NUTRIENTS, "addedSugars" as const]) {
      const value = key === "addedSugars" ? undefined : page[key];
      if (typeof value === "number" && Number.isFinite(value)) {
        fromPage[key] = value;
      } else {
        uncountedFor.push(key);
      }
    }
    per = fromPage;
    counted = true;
  }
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
    /* 68s (f03): servings counted from pieces ("36 cookies", not a whole
     * pie or pan) — the yield's own reading, not a drink count or a guess (`servingsOf` says it with
     * the reading's own words then). */
    ...(countedPieces(yieldRead) && label.servings.how === yieldRead?.how
      ? { pieces: true as const }
      : {}),
    ...(uses.length > 0 ? { uses } : {}),
    ...(batch ? { batch: true as const } : {}),
    ...(roles.includes("dinner") && isEggDish(recipe.tags)
      ? { eggs: true as const }
      : {}),
    ...(kinds.length > 0 ? { kinds } : {}),
    ...(cooksFresh(recipe.tags) ? { fresh: true as const } : {}),
    ...(isStarch(recipe.name, recipe.tags) ? { starch: true as const } : {}),
    ...(pageServings ? { pageServings } : {}),
    ...(guessed && !pageServings ? { servingsEstimate: true as const } : {}),
    ...(pageLabel ? { pageLabel } : {}),
    ...(uncountedFor && uncountedFor.length > 0 ? { uncountedFor } : {}),
  };
}

/**
 * 65c: the page's serving is one serving — none named, or "1 serving" /
 * "1 portion" / "1 bowl" — not a count of pieces ("2 rolls") or a weight
 * ("100 g"), which a recipe's own servings can't be measured by.
 */
export function servingSizeIsOne(size: string | undefined): boolean {
  if (!size || !size.trim()) return true;
  return /^(?:1|one|a)?\s*(?:serving|portion|plate|bowl|person)s?\b/i.test(
    fold(size).trim(),
  );
}

/** A whole recipe's nutrients over `count` servings. */
function dividedBy(total: PlanNutrients, count: number): PlanNutrients {
  const out: PlanNutrients = {};
  for (const [key, value] of Object.entries(total) as [
    PlanNutrient,
    number,
  ][]) {
    out[key] = value / count;
  }
  return out;
}
