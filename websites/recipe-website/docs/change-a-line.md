# Change a line while you cook

> **Durable doc**: one ingredient or step changed on its own, what goes with
> it, and when a change is refused.

"2 tsp salt" becomes "1 tsp salt" without opening the edit form: the line, a
Save, and Undo in the same place. Scaling, shopping and nutrition read the
recipe, so they follow.

## Where it is

**Change a line** is under the ingredients and beside "Instructions" on the
recipe page, and at the end of the cook view (`View/ChangeLines`). Pressed, each
ingredient and step has a pencil, until "Done changing". A pencil opens the
sheet over its line.

- A button and not a hold: holding text on a phone selects it, and a tap ticks
  the line. A button is also there for a keyboard, and can be seen.
- Owners only, and only while the editor answers: the editor puts the provider
  round the page (`src/changeLine/LineChanges.tsx`). With none, on the public
  site and on a kept copy, nothing is drawn.
- The sheet has the line as the recipe stores it, whatever stands in its place
  today: a swap, a picked side, a plan's fill-in, another scale.
- A line keeps its tick, in its prep groups too (`moveTick`).
- Afterwards the line says **Changed by you**, on this visit, with the recipe's
  history a tap away. In the cook view it has no link, which would leave it.

## What a change is

A Made it note's changes are saved by the same rules, several lines at once
(`docs/made-it.md`).

One line, one commit ("Change an ingredient: soup"), with nothing else in it.
It names the line it was read as, so a page left open all afternoon can't write
over somebody else's edit:

- the line still says that where it was: changed;
- lines moved and one other place says it: changed there;
- anything else: refused, "This line was changed since the page was opened",
  with a Reload. The check and the write share one write lock.

## What goes with the line

- **Scaling.** The words are typed plain. Each number keeps the setting it had
  (the 14 in "1 (14 oz) can" stays put), and a new one in an ingredient is read
  as the form reads it.
- **A step's stored "uses"**, and its prep groups'. They are names, so "butter" is rewritten when the
  line becomes olive oil. A step that only says "melt the butter" in its words
  is not rewritten: the sheet names it ("Step 1 still uses the old name").
- **Fill-ins** stay while their words are in the line. One that goes is said.

Undo sends the stored line back (`exact`) with its fill-ins, so the file is the
same as before to the letter.

A heading can't be changed here, and typed words that read as one are refused:
options and sections are matched by a heading's words. Taking a line out, or
adding one, is still Edit's.

## Code

- `common/util/changeLine.ts`: the rules. Pure.
- `editor/controller/curation/changeLine.ts`: read, check and write, locked.
- `editor/controller/actions/changeLine.ts`: the signed-in action, `saveLine`.
- `editor/src/changeLine/ChangeLineSheet.tsx`: the sheet, loaded at the first
  pencil pressed.
- `common/components/View/ChangeLines/`: the button, the pencils and the note.
- `test/changeLine.test.ts`, `test/changeLineSheet.test.tsx`,
  `test/changeLines.test.tsx`, `change-a-line.spec.ts`.
