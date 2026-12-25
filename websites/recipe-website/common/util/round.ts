/**
 * A round: several different drinks made at once ("2 Negronis, 1 daiquiri,
 * 1 zero-proof"). What to get ready for all of them, then each drink's pours
 * for its number of glasses, in an order that serves them all well.
 *
 * Pure and small, for the browser: the server reads each recipe's lines once
 * (`roundDrink.ts`), and everything here is counting.
 */
import Fraction from "fraction.js";
import type { DrinkMethod } from "../controller/types";
import { fold } from "./fold";
import { stepPlainText } from "./stepPlainText";

export type Citrus = "lemon" | "lime" | "orange" | "grapefruit";

export interface RoundLine {
  /** The recipe's line, its `Multiplyable` numbers in it. */
  text: string;
  /** What it is, for "Get out": "sweet vermouth". "" for a garnish or ice. */
  name: string;
  /** Fresh juice to squeeze: which fruit, and the ounces the line asks. */
  juice?: { fruit: Citrus; ounces: number };
}

export interface RoundDrink {
  slug: string;
  name: string;
  /** Drinks one recipe makes; null when it makes a pitcher or a bowl. */
  makes: number | null;
  /** The yield as written, for a batch: "about 6 cups". */
  yield: string;
  method?: DrinkMethod;
  glass: string;
  ice: string;
  garnish: string;
  /** Has something with bubbles in it. */
  fizzy: boolean;
  lines: RoundLine[];
  /** Recipes to have made already: "lavender syrup". */
  first: { slug: string; name: string }[];
  steps: string[];
}

export interface RoundItem {
  slug: string;
  /** Glasses, or batches of a drink that makes a pitcher. */
  count: number;
}

/** The most of one drink in a round. */
export const ROUND_COUNT_LIMIT = 20;

const MULTIPLYABLE = /<Multiplyable\s+baseNumber="([^"]*)"\s*\/>/gi;

/** A ratio's numbers never scale: "simple syrup (1:1)", however tagged. */
const RATIO =
  /<Multiplyable\s+baseNumber="([^"]*)"\s*\/>(\s*:\s*)<Multiplyable\s+baseNumber="([^"]*)"\s*\/>/gi;

const mixed = (value: Fraction) => value.simplify(0.0125).toFraction(true);

/** Text with its scaling numbers times `factor`, as plain words. */
export function scaledText(text: string, factor: Fraction): string {
  return stepPlainText(
    text.replace(RATIO, "$1$2$3").replace(MULTIPLYABLE, (_, base: string) => {
      try {
        return mixed(new Fraction(base.trim()).mul(factor));
      } catch {
        return base;
      }
    }),
  );
}

/** How much of the recipe makes `count` drinks. */
export function roundFactor(
  drink: Pick<RoundDrink, "makes">,
  count: number,
): Fraction {
  return new Fraction(count).div(drink.makes ?? 1);
}

/** "2 oz": the amount a line opens with, for one drink. */
function amountEach(text: string, factor: Fraction): string {
  const found =
    /^\s*<Multiplyable\s+baseNumber="([^"]*)"\s*\/>\s*([a-z]+)?/i.exec(text);
  if (!found) return "";
  try {
    const unit =
      /^(?:oz|ounces?|ml|tsp|tbsp|teaspoons?|tablespoons?|dash|dashes|cups?|drops?)$/i.test(
        found[2] ?? "",
      )
        ? ` ${found[2]}`
        : "";
    return mixed(new Fraction(found[1].trim()).mul(factor)) + unit;
  } catch {
    return "";
  }
}

export interface Pour {
  /** The line for every glass of this drink: "4 oz gin". */
  text: string;
  /** For one glass, when there are several: "2 oz". */
  each: string;
}

export interface RoundPour {
  drink: RoundDrink;
  count: number;
  pours: Pour[];
  steps: string[];
}

/**
 * Stirred drinks sit well while the rest are made; shaken ones lose their
 * froth and anything fizzy its bubbles, so they come last.
 */
function turn({ method, fizzy }: RoundDrink): number {
  if (fizzy && method !== "shake") return 4;
  return method === "stir"
    ? 0
    : method === "shake"
      ? 3
      : method === "blend"
        ? 2
        : 1;
}

export interface GlassCount {
  label: string;
  count: number;
}

export interface JuiceCount {
  fruit: Citrus;
  /** "2 1/4": to the quarter ounce, rounded up. */
  ounces: string;
  /** About how many to squeeze. */
  fruits: number;
}

export interface Round {
  /** Glasses in all, and batches. */
  drinks: number;
  batches: number;
  glasses: GlassCount[];
  /** Drinks whose recipe names no glass. */
  otherGlasses: number;
  juice: JuiceCount[];
  /** To have made already. */
  first: { slug: string; name: string }[];
  /** Everything else to have within reach, in the order it is poured. */
  getOut: string[];
  /** Whether any of it needs ice. */
  ice: boolean;
  pours: RoundPour[];
}

