/**
 * A plan or a collection as a little cookbook: every recipe it cooks, in its
 * order, as plain words at the amounts the plan has, ready to be laid out and
 * printed (`components/Booklet`).
 *
 * - **What the plan cooks**: a row's scale, picks and fill-ins are worked in, a
 *   sub-plan's recipes are in their place, and leftovers aren't a second
 *   recipe (`walkGroupRecipes`). The same recipe cooked the same way twice is
 *   one page that says both.
 * - **A recipe a line links to** ("1 [pie crust]") comes at the end, since a
 *   book without it can't be cooked from.
 * - **Drinks go two to a sheet**, when they stand together; a dish has its own.
 *
 * Pure: the recipes are handed over by `readBooklet`'s reader.
 */
import Fraction from "fraction.js";
import {
  DRINK_METHOD_LABELS,
  type Group,
  type Ingredient,
  type Recipe,
} from "../controller/types";
import { pathIngredients, pathTimes, shownPath } from "./alternatives";
import {
  drinkCount,
  drinkCountLabel,
  drinkYieldBase,
  isDrinkRecipe,
} from "./drinkCount";
import { applyStepFills, knownFills } from "./fills";
import { formatDurationLong } from "./formatDuration";
import {
  walkGroupRecipes,
  type ReadGroup,
  type WalkedRecipe,
} from "./groupShoppingWalk";
import { itemVariationView } from "./itemVariation";
import { readVariations } from "./readChoices";
import { IMPORTED_FROM, plain, yieldText } from "./recipeAsText";
import { cleanNotes } from "./recipeNotes";
import { formatScale } from "./scale";
import type { AmountView } from "./scaledAmount";
import { siteLabel } from "./siteNames";

/** The paper: a letter sheet, half of one, or a 4×6 card. */
export type BookletSize = "letter" | "half" | "card";

export const BOOKLET_SIZES: ReadonlyArray<{
  value: BookletSize;
  label: string;
  /** For `@page`. */
  page: string;
  margin: string;
}> = [
  { value: "letter", label: "Letter", page: "8.5in 11in", margin: "0.7in" },
  {
    value: "half",
    label: "Half letter",
    page: "5.5in 8.5in",
    margin: "0.5in",
  },
  { value: "card", label: "4×6 card", page: "4in 6in", margin: "0.3in" },
];

export function bookletSize(value: string | undefined): BookletSize {
  return BOOKLET_SIZES.find((size) => size.value === value)?.value ?? "letter";
}

/** An ingredient line, or a heading over some. */
export interface BookletLine {
  text: string;
  heading?: true;
}

/** A step with its number, or a heading over some. */
export interface BookletStep {
  text: string;
  number?: number;
}

export interface BookletRecipe {
  /** Its place in the book, from 1: what the contents go by. */
  number: number;
  slug: string;
  name: string;
  /** What it is there for: "Dinner", "Mon · Dinner and Thu · Lunch". */
  label?: string;
  /** "pistachios": which way the plan cooks it. */
  variation?: string;
  about?: string;
  image?: string;
  drink: boolean;
  /** "Serves 8", "Prep 20 minutes", "Shaken", "Coupe": a line of facts. */
  facts: string[];
  /** Said where the amounts are not the recipe's own. */
  scaled?: string;
  ingredients: BookletLine[];
  steps: BookletStep[];
  notes: string[];
  /** "Budget Bytes". */
  source?: string;
}

export interface Booklet {
  name: string;
  about?: string;
  recipes: BookletRecipe[];
  /** What stands on each sheet, as indexes into `recipes`. */
  sheets: number[][];
  /** Recipes and plans it names that aren't there any more, by slug. */
  missing: string[];
  /** The plan went on past `MAX_RECIPES`. */
  cut?: true;
}

export interface BookletReads {
  group: ReadGroup;
  recipe: (slug: string) => Promise<Recipe | null>;
}

/** The longest book: past this the plan is cut, and the page says so. */
const MAX_RECIPES = 150;

