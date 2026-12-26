# Two pages side by side

> **Durable doc**: a meal plan and a recipe in one window of the installed app,
> in both apps. It is 70g's first pair ([agent-epic-70.md](agent-epic-70.md)).

With a plan open, the **Side by side** button at the end of the tabs (also in ⌘K)
splits the window. A recipe picked in the plan then opens on the right, and the
plan stays where it was, with its place and what was being typed. From a recipe
it is the other way round: the plans are offered, and the one picked opens beside
it. Holding a link down has "Open side by side".

- The page beside has Back, **Swap sides** and Close. The line between the two
  moves by mouse, finger or arrow keys, and stays where it was left on this
  device.
- Each side cooks for itself: the cook view opened on the right covers the right
  alone.
- **Installed app only, in a window at least 900 px wide.** Narrower, half of it
  would be less than a phone; the page beside is kept, and is back when the
  window is wide again.
- Each tab has its own page beside it, kept with the tab: Back finds the two as
  they were, and so does the next start.
- Printing prints one of them, whole: the half that was pressed last.

## The rules

- **Each side keeps its kind** (`common/shell/beside.ts`). A recipe opens beside a
  plan, a plan beside a recipe, whichever side the link was on. Every other link
  goes in front, as ever, and a page that is neither has nothing beside it.
- **The page in front is the window's own**: the address bar, the tab and the
  browser's Back are its. The page beside is an address kept with the tab's step
  (`Step.beside` in `pages.ts`), and Back over there is a button of its own.
- **It is drawn from the library** (`/library/all`, 72a), in the browser, with the
  components a page is drawn with when the editor can’t be reached
  (`LibraryPages/recipeAndPlan.tsx`). No iframe and
  no second copy of the app (D4b). So it has what a kept page has: no Edit, and
  an owner's adds as away from home. "Swap sides" opens the real one.
- **A tick on a plan beside is a Made it entry**, as on the plan's own page
  (`editor/src/cooked/PlanLog.tsx`): the log on that plan is asked for when it
  opens, and again when the window is come back to. With the editor out of
  reach, or signed out, ticks stay on the device and the page says so.
- The library is read when a first page is opened beside, and again when the
  content changes (`contentFreshness.ts`). Offline it is the kept copy.
- A page beside that breaks says so in its half, and takes nothing with it.

## For code that a page is made of

A component on a recipe's or a plan's page can now be in half a window, whose
address isn't in the address bar.

- **Widths are the pane's.** `sm:`, `md:`, `lg:`, `xl:`, `max-sm:`, `max-lg:` and
  `wide:` follow the half a page is in, and the window elsewhere
  (`AppShell/panes.css`; `test/paneVariants.test.ts`). In a page's own CSS use
  `@variant lg { … }`, never `@media (width …)`. `max-md:`, `2xl:` and widths in
  brackets still mean the window: add them there before using one.
- **Addresses are `usePageAddress()`'s** (`common/context/PageAddress.tsx`): a pick,
  a scale or a mode read from or written to the address goes through it, never
  `window.location` or `history`.
- `--header-height` is 0 in the page beside, so what pins there pins to its top.
- An `id` can be there twice: `useId`, or one that names its recipe.

## Tests

`test/sideBySide.test.tsx` (the rules, and the real shell with the page beside),
`test/paneVariants.test.ts` (the widths), `side-by-side.spec.ts` in a browser, and
one in the export's `shell.spec.ts`.

## Not done

- The other pairs 70g names: search beside a plan, the list beside what's on hand,
  a recipe beside its edit form.
- Dragging a tab to the side.
