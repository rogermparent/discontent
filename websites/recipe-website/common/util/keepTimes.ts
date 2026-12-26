/**
 * How long made food keeps, in the fridge and in the freezer: a short written
 * table, each number with the page it was read on, and what the recipe itself
 * says ("Leftovers keep in the refrigerator for up to 3 days").
 *
 * **Every number in the table was read on the page it names, on the day it
 * names**, never remembered. To add a row, open the page first.
 *
 * Two kinds of number, and they are not alike:
 *
 * - **A limit** (`limit: true`): the fridge days a food-safety agency gives
 *   for cooked food. Where the recipe says longer, the date goes by the
 *   agency's, and both are said.
 * - **Quality**: every freezer time (the agencies say so themselves), and a
 *   university's times for bread and cookies. There the recipe's own words,
 *   when it has any, win.
 *
 * What the table has no row for has no time: candy, jam, a sauce. Nothing is
 * guessed, and nothing here ever says food is safe.
 *
 * Pure, and safe in the browser.
 */
import type { InstructionEntry } from "../controller/types";
import { sentences } from "./headsUp";
import { addDays, dayKey, parseDayKey } from "./holidays";

export type KeepPlace = "fridge" | "freezer";

export interface KeepSpan {
  /** A range's low end: "3 to 4 days". */
  min?: number;
  max: number;
  unit: "day" | "week" | "month";
}

export interface KeepSource {
  /** Who says it, as the page puts it: "The USDA says 3 to 4 days". */
  who: string;
  title: string;
  url: string;
  /** The day the page was read for this table. */
  read: string;
}

export const KEEP_SOURCES = {
  usda: {
    who: "The USDA",
    title: "Leftovers and Food Safety, USDA Food Safety and Inspection Service",
    url: "https://www.fsis.usda.gov/food-safety/safe-food-handling-and-preparation/food-safety-basics/leftovers-and-food-safety",
    read: "2026-12-25",
  },
  chart: {
    who: "FoodSafety.gov",
    title: "Cold Food Storage Chart, FoodSafety.gov",
    url: "https://www.foodsafety.gov/food-safety-charts/cold-food-storage-charts",
    read: "2026-12-25",
  },
  colorado: {
    who: "Colorado State University Extension",
    title:
      "Food Storage for Safety and Quality, Colorado State University Extension",
    url: "https://extension.colostate.edu/resource/food-storage-for-safety-and-quality",
    read: "2026-12-25",
  },
} as const satisfies Record<string, KeepSource>;

export type KeepSourceId = keyof typeof KEEP_SOURCES;

export type DishKind =
  | "dish"
  | "soup"
  | "pizza"
  | "quiche"
  | "eggCasserole"
  | "mixedSalad"
  | "salad"
  | "custardPie"
  | "pumpkinPie"
  | "fruitPie"
  | "cookies"
  | "muffins"
  | "cake"
  | "frostedCake"
  | "bread"
  | "unknown";

interface KeepRow {
  source: KeepSourceId;
  /** The fridge time is a food-safety agency's (see the module note). */
  limit?: true;
  fridge?: KeepSpan;
  /** `"no"`: the page says not to freeze it, or that it freezes badly. */
  freezer?: KeepSpan | "no";
}

const days = (min: number, max: number): KeepSpan => ({
  min,
  max,
  unit: "day",
});
const months = (min: number, max: number): KeepSpan => ({
  min,
  max,
  unit: "month",
});

export const KEEP_TABLE: Record<Exclude<DishKind, "unknown">, KeepRow> = {
  /* "Leftovers can be kept in the refrigerator for 3 to 4 days or frozen for
     3 to 4 months." */
  dish: {
    source: "usda",
    limit: true,
    fridge: days(3, 4),
    freezer: months(3, 4),
  },
  salad: { source: "usda", limit: true, fridge: days(3, 4) },
  /* The chart's own rows. */
  soup: {
    source: "chart",
    limit: true,
    fridge: days(3, 4),
    freezer: months(2, 3),
  },
  pizza: {
    source: "chart",
    limit: true,
    fridge: days(3, 4),
    freezer: months(1, 2),
  },
  quiche: {
    source: "chart",
    limit: true,
    fridge: days(3, 5),
    freezer: months(2, 3),
  },
  eggCasserole: {
    source: "chart",
    limit: true,
    fridge: days(3, 4),
    freezer: months(2, 3),
  },
  mixedSalad: {
    source: "chart",
    limit: true,
    fridge: days(3, 4),
    freezer: "no",
  },
  custardPie: {
    source: "chart",
    limit: true,
    fridge: days(3, 4),
    freezer: "no",
  },
  pumpkinPie: {
    source: "chart",
    limit: true,
    fridge: days(3, 4),
    freezer: months(1, 2),
  },
  /* What the agencies' pages leave out. */
  fruitPie: {
    source: "colorado",
    fridge: days(2, 3),
    freezer: months(2, 4),
  },
  cookies: {
    source: "colorado",
    fridge: { min: 2, max: 3, unit: "week" },
    freezer: months(6, 12),
  },
  bread: {
    source: "colorado",
    fridge: { min: 2, max: 3, unit: "week" },
    freezer: months(2, 3),
  },
  muffins: { source: "colorado", freezer: months(2, 3) },
  cake: { source: "colorado", freezer: months(2, 4) },
  frostedCake: { source: "colorado", freezer: { max: 1, unit: "month" } },
};

