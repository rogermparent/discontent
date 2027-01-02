import type { TermTree } from "@discontent/cms/taxonomies/tree";
import type { Group, Recipe } from "./types";
import { DRINK_ROOT, drinkMeta, type DrinkMetaLookup } from "./drinksPage";
import type { RecipeListEntry } from "./paginationConfigs";
import { tagSlug } from "./tagSlug";
import { mergeTermRows, subtreeKeys, type TermRow } from "./tagVocabulary";
import { walkGroupRecipes } from "../util/groupShoppingWalk";
import { menuDrinkName, menuIngredients } from "../util/menuIngredients";
import type { PartyDrink, PartyMade } from "../util/partyAmounts";
import { partyDrink, partyMade } from "../util/partyDrink";
import type { RoundDrink } from "../util/round";
import { roundDrink } from "../util/roundDrink";

/*
 * What the host's drinks pages list (`/drinks/menu`, `/round`, `/party`), the
 * pure half: the readers in `data/` read the indexes, and `library/` reads the
 * copy on a device with the editor out of reach (72a).
 */

const ZERO_PROOF = "zero-proof";

/** One drink as the menu's picker lists it. */
export interface DrinkChoice {
  slug: string;
  name: string;
  /** As the menu says it: without where the recipe is from. */
  menuName: string;
  /** What's in it, as the menu says it. */
  in: string[];
  /** Its base and style: `["Gin", "Sour"]`. */
  meta: string[];
  zeroProof: boolean;
}

/** A plan or collection with drinks in it, to start a menu from. */
export interface DrinkPlan {
  slug: string;
  name: string;
  drinks: string[];
}

export interface DrinkMenuData {
  /** Every drink, by name. */
  drinks: DrinkChoice[];
  /** Newest first. */
  plans: DrinkPlan[];
}

/** Every drink's row, newest first, and which tags say it has no alcohol. */
export interface DrinkRows {
  drinks: RecipeListEntry[];
  zeroProofKeys: ReadonlySet<string>;
}

/** The by-term rows `drinkRows` is made from. */
export const drinkRowKeys = (tree: TermTree | null | undefined): string[] =>
  subtreeKeys(tree, DRINK_ROOT);

export function drinkRows(
  tree: TermTree | null | undefined,
  rows: readonly (TermRow<RecipeListEntry> | null | undefined)[],
): DrinkRows {
  return {
    drinks: mergeTermRows(rows.map((row) => row?.items)),
    zeroProofKeys: new Set(subtreeKeys(tree, ZERO_PROOF)),
  };
}

export const isZeroProof = (
  tags: readonly string[] | undefined,
  keys: ReadonlySet<string>,
) => (tags ?? []).some((tag) => keys.has(tagSlug(tag)));

type FindRecipe = (slug: string) => Recipe | null | undefined;

/** The picker's drinks, by name. */
export function drinkChoices(
  { drinks, zeroProofKeys }: DrinkRows,
  meta: DrinkMetaLookup,
  find: FindRecipe,
): DrinkChoice[] {
  return drinks
    .map(({ slug, name, tags }) => {
      const recipe = find(slug);
      return {
        slug,
        name,
        menuName: menuDrinkName(recipe ?? { name }),
        in: recipe ? menuIngredients(recipe) : [],
        meta: drinkMeta(tags, meta),
        zeroProof: isZeroProof(tags, zeroProofKeys),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "en"));
}

/** Of `plans`, those with drinks in them, nested plans' too. */
export async function drinkPlans(
  plans: readonly { slug: string; name: string }[],
  { drinks }: DrinkRows,
  readGroup: (slug: string) => Promise<Group | null>,
): Promise<DrinkPlan[]> {
  const isDrink = new Set(drinks.map(({ slug }) => slug));
  const read = await Promise.all(
    plans.map(async ({ slug, name }): Promise<DrinkPlan> => {
      const { recipes } = await walkGroupRecipes(slug, readGroup, {
        maxRecipes: 500,
        maxVisits: 200,
      });
      return {
        slug,
        name,
        drinks: [...new Set(recipes.map((recipe) => recipe.slug))].filter(
          (each) => isDrink.has(each),
        ),
      };
    }),
  );
  return read.filter((plan) => plan.drinks.length > 0);
}

/** Every drink, ready to be put in a round. */
export function roundDrinks(
  { drinks }: DrinkRows,
  find: FindRecipe,
): RoundDrink[] {
  return drinks.flatMap(({ slug }) => {
    const recipe = find(slug);
    return recipe ? [roundDrink(slug, recipe)] : [];
  });
}

/** Every drink as a party counts it. */
export function partyDrinks(
  { drinks, zeroProofKeys }: DrinkRows,
  find: FindRecipe,
): PartyDrink[] {
  return drinks.flatMap(({ slug, tags }) => {
    const recipe = find(slug);
    return recipe
      ? [partyDrink(slug, recipe, isZeroProof(tags, zeroProofKeys))]
      : [];
  });
}

/** The recipes those drinks link, a syrup or a cordial, by slug. */
export const partyLinked = (drinks: readonly PartyDrink[]): string[] => [
  ...new Set(
    drinks.flatMap(({ needs }) =>
      needs.flatMap((need) => (need.kind === "made" ? [need.key] : [])),
    ),
  ),
];

export function partyMades(
  linked: readonly string[],
  find: FindRecipe,
): Record<string, PartyMade> {
  return Object.fromEntries(
    linked.flatMap((slug) => {
      const recipe = find(slug);
      return recipe ? [[slug, partyMade(slug, recipe)]] : [];
    }),
  );
}
