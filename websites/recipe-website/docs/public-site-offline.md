# The public site with a weak signal, or none

> **Durable doc**: what the public site (`export/`) keeps on a visitor's
> device, what a kept page says of itself, and how the site is installed. The
> editor's own copies are in [agent-epic-72.md](agent-epic-72.md).

Everything kept is a copy of a file the site already serves to anyone. The
worker is `export/public/sw.js`; nothing on this site has a sign-in.

## What a page shows, in order

1. **The site's own page**, whenever it answers in time.
2. **The newest copy here**: the last visit's, a saved recipe's or the one kept
   at install. It shows at once with no network, and after 4 seconds of a site
   that says nothing (1 second for the next minute; 10 on a Reload, since that
   asks for the site's own).
3. **The page drawn from the book**, if this device has it: a recipe never
   opened, or one whose kept page is older than the book and of another version.
4. **The offline page**. With nothing here to show, a slow site is waited for
   30 seconds first.

A link inside the site is Next's own fetch, which the browser would wait on for
minutes. The worker fails it on the same clock, and Next then loads the page in
full, which the rules above answer.

## A kept page says so, and how old it is

The worker writes `data-kept-at` and `data-kept-why` on the `<html>` it serves,
and `KeptNote` is in every page's HTML, hidden without that mark. So the line
doesn't hang on a message arriving:

- "Your kept copy, from yesterday. Newer one loading."
- "… A newer one is here." with **Show it**. The page is never swapped under a
  reader. It is offered once its scripts and styles are here too, and Show it
  doesn't wait on the signal again.
- "… It's still the newest." The two pages' markup is compared without what
  each build names anew (`toRead`), so a rebuild alone offers nothing.
- "… The site can't be reached right now." It looks again when the signal is
  back, when the page is looked at again, and every 30 seconds.

The age is when the page was fetched. For a page drawn from the book it is when
the book was last known to be the site's newest. `/shopping` and the offline
page carry no line: what they show is this browser's own.

## The book: every recipe

`/library/all`, the file the installed editor reads too, with `/kept`, the page
that draws any recipe, plan, tag, holiday or list from it (`src/kept/`, with
`common/components/LibraryPages/`, which the editor's `/away` shares). Add to
list works on it.

It is most of a megabyte compressed, so not every visitor pays for it:

| Who                   | What is downloaded beyond the page read                                                                                       |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Any visitor           | As before: the shell and the search documents. New: the HTML of a recipe or plan opened by a link, which nothing kept before. |
| The installed app     | The book, by itself, some seconds after it opens                                                                              |
| Someone who asks      | The book, from the button on Saved, which says its size (`bytes` in `/library/about`)                                         |
| A browser saving data | Neither by itself; the button still works                                                                                     |

Once it is here, `/library/about` (a few bytes) is asked at most every ten
minutes, and a newer book fetched at most once a day. Until then its age stands
at when it was last the newest.

Photos are not in it. One seen before shows; the rest wait for a signal.

## Installing

- `InstallCard`, at the foot of every page: "Install", and "Opens like an app,
  with or without signal". It shows when Chrome or Edge offers to install
  (`beforeinstallprompt`, taken by a script in the page, as it often comes
  before hydration). "Not now" hides it for three months on that device.
- An iPhone or iPad can't be asked, so Install there shows the two steps. The
  app it makes has its own storage: Saved and shopping lists don't come along,
  and the card says so.
- The icon's shortcuts are Search, Saved recipes and Shopping lists: three pages
  every visitor's worker keeps, so each opens with no signal. An iPhone shows
  none.

## Traps

- **`isDrawnPage` in `sw.js` and `awayPageOf` must agree**; a test holds them to
  each other.
- **A recipe page prints its version** (`recipe-version`), as the editor's does.
  Without it a kept page always stands.
- **A new page or document put in a cache goes through `stamped`**, or it has no
  age.
- `/kept` is not in the shell: its scripts (about 160 KB compressed) come with
  the book only.