/** What the reading needs of a recipe; a name alone will do. */
export interface KeepDish {
  name: string;
  tags?: readonly string[];
  description?: string;
  notes?: readonly string[];
  instructions?: readonly InstructionEntry[];
  /** Its ingredient lines, for a cake's frosting. */
  ingredients?: readonly { ingredient?: string }[];
}

/** Food the table has no row for, whatever its tags: no time is said. */
const NO_ROW =
  /\b(?:granola|cereal|crackers?|chips|nuts?|brittle|toffee|fudge|cand(?:y|ies|ied)|caramels?|truffles?|jerky|popcorn|jam|jell(?:y|ies)|preserves|marmalade|pickled?|pickles|chutney|syrup|simple syrup|dough|batter|starter|crust|crumbs|croutons|seasoning|rub|spice mix|dressing|vinaigrette|marinade|frosting|icing|glaze|ice cream|sorbet|gelato|popsicles?)\b/i;
/** A filled bake is not the plain one the university's row is about. */
const FILLED =
  /\b(?:stuffed|filled|cream(?!\s+of\s+tartar)|creme|crème|custard|cheese|cheesecake|sausage|ham|bacon|egg|meat|pudding|whoopie)\b/i;
const FROSTED = /\b(?:frosting|frosted|icing|iced|buttercream|ganache)\b/i;

/** Which row of the table a dish reads. */
export function dishKind(dish: KeepDish): DishKind {
  const name = dish.name;
  const tags = new Set((dish.tags ?? []).map((tag) => tag.toLowerCase()));
  const any = (...slugs: string[]) => slugs.some((slug) => tags.has(slug));
  const meal = any("main", "soup", "sandwich", "pizza");
  if (any("drink")) return "unknown";
  if (!meal && (NO_ROW.test(name) || any("sauce"))) return "unknown";
  if (/\bquiches?\b/i.test(name)) return "quiche";
  if (/\bpies?\b/i.test(name) && !meal && !/\bpot pies?\b/i.test(name)) {
    if (/\b(?:pumpkin|pecan)\b/i.test(name)) return "pumpkinPie";
    if (
      /\b(?:custard|chiffon|cream|creme|crème|meringue|pudding|key lime|silk|buttermilk)\b/i.test(
        name,
      )
    ) {
      return "custardPie";
    }
    if (
      /\b(?:apples?|(?:\w*berry|\w*berries)|cherr(?:y|ies)|peach(?:es)?|pears?|plums?|rhubarb|apricots?|fruit)\b/i.test(
        name,
      )
    ) {
      return "fruitPie";
    }
    if (any("dessert")) return "unknown";
  }
  if (any("pizza") || /\bpizzas?\b/i.test(name)) return "pizza";
  if (any("soup") || /\b(?:soup|stew|chili|chowder)\b/i.test(name)) {
    return "soup";
  }
  if (/\b(?:egg|chicken|ham|tuna|macaroni)\s+salad\b/i.test(name)) {
    return "mixedSalad";
  }
  if (any("salad") || /\bsalads?\b/i.test(name)) return "salad";
  if (
    /\b(?:casserole|strata|egg bake|frittata)\b/i.test(name) &&
    (any("eggs") || /\begg|strata|frittata/i.test(name))
  ) {
    return "eggCasserole";
  }
  if (!meal) {
    if (/\bcookies?\b/i.test(name)) {
      return FILLED.test(name) ? "unknown" : "cookies";
    }
    if (/\b(?:muffins?|scones?|biscuits?|quick bread)\b/i.test(name)) {
      return FILLED.test(name) ? "unknown" : "muffins";
    }
    if (any("dessert") && /\b(?:cakes?|cupcakes?|bundt)\b/i.test(name)) {
      if (FILLED.test(name)) return "unknown";
      const frosted =
        FROSTED.test(name) ||
        (dish.ingredients ?? []).some(({ ingredient }) =>
          FROSTED.test(ingredient ?? ""),
        );
      return frosted ? "frostedCake" : "cake";
    }
    if (any("bread")) return FILLED.test(name) ? "unknown" : "bread";
    if (any("dessert", "snack")) return "unknown";
  }
  return "dish";
}

