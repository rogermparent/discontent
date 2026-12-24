/**
 * Reads a recipe's lines against the swap table (`swapTable.ts`): which lines
 * have something to use instead, and how much of it.
 *
 * It runs where the page is made (the server, or the app drawing a recipe
 * away from home), so the table and the name reader never ship to a page the
 * server renders. What a page gets is text with `<Multiplyable>` amounts, the
 * same as the recipe's own lines, so the reader's scale moves both.
 */
import type { Ingredient } from "../controller/types";
import { detectHeading } from "./detectHeading";
import {
  millilitres,
  normalizeUnit,
  parseAmount,
  unitSize,
  type AmountPart,
} from "./ingredientAmount";
import {
  parseIngredientLine,
  readableLine,
  toName,
  withoutCanned,
} from "./ingredientNames";
import { pouredAmount } from "./liquids";
import { gramsPerCupTable, gramsTableOf } from "./gramsBank";
import {
  SWAP_SOURCES,
  SWAP_TABLE,
  type Allergen,
  type BakingEffect,
  type SwapFood,
  type SwapRow,
} from "./swapTable";

/** One thing to use instead, ready to show. */
export interface Swap {
  /** Its id in the table, `buttermilk/lemon-milk`. */
  id: string;
  /** What to use, with `<Multiplyable>` amounts, as a stored line has them. */
  use: string;
  /**
   * Set when the line's amount can't be read ("buttermilk, for brushing"):
   * the amounts in `use` are for this much, and don't follow the scale.
   */
  forEach?: string;
  baking?: BakingEffect;
  note?: string;
  /** Allergens it has that the food didn't. */
  brings: Allergen[];
  /** Allergens its label should be checked for. */
  mayBring: Allergen[];
  needs: readonly string[];
  source: { name: string; url: string };
}

/** What a line can be swapped for. */
export interface LineSwaps {
  /** "buttermilk" */
  name: string;
  /** "1 cup buttermilk", with a `<Multiplyable>` amount where it has one. */
  what: string;
  everyday: boolean;
  swaps: Swap[];
}

// --- which food a line is --------------------------------------------------

const wordsOf = (text: string) => toName(text).words.join(" ");

const FOODS: ReadonlyMap<string, readonly SwapFood[]> = (() => {
  const foods = new Map<string, SwapFood[]>();
  for (const { foods: group } of SWAP_TABLE) {
    for (const food of group) {
      for (const key of new Set(food.names.map(wordsOf))) {
        foods.set(key, [...(foods.get(key) ?? []), food]);
      }
    }
  }
  return foods;
})();

/** Said of a fresh herb or root, never of a jar. */
const FRESH_RE =
  /\b(?:fresh(?:ly)?|sprigs?|leaves|leaf|chopped|minced|grated|peeled|knob|inch|piece|root)\b/i;
const DRIED_RE = /\b(?:dried|dry|ground|powdered|rubbed)\b/i;

/** Which of a herb a line means; a bare "1 tsp thyme" is the jar. */
function formOf(text: string): "fresh" | "dried" {
  if (DRIED_RE.test(text)) return "dried";
  return FRESH_RE.test(text) ? "fresh" : "dried";
}

/**
 * The table's row for a line, or none. A line that offers a choice of its own
 * ("butter or oil") already says what else to use.
 */
export function swapFoodOf(line: string): SwapFood | undefined {
  const read = parseIngredientLine(line);
  if (read.length !== 1) return undefined;
  const [{ alternatives, loose, orPrevious }] = read;
  if (loose || orPrevious || alternatives.length !== 1) return undefined;
  const foods =
    FOODS.get(alternatives[0].words.join(" ")) ??
    FOODS.get(withoutCanned(alternatives[0]).words.join(" "));
  const form = formOf(readableLine(line));
  return foods?.find(
    (food) =>
      (!food.form || food.form === form) && !food.not?.test(readableLine(line)),
  );
}

// --- how much --------------------------------------------------------------

/** King Arthur's chart, as "Show grams" reads it, for a line that is weighed. */
const CUPS = gramsPerCupTable(gramsTableOf());

const GRAMS: Readonly<Record<string, number>> = {
  oz: 28.3495,
  lb: 453.592,
  g: 1,
  kg: 1000,
};
const CUP_ML = 236.588;

/**
 * An amount as one part, or none when it can't be read as one. A liquid's
 * ounces are fluid (`liquids.ts`).
 */
function singlePart(text: string, name = ""): AmountPart | undefined {
  const parts = pouredAmount(parseAmount(text), name)?.parts ?? [];
  return parts.length === 1 && parts[0].qty > 0 && Number.isFinite(parts[0].qty)
    ? parts[0]
    : undefined;
}

