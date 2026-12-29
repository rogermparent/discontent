# Your usuals

Milk, eggs, bread and coffee were typed onto the shopping list every week.
**Your usuals**, on the list's Plan side, adds them with one tap.

## What it does

- **One tap adds what is ticked.** What is on this list already, from a recipe
  or typed, is left out and named. What was bought this week starts unticked,
  and says so, as does a line still on the list but ticked.
- **The first one** comes from a row's menu, "Make it a usual", or from
  an offer. Until there is one, nothing new is on the page.
- **It offers.** "You've added milk in 5 of the last 6 weeks", with "Make it a
  usual" and "No". No is remembered: it isn't asked again.
- **A usual is a line**, so "1 gallon milk" goes on as that. Two usuals of one
  thing are one: adding "1 gallon milk" over "milk" replaces it.
- **Every list shares them.** Adding works with no signal, as a typed line does
  (`shoppingOutbox.ts`). Changing the usuals needs the editor.

## Where it is kept

- `<content>/shopping/usuals.json`:
  `{ "items": ["1 gallon milk"], "declined": ["gum"] }`. One commit a change:
  "Update shopping usuals: +milk". No index and no reindex.
- **What was typed and bought is not kept anywhere new.** Each line on a list is
  a file in the content repository, so its history has it: files added in the
  last six weeks with `manual`, and files deleted in the last seven days with
  `checked`, plus what went on the shelf (`inventory/on-hand.json`). So the
  first offers come from before there were usuals. Read after the page has
  shown (`readUsualsHistory` in `editor/controller/curation/shoppingUsuals.ts`),
  by `GET /api/shopping/usuals`: the browser runs server actions one at a time,
  so as one it held up a person's first change to the list.

## The numbers

Typed in at least 4 of the last 6 weeks, counted back from now in sevens of
days; three questions at once at most (`common/util/shoppingUsuals.ts`).

## Not done

- The public site: its lists are kept in the reader's own browser.
- The CLI and the agents' tools have no seat for usuals; the HTTP API only reads
  them.
- A line ticked and cleared while out of range reaches the editor as a clear
  alone, so it doesn't count as bought unless it went on the shelf.
