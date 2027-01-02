import { roundDrinks } from "../drinkMenuData";
import type { RoundDrink } from "../../util/round";
import { readDrinkRows, readRecipeFinder } from "./readDrinkMenu";

/** Every drink, ready to be put in a round (`/drinks/round`). */
export async function readDrinkRound(): Promise<RoundDrink[]> {
  const rows = await readDrinkRows();
  return roundDrinks(
    rows,
    await readRecipeFinder(rows.drinks.map(({ slug }) => slug)),
  );
}