// --- the recipe's own words -------------------------------------------------

export interface RecipeKeep {
  span: KeepSpan;
  /** The sentence, quoted as written (markup undone). */
  sentence: string;
}

export type RecipeKeeps = Partial<Record<KeepPlace, RecipeKeep>>;

const WORD_NUMBERS: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  twelve: 12,
};
const COUNT = String.raw`(\d{1,2}|${Object.keys(WORD_NUMBERS).join("|")})`;
const TIME_RE = new RegExp(
  String.raw`\b${COUNT}(?:\s*(?:-|–|—|to|or)\s*${COUNT})?[\s-]+(days?|weeks?|months?)\b`,
  "gi",
);
/** The sentence is about keeping what was made. */
const KEEPING_RE =
  /\b(?:leftovers?|stor(?:e|es|ed|ing|age)|keeps?|kept|lasts?|freez(?:e|es|er|ing)|frozen)\b/i;
/** "Refrigerate for up to 5 days": keeping in a note, a wait in a step. */
const CHILL_UP_TO_RE = /\brefrigerated?\b[^.!?]*\bup\s+to\b/i;
/**
 * Not the finished dish: what is made ahead of the cooking, a wait, or food
 * already thawed.
 */
const NOT_THE_DISH_RE =
  /\b(?:dough|batter|marinat\w*|marinade|brin(?:e|ed|ing)|unbaked|uncooked|raw|ahead|in advance|beforehand|at least|thaw(?:s|ed|ing)?|before (?:baking|cooking|serving|assembling|frying|roasting|using|you))\b/i;
/** A part of the dish, unless the dish is one. */
const PARTS =
  /\b(sauce|dressing|vinaigrette|frosting|icing|glaze|filling|crust|syrup|topping|pesto|gravy|broth|stock|seasoning|spice mix)\b/gi;
const PLACE_RE =
  /\b(?:(fridge|refrigerat\w*)|(freez\w*|frozen)|(room temp\w*|counter\w*|pantry))\b/gi;
const PLACE_AFTER_RE =
  /^\s+(?:when\s+)?(?:(?:in|if)\s+(?:the\s+)?)?(?:(fridge|refrigerat\w*)|(freezer|frozen))\b/i;

function count(text: string): number {
  return /^\d+$/.test(text)
    ? Number(text)
    : (WORD_NUMBERS[text.toLowerCase()] ?? NaN);
}

function placeOf(match: RegExpMatchArray): KeepPlace | "room" {
  return match[1] ? "fridge" : match[2] ? "freezer" : "room";
}

/** A span's longest day count, for choosing between two of them. */
function roughDays({ max, unit }: KeepSpan): number {
  return max * (unit === "day" ? 1 : unit === "week" ? 7 : 30);
}

/** Every fridge and freezer time one sentence states about the dish. */
export function readKeepSentence(
  sentence: string,
  { name = "", step = false }: { name?: string; step?: boolean } = {},
): RecipeKeeps {
  if (!KEEPING_RE.test(sentence) && (step || !CHILL_UP_TO_RE.test(sentence))) {
    return {};
  }
  if (NOT_THE_DISH_RE.test(sentence)) return {};
  for (const [part] of sentence.matchAll(PARTS)) {
    if (!name.toLowerCase().includes(part.toLowerCase())) return {};
  }
  const out: RecipeKeeps = {};
  let from = 0;
  for (const match of sentence.matchAll(TIME_RE)) {
    const before = sentence.slice(from, match.index);
    const end = match.index + match[0].length;
    from = end;
    const after = PLACE_AFTER_RE.exec(sentence.slice(end));
    const last = [...before.matchAll(PLACE_RE)].at(-1);
    const place = after
      ? after[1]
        ? "fridge"
        : "freezer"
      : last && placeOf(last);
    if (!place || place === "room") continue;
    const low = count(match[1]);
    const high = match[2] === undefined ? low : count(match[2]);
    if (!(low > 0) || !(high >= low)) continue;
    const span: KeepSpan = {
      ...(high > low ? { min: low } : {}),
      max: high,
      unit: match[3].toLowerCase().replace(/s$/, "") as KeepSpan["unit"],
    };
    const held = out[place];
    if (!held || roughDays(span) < roughDays(held.span)) {
      out[place] = { span, sentence };
    }
  }
  return out;
}

/**
 * How long the recipe says it keeps: read from its notes, its steps and its
 * description, plain statements only. The shortest wins where it says two.
 */
