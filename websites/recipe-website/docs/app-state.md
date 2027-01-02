# The app's stored state

One store for what a person has set or half done in the recipe apps, kept in
the browser: `common/state/`. Roger, 2026-12-24, about a recipe's multiplier
resetting: "We probably want an all encompassing app state stored that can feed
this rather than complicating the current multiply state specifically."

- `appState.ts`: the store, framework-free.
- `useAppState.ts`: `const [value, set] = useAppState(kind, about)`.
- `kinds.ts`: the list of everything it holds. A new kind is a name, a check of
  what is read back, how long it counts, and whether it is somebody's.

## Three places, and which is which

| What it is                                                                                   | Where it goes                                                               |
| -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| **Something set about a thing**: this recipe's scale, that draft, a setting of the device    | The stored state, here. The same in every page, tab, view and window.       |
| **Where you are**: the open tabs, each one's history, scroll, open cook view and typed words | The shell's session (`agent-epic-70.md`, 70c), through `useKeptState`.      |
| **Things**: recipes, plans, shopping lists and their unsent changes                          | The content, or IndexedDB (`shoppingOfflineDb.ts`), each with its own sync. |

The multiplier was reset because it was kept in the second place: with one
visit of the page. Back, a tab switch and the icon found it, and opening the
recipe any other way (a list, a search, a plan, a shortcut) was a new visit.

## Rules

- **Keyed by what it is about, never by a page or an address**, so 70g's views
  read it without asking whose route it is.
- **One `localStorage` key an entry**, `app-state:v1:<kind>:<about>`: windows
  don't overwrite each other, and a draft doesn't rewrite the rest.
- **An entry says when it stops counting and whether it is personal**, so
  clearing needs no list. Out-of-date ones go when the app next opens.
