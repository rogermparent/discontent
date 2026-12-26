# Plans change, and chop once

Two readings of a meal plan, each worked out without a model. Neither has a page
yet.

- `common/util/planMove.ts`: a dinner moved, skipped or swapped for something
  else. Tests: `test/planMove.test.ts`.
- `common/util/prepOnce.ts`: what several dishes want cut the same way. Tests:
  `test/prepOnce.test.ts`.

## Plans change

Every change takes the plan's rows and gives back the rows to store. It writes
nothing and leaves the rows it was given alone, so keeping them is the Undo.

- **Which day.** A whole-day plan's `day`, a weekday label ("Wed · dinner") or a
  "Day 2" label. A row with none can't be moved. Labels are rewritten as they
  were written ("Tuesday" becomes "Wednesday", "Tue" becomes "Wed").
- **A whole meal moves**, so a dinner's sides go along. Lunch stays.
- **`pushMeal`, "Tomorrow instead".** Later dinners move along only to the first
  free night. A plan by `day` may grow a day (`extraDay`); a week of weekday
  labels is full at seven, and says `no-room`: offer the swap.
- **`swapMeals`** changes two nights and no others.
- **Leftovers.** One that would now come before its cook moves along by the same
  days, or trades places with another meal's. With nowhere to go the change is
  refused (`before-cook`) and names the rows. `old` lists leftovers now more than
  four days after their cook, the planner's own limit.
- **`skipDish`** leaves the night open. Its leftovers go too, or the first of
  them is cooked instead (`leftovers: "cook"`): the page should ask which.
- **`replaceDish`** scales the new dish for the same people. Its leftovers become
  the new dish's.
- **`spare`** says when a cook makes more than is now eaten. Nothing is rescaled
  quietly.
- **`insteadOf`** offers three recipes: the same part of the meal, at most a
  quarter longer (15 minutes for a short one), not on the plan, and not had
  lately while others fit. No fish where a later meal eats the leftovers.
- **Ticks.** A row's tick is keyed by its recipe and its place among that
  recipe's rows (`tickKeys`), and a cook keeps its key when its dish is swapped.
  So a page must carry ticks through `carryTicks` (this browser's) and
  `tickRenames` (any kept elsewhere), or a made batch's tick can land on the
  other one.

## Chop once

"Dice 4 onions: 1 for Monday, 3 for Wednesday."

- **Plain cuts only.** Chopped and diced are one job. Finely chopped, roughly
  chopped, minced, sliced, thinly sliced, grated, shredded and julienned are each
  their own. A line with a size, two cuts, or something bought ready is left out,
  and so are optional lines.
- **Amounts are never guessed.** "1 onion" and "1 cup onion" stay side by side. A
  line with no amount is listed ("some for Tuesday") and not summed.
- **Read from the ingredient lines.** "1 onion" with "dice the onion" in a step
  is not seen.
- Tried on 1,093 real recipes: 448 of the 830 that aren't drinks have a line to
  cut. Made-up weeks of five dinners, picked at random, had about four shared
  jobs in every ten weeks.

**How long it keeps** decides what is cut ahead. The careful end of each source
is used, and anything without a source is one job only for dishes of the same
day.

| Cut                                                                                                         | Days counted | Source says  |
| ----------------------------------------------------------------------------------------------------------- | ------------ | ------------ |
| Onion, carrot, celery, broccoli, cauliflower, asparagus, beet, Brussels sprouts, green beans, winter squash | 5            | up to a week |
| Bell pepper, mushroom, zucchini, summer squash, eggplant, cucumber                                          | 2            | 2 to 4 days  |
| Hard cheese, grated                                                                                         | 7            | 2 weeks      |
| Cabbage, shredded                                                                                           | 1            | 1 to 2 days  |

The first two rows are from [Maricopa County Public Health's Meal Prep
Vegetables](https://www.maricopa.gov/6881/Meal-Prep-Vegetables), the others from
[Ohio State University Extension's
HYG-5403](https://ohioline.osu.edu/factsheet/HYG-5403), both read 2026-12-25.
Garlic is not cut ahead: the extension services time it only in oil. Potatoes are
in the first source and left out, since they brown unless kept under water.

## What the pages still need

They wait for the plan page's look-back and kitchen diary (#153), which changes
the same files.

1. A menu on a planned dish, in the list and in the day grid: Tomorrow instead,
   Swap with, Skip it, Something else, and Undo. The save goes through the plan
   page's own (`planItemsKey` refuses it when the plan changed since).
2. Ticks carried over, in this browser and in the cooked log.
3. "Something else" given what was had lately (#153 reads it) and the recipes'
   servings.
4. An offer to refresh the shopping list after a change.
5. `readCuts` for each row in `planPageBuild.ts`, on the row's picks and
   fill-ins.
6. A "Chop once" panel in the plan's side column, naming its sources, with ticks
   that show the line as done in each dish's cook view (`rowKey` and `line` are
   there for it).