/** Ounces of juice in one, as bartenders reckon it: about, never exactly. */
export const OUNCES_IN_ONE: Record<Citrus, number> = {
  lime: 1,
  lemon: 1.5,
  orange: 2.5,
  grapefruit: 6,
};

const VESSEL = /\b(?:pitcher|bowl|jar|carafe)\b/i;

/** "2 coupes", "1 rocks glass". */
export function glassCount({ label, count }: GlassCount): string {
  if (count === 1) return `1 ${label}`;
  return `${count} ${/(?:s|sh|ch|x)$/.test(label) ? `${label}es` : `${label}s`}`;
}

export function makeRound(
  items: readonly RoundItem[],
  bySlug: ReadonlyMap<string, RoundDrink>,
): Round {
  const chosen = items
    .flatMap(({ slug, count }, index) => {
      const drink = bySlug.get(slug);
      return drink && count > 0 ? [{ drink, count, index }] : [];
    })
    .sort((a, b) => turn(a.drink) - turn(b.drink) || a.index - b.index);

  const glasses = new Map<string, number>();
  const juice = new Map<Citrus, number>();
  const first = new Map<string, string>();
  const getOut = new Map<string, string>();
  const round: Round = {
    drinks: 0,
    batches: 0,
    glasses: [],
    otherGlasses: 0,
    juice: [],
    first: [],
    getOut: [],
    ice: false,
    pours: [],
  };
  for (const { drink, count } of chosen) {
    const factor = roundFactor(drink, count);
    if (drink.makes === null) round.batches += count;
    else round.drinks += count;
    /* A batch's glasses are the party's to count; its pitcher isn't. */
    if (drink.glass && (drink.makes !== null) !== VESSEL.test(drink.glass)) {
      glasses.set(drink.glass, (glasses.get(drink.glass) ?? 0) + count);
    } else if (drink.makes !== null) round.otherGlasses += count;
    if (
      drink.ice &&
      !/^(?:none|up$|frozen|chilled|optional)/i.test(drink.ice)
    ) {
      round.ice = true;
    }
    for (const { slug, name } of drink.first) first.set(slug, name);
    for (const line of drink.lines) {
      if (line.juice) {
        juice.set(
          line.juice.fruit,
          (juice.get(line.juice.fruit) ?? 0) +
            line.juice.ounces * factor.valueOf(),
        );
      } else if (line.name && !getOut.has(fold(line.name))) {
        getOut.set(fold(line.name), line.name);
      }
    }
    const one = new Fraction(1).div(drink.makes ?? 1);
    round.pours.push({
      drink,
      count,
      pours: drink.lines.map(({ text }) => ({
        text: scaledText(text, factor),
        each: count > 1 && drink.makes !== null ? amountEach(text, one) : "",
      })),
      steps: drink.steps.map((step) => scaledText(step, factor)),
    });
  }
  round.glasses = [...glasses].map(([label, count]) => ({ label, count }));
  round.juice = [...juice].map(([fruit, ounces]) => ({
    fruit,
    /* A hair over a quarter from adding thirds is still that quarter. */
    ounces: mixed(new Fraction(Math.ceil(ounces * 4 - 1e-6), 4)),
    fruits: Math.max(1, Math.ceil(ounces / OUNCES_IN_ONE[fruit] - 1e-6)),
  }));
  round.first = [...first].map(([slug, name]) => ({ slug, name }));
  round.getOut = [...getOut.values()];
  return round;
}

/** `items` with `more` added on, each drink once. */
export function addToRound(
  items: readonly RoundItem[],
  more: readonly RoundItem[],
): RoundItem[] {
  const counts = new Map(items.map(({ slug, count }) => [slug, count]));
  for (const { slug, count } of more) {
    counts.set(
      slug,
      Math.min(ROUND_COUNT_LIMIT, (counts.get(slug) ?? 0) + count),
    );
  }
  return [...counts].map(([slug, count]) => ({ slug, count }));
}

/**
 * The drinks in what guests sent from the menu ("2 × Negroni" a line, as
 * `menu.js` writes it), several messages at once included. `onMenu` settles
 * which of two recipes called Negroni they were shown.
 */
export function readOrders(
  text: string,
  drinks: readonly Pick<RoundDrink, "slug" | "name">[],
  onMenu: readonly string[] = [],
): { items: RoundItem[]; unknown: string[] } {
  const menu = new Set(onMenu);
  let items: RoundItem[] = [];
  const unknown: string[] = [];
  for (const line of text.split(/\n/)) {
    const found = /^\W*(\d{1,2})\s*[×x*]\s*(\S.*?)\s*$/iu.exec(line);
    if (!found || Number(found[1]) === 0) continue;
    const named = drinks.filter(({ name }) => fold(name) === fold(found[2]));
    const drink = named.find(({ slug }) => menu.has(slug)) ?? named[0];
    if (drink) {
      items = addToRound(items, [
        { slug: drink.slug, count: Number(found[1]) },
      ]);
    } else unknown.push(found[2]);
  }
  return { items, unknown };
}
