# Epic 72 — every recipe, wherever you are

> **Durable doc.** Roger's ask (2026-12-24): the installed recipe app should
> read the public site when it can't reach the editor, "such that I can browse
> everything in the PWA with the best of both sites seamlessly".

| Phase | What                                                     | State                 |
| ----- | -------------------------------------------------------- | --------------------- |
| 72a   | Reading: any recipe, plan, tag, holiday or list          | built, not deployed   |
| later | Writing while away; Make away; photos kept on the device | proposed, see the end |

## 72a — reading

### What a page shows, in order

1. **The editor's page**, whenever the editor answers. Always.
2. **The page this device kept** (64b, 64c, 71a), unless the library is newer
   _and_ holds another version of that recipe.
3. **The page drawn from the library** by `/away`: from this device's copy, or
   the public site's when that one is newer.
4. **The offline page**, for what needs the editor (settings, editing, the
   curator).

A bar says which copy it is and how old: "The editor is out of reach. This is
the copy on this device, from Dec 24, 12:29 PM" (or "your public site's
copy").

### The library

Every recipe, plan, term and feature, with the gram and nutrition banks, as
one document (`common/library/library.ts`, read by
`controller/data/readLibrary.ts`). Both apps serve the same shape at
`/library/all`, stamped `asOf`: the request's time at the editor, the build's
time (`RECIPE_BUILD_AT`) on the public site. **The newest wins, whole**: two
copies are never mixed recipe by recipe, so a recipe deleted since stays
deleted and a plan never names a recipe from another day.

- `/library/about` on the public site is a few bytes (`asOf`, the photo
  widths), so a phone on mobile data downloads the library only when it is
  newer than its own.
- The fields are a list (`RECIPE_FIELDS`): a field added to a recipe later is
  not published until it is named there.
- `common/library/views.ts` works each page out from it in the browser, with
  the engine's own folds and the pages' own pure halves. `test/library.test.ts`
  holds every view to the server's reader over the same content.
- `recipeVersion` stamps a recipe by what the library carries of it. The
  editor's recipe page says it in a `<meta>`, so the worker can tell a kept
  page that is out of date from one that is not.

### The pages made from every recipe

Since 2027-01-02 `/away` also draws `/make`, `/in-season`, `/compare`, `/year`
(and `/year/<year>`), `/drinks/round` and `/drinks/party`. The library already
held all they read, so nothing more is kept for them.

- The editor's alone (`editor/src/away/pages.ts`, `BookPages.tsx`): the public
  site has its own `/make`, `/in-season` and `/compare`, and its worker draws
  what it did before. `isAwayPage` knows both lists.
- `common/library/book.ts` works them out, apart from `views.ts` so that a page
  opened beside another doesn't load them. Each server reader shares its pure
  half (`drinkMenuData.ts`, `yearPage`, `recipesByProduce`), and
  `test/library.test.ts` holds the two to the same answer.
- **The region and the time zone** are settings, and the library has none. The
  layout says them on each page an owner opens, and the browser keeps them
  (`awaySettings` in `common/state/kinds.ts`), newest first: `/away`'s own shell
  was rendered when its worker was installed and may say older ones.
- `/make` counts from this device's list, and for the owner from the saved one
  too, which is kept with their other private pages
  ([private-pages-away.md](private-pages-away.md)).
- On `/drinks`, a menu for guests and the bar aren't offered: both need more
  than the recipes. What a party needs bought waits for home like any add to a
  list ([away-changes.md](away-changes.md)).
- `YearReview` takes its `Photo`: the server's makes the sizes, the browser's
  asks for them.

### The worker (`editor/public/sw-away.js`)

- **Is the editor there?** A phone network drops what is sent to a home
  address and the browser waits minutes. After 0.8 s with no answer the worker
  asks `/api/version` (1.5 s; at once on mobile data). No answer to that
  either: the editor is gone, and it is remembered. While away, a page load
  still asks, for 0.9 s at most (half a second within 10 s of a miss), so the
  first page opened back home is the editor's. A slow editor answers the
  small question and is waited for as before.
- **Soft navigations** (RSC) fail at once while away, so Next loads the page
  in full and the worker answers.
- **Back:** the first answer from the editor ends it and the pages are told
  (`editor-back`). A page also asks every 15 s while it is looked at. The bar
  then offers the editor's page; the app goes to it by itself when it comes
  back into view with no timer, dialog or typing in the way.
- **The library is kept** (`library-v1`) with the search documents, a few
  seconds after a page loads at home, when the content moved, at most every
  ten minutes. The pages' rules hold: an owner session only, stamped with its
  end, fenced by the purge generation, deleted at sign-out.
- When the public site's library is taken, its search documents replace older
  kept ones. Back home the editor's replace them again.

### The public site is only read

Its address is **Settings › Export › Site address**, the setting Build uses.
With none set, the app still draws every page from the device's own library.

- Data and photos only. No page or script of it runs in the app, and the app
  holds one set of ticks, multipliers, timers and saved recipes for both.
- `GET`, no cookies, no referrer, nothing in the address but the file asked
  for. `test/editorServiceWorkerAway.test.ts` checks every request made.
- Photos come from it at the nearest width it publishes, when the editor is
  out of reach and the device has none.
- `_headers` lets another address read `/library`, `/search` and `/image`.
  Everything there is public already.

### Nothing is lost across a switch

`/away` uses the editor's own components, so ticks, the multiplier, timers and
Saved are read and written in the same browser storage whichever copy is on
screen. The shopping list is 64d's, with its own queue. What writes through
the editor is off, as on any kept copy (64c). Drafts stay on the device (70d).

### Traps

- **`/away` is served at other pages' addresses.** It renders nothing of its
  own on the server and waits for hydration before it reads the address.
- **Never hand the browser an async server component**: `RecipeViewBody`
  (`View/Body.tsx`) is the recipe page's synchronous half, `RecipeView` the
  loader around it. Likewise `buildPlanPage` and `AppearsInList`.
- `/library` can't be a file and a folder in an export, hence `/library/all`.
- A purge forgets the site's address with everything else, so the page says it
  again on every `WORKER_SESSION_EVENT`.
- `isAwayPage` (`sw-routes.js`) and `awayPageOf` (`common/components/LibraryPages/pages.ts`) must
  agree; a test holds them to each other.

### Going live, in this order

1. Settings › Export › Site address is set.
2. The public site is built and published from this code (it has no `/library`
   before that; the app then uses the device's own library alone).
3. The editors are updated.
4. The app is opened once at home, signed in, so the new worker installs and
   the library is kept.

No `indexVersion` change, so no reindex.

### When the public site's address changes

The site may answer at its `pages.dev` address first and at its own domain
later. Nothing in the app names either. At the switch:

1. Attach the domain ([deploy-export.md](deploy-export.md)) and see it answer.
2. Change Settings › Export › Site address.
3. Build and Deploy again: shared links' pictures and the sitemap carry the
   address baked in.
4. Open the app once at home on each device. The page tells its worker the new
   address; until then that device reads the old one.

Leave the `pages.dev` address answering, without a redirect: it serves the
same site, so links already shared and devices not opened at home yet keep
working.

### Not done

- Adding to the shopping list or a plan from a recipe opened away: built since,
  in [away-changes.md](away-changes.md).
- ⌘K's Ask while away.
- Every photo kept on the device: they come from the public site, or show the
  placeholder with no network at all.
