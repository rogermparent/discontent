# Use first

What on the shelf has been there longest, on What can I make? (`/make`), for
whoever is signed in to the editor.

## What it does

- **The day is remembered.** Each thing put on the shared list of what's on
  hand (by hand, by Done shopping's "Put it on your shelf?", by the curator or
  the CLI) keeps the day it went on.
- **Bought again, it starts over.** Done shopping sets today on what was ticked
  and is on the shelf already, by the same name, once the list's Undo is past.
  Any other way of adding what is there already leaves its day alone.
- **"Use first" opens the page** when something is pressing: "milk · 5 days
  here. Clemson Extension says 5 to 7 days." Pressing a name asks for its
  recipes, as the shelf's labels do. Under it, up to three recipes that use
  most of them, in the page's own scope, with what is still to get.
- **Pressing** means past half the time its page gives, or two days left. With
  nothing pressing, the panel isn't there.
- **"Here longer than usual"** is what is over the longest its page gives. It
  is there to look at and is never offered a recipe.
- **"Used up"** takes a thing off the list; **"Got more"** counts it from
  today. Both have Undo, which puts the day back too.
- The home bar: vermouth, two months.

It never says that food has gone off, or that it is safe: a day on a list
can't know how a thing was kept. For the home bar the day is when it went on
the list, which may be before the bottle was opened.

## Where the times come from

`common/util/freshKeeps.ts`, beside [the leftovers' table](leftovers.md) and
under its rule: **every number was read on the page it names, on 2026-12-25.**
To add a row, open its page first.

| Read on                                 | What                                                                         |
| --------------------------------------- | ---------------------------------------------------------------------------- |
| [Clemson Extension, HGIC 3522][clemson] | vegetables, cilantro and parsley, fruit, milk, buttermilk, cream, sour cream |
| [FoodSafety.gov][chart]                 | raw chicken, ground meat, steaks, chops and roasts, salmon, shrimp, bacon    |
| [Colorado State][colorado]              | cucumbers, cream cheese, cottage cheese, ricotta, tofu                       |
| [America's Test Kitchen][atk]           | opened vermouth                                                              |

[clemson]: https://hgic.clemson.edu/factsheet/food-storage-refrigerator/
[chart]: https://www.foodsafety.gov/food-safety-charts/cold-food-storage-charts
[colorado]: https://extension.colostate.edu/resource/food-storage-for-safety-and-quality
[atk]: https://www.americastestkitchen.com/how_tos/11226-whats-the-shelf-life-of-dry-vermouth

- **No row, never listed:** homemade syrups (no page opened gave a time; two
  extension answers say only to refrigerate them), mint, basil, yogurt (its
  page counts from the sell-by date), and everything that keeps.
- An item is read by the end of its name ("baby spinach"), and never when it
  is canned, frozen, dried, a juice or a plant milk.

## Where it is kept

`<content>/inventory/since.json`, `{"since": {"<key>": "YYYY-MM-DD"}}`, written
in the same commit as `on-hand.json`. The list's own file is unchanged, so an
editor from before this still reads and writes it; what it adds has no day, and
what it takes off and puts back keeps the old one until "Got more".

What was on the shelf before this has no day, so it isn't listed until it is
put on again. The day is the editor's when it takes the change, so shopping
sent from out of range counts from when it arrives.

The public site has none of it (`test/exportInventoryGuard.test.ts`).

## Not done

- This browser's own list keeps no days: only the shared one does.
- The CLI, the HTTP API and the MCP tools don't say the days.
