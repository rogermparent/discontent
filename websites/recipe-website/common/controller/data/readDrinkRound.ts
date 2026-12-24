import type { RoundDrink } from "../../util/round";
import { roundDrink } from "../../util/roundDrink";
import { readDrinkRows } from "./readDrinkMenu";
import { recipeItems } from "./readRecipeItem";

/** Every drink, ready to be put in a round (`/drinks/round`). */
export async function readDrinkRound(): Promise<RoundDrink[]> {
  const { drinks } = await readDrinkRows();
  const recipes = await Promise.all(
    drinks.map(({ slug }) => recipeItems.read(slug)),
  );
  return drinks.flatMap(({ slug }, i) =>
    recipes[i] ? [roundDrink(slug, recipes[i])] : [],
  );
}
