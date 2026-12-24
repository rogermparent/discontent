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
- **`1-1/2` and `1,000` are one number (2026-12-24)**, stored as
  `baseNumber="1 1/2"` and `"1000"` (`common/util/writtenNumbers.ts`). They
  used to be tagged as two, so "1-1/2 cups" doubled to "2-1". Lines stored
  that way are not rewritten: `joinSplitNumbers` joins the two tags wherever a
  stored text is shown or read for its numbers. A range ("1-2", "1/4-1/2")
  stays two.
- **An "each" line scales how many, never the size of each (2026-12-24).** "4
  chicken thighs, 6 oz each" doubles to 8 thighs, still 6 oz each; before, the
  whole line stood still and nothing said so. Only the numbers in the clause
  that says "each" are held back, and never the line's first amount. "Per
  person" and "per serving" lines still don't scale at all. Lines stored
  before carry no tag, so they need a pass: `pnpm recipes scaling-check --fixes
fixes.json` lists them (and the split numbers) with the fix, and
  `scaling-apply fixes.json` stores the ones you keep.
- **A person can set any number by hand.** Each ingredient row's menu has
  "Scales with the recipe", a checkbox per number; under a row, "Stays the
  same when scaled" names the numbers that don't. Yield and steps already had
  the editor's Multiplyable button.
- **A hand choice survives an edit.** An edited line is marked again and then
  `carryScaling` (`common/util/scalingMarks.ts`) pairs its numbers with the
  old line's (same numbers in order, then one-for-one gaps) and keeps each
  paired number's choice. "Edit as text" pairs each edited line with the line
  it most likely was (`likelyWas`).
- **The AI reads and writes the tag itself.** Edit with AI shows the model
  every field with its stored `<Multiplyable baseNumber="2" />` tags
  (`taggedText`) and takes its tags back through `normalizeTags`, which
  writes a loosely written tag (`baseNumber=2`, `baseNumber={2}`, a closing
  tag) in the stored form and drops a tag on no number. Roger chose the
  real tag over a `{2}` shorthand (2026-12-13): one explicit form across
  the recipe, no false positives from braces in text, and room for a later
  prop such as a unit. A request about scaling ("scale", "multiplyable",
  "tag", "double"…) takes the model's tags as written; in any other request
  each line keeps its old scaling, whatever tags the model copied, dropped
  or added, and only a number new to a line takes the model's tag. The
  before → after view shows the tags, so a change only to scaling is
  visible. "Fix which numbers scale" is an example ask.
- **Stored recipes are not rewritten.** `pnpm recipes scaling-check [--slug s
…]` lists stored lines whose tags read wrong (a tagged size, time or
  temperature; a yield with numbers and no tag) and writes nothing.
- **A reviewed list is stored by `pnpm recipes scaling-apply <file>`.** The
  file is `{recipes: [{slug, changes: [{field, index, sub?, now,
proposed}]}]}`: an ingredient line, the yield, or a step group's yield
  (`field: "instructions"`, `sub: "step group yield"`), each by its stored
  text now and the text to store. A dry run unless `--apply`; with it, one
  `update` (one commit) per recipe. A line changes only while it still
  reads `now`; one edited since is skipped and listed, and one already as
  proposed is left alone, so a second run is a no-op. The patch carries the
  recipe's own lines back as objects, so no line is re-read and re-tagged.
  Measured on a copy of the 1,093-recipe repo (2026-12-13): 1,324 lines in
  720 recipes, the dry run 4.6 s, the apply 1 min 48 s, and a semantic diff
  of every recipe showed those lines and nothing else changed.

- **The automatic tags, after the stored-recipe review (2026-12-14).** The
  1,324-line review's misses are rules in `readsAsAmount` now: a size grade
  (`21/25` shrimp, `80/20` beef), a container's size after a bare count
  (`1 10oz. can`), a range's low end before a size or time (`2 to 3 weeks`,
  `3-4 inch`) and its high end after "into" (`into 8 to 10 wedges`), a
  note's number, a price (`$0.94`), `365 brand`, `1-for-1` and a Celsius
  twin (`92°F/33C`). A line that opens with an amount shared out by "each"
  (`1/4 tsp each salt and pepper`) scales; a later "each" (`6 oz each`)
  left the line alone until 2026-12-24 (above). Against the 11,179 stored ingredient lines,
  103 read differently, each one a miss of the old rules. A "count into N
  pieces" total still does not scale (the review kept those as stored).

## Traps

- `MULTIPLYABLE_RE` and `normalizeTags` know only `baseNumber`. A new prop
  on the tag (a unit) needs both to read and keep it, or an edit drops it.
- If the full tag proves too long for a model to copy reliably, Roger is
  open to a short alias; none exists yet.
- The Playwright specs for the row menu and the before → after were first
  written without a local browser run; CI runs them.
