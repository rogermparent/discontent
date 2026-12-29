/**
 * What "Add to shopping list" puts on a list for a recipe or a meal plan, as
 * items — worked out, not written (66d2). Pure: every read is injected.
 *
 * The rules are the editor's add (the shopping seat in the editor's curation
 * controller, `collectAdd` and `itemsFor`, epic 35 and on): a recipe's lines through
 * `expandRecipeLines` (sub-recipes opened, 38d; the reader's picks, 45e/65k;
 * a plan row's fill-ins, 65k2), each at its scale; a plan through
 * `walkGroupRecipes` (nested plans, scales multiplied down the path,
 * leftovers not bought twice, 58e1), every recipe row at the plan's scale
 * times its own. The editor's seat keeps its own copy for now (it is in the
 * files PR #42 changes); it can call these once both have landed.
 *
 * The static export runs these in the browser (66d2): its pages bake the
 * recipes and plans an add could read into `ShoppingSources` at build time
 * (`gatherShoppingSources`), and the browser adds from those alone — offline
 * too.
 */
import type Fraction from "fraction.js";
import type { Group, Recipe } from "../controller/types";
import type { Picks } from "./alternatives";
import type { Fills } from "./fills";
import { walkGroupRecipes } from "./groupShoppingWalk";
import { parseScale } from "./scale";
import { readAnyOrLine } from "./orLines";
import { readVariations } from "./readChoices";
import { expandRecipeLines, MAX_SUBRECIPE_DEPTH } from "./shoppingLines";
import { canonicalShoppingItem, type ShoppingItem } from "./shoppingTypes";

/** The editor's caps on a plan's walk (35c review). */
export const MAX_WALKED_RECIPES = 500;
export const MAX_WALKED_GROUPS = 2000;

/** What an add reads of a recipe: its name, its lines and its steps. */
export type ShoppingRecipeSource = Pick<Recipe, "name"> &
  Partial<Pick<Recipe, "ingredients" | "instructions">>;

/** What an add reads of a plan: its name and its rows. */
export type ShoppingGroupSource = Pick<Group, "name" | "items">;

export interface ShoppingReads {
  readRecipe(slug: string): Promise<ShoppingRecipeSource | null>;
  readGroup(slug: string): Promise<ShoppingGroupSource | null>;
}

/** An add's input, as the recipe and plan pages send it. */
export interface ShoppingAddRequest {
  recipe?: string;
  group?: string;
  /** `"2"`, `"1/2"`: the scale the reader set (the plan's, for a plan). */
  scale?: string;
  /** 45e/65k: the reader's picks among the recipe's alternatives. */
  picks?: Picks;
  /** 65k2: the page's fill-ins. */
  fills?: Fills;
}

export interface ShoppingAddOutcome {
  added: ShoppingItem[];
  warnings: string[];
  /** A plan's rows naming what does not exist. */
  missing?: { recipes: string[]; groups: string[] };
  cycles?: string[][];
}

export class ShoppingAddError extends Error {}

type Scale = Fraction;

function scaleText(scale: Scale | null): string | undefined {
  return scale && !scale.equals(1) ? scale.toFraction() : undefined;
}

interface Expansion {
  expand: boolean;
  readRecipe: ShoppingReads["readRecipe"];
  cache: Map<string, Promise<ShoppingRecipeSource | null>>;
  warnings: string[];
  newId(): string;
}

/** One recipe's lines as items, at `scale` (`null`: 1) — the editor's `itemsFor`. */
async function itemsFor(
  slug: string,
  recipe: ShoppingRecipeSource,
  scale: Scale | null,
  expansion: Expansion,
  via?: string[],
  picks?: Picks,
  fills?: Fills,
): Promise<ShoppingItem[]> {
  const { lines, warnings } = await expandRecipeLines(slug, recipe, {
    readRecipe: expansion.readRecipe,
    expand: expansion.expand,
    scale: scale ?? undefined,
    cache: expansion.cache,
    picks,
    fills,
  });
  for (const warning of warnings) {
    if (!expansion.warnings.includes(warning)) {
      expansion.warnings.push(warning);
    }
  }
  return lines.map(({ text, line, optional, factor, for: path, pick, fill }) =>
    canonicalShoppingItem({
      id: expansion.newId(),
      text,
      recipe: slug,
      recipeName: recipe.name,
      line,
      scale: scaleText(scale ? scale.mul(factor) : factor),
      via,
      optional,
      for: path,
      pick: path.length === 0 ? pick : undefined,
      fills: path.length === 0 ? fill : undefined,
    }),
  );
}

