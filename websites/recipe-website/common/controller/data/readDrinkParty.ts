import { partyDrinks, partyLinked, partyMades } from "../drinkMenuData";
import type { PartyDrink, PartyMade } from "../../util/partyAmounts";
import { readDrinkRows, readRecipeFinder } from "./readDrinkMenu";

/** Every drink as a party counts it, and the recipes they link. */
export async function readDrinkParty(): Promise<{
  drinks: PartyDrink[];
  made: Record<string, PartyMade>;
}> {
  const rows = await readDrinkRows();
  const drinks = partyDrinks(
    rows,
    await readRecipeFinder(rows.drinks.map(({ slug }) => slug)),
  );
  const linked = partyLinked(drinks);
  return { drinks, made: partyMades(linked, await readRecipeFinder(linked)) };
}
