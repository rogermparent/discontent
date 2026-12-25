import { drinkYieldBase } from "./drinkCount";
import { glassLabel } from "./glassLabel";
import {
  menuDrinkName,
  menuIngredientName,
  menuLines,
} from "./menuIngredients";
import { recipeOnPath } from "./readChoices";
import type { Citrus, RoundDrink, RoundLine } from "./round";
import { stepPlainText } from "./stepPlainText";
import type { Recipe } from "../controller/types";

const FIZZY =
  /\b(?:soda|tonic|sparkling|champagne|prosecco|cava|seltzer|cola|beer|lager|ale|cider)\b/i;
/** Named with a fizzy word and flat all the same. */
const FLAT = /\b(?:apple cider|cider vinegar|mulled)\b/i;

const JUICE = /^(?:[\p{L}-]+ ){0,2}(lemon|lime|orange|grapefruit) juice$/iu;
const LIQUID =
  /<Multiplyable\s+baseNumber="([^"]*)"\s*\/>\s*(oz|ounces?|tbsp|tablespoons?|tsp|teaspoons?|cups?|ml)\b/i;
const OUNCES: [RegExp, number][] = [
  [/^o/i, 1],
  [/^tb|^tab/i, 1 / 2],
  [/^ts|^tea/i, 1 / 6],
  [/^c/i, 8],
  [/^m/i, 1 / 30],
];

function numberOf(text: string): number {
  return text
    .trim()
    .split(/\s+/)
    .reduce((sum, part) => {
      const [top, bottom] = part.split("/").map(Number);
      return sum + (bottom ? top / bottom : top);
    }, 0);
}

/** The fresh juice a line asks for, when it says how much. */
function juiceOf(text: string, name: string): RoundLine["juice"] {
  const fruit = JUICE.exec(name)?.[1].toLowerCase() as Citrus | undefined;
  const amount = LIQUID.exec(text);
  if (!fruit || !amount) return undefined;
  const size = OUNCES.find(([unit]) => unit.test(amount[2]))![1];
  const ounces = numberOf(amount[1]) * size;
  return Number.isFinite(ounces) && ounces > 0 ? { fruit, ounces } : undefined;
}

/** Drinks a recipe makes: `drinkYieldBase`, brackets aside or in them. */
export function makesOf(recipeYield: string | undefined): number | null {
  const text = stepPlainText(recipeYield);
  const inBrackets = /\((?:about |makes )?(\d+) drinks?\)/i.exec(text);
  return (
    drinkYieldBase(text) ??
    drinkYieldBase(text.replace(/\s*\([^)]*\)/g, "")) ??
    (inBrackets ? Number(inBrackets[1]) : null)
  );
}

const LINK = /\[([^\]]*)\]\(\/recipe\/([^)#?\s]+)[^)]*\)/g;

/** A recipe as a round needs it. */
export function roundDrink(slug: string, recipe: Recipe): RoundDrink {
  const served = recipeOnPath(recipe);
  const lines = menuLines(served).map(({ text, kept }): RoundLine => {
    const name = kept ? menuIngredientName(text) : "";
    const juice = juiceOf(text, name);
    return { text, name, ...(juice ? { juice } : {}) };
  });
  const first = new Map<string, string>();
  for (const { text } of lines) {
    for (const [, name, linked] of text.matchAll(LINK)) {
      if (linked !== slug) first.set(linked, stepPlainText(name));
    }
  }
  return {
    slug,
    name: menuDrinkName(recipe),
    makes: makesOf(served.recipeYield),
    yield: stepPlainText(served.recipeYield),
    ...(recipe.drink?.method ? { method: recipe.drink.method } : {}),
    glass: glassLabel(recipe.drink?.glass),
    ice: recipe.drink?.ice ?? "",
    garnish: recipe.drink?.garnish ?? "",
    fizzy: lines.some(
      ({ name }) =>
        FIZZY.test(name) && !FLAT.test(name) && !/syrup/i.test(name),
    ),
    lines,
    first: [...first].map(([linked, name]) => ({ slug: linked, name })),
    steps: (served.instructions ?? []).flatMap((entry) =>
      "instructions" in entry
        ? entry.instructions.map(({ text }) => text)
        : [entry.text],
    ),
  };
}