- **Sign-out clears personal entries** (epic 70's D8), and so does another
  person signing in. A device's settings stay. A sign-in that only ran out
  clears nothing (Dc6).
- **It works in a browser tab and on the public site too**, with or without
  the app's shell.
- Where storage is blocked or full, a value lasts as long as the document.
- `localStorage` holds about 5 MB for the whole site: words, not photos.

## What it holds

| Kind             | About       | Counts for | Personal | Before                                                                  |
| ---------------- | ----------- | ---------- | -------- | ----------------------------------------------------------------------- |
| `recipe-scale`   | recipe      | 12 hours   | yes      | the page's visit, in the shell's session                                |
| `cook-progress`  | recipe+path | 12 hours   | yes      | the cook view's alone, as `cook-view`; the page's nowhere               |
| `cook-clock`     | recipe+path | 12 hours   | yes      | new: when each tick was made, for how long it took (`docs/made-it.md`)  |
| `cooking-now`    | –           | 12 hours   | yes      | new: the dishes on the go in the cook view (`docs/cooking-now.md`)      |
| `cooking-screen` | –           | for good   | yes      | new: which screen this is to the others (`docs/cook-another-screen.md`) |
| `plan-started`   | plan        | 31 days    | yes      | new: what of a plan's make-ahead work is started, on the plan and Home  |
| `plan-chopped`   | plan        | 31 days    | yes      | new: what of a plan's shared chopping is done (`docs/plan-changes.md`)  |
| `dinner-clock`   | plan~meal   | 31 days    | yes      | new: "Eat at": the time, each dish's own, and the steps started         |
| `look-back`      | plan        | 31 days    | yes      | new: "How did it go?" answers not saved yet, or "Not now"               |
| `ready-by`       | recipe+path | 31 days    | yes      | new: when a recipe should be ready, and its steps started               |
| `show-grams`     | –           | for good   | no       | `recipe-show-grams`, still read until it is set again                   |
| `read-aloud`     | –           | 12 hours   | no       | new: the cook view reads each step aloud (`docs/cook-aloud.md`)         |
| `prep-groups`    | –           | for good   | no       | new: ingredients laid out by prep group (`docs/prep-groups.md`)         |
| `swaps-today`    | recipe      | 12 hours   | yes      | new: what is used instead of a line today (`docs/ingredient-swaps.md`)  |
| `draft`          | item~id     | 7 days     | yes      | new (70d): what is typed in a form and not saved                        |
| `drink-menu`     | –           | for good   | yes      | new: the guests' drinks menu being made (`docs/drinks-menu.md`)         |
| `shop-screen-on` | –           | for good   | no       | new: Shop keeps the screen on, unless turned off on this device         |
| `news-seen`      | –           | for good   | no       | new: which of the app's changes were told here (`docs/whats-new.md`)    |
| `drink-round`    | –           | 12 hours   | yes      | new: the round being chosen or poured, and its ticks                    |
| `drink-party`    | –           | 31 days    | yes      | new: the party being shopped for, and any amounts changed               |
| `public-address` | –           | for good   | no       | new: the public site's address, where Settings has none                 |
| `todo-address`   | –           | for good   | no       | new: where the todo app is that a list is sent to                       |
| `phone-bar`      | –           | for good   | no       | new: the pages in the phone's bottom bar (`docs/bottom-bar.md`)         |
| `shopping-left`  | –           | 7 days     | yes      | new: how many things are left to buy, on that bar                       |
| `away-settings`  | –           | for good   | yes      | new: the region and time zone pages go by without the editor            |
| `install-hidden` | –           | 90 days    | no       | new: "Not now" to installing the public site                            |

A plan row's link (`?scale=2`) opens at the link's scale until the reader
changes it there; from then on that is the recipe's scale, and the link opens
at it too.

A recipe's ticks are one set for its page and its cook view
(`View/Ticks/cookProgress.ts`), with the cook view's step and layout. They
follow the scale's rules: 12 hours from the last change, in a browser tab too.
A tick is kept by the words it is on, so an edit to the recipe never moves it
to another line. Each choice among alternatives keeps its own. The page's two
Resets clear the lines and the steps.

## Drafts

What is typed in a form and not saved (70d; the decisions are in
`agent-epic-70.md`, "70d — Drafts").

- `draftKeeper.ts`: one open form's draft, framework-free. `useDraft.ts` ties
  it to a form, `components/Form/DraftBar.tsx` says what became of it.
- **`about` is `<item>~<id>`**: `recipe/<slug>`, `group/<slug>`,
  `new-recipe`, … and an id, since two windows on one recipe each write their
  own. `appState().all(draft, "recipe/apple-pie~")` lists an item's.
- The value: what the form holds (`held`), its name, which version of the item
  it is over, the names of files picked, when, and which open form writes it.
- **Another view reads one with `useAppState` or `all`.** Only its form writes
  it.
- **Never in one:** a file (only its name), a password field, and anything the
  form doesn't list. Settings and sign-in aren't drafts at all.
- **Written only while the person signed in is known** (`appState().person()`,
  told by the editor's `ServiceWorker.tsx`), and only as the person the form
  was opened by, so nothing typed lands after a sign-out.
- **`set` answers whether it was kept.** A form on a device with no room says
  so instead of promising.

## Kitchen timers

`kitchen-timer`, an entry a timer, since 2026-12-31. They were in the shell's
session, which only the installed app's main window writes: a timer in a browser
tab, in a second window or after a sign-in ran out was gone with its page.

- **Kept anywhere**, the public site and a browser tab too, as they change
  (`View/Timers/timerKeeper.ts`). Two timers are two keys, so neither writes
  over the other.
- **One window has each**, the one that rings for it, and holds a browser lock
  while it does. Once that window is closed, or a phone ends it, a window in
  view takes its timers over. A reloaded one has two seconds to take its own
  back.
- **A reload asks nothing** about timers any more: they come back.
- One that ended or was paused over 12 hours ago is dropped, and signing out
  clears them all.

## Still to move

Each works today; moving one is a kind, a `before` that reads the old key, and
its own store code deleted.

- **About a recipe or a plan:** the pick among alternatives (`recipe-pick:`),
  a plan's made and mixed ticks (`plan-made:`, `plan-mixed:`).
- **The device's settings:** units, the nutrition panel, Keep screen on, list or
  grid, sticky headers and wide columns (read before first paint: the script
  must read the new key), the plan's and the shopping list's mode, the store
  shopped at, the current list.
- **Lists of the reader's:** recent searches, what's on hand on Make, the
  curator's Later, dismissed jobs.
- **Not here:** saved recipes, which follow the person to each device
  (`docs/saved-everywhere.md`), the shell's session, the theme (the component library's), the
  shopping list's offline copy and outbox, the public site's lists, and the
  service worker's session marker.