export function readRecipeKeeps(dish: KeepDish): RecipeKeeps {
  const steps = (dish.instructions ?? []).flatMap((entry) =>
    "instructions" in entry ? (entry.instructions ?? []) : [entry],
  );
  const texts: [text: string, step: boolean][] = [
    ...(dish.notes ?? []).map((note): [string, boolean] => [note, false]),
    ...steps.map((step): [string, boolean] => [step.text ?? "", true]),
    [dish.description ?? "", false],
  ];
  const out: RecipeKeeps = {};
  for (const [text, step] of texts) {
    for (const sentence of sentences(text)) {
      const found = readKeepSentence(sentence, { name: dish.name, step });
      for (const place of ["fridge", "freezer"] as const) {
        const next = found[place];
        const held = out[place];
        if (next && (!held || roughDays(next.span) < roughDays(held.span))) {
          out[place] = next;
        }
      }
    }
  }
  return out;
}

// --- the answer -------------------------------------------------------------

export interface KeepAnswer {
  /** The span the date goes by; absent when nothing says. */
  span?: KeepSpan;
  /** Whose span that is. */
  by?: "recipe" | KeepSourceId;
  /** What the recipe says, when it says something. */
  recipe?: RecipeKeep;
  /** What the table says, when it has a row with this place. */
  table?: { span: KeepSpan; source: KeepSourceId };
  /** The table says not to freeze it, or that it freezes badly. */
  freezesBadly?: KeepSourceId;
}

/**
 * How long this dish keeps in one place. `thawed`: it is back from the
 * freezer, where the USDA's page gives any leftovers 3 to 4 days in the
 * fridge from then, and the recipe's words, about a fresh dish, don't count.
 */
export function keepFor(
  dish: KeepDish,
  place: KeepPlace,
  { thawed = false }: { thawed?: boolean } = {},
): KeepAnswer {
  if (thawed && place === "fridge") {
    const { source, fridge } = KEEP_TABLE.dish;
    return { span: fridge, by: source, table: { span: fridge!, source } };
  }
  const kind = dishKind(dish);
  const row: KeepRow | undefined =
    kind === "unknown" ? undefined : KEEP_TABLE[kind];
  const cell = row?.[place];
  const table =
    row && cell && cell !== "no"
      ? { span: cell, source: row.source }
      : undefined;
  const recipe = readRecipeKeeps(dish)[place];
  const byTable =
    table &&
    (!recipe ||
      (place === "fridge" &&
        row?.limit === true &&
        roughDays(table.span) < roughDays(recipe.span)));
  return {
    ...(byTable
      ? { span: table.span, by: table.source }
      : recipe
        ? { span: recipe.span, by: "recipe" as const }
        : {}),
    ...(recipe ? { recipe } : {}),
    ...(table ? { table } : {}),
    ...(row && cell === "no" ? { freezesBadly: row.source } : {}),
  };
}

/** The last day of a span counted from `day` (`YYYY-MM-DD`). */
export function keepUntil(day: string, { max, unit }: KeepSpan): string {
  const from = parseDayKey(day);
  if (unit !== "month") {
    return dayKey(addDays(from, unit === "week" ? max * 7 : max));
  }
  const at = from.month - 1 + max;
  const year = from.year + Math.floor(at / 12);
  const month = (at % 12) + 1;
  /* Jan 31 and a month is Feb 28, not March. */
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return dayKey({ year, month, day: Math.min(from.day, last) });
}

/** "3 to 4 days", "1 month". */
export function keepSpanText({ min, max, unit }: KeepSpan): string {
  const range =
    min === undefined || min === max ? `${max}` : `${min} to ${max}`;
  return `${range} ${unit}${max === 1 ? "" : "s"}`;
}

/** Where the date comes from, in a sentence or two. */
export function keepWhy(answer: KeepAnswer, place: KeepPlace): string {
  const where = place === "fridge" ? "in the fridge" : "in the freezer";
  const { by, recipe, table, freezesBadly } = answer;
  const recipeSays = recipe && `the recipe says ${keepSpanText(recipe.span)}`;
  const parts: string[] = [];
  if (by === "recipe") {
    parts.push(`The recipe says ${keepSpanText(recipe!.span)} ${where}.`);
  } else if (by && table) {
    const says = `${KEEP_SOURCES[by].who} says ${keepSpanText(table.span)} ${where}`;
    parts.push(
      recipeSays
        ? `${says}; ${recipeSays}. The date goes by the shorter one.`
        : `${says}.`,
    );
  } else if (!freezesBadly) {
    parts.push("The recipe doesn't say how long it keeps.");
  }
  if (freezesBadly && place === "freezer") {
    parts.push(
      `${KEEP_SOURCES[freezesBadly].who} says this kind of dish doesn't freeze well.`,
    );
  }
  return parts.join(" ");
}
