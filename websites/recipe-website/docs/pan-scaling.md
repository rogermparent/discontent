# "My pan" and "What I have"

A button beside the scaler, on a recipe's page and in its cook view, on both
sites. It says "My pan" where the recipe names a pan and "What I have"
otherwise, and opens a sheet with both:

- **My pan**: the recipe's pan and yours, and the scale that makes one fit the
  other.
- **What I have**: one ingredient and how much of it there is, and the scale
  that uses it.

Either only sets the scale, as typing in Multiply does. **Cooking times and the
oven's heat are never rewritten**; the sheet says so. Drinks don't have it: their
scaler counts drinks.

- `common/util/pans.ts`: reading pans, and fitting one to another.
- `common/util/haveScale.ts`: the scale an amount allows.
- `common/util/scaleHelp.ts`: what both need of a recipe, worked out where the
  page is rendered, so the ingredient reader doesn't ship to the browser.
- `common/components/View/Multiplier/ScaleToFit.tsx`: the button and the sheet.

## The recipe's pan

Read from the steps, else the yield ("One 9-inch pie"). A size counts only with
a pan word straight after it, so "a 12-inch circle" and "2-inch pieces" are no
pans. Baking sheets and saucepans never count, and a skillet only where nothing
else is named.

It asks, with what it found first, when the steps name two different pans, or
several without saying how many ("the 9-inch pans"). "A 9x13 or two 9-inch
rounds" is one answer, the first. The recipe's pan can always be changed by
pressing it.

## What a pan holds

Each pan has a `room`: the cake it bakes, in the cups a chart gives a flat pan.

| Pan                                    | Room                                                    |
| -------------------------------------- | ------------------------------------------------------- |
| Round, square, oblong, springform, pie | its area, an eighth of a cup to the square inch         |
| Loaf                                   | the chart's volume: 8 × 4 is 4 cups, 8½ × 4½ 6, 9 × 5 8 |
| Muffin tin                             | half a cup each, and a third more                       |
| Bundt                                  | its cups (a 10 inch is 12), and a third more            |

- **Area for flat pans** keeps the food as deep as the recipe's, which is what
  keeps the baking time close. It is also the chart's volume: 8 cups for an 8 × 8
  and a 9 inch round, 14 for a 9 × 13.
- **A third more** because muffin tins and Bundt pans are filled about two thirds
  where a cake pan is filled half. It gives the usual swaps at one batch: a loaf
  or an 8 × 8 for 12 muffins, a 9 × 13 for a Bundt.

The volumes are [Joy of Baking's](https://www.joyofbaking.com/PanSizes.html), and
the swaps were checked against
[King Arthur's](https://www.kingarthurbaking.com/blog/2019/04/23/the-essential-alternative-baking-pan-sizes)
and [Sally's](https://sallysbakingaddiction.com/cake-pan-sizes/). Read 24
December 2026.

The scale is the nearest of ⅛, ⅙, ¼, ⅓, ½, ⅔, ¾ and 1, then quarters. When that is
more than an eighth off the pan's share, the sheet says it sits deeper or
shallower.

## What I have

Every line with one amount the scaler changes. A weight can be given in lb, oz, g
or kg, a volume in cups, spoons or ml, and a measured line in grams too where its
grams are known (the recipe's own, or the bank's).

The scale is the largest that doesn't ask for more than there is, or for a
twentieth more at most.

## Not done

Ramekins and jars. A pan of your own that is remembered.
