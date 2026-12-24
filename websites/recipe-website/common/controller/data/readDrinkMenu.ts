import { getTransformedRecipeImageProps } from "../../components/RecipeImage";
import { DRINK_ROOT, drinkMeta } from "../drinksPage";
import { tagSlug } from "../tagSlug";
import { mergeTermRows, subtreeKeys } from "../tagVocabulary";
import { glassLabel } from "../../util/glassLabel";
import { walkGroupRecipes } from "../../util/groupShoppingWalk";
import { menuDrinkName, menuIngredients } from "../../util/menuIngredients";
import { readDrinksPage } from "./readDrinksPage";
import { allRecipeFormerSlugs, currentRecipeSlug } from "./readFormerSlugs";
import { groupItems } from "./readGroupItem";
import { groupPages } from "./readGroupPages";
import { recipeItems } from "./readRecipeItem";
import { recipeTagReads } from "./readRecipeTagIndex";
import { tagTermReads } from "./readTagTerms";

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

/** The tree and every drink's row, the pages' cached reads. */
export async function readDrinkRows() {
  const tree = await tagTermReads.tree.read();
  const rows = await Promise.all(
    subtreeKeys(tree, DRINK_ROOT).map((key) =>
      recipeTagReads.byTerm.readKey(key),
    ),
  );
  return {
    drinks: mergeTermRows(rows.map((row) => row?.items)),
    zeroProofKeys: new Set(subtreeKeys(tree, ZERO_PROOF)),
  };
}

export const isZeroProof = (
  tags: readonly string[] | undefined,
  keys: ReadonlySet<string>,
) => (tags ?? []).some((tag) => keys.has(tagSlug(tag)));

/**
 * The picker's reads (`/drinks/menu`), in both apps. The plans are the newest
 * page of groups: the night's is there, and last year's needn't be.
 */
export async function readDrinkMenu(): Promise<DrinkMenuData> {
  const [{ drinks, zeroProofKeys }, { meta }, groups] = await Promise.all([
    readDrinkRows(),
    readDrinksPage(),
    groupPages.readHead(),
  ]);
  const isDrink = new Set(drinks.map(({ slug }) => slug));
  const plans = await Promise.all(
    groups.items.map(async ({ slug, name }): Promise<DrinkPlan> => {
      const { recipes } = await walkGroupRecipes(
        slug,
        (each) => groupItems.read(each),
        { maxRecipes: 500, maxVisits: 200 },
      );
      return {
        slug,
        name,
        drinks: [...new Set(recipes.map((recipe) => recipe.slug))].filter(
          (each) => isDrink.has(each),
        ),
      };
    }),
  );
  const recipes = await Promise.all(
    drinks.map(({ slug }) => recipeItems.read(slug)),
  );
  return {
    drinks: drinks
      .map(({ slug, name, tags }, i) => ({
        slug,
        name,
        menuName: menuDrinkName(recipes[i] ?? { name }),
        in: recipes[i] ? menuIngredients(recipes[i]) : [],
        meta: drinkMeta(tags, meta),
        zeroProof: isZeroProof(tags, zeroProofKeys),
      }))
      .sort((a, b) => a.name.localeCompare(b.name, "en")),
    plans: plans.filter((plan) => plan.drinks.length > 0),
  };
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
