# Saved recipes on every device

> **Durable doc**: how what is saved on one device gets to the others, which
> change stands when two differ, and what signing in and out does with it.

## What the person sees

- **A recipe saved or taken out on one signed-in device is so on the others**: as
  they are opened or looked at again, and within a minute while they are open.
- **The first time, the lists are joined.** What each device had saved before is
  on all of them, and nothing is dropped.
- **With the editor out of reach saving works as ever**, and goes over once it
  answers.
- **The list is the account's.** Signing out takes it off the device, and
  signing in brings it back. Another person signing in there sees their own.
- **Saved while signed out**, it is that device's alone until someone signs in,
  and then joins theirs.

The public site has no sign-in: what is saved there stays on that device. Two
editors (the workstation's and the Pi's) each have their own copy; a device's
lists meet only through an editor it is signed in to.

Cooking ticks aren't here: `cook-another-screen.md` carries those over.

## How it works

`localStorage`'s `recipe_bookmarks` is still the list, and everything that read
it still does (`BookmarksContext`, `SavedOffline`, the app's menu). Beside it is
a [TinyBase](https://tinybase.org) mergeable store, which remembers when each
part was last changed and so can be put together with another device's in any
order, any number of times.

- `editor/src/saved/savedStore.ts`: that store, for both ends. A row a recipe, by
  slug; `saved` is the row's own word that it is there.
- `editor/src/saved/savedSync.ts`: a device's end, outside React. It compares the
  list with the store to see what was done here, so no page has to say.
- `editor/src/saved/SavedEverywhere.tsx`: when that happens, in the root layout.
  TinyBase (10 KB) loads there, for a person signed in.
- `editor/controller/saved/store.ts`, `POST /api/saved`: the editor's copy,
  `<settings>/saved/<who>.json` (600), never the content repository. Lost, it is
  brought back by the next device.

On the device, `recipe_bookmarks_owner` says whose the list is and
`recipe_bookmarks_sync:<who>` holds the store. A visit says the version last
heard, and sends the store only when it says something the editor's doesn't.

## Which one is right

- **The newest change to each part of a recipe**, wherever it was made. Two
  different recipes never clash.
- **Taken out on one, touched on the other** (a new name or photo followed):
  out. Saved again after: back.
- **A device's clock may be wrong.** A change is always after everything its
  device had seen; the clock decides only between two that hadn't seen each
  other. TinyBase would drop, without a word, what comes from a clock over five
  minutes fast, so it is told to take any (`newSaved`).
- **A list that is gone or can't be read is not a list with everything taken
  out**: it is written again from the store.

## Signing out

`prepareSignOut` puts the list away (`putAwaySaved`). If the editor hasn't heard
the last changes, the store stays on the device under its owner's key, shown to
nobody, and goes over at their next sign-in. A sign-in that only ran out leaves
the list where it is.

## Traps

- A part that was deleted is `undefined`, which JSON turns into `null`, and null
  is a value to TinyBase: write and read a store with `writeSaved` and
  `readSaved` only.
- `setMergeableContent` ignores what it can't read. `readSaved` tells the two
  apart.
- Write the list as one JSON array, then fire `BOOKMARKS_EVENT`; read it again
  just before, since another window or device may have changed it
  (`BookmarksContext`).

Tests: `test/savedEverywhere.test.ts` (devices, the file and the route),
`test/savedEverywhere.test.tsx` (the page),
`playwright/tests/saved-everywhere.spec.ts` (two browsers).