/**
 * A recipe's or a plan's items, as the editor's add makes them — with the
 * same warnings. Throws `ShoppingAddError` for what nothing can be added
 * from: no such recipe or plan, a plan too big to walk.
 */
export async function collectShoppingAdd(
  input: ShoppingAddRequest,
  reads: ShoppingReads,
  {
    newId,
    expand = true,
  }: {
    /** A new item's id: a lowercase ULID, as the editor mints them. */
    newId(): string;
    /** The `subRecipes` switch (38-D4): on unless the list turns it off. */
    expand?: boolean;
  },
): Promise<ShoppingAddOutcome> {
  const scale = parseScale(input.scale);
  const warnings: string[] = [];
  const expansion: Expansion = {
    expand,
    readRecipe: reads.readRecipe,
    cache: new Map(),
    warnings: [],
    newId,
  };
  const outcome: ShoppingAddOutcome = { added: [], warnings };

  if (input.recipe !== undefined) {
    const recipe = await reads.readRecipe(input.recipe);
    if (!recipe) {
      throw new ShoppingAddError(`There is no recipe "${input.recipe}".`);
    }
    outcome.added = await itemsFor(
      input.recipe,
      recipe,
      scale,
      expansion,
      undefined,
      input.picks,
      input.fills,
    );
    if (outcome.added.length === 0) {
      warnings.push(`${recipe.name} has no ingredient lines.`);
    }
  } else if (input.group !== undefined) {
    const root = await reads.readGroup(input.group);
    if (!root) throw new ShoppingAddError(`There is no plan "${input.group}".`);
    const walk = await walkGroupRecipes(
      input.group,
      (slug) =>
        (slug === input.group
          ? Promise.resolve(root)
          : reads.readGroup(slug)) as Promise<Group | null>,
      { maxRecipes: MAX_WALKED_RECIPES, maxVisits: MAX_WALKED_GROUPS },
    );
    if (walk.truncated) {
      throw new ShoppingAddError(
        `${root.name} expands to more than ${MAX_WALKED_RECIPES} recipe rows ` +
          `(or ${MAX_WALKED_GROUPS} sub-plan visits): a sub-plan listed more ` +
          "than once at several levels multiplies. Nothing was added.",
      );
    }
    const recipes = new Map<string, ShoppingRecipeSource | null>();
    const missingRecipes: string[] = [];
    for (const walked of walk.recipes) {
      if (!recipes.has(walked.slug)) {
        recipes.set(walked.slug, await reads.readRecipe(walked.slug));
      }
      const recipe = recipes.get(walked.slug);
      if (!recipe) {
        if (!missingRecipes.includes(walked.slug)) {
          missingRecipes.push(walked.slug);
        }
        continue;
      }
      const effective = scale ? walked.scale.mul(scale) : walked.scale;
      outcome.added.push(
        ...(await itemsFor(
          walked.slug,
          recipe,
          effective,
          expansion,
          walked.via,
          walked.picks,
          walked.fills,
        )),
      );
    }
    if (missingRecipes.length > 0 || walk.missing.length > 0) {
      outcome.missing = { recipes: missingRecipes, groups: walk.missing };
    }
    if (walk.cycles.length > 0) outcome.cycles = walk.cycles;
    if (missingRecipes.length > 0) {
      warnings.push(
        `Skipped recipes that do not exist: ${missingRecipes.join(", ")}.`,
      );
    }
    if (walk.missing.length > 0) {
      warnings.push(
        `Skipped sub-groups that do not exist: ${walk.missing.join(", ")}.`,
      );
    }
    for (const cycle of walk.cycles) {
      warnings.push(`Skipped a cycle: ${cycle.join(" → ")}.`);
    }
    for (const cut of walk.tooDeep) {
      warnings.push(`Skipped a plan nested too deep: ${cut.join(" → ")}.`);
    }
    if (walk.recipes.length === 0) {
      warnings.push(`${root.name} lists no recipes.`);
    }
  } else {
    throw new ShoppingAddError("Name a recipe or a plan to add.");
  }
  warnings.push(...expansion.warnings);
  return outcome;
}

// --- baking the reads (the export's build) --------------------------------------

