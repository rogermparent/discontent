/**
 * A recipe as `/compare` reads it (`compareRecipes.ts`): each line's name, the
 * row it belongs in, its amount and what it weighs, and the facts its steps
 * state. Apart from that module, as weighing a line brings the nutrition
 * table with it.
 */
import type { Recipe } from "../controller/types";
import { DRINK_METHOD_LABELS } from "../controller/types";
import { kindOf, type CompareItem, type CompareSide } from "./compareRecipes";
import { detectHeading } from "./detectHeading";
import { drinkYieldBase, isDrinkRecipe } from "./drinkCount";
import { fold } from "./fold";
import {
  gramsTableOf,
  type GramsBankEntry,
  type GramsTable,
} from "./gramsBank";
import { millilitres, parseAmount } from "./ingredientAmount";
import {
  nameKey,
  parseIngredientList,
  readableLine,
  singular,
  stripOrLabel,
  withoutCanned,
  type IngredientName,
} from "./ingredientNames";
import { lineGrams } from "./lineGrams";
import { pouredAmount } from "./liquids";
import {
  nutritionTableOfBank,
  type NutritionBank,
  type NutritionTable,
} from "./nutritionBank";
import {
  formatBake,
  formatChill,
  formatKeeps,
  formatSpan,
  readPlanTimes,
} from "./planTimes";
import { readChoices, recipeOnPath, timesOnPath } from "./readChoices";
import { yieldReading } from "./servings";
import { equivalenceOf } from "./shoppingMerges";
import { stepPlainText } from "./stepPlainText";

export interface CompareTables {
  grams: GramsTable;
  nutrition: NutritionTable;
}

export function compareTables(
  grams: readonly GramsBankEntry[],
  nutrition: NutritionBank,
): CompareTables {
  return {
    grams: gramsTableOf(grams),
    nutrition: nutritionTableOfBank(nutrition),
  };
}

const ML_PER_OUNCE = 29.5735;

/** A name as its line writes it: "eggs" for `egg`, "all-purpose flour". */
function asWritten(name: IngredientName, line: string): string {
  const words = name.words.join(" ").split(" ");
  const last = words[words.length - 1];
  const written = fold(line)
    .split(/[^\p{L}]+/u)
    .find((word) => word !== last && singular(word) === last);
  const label = [...words.slice(0, -1), written ?? last]
    .join(" ")
    .replace("all purpose", "all-purpose")
    .replace(/^granulated sugar$/, "sugar");
  return name.na ? `non-alcoholic ${label}` : label;
}

function readItems(
  recipe: Recipe,
  stored: Recipe,
  tables: CompareTables,
): CompareItem[] {
  const ingredients = recipe.ingredients ?? [];
  const lines = ingredients.map(({ ingredient }) => ingredient ?? "");
  const headings = ingredients.flatMap(({ type }, index) =>
    type === "heading" ? [index] : [],
  );
  const items: (CompareItem & { line: number })[] = [];
  const named = new Set<number>();
  for (const required of parseIngredientList(lines, headings)) {
    named.add(required.line);
    /* An infusion's flavour is said by the spirit's own line. */
    if (required.loose) continue;
    const line = lines[required.line];
    const name = withoutCanned(required.alternatives[0]);
    const key = nameKey(name);
    const amount = pouredAmount(parseAmount(line), key);
    const weighed = lineGrams(line, tables.grams, tables.nutrition);
    /* "flour" is all-purpose flour: one name, so the page needn't say which. */
    const known = equivalenceOf(key)?.key;
    items.push({
      line: required.line,
      name: asWritten(
        known ? { words: known.split(" "), na: false } : name,
        readableLine(line),
      ),
      kind: kindOf(known ?? key),
      text: stepPlainText(line),
      amount,
      ...("grams" in weighed ? { grams: weighed.grams } : {}),
      ...(required.optional ? { optional: true as const } : {}),
    });
  }
  /* A line no name can be read from is still something the recipe has. */
  lines.forEach((line, index) => {
    const text = stepPlainText(line);
    if (named.has(index) || headings.includes(index) || !text) return;
    if (detectHeading(text) || stripOrLabel(text) !== null) return;
    items.push({
      line: index,
      name: text,
      kind: fold(text),
      text,
      amount: null,
    });
  });
  /* A recipe with choices is read on one path: its lines by where the
   * recipe itself has them, as its page does. */
  const places = ingredients.map((entry) =>
    (stored.ingredients ?? []).indexOf(entry),
  );
  return items
    .sort((a, b) => a.line - b.line)
    .map((item) => ({ ...item, line: places[item.line] }));
}

/** Everything a drink measures by volume, its top-up too. */
function ouncesOf(items: readonly CompareItem[]): number {
  let ml = 0;
  for (const { amount } of items) {
    for (const part of amount?.parts ?? []) ml += millilitres(part) ?? 0;
  }
  return ml / ML_PER_OUNCE;
}

export function compareSide(
  slug: string,
  stored: Recipe,
  tables: CompareTables,
): CompareSide {
  const recipe = recipeOnPath(stored);
  const drink = isDrinkRecipe(stored);
  const items = readItems(recipe, stored, tables);
  const times = timesOnPath(stored);
  const read = readPlanTimes(recipe);
  const drinks = drink ? drinkYieldBase(recipe.recipeYield) : undefined;
  const servings = drinks
    ? { count: drinks, estimate: false }
    : yieldReading(recipe.recipeYield);
  const weight = items.reduce((sum, { grams }) => sum + (grams ?? 0), 0);
  const flour = items.reduce(
    (sum, { kind, grams }) => sum + (kind === "flour" ? (grams ?? 0) : 0),
    0,
  );
  const ounces = drink ? ouncesOf(items) : 0;
  const spec = stored.drink;
  const facts: CompareSide["facts"] = {
    ...(read.bake ? { bake: formatBake(read.bake.value) } : {}),
    ...(read.chill ? { chill: formatChill(read.chill.value) } : {}),
    ...(read.rest
      ? {
          rest:
            read.rest.value.min === undefined
              ? "overnight"
              : formatSpan({
                  min: read.rest.value.min,
                  max: read.rest.value.max,
                }),
        }
      : {}),
    ...(read.keeps ? { keeps: formatKeeps(read.keeps.value) } : {}),
    ...(spec?.method ? { method: DRINK_METHOD_LABELS[spec.method] } : {}),
    ...(spec?.glass ? { glass: spec.glass } : {}),
    ...(spec?.ice ? { ice: spec.ice } : {}),
    ...(spec?.garnish ? { garnish: stepPlainText(spec.garnish) } : {}),
  };
  return {
    slug,
    name: stepPlainText(stored.name),
    ...(stored.image ? { image: stored.image } : {}),
    drink,
    makes: stepPlainText(recipe.recipeYield),
    ...(servings
      ? { servings: { count: servings.count, estimate: servings.estimate } }
      : {}),
    ...(flour > 0 ? { flour: { grams: flour, share: flour / weight } } : {}),
    ...(ounces > 0 ? { ounces } : {}),
    times: {
      prep: times.prepTime,
      cook: times.cookTime,
      total: times.totalTime,
    },
    ...(read.oven ? { oven: read.oven.value } : {}),
    facts,
    items,
    steps: (recipe.instructions ?? []).reduce(
      (sum, entry) =>
        sum + ("instructions" in entry ? entry.instructions.length : 1),
      0,
    ),
    ...(readChoices(stored).sets.length > 0
      ? { firstOptions: true as const }
      : {}),
  };
}
