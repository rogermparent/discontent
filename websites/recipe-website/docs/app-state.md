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

| Kind           | About       | Counts for | Personal | Before                                                        |
| -------------- | ----------- | ---------- | -------- | ------------------------------------------------------------- |
| `recipe-scale` | recipe      | 12 hours   | yes      | the page's visit, in the shell's session                      |
| `cook-view`    | recipe+path | 12 hours   | yes      | the window, in the shell's session (a browser tab: as it was) |
| `show-grams`   | –           | for good   | no       | `recipe-show-grams`, still read until it is set again         |

A plan row's link (`?scale=2`) opens at the link's scale until the reader
changes it there; from then on that is the recipe's scale, and the link opens
at it too.

## Still to move

Each works today; moving one is a kind, a `before` that reads the old key, and
its own store code deleted.

- **Drafts (70d)**, new: `draft` by recipe slug or a new recipe's id, 7 days,
  personal (D6, D8). The form writes it, debounced; any view reads it with
  `useAppState`. What was opened and when goes in the value.
- **About a recipe or a plan:** the pick among alternatives (`recipe-pick:`),
  a plan's made and mixed ticks (`plan-made:`, `plan-mixed:`).
- **Kitchen timers**, the last thing in the session's `wide`: after 70e and 70f
  are merged, since they rewrite the shell.
- **The device's settings:** units, the nutrition panel, Keep screen on, list or
  grid, sticky headers and wide columns (read before first paint: the script
  must read the new key), the plan's and the shopping list's mode, the store
  shopped at, the current list.
- **Lists of the reader's:** recent searches, what's on hand on Make, the
  curator's Later, dismissed jobs. Bookmarks last: the service worker's kept
  recipes follow them.
- **Not here:** the shell's session, the theme (the component library's), the
  shopping list's offline copy and outbox, the public site's lists, and the
  service worker's session marker.
