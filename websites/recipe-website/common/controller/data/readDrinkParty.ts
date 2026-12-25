import type { PartyDrink, PartyMade } from "../../util/partyAmounts";
import { partyDrink, partyMade } from "../../util/partyDrink";
import { isZeroProof, readDrinkRows } from "./readDrinkMenu";
import { recipeItems } from "./readRecipeItem";

/** Every drink as a party counts it, and the recipes they link. */
export async function readDrinkParty(): Promise<{
  drinks: PartyDrink[];
  made: Record<string, PartyMade>;
}> {
  const { drinks: rows, zeroProofKeys } = await readDrinkRows();
  const recipes = await Promise.all(
    rows.map(({ slug }) => recipeItems.read(slug)),
  );
  const drinks = rows.flatMap(({ slug, tags }, i) =>
    recipes[i]
      ? [partyDrink(slug, recipes[i], isZeroProof(tags, zeroProofKeys))]
      : [],
  );
  const linked = new Set(
    drinks.flatMap(({ needs }) =>
      needs.flatMap((need) => (need.kind === "made" ? [need.key] : [])),
    ),
  );
  const made = await Promise.all(
    [...linked].map(async (slug) => {
      const recipe = await recipeItems.read(slug);
      return recipe ? [[slug, partyMade(slug, recipe)] as const] : [];
    }),
  );
  return { drinks, made: Object.fromEntries(made.flat()) };
}
