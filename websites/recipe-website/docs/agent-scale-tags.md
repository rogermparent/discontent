# Scale tags — which numbers scale with the recipe

A number wrapped as `<Multiplyable baseNumber="2" />` scales when the reader
changes the recipe's size. It can stand in an ingredient line, the yield, a
step's text and a step group's yield. This page records how those tags are
set (December 2026, after Roger found "2 lb pork cut into 2 inch pieces"
tagged on both numbers).

## Decisions

- **Automatic tags stay the default, and only on amounts.**
  `createIngredient` (`common/util/parseIngredients.ts`, `readsAsAmount`)
  leaves alone a size ("2 inch pieces", "9-inch", `1"`, "10x12 cm"), a
  temperature ("350°F"), a time ("8 hours"), a cut count ("into 8 wedges"), a
  can number ("#10 can"), a hyphenated adjective ("15-ounce cans", but not as
  the line's first number) and a container size after a bare count
  ("1 (14 oz) can").
- **A person can set any number by hand.** Each ingredient row's menu has
  "Scales with the recipe", a checkbox per number; under a row, "Stays the
  same when scaled" names the numbers that don't. Yield and steps already had
  the editor's Multiplyable button.
- **A hand choice survives an edit.** An edited line is marked again and then
  `carryScaling` (`common/util/scalingMarks.ts`) pairs its numbers with the
  old line's (same numbers in order, then one-for-one gaps) and keeps each
  paired number's choice. "Edit as text" pairs each edited line with the line
  it most likely was (`likelyWas`).
- **The AI reads and writes braces.** Edit with AI shows the model every field
  with a scaling number as `{2}` and turns its braces back into tags
  (`bracedText`, `unbraceText`). A request about scaling ("scale",
  "multiplyable", "tag", "double"…) takes the model's braces as written;
  any other request keeps the old tags of each line, so a model that drops
  braces changes no scaling. The before → after view shows braces, so a
  change only to scaling is visible. "Fix which numbers scale" is an example
  ask.
- **Stored recipes are not rewritten.** `pnpm recipes scaling-check [--slug s
…]` lists stored lines whose tags read wrong (a tagged size, time or
  temperature; a yield with numbers and no tag) and writes nothing.

## Traps

- A literal `{2}` that a recipe means as text would be read as a scaling
  number from the AI's answer. No stored recipe was seen to use braces.
- The Playwright specs for the row menu and the braced before → after were
  written without a local browser run; CI runs them.
