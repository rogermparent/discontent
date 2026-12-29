# Pick a side of an "X or Y" line

> **Durable doc**: which lines offer their sides, what a tap changes, and what
> stays as written.

Under "1 cup chicken or beef stock" are two buttons, **chicken stock** and
**beef stock** (`View/Choices/LineSides.tsx`), in the ingredient list and in the
cook view. A tap, and the line says that one alone: in the list, the steps'
"Uses", the cook view, read aloud, "Send this recipe" and "Add to list". The
same button again, or **Show both**, puts it back.

- It is a pick like any other (`?pick=beef-stock`): in the address, and
  remembered for the recipe on this device. A plan's own `?pick=` still opens
  its side.
- Two lines with the same choice, a nut in the dough and on top, are picked
  together.
- A tick stays: ticks go by the line as written.
- **Nothing is written to the recipe**, and nothing is indexed: no reindex.

## Which lines

What `readAnyOrLine` reads (`common/util/orLines.ts`): "honey or maple syrup",
"1 oz gin (or vodka)", "1/4 cup honey or 1/2 cup maple sugar". Not "light or dark
brown sugar" (one food), "1 cup or more" or "100 g or 1/2 cup sugar" (one food
measured twice). A line whose sides it can't tell apart has no buttons.

A **plan row** offers fewer, only what `readOrLine` reads, since its picks are
stored. Both read those lines alike, keys and all, so a stored pick or an old
link still means the same. The shopping list reads what the page reads, or a
pick made there would be lost on the way.

## What does not follow

- **The steps' own words**: "stir in the stock" stays as written.
- **Nutrition** counts the first of the two.
- **Show grams** has the first one's weight, so another side shows none.
