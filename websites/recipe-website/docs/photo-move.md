# A recipe's photo moves between its card and its page

> **Durable doc**: what moves and when, why it isn't the browser's view
> transition, and what to keep when changing it.

Tap a card and its picture grows into the photo on the recipe's page. Go back
and it shrinks into the card it came from. In both apps, in the installed app
and in a browser tab. `common/photoMove/photoMove.ts`, started by
`ShellProvider`.

## When

- **Opening:** any link to a recipe with that recipe's photo on its card: the
  recipes page, search, tags, the homepage, plans, holidays, "What goes with
  this". The cards need no markup of their own. The photo is found by its address
  (`/uploads/recipe/<slug>/uploads/<file>`), inside the link or on the card
  around it.
- **Back** (the browser's, Android's, the tab strip's) and Forward. With several
  cards of one recipe on the page, the one nearest to where it was opened.
- **Never** for someone whose device asks for less motion, when either end is
  mostly off the screen, when the recipe has a video over its photo, when the
  card's picture hasn't loaded, or when the browser has shown the way back
  itself (a swipe: `hasUAVisualTransition`).

Whenever it doesn't run, the page changes as it always did.

## How

A copy of the picture lies over the page that is already drawn and moves for
300 ms. Nothing waits for it:

- the page is in place, scrolled and usable before the copy starts, and the
  copy takes no taps;
- it scrolls with the page, and passes under the masthead and the bottom bar;
- a photo still loading (or being prepared) at the end has the card's picture
  standing in for it until it is there, two seconds at most. Back before then
  takes that picture back from where it is.

Where it goes is looked up in the first frame after the page is drawn: the shell
(or the browser) has put the scroll back by then and nothing has been painted. A
list that draws its cards later gets 12 frames, then it is a plain cut.

## Why not view transitions

Next and React have them (`<ViewTransition>`), checked in Next 16.5.3 with React
19.3, December 2026:

- **they don't run on Back or Forward.** React draws those at once, to keep the
  scroll, and skips the animation. Half of this would be missing;
- **they hold the page back** for photos in view that are still loading, up to
  500 ms, on the pages where a new photo is slowest;
- while one runs, taps go to a picture of the page and not to the page, and every
  other transition in the app waits its turn.

The browser's own `startViewTransition` has the same trouble with Back: the
router has already drawn the list when it could take its picture of the recipe.

## Keep

- `img[data-recipe-photo]` on the recipe page's photo (`View/Body.tsx`): where the
  copy goes. Not on a recipe with a video.
- The listeners on `click` and `popstate` run in the capture phase, ahead of the
  router's: at `popstate` it draws the next page before any later listener runs.
- The photo under the copy is hidden by an animation, never a style, so it comes
  back by itself.

Tests: `photo-move.spec.ts` (each move's start and end against the real boxes, the
scroll after Back, a held photo, less motion) and `test/photoMove.test.ts`.
