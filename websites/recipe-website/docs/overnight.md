# Kept copies, brought up to date overnight

> **Durable doc**: what the installed editor refreshes with the app closed, when
> the browser lets it, and what it never does.

The app keeps recipes, search, the shopping lists, saved recipes and plans taken
along for when the editor is out of reach
([agent-epic-72.md](agent-epic-72.md), [taken-plans.md](taken-plans.md)). They
were as new as the last time the app was open at home. Now the browser also
wakes the app's worker, about once a day, to bring them up to date.

## Where it works

Periodic Background Sync: an **installed** app in Chrome or Edge, on Android or a
computer. Not Firefox, Safari or an iPhone, nor a browser tab. Nobody is asked:
Chrome allows it to an installed app by itself.

**The browser picks the time**, from how much the app is used, never more often
than every 12 hours, and only on a network the device has used before. It can't
be asked for a time of night, and an app nobody opens is woken less and less.

## What it does

`public/sw-refresh.js`, run by `sw.js` on `periodicsync`:

1. Stops at once when nobody is signed in or the session is over, on mobile data
   or data saver, or when the editor doesn't answer (`/api/version`, 10 s).
2. Every recipe and plan in words, and search: only the documents whose content
   moved (`/search/version`). Then the owner's own pages (`/library/mine`), which
   answers with nothing when the device has the same one
   ([private-pages-away.md](private-pages-away.md)).
3. The shopping lists' pages and the home page, when over an hour old.
4. Saved recipes, the stalest first, when over six hours old. A page load asks
   for 20 at most; here there is no limit but the 100 that are kept.
5. Plans taken along, as the page last worked them out: photos once a day, the
   list. A dish added to the plan since comes the next time the app is opened.

The most useful comes first, since the browser may stop it partway. Each copy is
replaced only once the new one is here.

**Never:** keep something no page asked for, or send anything. Changes made away
from home have their own sync ([away-changes.md](away-changes.md)). The editor's
new builds are still installed by a page.

Every copy keeps the pages' rules (`sw.js`): the signed-in owner's, stamped with
the session's end, gone at sign-out. Signing out also takes the request back.

## What the person sees

Settings › On this device, under what the app keeps: whether the browser does
this here, and when it last did. Nothing is announced.

## To see it by hand

In Chrome on a computer with the app installed: DevTools › Application › Service
workers › Periodic Sync, tag `kept-copies`. `chrome://serviceworker-internals`
and **Periodic background sync** under Application's Background services show when
the browser really does it.

Tests: `test/overnight.test.ts` (the worker woken with no page open, and the
page's side), `test/takeWithMe.test.tsx` (the words in Settings).
