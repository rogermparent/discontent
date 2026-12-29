# A plan or a collection as a little cookbook

`/group/<slug>/book` in the editor: a cover, the contents, then a recipe a page,
to print or save as a PDF from the browser's own print window. `?size=half` is
half a letter sheet, `?size=card` a 4×6 card for each recipe and nothing else.
The plan page has no button for it yet.

- `common/util/booklet.ts`: what goes in, as plain words. Pure.
- `common/components/Booklet/`: the pages and `booklet.css`.

## What goes in

- What the plan cooks, in its order: each row's scale, picks and fill-ins worked
  in, a sub-plan's recipes in their place, leftovers left out. The same dish
  cooked the same way twice is one page.
- A recipe that a line links to ("1 batch [Plum Sauce]") comes at the end, once,
  since the dish can't be made without it. It is at its own size: the line says
  how much is wanted.
- Two drinks to a sheet when they stand together.
- A recipe that is gone is left out, and the page says which.

## Paper

- The contents go by each recipe's number, not by page: Chrome doesn't tell a
  page where its breaks fell.
- Photos load at once (`loading="eager"`). One still waiting to be scrolled to
  prints as nothing.
- Paper is white with its own colours in either theme.
- A long recipe runs on to a second page; a step or a line never splits.

`plan-book.spec.ts` prints real PDFs and counts their pages and paper.

## Left

- The entry in `PlanHead.tsx`, beside the calendar's.
- Looking at one on paper: how it looks has only been checked by its page counts.
- Editor only. On the public site it would be a page more for every plan, against
  Pages' 20,000 files.
- A tag's recipes ("Christmas cookies") as a book: `buildBooklet` takes a group.