/** A part in millilitres; a weight by the food's own density. */
function volumeOf(part: AmountPart, food: SwapFood): number | undefined {
  const ml = millilitres(part);
  if (ml !== undefined) return ml;
  const grams = GRAMS[part.unit];
  const perCup = food.names
    .map((name) => CUPS[wordsOf(name)])
    .find((each) => each !== undefined);
  return grams && perCup ? (part.qty * grams * CUP_ML) / perCup : undefined;
}

/** How many times the row's own amount a line asks for. */
function timesOf(part: AmountPart, food: SwapFood): number | undefined {
  for (const text of food.per) {
    const per = singlePart(`${text} x`)!;
    if (per.unit === part.unit && !part.size) return part.qty / per.qty;
    const [asked, given] = [volumeOf(part, food), volumeOf(per, food)];
    if (asked !== undefined && given !== undefined) return asked / given;
    if (GRAMS[part.unit] && GRAMS[per.unit]) {
      return (part.qty * GRAMS[part.unit]) / (per.qty * GRAMS[per.unit]);
    }
  }
  return undefined;
}

/** Within one part in seventy of a whole number of `step`s. */
const near = (value: number, step: number) =>
  Math.abs(value - Math.round(value / step) * step) < value * 0.015;

/** A number as recipes write it: "3/4", "1 1/3", "2". */
export function fractionText(value: number): string {
  const eighths = Math.round(value * 8);
  const thirds = Math.round(value * 3);
  const third =
    thirds % 3 !== 0 &&
    Math.abs(value - thirds / 3) < Math.abs(value - eighths / 8);
  const [over, under] = third ? [thirds, 3] : [eighths, 8];
  const whole = Math.floor(over / under);
  let top = over % under;
  let bottom = under;
  while (top && top % 2 === 0 && bottom % 2 === 0) {
    top /= 2;
    bottom /= 2;
  }
  if (!top) return String(whole);
  return whole ? `${whole} ${top}/${bottom}` : `${top}/${bottom}`;
}

/** An amount in the pieces a cook measures: "3/4 cup" + "2 Tbsp". */
export interface Measure {
  number: string;
  unit: string;
}

/**
 * Teaspoons, in the cups and spoons there are: cups by the quarter and the
 * third, tablespoons by the half, teaspoons by the eighth.
 */
export function measuresOf(tsp: number): Measure[] {
  const cups = tsp / 48;
  const cup = (value: number): Measure => ({
    number: fractionText(value),
    unit: value > 1 ? "cups" : "cup",
  });
  if (cups >= 0.24) {
    for (const step of [1 / 4, 1 / 3]) {
      if (near(cups, step)) return [cup(Math.round(cups / step) * step)];
    }
    if (cups > 0.5) {
      const quarters = Math.floor(cups * 4) / 4;
      const rest = Math.round((cups - quarters) * 16);
      return rest === 4
        ? [cup(quarters + 1 / 4)]
        : [cup(quarters), ...(rest ? spoons(rest * 3) : [])];
    }
  }
  return spoons(tsp);
}

function spoons(tsp: number): Measure[] {
  const spoon = (value: number, unit: string) => ({
    number: fractionText(value),
    unit,
  });
  if (tsp < 2.95) return [spoon(Math.max(1 / 8, tsp), "tsp")];
  if (near(tsp / 3, 1 / 2))
    return [spoon(Math.round((tsp / 3) * 2) / 2, "Tbsp")];
  /* The odd teaspoon as a whole one, unless that is far off. */
  const step = Math.abs(tsp - Math.round(tsp)) > tsp * 0.08 ? 1 / 2 : 1;
  const all = Math.round(tsp / step) * step;
  const whole = Math.floor(all / 3);
  const rest = all - whole * 3;
  return [spoon(whole, "Tbsp"), ...(rest ? [spoon(rest, "tsp")] : [])];
}

/** Millilitres from a quarter cup up, for a line that was written in metric. */
function metricMeasures(ml: number): Measure[] {
  return ml < 55
    ? measuresOf(ml / 4.92892)
    : [{ number: String(Math.round(ml / 5) * 5), unit: "ml" }];
}

/** A line's own amount, as written: "1 1/2 cups", "200 g", "2 sticks". */
function ownMeasure({ qty, unit, family }: AmountPart): Measure {
  const several =
    qty > 1 &&
    (family === "container" || /^(?:cup|pint|quart|gallon)$/.test(unit));
  return {
    number: family.startsWith("metric")
      ? String(Math.round(qty * 100) / 100)
      : fractionText(qty),
    unit:
      unit === "tbsp"
        ? "Tbsp"
        : several
          ? `${unit}${/(?:ch|sh|x|s)$/.test(unit) ? "es" : "s"}`
          : unit,
  };
}

