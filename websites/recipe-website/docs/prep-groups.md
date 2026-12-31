# Prep groups

Roger, 2026-12-25: recipes should "focus on mise en place groups, like
ingredients that could be weighed sequentially in the same bowl": name the
groups on a step, press a button to list them all up front, with notes "like
what vessel they can go into directly".

## What is stored

A step's `prep` (`Instruction.prep`), beside its `uses`:

```json
{
  "text": "In a large bowl, whisk the flour, baking soda and salt.",
  "prep": [{ "name": "Dry mix", "note": "large bowl" }]
}
```

- **One group stores no list.** It has whatever the step uses, guessed or
  stored, so it follows the step when that changes.
- **More groups name their lines** in `uses`, as a step's own `uses` does. The
  group that names none has the rest. A line no group has is a group without a
  name.
- A line a group names is one the step brings in, even if its text never says
  so.
- **A step nobody grouped has no `prep`**, and nothing about it changed: no
  migration, no reindex. One group with neither name nor note is stored as
  nothing (`cleanPrep`).

`stepPrep` (`stepIngredients.ts`) works out the lines on the server;
`util/prepGroups.ts` is what the browser needs.

## On the page

- **"Prep groups"** sits beside the scaler, and in the cook view above its
  ingredient list. It shows only on a recipe with a group somebody named. It
  stays on, on that device, until pressed again (`prep-groups` in
  `state/kinds.ts`).
- The list goes in cooking order. Groups of one name are one, whichever steps
  they are on. A step nobody grouped is "For step 3". What no step brings in
  comes last, under "Not matched to a step".
- A line is the ingredient list's own line: its scale, unit, grams, pick and
  tick. One that goes in several groups ("sugar, divided") shows its whole
  amount in each, says where the rest goes, and is ticked in each.
- A group with every line ticked says "ready", there and when its step comes up
  in the cook view.
- Print follows what is shown.

## On the edit form

"Name this group" under a step, then a name. The note starts as the vessel the
step names, when it names just one (`vesselsIn`). "Add another group" starts an
empty one, and a tap on an ingredient moves it to the next group.

## Suggested by the model

The reading of what each step uses (`suggestUses.ts`) may also name groups. They
are offered under the step with its ingredients: Accept, then change the words,
or Dismiss. `checkGroups` keeps what the recipe's own words support:

- a group needs two or more of the step's lines, and no line is in two;
- a vessel must be one the steps name;
- a name is made of the recipe's words, or says no more than "Dry mix" does.

A step with a group of its own is never offered one, not with `--all-uses`
either. "Edit with AI" is not shown the groups, and they stay with their steps.

## The running weight

Roger, 2026-12-30: weigh a group into one bowl without zeroing the scale
between. Under each line of a group: **what it adds**, and in big type **what
the scale reads once it is in**. The scale is zeroed once, with the bowl on it.
In the Prep groups list on the page and in the cook view, and on paper.

`util/lineWeights.ts` reads each line's weight where the page is made
(`RecipePrep.weights`, by the line's words); `util/bowlWeight.ts` adds them up
in the browser; `View/Prep/BowlWeight.tsx` draws them.

- **When it shows.** On a group somebody named or noted, with two weights or
  more to add up, one of them 5 g or more. "For step 3" has none: nobody said
  its ingredients share a bowl. Nor has a drink, which is poured.
- **Whose units.** Grams once the recipe gives a line in grams, or with "Show
  grams" on. Ounces ("1 lb 8.5 oz") for a group the recipe gives two weights
  for in ounces or pounds, and no grams anywhere. A recipe all in cups shows
  nothing until "Show grams". It follows the scaler.
- **Whose weight.** The recipe's own is exact. "Show grams"' estimate, a range,
  "about", a can by its label and an "X or Y" line nobody picked a side of are
  marked ≈, and so is every total from there on.
- **No weight is never nothing.** An egg, a pinch, "to taste" and a drained can
  say "No weight, so not counted", and every total after names what it leaves
  out: "120 g + eggs". No average egg is used: it would put every later number
  out by an unknown amount. Past two names it says how many.
- **A line in several groups** says "Only some goes in, so not counted", as how
  much goes in each isn't stored. So does a "divided" line that only one step
  was found to use.
- **Picks and swaps.** A picked side of an "X or Y" line has its own weight. A
  swap ("Out of it?") and a plan's fill-in have none.
- **Ticks.** A tick means it is in the bowl. Lines ticked out of order keep the
  number the scale read as they went in, and the rest go on from there. Ticking
  in order moves nothing. A group with everything in reads as listed again, and
  paper always does.
- **Under 5 g** a kitchen scale is a gram or two out, so the line says "by
  spoon", or "light for a scale" when it gives no spoon. It still counts.
  Totals are whole grams.

## Not built

- The running weight in "For this step", in the cook view and under a step: a
  group can go over several steps, and only the list has all of it.
- How much of a split line goes in each group.
