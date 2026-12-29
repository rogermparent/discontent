# Carry on cooking on another screen

> **Durable doc**: how a dish started on the phone is carried on on the kitchen
> tablet, what the screens keep the same from then on, and which one is right
> when they differ.

## What the person sees

- **Another screen that is signed in** shows "Lemon Tart is going on your
  phone", with the step, the scale and when its timer rings: over every page,
  and in that recipe's own cook view. It comes within half a minute, or as the
  page is looked at again. Only once a step is ticked or a timer runs, and not
  after four untouched hours.
- **Carry on here** opens it at the same step, with the same scale, ticks,
  swaps, alternatives and timers. Everything on the go there comes along.
- **Not now** hides it for as long as that cooking goes on.
- From then on the two are one: a tick, a step, a scale or a timer on either is
  on the other in about a second. The cook view says "Also on your phone", with
  **Cook apart** to part them; both keep what they had.
- **A timer rings on both, and one Stop quiets both**: on the page, or on the
  phone's notification. "+5 min" and Pause go the same way.
- Once the last dish and timer are done, each screen is on its own again.

One step or all steps, "ring once" and the screen's own settings stay its own.
A guest and the public site have none of this.

## How it works

`common/util/kitchenLink.ts` is a screen's end, outside React;
`editor/src/cooking/CookingLink.tsx` gives it the page, the timers and the
editor. `common/util/cookingShare.ts` says what is shared and how one changed on
both becomes one. `editor/controller/cooking/kitchens.ts` is the editor's end.

- **A kitchen** is the screens that cook together, with an entry for each dish
  (its place, ticks, scale and swaps) and each timer. A screen that cooks has
  one of its own; carrying on moves it into the other's.
- **Kept in the editor's settings**, `<settings>/cooking/kitchens.json` (600),
  never the content repository, for 12 hours.
- **`POST /api/cooking`** says what changed and answers with what is there, in
  one request. **`GET /api/cooking/events`** says that something changed, and
  only screens that cook together listen; the others ask every 30 seconds while
  they are looked at.
- **Everything stays where it was** on each screen (`docs/app-state.md`,
  `View/Timers`). With the editor out of reach a screen cooks on as before.

## Which one is right

- **On its own, the screen.** The editor's copy only waits to be carried on.
- **Together, the editor's**, but for what was done here and not sent yet. That
  is kept over a reload.
- **A change names the version it was made over.** Made over an older one, it is
  not taken: the screen puts the two together (`mergeShared`) and sends that. So
  two ticks at one moment both stand, and a quick tick isn't put back by the
  other screen's look at the one before it.
- **A timer is as it was last left**, and one within two seconds of another is
  the same. Clocks more than five seconds apart are evened out.

## Alerts

A screen that is asleep still rings: when a timer changes, the editor moves or
takes back the alert of every other screen in the kitchen
(`controller/cooking/alerts.ts`). A browser lets no push only close an alert, so
a phone that is ringing asks the editor before each further one and goes quiet
within ten seconds.

## Traps

- **Out of date is no change.** An entry that ran out, a timer a reload lost and
  a sign-out are never sent, or they would take it off the other screen.
- **Timers the installed app brings back** may have been stopped elsewhere since:
  in a shared kitchen the editor is asked first (`restored`).
- **One window of a device** takes in another screen's timers, or a computer with
  five tabs would ring five times: the one that holds the `recipe-cooking` lock.
- **The remembered alternative** (`recipe-pick:`) is forgotten when a dish is
  carried on, or it would stand over the default the dish is cooked on.
- A dish finished on one screen comes off the other's list, but a cook view open
  there stays on the step it was.
