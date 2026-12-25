# Change a line while you cook

> **Durable doc**: one ingredient or step changed on its own, what goes with
> it, and when a change is refused.

"2 tsp salt" becomes "1 tsp salt" without opening the edit form: the line, a
Save, and Undo in the same place. Scaling, shopping and nutrition read the
recipe, so they follow.

**The sheet is not on the page yet.** The save, its rules and the sheet are here
and tested; nothing opens the sheet. A Made it note's changes are saved by the
same rules, several lines at once (`docs/made-it.md`). What is left:

1. A way in: hold a line or a step, on the recipe page and in the cook view,
   and pick "Change this" (`View/Ingredients`, `View/Instructions`,
   `View/FocusView`). It passes `ChangeLineSheet` the line's place in the stored
   recipe and its stored text. Owners only, and only while the editor answers.
2. "Changed by you" on the line afterwards, with the recipe's history a tap
   away.

## What a change is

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
- **A step's stored "uses".** They are names, so "butter" is rewritten when the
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
- `editor/src/changeLine/ChangeLineSheet.tsx`: the sheet.
- `test/changeLine.test.ts`, `test/changeLineSheet.test.tsx`.
