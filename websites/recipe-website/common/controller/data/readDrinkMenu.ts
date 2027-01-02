import { getTransformedRecipeImageProps } from "../../components/RecipeImage";
import {
  drinkChoices,
  drinkPlans,
  drinkRowKeys,
  drinkRows,
  isZeroProof,
  type DrinkMenuData,
  type DrinkRows,
} from "../drinkMenuData";
import { glassLabel } from "../../util/glassLabel";
import { menuDrinkName, menuIngredients } from "../../util/menuIngredients";
import type { Recipe } from "../types";
import { readDrinksPage } from "./readDrinksPage";
import { allRecipeFormerSlugs, currentRecipeSlug } from "./readFormerSlugs";
import { groupItems } from "./readGroupItem";
import { groupPages } from "./readGroupPages";
import { recipeItems } from "./readRecipeItem";
import { recipeTagReads } from "./readRecipeTagIndex";
import { tagTermReads } from "./readTagTerms";

export type { DrinkChoice, DrinkMenuData, DrinkPlan } from "../drinkMenuData";

/**
 * What a guest may read about one drink, and all of it: a file a drink on the
 * public site (`/menu/drink/<slug>.json`), so a phone asks for the drinks on
 * its menu and never holds the rest. No amounts, no steps, no link back.
 */
export interface GuestDrink {
  name: string;
  /** What is in it, in the recipe's order. */
  in: string[];
  glass?: string;
  zeroProof?: true;
  photo?: { src: string; srcSet?: string };
}

/** Every drink's row, from the pages' cached reads. */
export async function readDrinkRows(): Promise<DrinkRows> {
  const tree = await tagTermReads.tree.read();
  return drinkRows(
    tree,
    await Promise.all(
      drinkRowKeys(tree).map((key) => recipeTagReads.byTerm.readKey(key)),
    ),
  );
}

/** Recipes read ahead, to be found by slug. */
export async function readRecipeFinder(
  slugs: readonly string[],
): Promise<(slug: string) => Recipe | null | undefined> {
  const recipes = new Map(
    await Promise.all(
      slugs.map(async (slug) => [slug, await recipeItems.read(slug)] as const),
    ),
  );
  return (slug) => recipes.get(slug);
}

/**
 * The picker's reads (`/drinks/menu`), in both apps. The plans are the newest
 * page of groups: the night's is there, and last year's needn't be.
 */
export async function readDrinkMenu(): Promise<DrinkMenuData> {
  const [rows, { meta }, groups] = await Promise.all([
    readDrinkRows(),
    readDrinksPage(),
    groupPages.readHead(),
  ]);
  const [plans, find] = await Promise.all([
    drinkPlans(groups.items, rows, (slug) => groupItems.read(slug)),
    readRecipeFinder(rows.drinks.map(({ slug }) => slug)),
  ]);
  return { drinks: drinkChoices(rows, meta, find), plans };
}

/**
 * Every slug a menu's link may name: the drinks, and the slugs drinks were
 * renamed away from, so a code already printed keeps working.
 */
export async function readGuestDrinkSlugs(): Promise<string[]> {
  const [{ drinks }, former] = await Promise.all([
    readDrinkRows(),
    allRecipeFormerSlugs(),
  ]);
  const current = new Set(drinks.map(({ slug }) => slug));
  return [
    ...current,
    ...Object.keys(former).filter(
      (slug) => !current.has(slug) && current.has(former[slug]),
    ),
  ];
}

/** One drink for a guest; null for anything that is not a drink. */
export async function readGuestDrink(
  asked: string,
): Promise<GuestDrink | null> {
  const { drinks, zeroProofKeys } = await readDrinkRows();
  const isDrink = (slug: string | undefined) =>
    slug !== undefined && drinks.some((drink) => drink.slug === slug);
  const slug = isDrink(asked) ? asked : await currentRecipeSlug(asked);
  if (slug === undefined || !isDrink(slug)) return null;
  const recipe = await recipeItems.read(slug);
  if (!recipe) return null;
  const glass = glassLabel(recipe.drink?.glass);
  const photo = recipe.image
    ? await getTransformedRecipeImageProps({
        slug,
        image: recipe.image,
        alt: "",
        width: 192,
        height: 192,
      })
    : undefined;
  return {
    name: menuDrinkName(recipe),
    in: menuIngredients(recipe),
    ...(glass ? { glass } : {}),
    ...(isZeroProof(recipe.tags, zeroProofKeys) ? { zeroProof: true } : {}),
    ...(photo
      ? {
          photo: {
            src: photo.props.src,
            ...(photo.props.srcSet ? { srcSet: photo.props.srcSet } : {}),
          },
        }
      : {}),
  };
}