/**
 * Every recipe and plan an add from one page could read, trimmed to what an
 * add reads: the plan's tree (each group once), its recipes, and every
 * recipe a line links — on every side of every choice and of every "X or Y"
 * line (65k), and in a plan row's fill-ins (65k2), so a pick the reader
 * makes later still finds its sub-recipe — down to `MAX_SUBRECIPE_DEPTH`.
 * `null` marks a slug that does not exist, so the browser's add warns as
 * the editor's does.
 */
export interface ShoppingSources {
  recipes: Record<string, ShoppingRecipeSource | null>;
  groups: Record<string, ShoppingGroupSource | null>;
}

function trimRecipe(recipe: Recipe | null): ShoppingRecipeSource | null {
  if (!recipe) return null;
  return {
    name: recipe.name,
    ...(recipe.ingredients ? { ingredients: recipe.ingredients } : {}),
    ...(recipe.instructions ? { instructions: recipe.instructions } : {}),
  };
}

/** Every `/recipe/<slug>` a text links, relative or on any host. */
const RECIPE_LINKS =
  /\]\(\s*(?:https?:\/\/[^/\s)]+)?\/recipe\/([^/\s)#?]+)[^)]*\)/g;

export function linkedRecipeSlugs(text: string): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(RECIPE_LINKS)) {
    let slug = match[1];
    try {
      slug = decodeURIComponent(slug);
    } catch {
      /* As written. */
    }
    if (!found.includes(slug)) found.push(slug);
  }
  return found;
}

/**
 * Each text an add could read from a recipe's lines: the lines as written,
 * and each side of each "X or Y" line alone (what a pick makes of it).
 */
function lineTexts(recipe: ShoppingRecipeSource): string[] {
  const texts = (recipe.ingredients ?? []).map(({ ingredient }) => ingredient);
  if (recipe.ingredients?.length) {
    for (const choice of readVariations(recipe, readAnyOrLine).lines ?? []) {
      for (const line of choice.lines) texts.push(...line.texts);
    }
  }
  return texts;
}

/**
 * Bake the sources for one page. A recipe or plan that does not exist is
 * `null`; a read that fails otherwise (the disk, a broken record) fails the
 * build rather than reading as missing.
 */
export async function gatherShoppingSources(
  input: Pick<ShoppingAddRequest, "recipe" | "group">,
  read: {
    readRecipe(slug: string): Promise<Recipe | null>;
    readGroup(slug: string): Promise<Group | null>;
  },
): Promise<ShoppingSources> {
  const sources: ShoppingSources = { recipes: {}, groups: {} };
  const readRecipe = async (slug: string) => {
    if (!(slug in sources.recipes)) {
      sources.recipes[slug] = trimRecipe(await read.readRecipe(slug));
    }
    return sources.recipes[slug];
  };
  const roots: string[] = [];
  if (input.recipe !== undefined) roots.push(input.recipe);
  if (input.group !== undefined) {
    const walk = await walkGroupRecipes(
      input.group,
      async (slug) => {
        const group = await read.readGroup(slug);
        sources.groups[slug] = group
          ? { name: group.name, items: group.items }
          : null;
        return group;
      },
      { maxRecipes: MAX_WALKED_RECIPES, maxVisits: MAX_WALKED_GROUPS },
    );
    for (const walked of walk.recipes) {
      if (!roots.includes(walked.slug)) roots.push(walked.slug);
      /* 65k2: a row's fill-in may itself link a recipe. */
      for (const value of Object.values(walked.fills ?? {})) {
        for (const slug of linkedRecipeSlugs(value)) {
          if (!roots.includes(slug)) roots.push(slug);
        }
      }
    }
  }
  /* Breadth first, one level of linked recipes at a time. */
  let level = roots;
  for (let depth = 0; depth <= MAX_SUBRECIPE_DEPTH && level.length; depth++) {
    const next: string[] = [];
    for (const slug of level) {
      const recipe = await readRecipe(slug);
      if (!recipe) continue;
      for (const text of lineTexts(recipe)) {
        for (const linked of linkedRecipeSlugs(text)) {
          if (!(linked in sources.recipes)) next.push(linked);
        }
      }
    }
    level = [...new Set(next)];
  }
  return sources;
}

/** Reads over baked sources: what is not in them does not exist. */
export function sourcesReads(sources: ShoppingSources): ShoppingReads {
  return {
    readRecipe: async (slug) => sources.recipes[slug] ?? null,
    readGroup: async (slug) => sources.groups[slug] ?? null,
  };
}