// --- the text --------------------------------------------------------------

const AMOUNT_RE = /\{([^}]+)\}/g;

const scaled = (measures: Measure[]) =>
  measures
    .map(({ number, unit }) =>
      `<Multiplyable baseNumber="${number}" /> ${unit}`.trim(),
    )
    .join(" + ");

/** A table amount, `times` over: "1 tbsp" twice is 2 Tbsp. */
function amountText(text: string, times: number, metric: boolean): string {
  const written = /^([\d\s/]+?)\s*([a-z]*)$/i.exec(text);
  if (!written) throw new Error(`No amount in the swap table's "{${text}}"`);
  const qty =
    written[1]
      .trim()
      .split(/\s+/)
      .reduce((sum, each) => {
        const [top, bottom = "1"] = each.split("/");
        return sum + Number(top) / Number(bottom);
      }, 0) * times;
  if (!written[2]) return scaled([{ number: fractionText(qty), unit: "" }]);
  const unit = normalizeUnit(written[2]);
  if (!unit) throw new Error(`No unit in the swap table's "{${text}}"`);
  if (unit.family !== "us-volume") {
    return scaled([ownMeasure({ qty, ...unit })]);
  }
  const tsp = qty * unitSize(unit.unit);
  return scaled(metric ? metricMeasures(tsp * 4.92892) : measuresOf(tsp));
}

const plain = (text: string) =>
  text.replace(/<Multiplyable baseNumber="([^"]*)" \/>/g, "$1");
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Where the same amount of another food makes sense: a measure, not a can. */
const isMeasure = ({ family }: AmountPart) =>
  family !== "count" && family !== "container";
const STICK = "stick";
/** What nobody measures in millilitres. */
const SPOONED_RE =
  /^\{[^}]*\} (?:white sugar|dark brown sugar|all-purpose flour|arrowroot|cornstarch|unsweetened cocoa|peanut butter|baking|bouillon)/;

function swapOf(
  food: SwapFood,
  row: SwapRow,
  part: AmountPart | undefined,
): Swap {
  const times = part && timesOf(part, food);
  const metric = !!part?.family.startsWith("metric");
  const counted = /\{[^=]/.test(row.use);
  const same =
    part && (isMeasure(part) || part.unit === STICK)
      ? scaled([ownMeasure(part)])
      : undefined;
  /* Counts and cans of a food whose swap is measured: for each of the row's. */
  const forEach =
    counted && (times === undefined || (row.use.includes("{=}") && !same))
      ? food.per[0]
      : undefined;
  let use = row.use.replace(AMOUNT_RE, (_, text: string, at: number) =>
    text === "="
      ? forEach
        ? amountText(forEach, 1, false)
        : (same ?? "the same amount of")
      : amountText(
          text,
          forEach ? 1 : times!,
          metric && !SPOONED_RE.test(row.use.slice(at)),
        ),
  );
  if (forEach) use = plain(use);
  const has = new Set(food.has ?? []);
  const { name, url } = SWAP_SOURCES[row.from[0]];
  return {
    id: `${food.name}/${row.id}`,
    use: capital(use),
    ...(forEach ? { forEach: `${plain(amountText(forEach, 1, false))}` } : {}),
    ...(row.baking ? { baking: row.baking } : {}),
    ...(row.note ? { note: row.note } : {}),
    brings: (row.brings ?? []).filter((each) => !has.has(each)),
    mayBring: (row.mayBring ?? []).filter((each) => !has.has(each)),
    needs: row.needs,
    source: { name, url },
  };
}

/** What to use instead of one line's food, or nothing. */
export function swapsForLine(line: string): LineSwaps | undefined {
  if (detectHeading(readableLine(line))) return undefined;
  const food = swapFoodOf(line);
  if (!food) return undefined;
  const part = singlePart(line, wordsOf(food.name));
  if (food.most && part && part.qty > food.most) return undefined;
  /* "2 eggs", but never "1 lemon juice" for the juice of a lemon. */
  const known = part && (isMeasure(part) || timesOf(part, food) || food.plural);
  const name =
    part?.family === "count" && part.qty > 1 && food.plural
      ? food.plural
      : food.name;
  return {
    name: food.name,
    what: known ? `${scaled([ownMeasure(part)])} ${name}` : food.name,
    everyday: !!food.everyday,
    swaps: food.swaps.map((row) => swapOf(food, row, part)),
  };
}

/** Every line's, by its place; null where there is nothing to say. */
export function swapsForLines(
  lines: readonly Pick<Ingredient, "ingredient" | "type">[] = [],
): (LineSwaps | null)[] {
  return lines.map(({ ingredient, type }) =>
    type === "heading" ? null : (swapsForLine(ingredient) ?? null),
  );
}
