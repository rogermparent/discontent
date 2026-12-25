# Leftovers

What is in the fridge and the freezer, and what to eat first. `/leftovers` in
the editor, signed in only; ⌘K finds it as "Leftovers", "freezer" or "eat by".

## What it does

- **Put some away:** how many portions, fridge or freezer, the day it was
  made, and a last day of your own if you want one. On the Leftovers page,
  type a name or pick a recipe. On a recipe's page the "Add leftovers" button
  comes once the dish has been marked Made it (or has some put away).
- **The list:** the fridge, then the freezer, each with the soonest last day
  on top. A row says the day, who gives it, how much is left and when it was
  made. The last day is bold from the day before, and carries a red mark once it
  is over in the fridge.
- **A tap:** "Ate one", "Ate it all", "Freeze it", "Thaw it". Each has Undo,
  which puts the entry back as it was.
- **On a recipe's page:** "3 portions in the fridge. Eat by Thu, Dec 24."
- Offline, a page shows what it last had and its buttons say why they wait.

## Where the day comes from

`common/util/keepTimes.ts`: a short written table, and what the recipe says.
**Every number was read on the page it names, on 2026-12-25.** To add a row,
open its page first; never add one from memory.

| Dish                                    | Fridge     | Freezer       | Read on                    |
| --------------------------------------- | ---------- | ------------- | -------------------------- |
| Cooked dishes (anything not below)      | 3–4 days   | 3–4 months    | [USDA][usda]               |
| Salads                                  | 3–4 days   | none given    | [USDA][usda]               |
| Soups, stews, chili                     | 3–4 days   | 2–3 months    | [FoodSafety.gov][chart]    |
| Pizza                                   | 3–4 days   | 1–2 months    | [FoodSafety.gov][chart]    |
| Quiche                                  | 3–5 days   | 2–3 months    | [FoodSafety.gov][chart]    |
| Egg casseroles                          | 3–4 days   | 2–3 months    | [FoodSafety.gov][chart]    |
| Egg, chicken, ham, tuna, macaroni salad | 3–4 days   | freezes badly | [FoodSafety.gov][chart]    |
| Custard, cream and chiffon pies         | 3–4 days   | don't         | [FoodSafety.gov][chart]    |
| Pumpkin and pecan pies                  | 3–4 days   | 1–2 months    | [FoodSafety.gov][chart]    |
| Fruit pies                              | 2–3 days   | 2–4 months    | [Colorado State][colorado] |
| Cookies                                 | 2–3 weeks  | 6–12 months   | [Colorado State][colorado] |
| Bread                                   | 2–3 weeks  | 2–3 months    | [Colorado State][colorado] |
| Muffins and quick breads                | none given | 2–3 months    | [Colorado State][colorado] |
| Cakes, plain / frosted                  | none given | 2–4 / 1 month | [Colorado State][colorado] |

[usda]: https://www.fsis.usda.gov/food-safety/safe-food-handling-and-preparation/food-safety-basics/leftovers-and-food-safety
[chart]: https://www.foodsafety.gov/food-safety-charts/cold-food-storage-charts
[colorado]: https://extension.colostate.edu/resource/food-storage-for-safety-and-quality

- **The last day of the range** is the date shown.
- **The recipe's own words** ("Leftovers keep in the refrigerator for up to 3
  days") are read from its notes, steps and description, by plain statements
  only. Dough, marinades, a wait and a part of the dish (its dressing) are
  never read as the dish keeping.
- **In the fridge the shorter one wins** where the USDA or FoodSafety.gov has
  a time for that kind of dish, and the row says both. In the freezer, where
  the times are about taste, and for bread and cookies, the recipe's words win.
- **Thawed** food gets the USDA's 3 to 4 days from the day it came out.
- **What the table has no row for has no day**: jam, candy, a sauce, a filled
  bake. The row says so; the cook can set one.
- The words are "Eat by" and "Best by". Nothing here says food is safe, and
  the page says the day can't know how the food was cooled or kept.

A dish's kind is read from its tags and its name (`dishKind`), so a dish filed
or named oddly can read the wrong row; the row always names its source.

## Where it is kept

`<content>/leftovers/<ulid>.json`, one file per dish:
`{recipe?, name, made, place, since?, thawed?, portions, eatBy?}`. As the
cooked log ([made-it.md](made-it.md)): not a content type, no index, one
commit a write, `leftovers` in `UNINDEXED_DIRECTORIES`, a rename follows in its
own commit, a deleted recipe's leftovers stay by name, and
`test/exportInventoryGuard.test.ts` pins that the public site reaches none of
it. Only a day set by hand is stored; the rest is worked out on each read.

**Update both machines together.** An editor from before this rebuilds its
index once for every leftover synced to it: slow, not harmful.

## Not done

- Asking "Any left?" right after Made it. The form it belongs in is being
  changed by the kitchen diary.
- A meal plan taking a portion as a dinner.
- The CLI, the HTTP API and the MCP tools: no seat reads or writes it.
- Changing it while the editor is out of reach.
