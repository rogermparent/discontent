# Changes made away from home

> **Durable doc**: what the app keeps when the editor can't be reached, how it
> is sent, how a clash is settled, and why sending twice makes a thing once.

With the editor out of reach (mobile data away from home), these go on working.
Each is kept on the device and made once the editor answers:

- **Add to list** and a plan's **Add to shopping list**, at the scale and picks
  on screen.
- **What a party needs bought** (`/drinks/party`), and a list someone sent, as the
  lines themselves.
- **Group**: a recipe into a plan or collection that exists.
- **Made it**, with its day, its note and how long it took. A photo can't wait: the form says so
  and keeps what was typed, and the photo is added later.
- **The leftovers**: put away, edited, eaten, moved to the freezer and back, and
  their Undo.
- **The kitchen diary**: an entry changed or removed.
- **What's on hand**, on `/make`.
- **A link shared into the app.** Before this it was lost.
- **Save on a recipe's edit form** that was opened before the editor went out of
  reach. A new photo or video can't wait, and Save says so; the words stay in the
  form.

The others work on the recipe and plan pages, whether kept or drawn from the library
(`/away`), and in the menu a held link opens.

## What the person sees

- The press says "Kept on this device. It goes on Shopping list when you’re
  home."
- A bar over every page: "3 changes waiting. They go when you’re home." Then
  "3 changes sent.", or "1 change couldn’t be made. It’s still here."
- **See** opens `/outbox`, "Done away from home": what waits, what couldn't be
  made and why (Try again, Remove), and the last ones sent, each with a link to
  what it changed. An edit's row shows what it changes, and has **Open the edit**
  when the editor has to ask.
- A saved edit stays in its form, which says that it is kept, and then that it is
  saved. Saved again before it went, it still waits once, with the last words.
- Signing out with something waiting asks first. A guest is told to sign in.

## When it is sent

- **With the app open**: when it opens, comes back into view or online, hears
  that the editor is back, and every 45 seconds while it is looked at. This is
  all an iPhone has, and it is enough.
- **With the app closed**: Background Sync, in Chrome on Android. The browser
  picks the moment, and doesn't promise one.

One sender at a time, across tabs and the worker (a Web Lock).

## Once each

The device gives a change its id, a ULID, before anything is sent, and keeps it
until the editor has answered for it. A press whose answer is lost is kept under
the id it was sent with. On the editor's side that id is what the change writes:

| Change   | Known by                                                                                                           |
| -------- | ------------------------------------------------------------------------------------------------------------------ |
| The list | its lines' ids are made from it; git's history has them                                                            |
| Made it  | the entry's file name; or the same note, on that dish that day; or, with no note, the same time on its plan's tick |
| A link   | the "Import several links" record names it                                                                         |
| A plan   | the recipe is in it already                                                                                        |
| An edit  | its commit's message names it (`Change: <id>`)                                                                     |

| Leftovers, the diary's changes, what's on hand | their commit's message names it (`Change: <id>`), through `changeOnce` |

So a line bought and cleared, or an entry removed, doesn't come back when an old
sending arrives late, and an edit doesn't undo what was changed after it. The
form's own Save sends an id too (`CHANGE_ID_FIELD`), for the one that landed and
whose answer was lost.

## Clashes

- **Renamed since** (a recipe or plan): followed.
- **The shopping list deleted since**: it goes on the main list, and the answer
  says so.
- **The recipe or plan deleted since**, or a share with no link in it: refused
  with the reason. It stays on the device, note and all, until the person tries
  again or removes it.
- **The dish or the entry gone since**: what was wanted of it is done already, so
  the change counts as made. Otherwise the last change to arrive is the one that
  holds: a leftover says what it became ("2 portions, in the freezer"), never
  "one fewer".
- **The recipe changed since an edit's form was opened**: the edit carries the
  recipe it was made on, and the editor joins the two as the edit page does
  (`planMerge`): changes to different fields, or to different lines of the
  ingredients, steps, tags or notes. Where both changed the same line, or the
  photo, nothing is written and the edit waits for the person. **Open the edit**
  puts it back in the form over the newer recipe, where "This recipe changed"
  asks which to keep, and Save settles it.
- **The editor busy, or its content repo mid-merge**: it waits, and goes later.

One that can't be made holds up none of the others.

## A shared link

It becomes a batch of "Import several links" with no model: a page with its own
recipe data is saved, and anything else waits on the batch's page. At home a
share only fills in the import, and the person presses Import. Nobody is there
to press it here, so it goes by itself.

## Whose they are

Changes belong to the account that made them, as on the shopping list's own
outbox ([agent-epic-64.md](agent-epic-64.md)). The editor refuses them from
another account. Signing in as someone else drops them, and so does signing out,
which asks first. A link shared while signed out waits for the next sign-in.

## Code

- `common/util/awayChanges.ts`: the shapes. `common/context/AwayAddsContext.tsx`:
  `through(change, send)`, which a button calls instead of its action. Outside
  the provider (the public site) buttons do what they did.
- `editor/src/outbox/`: the store (`recipe-outbox` in IndexedDB), the sender, the
  provider, the bar and the page.
- `editor/src/away/AwayExtras.tsx`: the buttons on a page drawn from the library.
- `editor/public/sw-outbox.js`: a share kept by the worker, and Background Sync.
  It reads the same store as `store.ts`: change both together.
- `editor/controller/awayChanges.ts` behind `POST /api/outbox`: each change
  through the seat its button uses, one commit apiece.
- `editor/controller/awayEdit.ts`: an edit read, joined and written under one
  write lock.
- `editor/src/outbox/useKeptEdit.ts`: the edit form's Save when the editor doesn't
  answer. It isn't `through`: a save that worked is a redirect, which reaches the
  page as an error.
- `editor/controller/curation/changeOnce.ts`: a write made once by its commit's
  message, for what has no file name of its own to be known by.
- `controller/curation/committedBefore.ts`: was this id's file ever committed, or
  named by a commit.

A new kind of change needs a shape, words (`words.ts`), a case in
`awayChanges.ts` with its own "once", and `through` at the button.

## Not done

- A new shopping list, or a new plan, made away. `/shopping` keeps its own
  changes ([agent-epic-64.md](agent-epic-64.md)).
- "Add another batch" of a recipe a plan has already: a plan's row has no id to
  tell a second sending by, so it would be two.
- Adding from a card's button in search results (Select), or from What goes
  with this.
- Opening a recipe's edit form away. What only the editor does stays off there: a
  new photo, a fill from the source, anything that asks a model.
