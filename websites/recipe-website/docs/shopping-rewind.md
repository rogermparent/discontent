# Rewind on the shopping list

> **Durable doc**: a shopping list as it was after any of its changes, and lines
> put back from there.

`/shopping/rewind?list=<id>`, from **Rewind** on the list's Plan side and from
"See what was on it" on an empty list. A strip along the bottom has a dot for
each change, in the colour of whoever made it. Drag along it and the page shows
the list as it was then, with what the change did in words ("Ticked 6 eggs").

It is the todo app's Rewind: `component-library/components/Rewind` draws the
strip, and `packages/cms/git/timeline.ts` reads the history.

## Nothing is kept for it

Each item is a file and each change to a list is a commit already, so Rewind
goes back to before there was one. `readFilesTimeline` with `only` reads the
saves that touched this list's own folders and no others, the newest 300
(`REWIND_SAVES`). The merges, the leave-off rules and the settings are every
list's, and are today's. The list is by aisle, whatever the switches say: not
split by store, and nothing folded away as probably at home.

Ticks are saved a few seconds after they are made, several at once, so one dot
can be several ticks. Two editors that were apart show as two lines.

## Put back

- **It means "on the list again, to buy".** A line gone since comes back as it
  was, unticked. One that is ticked now is unticked, and keeps what else it says
  now. One that is there to buy has no button.
- **Put back all** takes the lines that were still to buy then, not the ticked
  ones: after "Clear everything" by mistake, go back one dot and press it.
- One commit ("Update shopping list: +egg (put back)"). The page sends which save
  and which lines; `putBackShopping` reads what they said from the history, under
  the write lock, so a page can't put anything there that wasn't.
- A change to how a line reads (`shoppingLayers.ts`) goes when its last line is
  cleared, so it comes back with it.
- A deleted list can be looked at. Restore it to put lines back.

## Not done

- Rewind needs the editor: the button isn't there while it is out of reach.
- The public site's lists are kept in the reader's browser, with no history.
- No CLI or agent seat: `git_log` and `git_restore` do this for them.

## Code

- `common/util/shoppingRewind.ts`: the saves in words, what a row offers, what
  Put back writes. Pure.
- `editor/controller/curation/shoppingRewind.ts`: the history, read.
- `putBackShopping` in `editor/controller/curation/shopping.ts`.
- `editor/src/shoppingRewind/ShoppingRewind.tsx`: the page.
- `test/shoppingRewind.test.ts`, `test/shoppingRewindPage.test.tsx`,
  `editor/playwright/tests/shopping-rewind.spec.ts`.
