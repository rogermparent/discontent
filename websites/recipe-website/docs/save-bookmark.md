# The "Save recipe" bookmark

> **Durable doc**: how a page only you can open reaches the new-recipe form,
> and what is trusted on the way.

The editor fetches a page itself, so a site that wants a sign-in, or refuses
the editor, gave nothing. The bookmark brings the page from the browser that
has it open. It is made in Settings › Tools, at the address the editor is on:
drag it to the bookmarks bar, or copy its address into a new bookmark.

1. Pressed on a recipe's page, it opens `/new-recipe/clip` in a new tab.
2. That page, signed in, asks the tab that opened it for the page. A
   signed-out person signs in there first; the page waits up to ten minutes.
3. The page is cut down in the browser, sent to the editor and read as an
   import's is. `/new-recipe?job=<id>` opens with the form filled.

Nothing is saved until the form is.

With recipe data on the page, code reads it and no model is asked. Without,
the page says so and offers "Read it with …" or "Just its title and picture".

A site can keep the tabs it opens apart from it. The bookmark then shows "Copy
this page" on the site, and the page is pasted on the editor's.

## What is trusted

Any site can open `/new-recipe/clip` and send it something, and a page's
content is whatever its site put there.

- **Which tab.** Only the window that opened the page is listened to, once, and
  only for an address on its own site (`readClip`). A framed page listens to
  nobody.
- **Where the page goes.** The bookmark sends to the editor's address alone.
  It holds no secret, since the site it runs on can read it. That site learns
  the editor's address.
- **What is sent on.** Menus, forms and their hidden fields, scripts, comments,
  frames and the attributes nothing reads are cut off in the browser
  (`trimPage`). At most 2,000,000 characters are sent.
- **The server** takes none of that as given. It needs a sign-in, caps the
  size, and reads the page with the import's own readers, which take text and
  web addresses out of it. It fills a form; it writes no recipe.
- **Nothing is fetched.** The picture is downloaded when the recipe is saved,
  through the same guarded fetch as any import's (`importerFetch`).
- **No model without a press**, since a read can cost money.
- **The source's address** is shown on the public site, so it keeps only the
  query names that say which page it is, and the page's own canonical address
  on the same site wins (`clipAddress`). Gift links, tokens and reader ids go.
- **What another site can do without the bookmark.** One that knows or guesses
  the editor's address can open the receiving page, learn that this browser is
  signed in to an editor there, and leave its own recipe in an unsaved form.
  It reads nothing back, and starts no fetch, no model and no save.

It signs in nowhere and passes no paywall: it has the page as the person sees
it, and a recipe the site hasn't shown isn't on it.

## The job

`form-clip` is `form-url` without the fetch (`reduceClipImport`, one path with
`reduceRecipeImport` since: `pageState`). The page is kept in the job store at
`clips/<sha>.html`, so Retry reads it again, and goes with the last job that
names it (two weeks at most). No route serves it.

## Code

- `editor/src/clip/`: the bookmark's script, the messages and their checks, the
  trimming.
- `editor/src/app/(recipes)/new-recipe/clip/`: the receiving page and its action.
- `editor/controller/clipAddress.ts`, `editor/controller/jobs/clips.ts`.
- `test/clip.test.ts`, `test/clipImport.test.ts`, `save-bookmark.spec.ts`.

## Not done

- Firefox and Safari haven't been tried. A site's own rules can stop a bookmark
  running in some browsers.
- A picture only a signed-in person can load can't be downloaded by the editor:
  add it by hand.
- On a phone the bookmark is run by typing its name in the address bar. Not
  tried on one.
