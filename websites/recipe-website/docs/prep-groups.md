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

## Not built

A running total for a bowl, to weigh into without zeroing the scale. The grams
are there for most lines ("Show grams").
