# Plans taken along

> **Durable doc**: what "Take it with me" keeps on a device, what "ready" is
> said of, how it stays up to date, and Settings › On this device.

With the editor out of reach, any plan and recipe opens from the library
([agent-epic-72.md](agent-epic-72.md)), which holds their words. Photos came
from the public site, if that had them and the phone had a signal, or not at
all. Taking a plan makes sure of the rest before leaving.

## What the person sees

On a meal plan, under its title, for the signed-in owner:

- **Take it with me.** Then "Getting it ready: 3 of 9 photos…".
- "Ready to go: 6 recipes, 6 photos and the list “Cabin weekend”. 3.2 MB of
  photos. As of 8:10 AM; it keeps up by itself at home." With **Update now** and
  **Remove from this device**.
- "Not all here yet", with why: the editor stopped answering, there is no room,
  or it was cut short. **Carry on** goes on from there, and so does opening the
  app at home.
- Away from home, the same line and no buttons.

It isn't offered where the app's worker doesn't run (plain http, `next dev`).

## What is kept

- **The library, fetched on the press**, so a dish added a minute ago is in it.
- **One photo of each recipe**, its sub-plans' included and those its recipes
  link to (a crust from the pie), and the plans' own. One size: the smallest
  that covers this screen, at most 2048 pixels. Every other size asked for away
  is answered with it.
- **The shopping list's page**, when the plan's lines are on a list. Ticks and
  changes away are the list's own outbox
  ([agent-epic-64.md](agent-epic-64.md)). A plan put on a list, moved to another
  or taken off it later is followed the next time its page opens at home.

An uploaded video stays at home.

## What "ready" is said of

Never of what was asked for, only of what is in the caches afterwards: the
library, the page that draws from it, every photo the editor has, and the list's
page. A photo the editor doesn't have (404) isn't waited for, and isn't counted
in "6 photos". A list deleted since is let go.

"As of" is when the recipes were read from the editor.

## Keeping up

`TakenPlans.tsx`, some seconds after a load and when the app comes back into
view. A plan is gone over when it was cut short, when the library here is newer
than what it was made from, or after an hour. Photos are asked about once a day,
by their validators, and the list's page is fetched when it is an hour old. A
renamed plan is followed and a deleted one let go. Never with the editor out of
reach, nor from the public site's library, which may be older.

A plan stays until it is removed or the person signs out, which clears it with
every other copy (D8 in [agent-epic-64.md](agent-epic-64.md)). It isn't taken
again by itself after signing in.

## Settings › On this device

- The plans taken along, each with its size, Update and Remove.
- What the app keeps by itself: every recipe in words, saved recipes, pages
  opened, search and the app's own files. Each says how big and how old.
- **Get the newest recipes now.**
- The room used and allowed, by the browser's own estimate, and whether it
  promised not to clear it. **Ask it not to** asks again: Chrome answers by
  itself, by how much the app is used. The first plan taken asks once too, as
  the first saved recipe does.

## Code

- `editor/public/sw-taken.js`: `taken-v1`, with a record per plan at
  `/__taken__/<slug>`, and the count for Settings. `sw.js` hands it its helpers,
  and asks it for a photo wherever a saved recipe's would do.
- `editor/src/taken/`: what a plan needs (`planNeeds.ts`, from the library, which
  also draws it), the messages (`taken.ts`), the button and the refresh.
- Messages: `take-library`, `take-plan` (`quiet`: a refresh), `leave-plan`,
  `taken`, `kept-here`. The worker tells every page how it goes
  (`taken-plan`).
- Tests: `takenPlans.test.ts` (the worker), `takeWithMe.test.tsx` (the page),
  `pwa-taken-plan.spec.ts` (the two, away from home).

Kept pages are trimmed to the newest 60; `/shopping`'s are spared while a taken
plan has a list.