const LINK = /\]\(\/recipe\/([^)\s?#]+)/g;

/** A line as plain words on one line. */
function oneLine(text: string | undefined, view: AmountView): string {
  return plain(text, view).replace(/\s*\n\s*/g, " ");
}

type Row = Pick<WalkedRecipe, "slug" | "scale" | "picks" | "fills">;

/** One recipe as its page has it, and the recipes its lines link to. */
export function bookletRecipe(
  recipe: Recipe,
  { slug, scale, picks, fills: wanted }: Row,
): { page: Omit<BookletRecipe, "number">; links: string[] } {
  const choices = readVariations(recipe);
  const fills = knownFills(choices.fills ?? [], wanted);
  const path = shownPath(choices, picks, fills);
  const view: AmountView = scale.equals(1) ? {} : { multiplier: scale };
  const drink = isDrinkRecipe(recipe);

  const lines: Ingredient[] = pathIngredients(
    recipe.ingredients ?? [],
    path,
  ).filter((_, index) => path.lines[index] !== false);
  const ingredients = lines.flatMap(({ ingredient, type }): BookletLine[] => {
    const text = oneLine(ingredient, view);
    if (!text) return [];
    return type === "heading"
      ? [{ text: text.replace(/:$/, ""), heading: true }]
      : [{ text }];
  });

  let number = 0;
  const step = ({ name, text }: { name?: string; text?: string }) => {
    const words = [
      name ? `${oneLine(name, view).replace(/[.:]$/, "")}:` : "",
      oneLine(applyStepFills(text ?? "", choices.fills ?? [], fills), view),
    ]
      .filter(Boolean)
      .join(" ");
    return words ? [{ text: words, number: ++number }] : [];
  };
  const steps = (recipe.instructions ?? []).flatMap(
    (entry, index): BookletStep[] => {
      if (path.entries[index] === false) return [];
      if (!("instructions" in entry)) return step(entry);
      const inside = (entry.instructions ?? []).flatMap(step);
      const heading = oneLine(entry.name, view).replace(/:$/, "");
      return heading && inside.length > 0
        ? [{ text: heading }, ...inside]
        : inside;
    },
  );

  const recipeYield = path.yield ?? recipe.recipeYield;
  const counted = drink ? drinkYieldBase(recipeYield) : undefined;
  const { prepTime, cookTime, totalTime } = pathTimes(recipe, path.times);
  const time = (label: string, minutes: number) =>
    minutes ? `${label} ${formatDurationLong(minutes)}` : "";
  const spec = recipe.drink;
  const facts = [
    counted === undefined
      ? yieldText(recipeYield, view)
      : `Makes ${drinkCountLabel(drinkCount(counted, view.multiplier))}`,
    ...(drink
      ? [
          spec?.method ? (DRINK_METHOD_LABELS[spec.method] ?? spec.method) : "",
          spec?.glass ?? "",
          spec?.ice ? `Ice: ${spec.ice}` : "",
          spec?.garnish ? `Garnish: ${oneLine(spec.garnish, view)}` : "",
        ]
      : [
          time("Prep", prepTime),
          time("Cook", cookTime),
          totalTime === prepTime || totalTime === cookTime
            ? ""
            : time("Total", totalTime),
        ]),
  ].filter(Boolean);

  const variation = itemVariationView(choices, {
    variation: { picks, fills: wanted },
  })?.label;
  const about = plain(recipe.description, view)
    .replace(IMPORTED_FROM, "")
    .trim();
  const source =
    recipe.source?.name || (recipe.source && siteLabel(recipe.source.url));
  const notes = cleanNotes(recipe.notes).flatMap((note) => {
    const text = plain(note, view);
    return text ? [text] : [];
  });

  return {
    page: {
      slug,
      name: recipe.name,
      ...(variation ? { variation } : {}),
      ...(about ? { about } : {}),
      ...(recipe.image ? { image: recipe.image } : {}),
      drink,
      facts,
      ...(view.multiplier && counted === undefined
        ? { scaled: `Amounts are for ${formatScale(scale)} the recipe.` }
        : {}),
      ingredients,
      steps,
      notes,
      ...(source ? { source } : {}),
    },
    links: lines.flatMap(({ ingredient }) =>
      [...ingredient.matchAll(LINK)].map(([, linked]) => linked),
    ),
  };
}

/** "Mon · Dinner and Thu · Lunch". */
function joined(labels: readonly string[]): string | undefined {
  const each = [...new Set(labels.filter(Boolean))];
  if (each.length <= 1) return each[0];
  return `${each.slice(0, -1).join(", ")} and ${each.at(-1)}`;
}

/** What makes two rows the same page: the recipe, how much, and which way. */
function rowKey({ slug, scale, picks, fills }: Row): string {
  const sorted = (picked: Record<string, string> = {}) =>
    Object.entries(picked).sort(([a], [b]) => (a < b ? -1 : 1));
  return JSON.stringify([
    slug,
    scale.toFraction(),
    sorted(picks),
    sorted(fills),
  ]);
}

/** Two drinks to a sheet while they stand together, a dish on its own. */
function sheetsOf(
  recipes: ReadonlyArray<{ drink: boolean }>,
  size: BookletSize,
): number[][] {
  const sheets: number[][] = [];
  recipes.forEach(({ drink }, index) => {
    const last = sheets.at(-1);
    if (
      size !== "card" &&
      drink &&
      last?.length === 1 &&
      recipes[last[0]].drink
    ) {
      last.push(index);
    } else sheets.push([index]);
  });
  return sheets;
}

/** The book of the group at `slug`. */
export async function buildBooklet(
  group: Group,
  slug: string,
  reads: BookletReads,
  size: BookletSize = "letter",
): Promise<Booklet> {
  const walk = await walkGroupRecipes(slug, reads.group, {
    maxRecipes: MAX_RECIPES,
    maxVisits: MAX_RECIPES * 4,
  });
  const rows = new Map<string, Row & { labels: string[] }>();
  for (const { label = "", ...row } of walk.recipes) {
    const same = rows.get(rowKey(row));
    if (same) same.labels.push(label);
    else rows.set(rowKey(row), { ...row, labels: [label] });
  }

  const missing = [...walk.missing];
  const pages: Array<Omit<BookletRecipe, "number">> = [];
  /** Linked recipe → the names of what needs it. */
  const linked = new Map<string, string[]>();
  const have = new Set([...rows.values()].map((row) => row.slug));
  const add = (recipe: Recipe, row: Row, label?: string) => {
    const { page, links } = bookletRecipe(recipe, row);
    pages.push({ ...page, ...(label ? { label } : {}) });
    for (const each of links) {
      if (have.has(each)) continue;
      const needed = linked.get(each) ?? [];
      if (!needed.includes(recipe.name)) needed.push(recipe.name);
      linked.set(each, needed);
    }
  };
  const lose = (gone: string) => {
    if (!missing.includes(gone)) missing.push(gone);
  };

  const read = await Promise.all(
    [...rows.values()].map(async (row) => ({
      row,
      recipe: await reads.recipe(row.slug),
    })),
  );
  for (const { row, recipe } of read) {
    if (recipe) add(recipe, row, joined(row.labels));
    else lose(row.slug);
  }
  /* A Map keeps what is added while it is walked: a crust's own links too. */
  for (const [each, needed] of linked) {
    if (pages.length >= MAX_RECIPES) break;
    have.add(each);
    const recipe = await reads.recipe(each);
    if (recipe) {
      add(
        recipe,
        { slug: each, scale: new Fraction(1) },
        `For ${joined(needed)}`,
      );
    } else lose(each);
  }

  const recipes = pages.map((page, index) => ({ number: index + 1, ...page }));
  const about = plain(group.description, {});
  return {
    name: group.name,
    ...(about ? { about } : {}),
    recipes,
    sheets: sheetsOf(recipes, size),
    missing,
    ...(walk.truncated ? { cut: true } : {}),
  };
}
