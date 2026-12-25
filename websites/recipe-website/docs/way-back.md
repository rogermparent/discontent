# When a page isn't there, or crashes

> **Durable doc**: the three screens a reader can end on, what each keeps of
> the app around it, and how to see them.

One component, `common/components/WayBack/`, draws all three in both apps:
what happened, a search, Recipes and Home.

| What happened      | Next's file        | Screen           | Around it                     |
| ------------------ | ------------------ | ---------------- | ----------------------------- |
| Nothing is there   | `not-found.tsx`    | `NotFoundScreen` | the whole app                 |
| The page crashed   | `error.tsx`        | `ErrorScreen`    | the whole app                 |
| The layout crashed | `global-error.tsx` | `CrashScreen`    | nothing: it _is_ the document |

Next's own versions of these take their colours from the phone's light or dark
setting, not the app's, and offer no way on.

## A page that isn't there

- The heading names what the address was for (`missing.ts`): a recipe, a plan, a
  tag, a holiday, else a page. The search starts with the address's own words, so
  `/recipe/best-brownies` is one tap from a search for "best brownies".
- It is still a 404, and a renamed recipe or plan still goes on to its new
  address before any of this.
- The public site has **one `404.html`** for every wrong address. The file says
  "page"; the browser knows the address and says the rest (`oneFile`). Without
  scripts it still searches and leads out.

## A page that crashes

- **Try again** asks the server for the page again (Next's `retry`). When the
  page's code itself is gone, because a newer build replaced it
  (`ChunkLoadError`), only a full load helps, so it does that.
- "Error number" is the digest the server's log has beside the error. What was
  thrown is never shown.

## The whole app crashing

- The crashed page is taken down with its theme, so `readLook` reads the mode and
  the owner's colours from it first. If the app never drew at all, the mode is
  what this device has saved, else dark; the owner's colours are not known then,
  and the default ones do.
- Its links and its search are the browser's own full loads. Use nothing here
  that needs one of the app's providers: they are what crashed.

## Seeing them

`/test-crash` crashes on a button, `/test-crash?server=1` on the server, under
`TEST_MODE` only (a 404 anywhere else). `not-found.spec.ts` covers the editor,
the export's `not-found.spec.ts` the public site, `test/wayBack.test.tsx` the
rest. A spec crashes the whole app by making `matchMedia`, which the theme asks
in the root layout, throw.
