# What goes with this

> **Durable doc**: the side, vegetable and drink offered under a main dish,
> and where each one's reason comes from.

Under a main dish, its page shows up to three more recipes from the same book:
a side, a vegetable and a drink. Each says why it was picked. Swap goes to the
next one (up to six a slot, then round again). Signed in, "Start a plan with
these 4" opens a new plan with the dishes shown; nothing is saved until the
form is.

No model is asked, and nothing is stored: it is worked out when the page is
made, so the public site has it too, offline included.

## Which recipes have it

A `main`, `soup`, `pizza` or `sandwich`, by its own tag or one under it. Not a
dessert, a drink, or a soup that is also a `side`.

## What is offered

| Slot      | What it takes                                                        |
| --------- | -------------------------------------------------------------------- |
| Side      | tagged `side`: a starch, or anything not a vegetable                 |
| Vegetable | tagged `side` or `salad`, and a vegetable, greens or a salad by kind |
| Drink     | tagged `drink`, but not a syrup, a mix or bitters                    |

- A salad with chicken, fish or meat in it is lunch: left out.
- A main that is its own starch (pasta, rice, pizza) is offered no side.
- A main tagged `vegetarian` or `vegan` is offered nothing with meat, by tag,
  name or line (bacon, fish sauce, lard).
- A recipe the main's own lines link to is part of it already.

## The reasons

Only ever something the book says, the strongest one shown:

1. **"On two of your plans with this"**: meal plans that serve both at the same
   meal. A week's plan counts only the same night; a collection never counts.
   A visitor to the public site reads "On two plans with this".
2. **"Both are Mexican"**: the nearest cuisine they share.
3. **"Lime is in both"**: an ingredient that carries through a meal, from a
   short list (`FLAVORS`). Onion, garlic and butter are not on it, and a line
   that says "or", "optional" or "garnish" doesn't count.
4. **"Also for Christmas"**: a holiday they share.
5. **"Cold, and needs no oven"** or **"Needs no oven"**: when the main's steps
   use the oven and the side's have steps that never mention one.
6. **"Ready in 15 minutes"**: 20 or less, for a side or a vegetable.

A recipe with none of these isn't offered, so a slot can be empty, and the
section isn't there when all three are. Two that score the same are ordered by
a draw fixed for the main, so different mains don't all lead with one salad.

## Code

- `common/util/goesWith.ts`: the slots, the reasons and the order. Pure.
- `common/controller/data/readGoesWith.ts`: what it reads. The book is kept in
  memory until the content moves (`readContentStamps`); the steps are read for
  each slot's 14 likeliest only.
- `common/components/View/GoesWith/`: the section, in `RecipeView` before
  "Appears in".

## Not done

- The installed app away from the editor (`/away`) draws recipes without it. A
  saved copy of a page has it as it was.
- A swap isn't remembered.
