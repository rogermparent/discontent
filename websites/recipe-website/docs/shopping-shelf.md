# Shop awake, then put it away

What `/shopping` does for somebody in the store with a phone in one hand, and
for the shelf once the bags are home. Roger's pick 48 of the ideas of
2026-12-24.

## The screen

- **Shop keeps the screen on** while there is a list to walk. The bar says
  "Screen stays on"; a tap lets it sleep, and that device remembers
  (`shop-screen-on` in the app's stored state).
- "Screen can sleep" is also what it says when the browser refuses, as in
  battery saver. A browser that can't keep a screen on shows nothing.
- **Plan** leaves the screen alone.
- **The public site's `/shopping`** has no Shop to be in, so it has the recipe
  page's "Keep screen on" button instead, off until pressed. It is one setting
  for both pages.

## The shelf

After **Done shopping** a sheet asks "Put it on your shelf?" with what was
bought, all ticked. "Add 10 things" puts what is still ticked on what's on
hand; "Not this time" doesn't.

- **It asks every time and adds nothing by itself** (54c's Dc4: "I bought
  eggs" ticks the list or adds on hand, never both by itself). Closing the
  sheet any other way is "Not this time".
- **Names, not lines** (`common/util/shoppingShelf.ts`): "10 eggs" goes on as
  "eggs", "2 cans tomatoes" as "canned tomatoes".
- **Left out, and named under the list:** salt, pepper, water and ice, and what
  is there already by its own name or a pattern there (`any bean`). Never what
  only could stand in for it: lemons at home are no bottle of lemon juice. With
  nothing left to offer there is no question.
- **Bought again counts from today.** What the shelf has by its own name is sent
  too, once the list's Undo is past, and only its day changes there
  ([use first](use-first.md)): in the outbox it is an add like any other, and
  the editor knows a trip's adds by the outbox's own header.
- **The list's own Undo waits for the answer.** Its 8 seconds start when the
  sheet closes. A phone locked with the sheet open clears the list as it always
  has; the question stays.
- **"Take them off"** in the bar undoes the shelf alone, for as long as the
  notice is up. What the editor had before is never taken off.

## Where it goes

- **The shared list of what's on hand** (`inventory/on-hand.json`), as one
  commit: "Update inventory: +eggs +potatoes".
- **This device's own list too, where What can I make? counts that one**
  (Make's "Count from", which is this browser until somebody picks another).
  Without it the page the notice links to would know nothing of the shopping.
- **Through the shopping outbox**, so it works out of range. The things wait as
  entries under the made-up list `@shelf` (`shoppingOutbox.ts`) and go as one
  `PATCH /api/inventory` after the lists' own changes: from the page, or from
  the service worker where the browser has Background Sync. They have no
  week's limit. A page signed in as somebody else sends nothing, and the
  editor refuses it (409 `owner`).

## Not done

- The public site offers no shelf: its Make list is kept in the reader's own
  browser, and its `/shopping` has no Done shopping.
- Plan's "Clear checked" asks nothing: it tidies a list, at home.
- Amounts are shown and not kept: the shelf holds names.
