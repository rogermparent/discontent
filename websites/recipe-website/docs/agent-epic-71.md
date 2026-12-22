# Epic 71 — recipes you can count on

Follows epic 70. Drafted 2026-12-22 from the asks on the confirm pages of
epics 47–69 that were never built; Roger picked 71a and 71b to start.

| Phase | What                                                                    | State           |
| ----- | ----------------------------------------------------------------------- | --------------- |
| 71a   | Search reaches further: offline in the editor, and steps and notes      | built, in a PR  |
| 71b   | Recipe check-up: missing servings, times and tags, as one list to apply | built, to apply |
| 71c   | A save never overwrites newer changes (after 70d, same form)            | proposed        |
| 71d   | Tags and picking: Re-read tags, picks kept across searches              | proposed        |
| 71e   | A week, start to finish: plan → its shopping list, replace a list       | proposed        |
| 71f   | Made it: a cooked log the planner reads                                 | proposed        |
| 71g   | Curator track record: kept, changed, skipped                            | proposed        |
| 71h   | Odds and ends                                                           | proposed        |

## 71a — search reaches further

Two of Roger's asks: 69 w04 ("Offline, /search and /login show the offline
page" — "Okay for now but we will want to add something here") and 51 c01
(steps and notes "accessible in the search ui").

### Offline

- `/search` is a fifth kept page (`sw-routes.js` `isKeptPage`), filed under
  one key whatever its `?q=` (`keptSearch`): the browser reads the words.
- The documents `/search` and ⌘K read are kept in `search-v1`. **Network
  first, always** (67 r01): a kept one answers only when the fetch fails, and
  an error page from a running editor is that error. `/search/version` stays
  the network's alone.
- The page asks the worker ("keep-search") 4 s after a load, and when the app
  comes back into view, for what no page has read: the ingredients come only
  with a first search, so without this a device that never searched could not
  search offline. A document is fetched again only when the stamp it follows
  moved (`SEARCH_FOLLOWS`); `/search` itself once a day.
- D8's rules hold: an owner session only, stamped with its end, fenced by the
  purge generation, deleted at sign-out.
- Offline, Ask and Select are not offered (both write through the editor).
- `networkMode: "always"` on the app's QueryClient: TanStack's default pauses
  a query while the browser says it is offline, so the worker was never asked
  and the page read "Searching…" for good.

### Steps and notes

- "Also look in steps and notes", beside a query that has words, remembered
  per browser (`localStorage`). Off by default. A search that finds nothing
  offers it.
- `GET /search/text` (editor and export): each recipe's steps and notes as
  plain words, about 1.4 MB for 1,093 recipes (440 KB compressed), so it is
  fetched only once someone turns the switch on and types. The worker keeps it
  only after that.
- The engine's results are what they were (42s's parity contract). What only
  steps or notes find is its own band under them, each card naming the step or
  note and the words around the match. A recipe the engine ranked on some of
  the words moves to the band when a step holds the rest.
- One set of rules: `common/util/textMatch.ts`, moved out of
  `editor/controller/curation/search.ts` (51c). The curator's deep search and
  the page read the same functions: a phrase in one step or note, else every
  word the fields miss.

### Not done (71a)

- ⌘K searches the index only.
- 69 w02 (a kept copy when the editor is slow, not gone) stays as built: Roger
  has not picked it.
- The offline check on the real phone is Roger's.

## 71b — recipe check-up

491 of the library's recipes had no servings, times or tags, so the planner
and the filters guessed or passed them over. The text of each was read once
(the 2026-12-13 copy) and what it says, or what can be worked out from its
pan, pieces and steps, written down as a list for Roger to read first. The
list is content and stays out of this repo.

- **`pnpm recipes check-up-apply <check-up.json>`**
  (`cli/commands/checkUpApply.ts`) stores a reviewed list, `scaling-apply`'s
  way: a dry run unless `--apply`, one update (one commit) per recipe, a
  second run changes nothing. Entries are `{field, now, proposed, how}`.
  `now: null` fills a field only while it is empty; times go together, so a
  recipe given any time since the review gets none. A value is corrected only
  while the recipe still says `now`. For tags the difference is applied to
  the tags as they are stored now. The rest is skipped and listed.
- `--skip-guesses`, `--only yield,times,tags,video` and `--slug` narrow it.
- **Yields are worded for the reader.** `yieldReading` knows servings and a
  few pieces (cookies, buns, slices), and ignores what is in brackets, so a
  piece it doesn't know leads with servings: "4 servings (8 patties)".
- **`pageVideo`** ("the page has a video") on a recipe: 52c stopped imports
  storing a site's raw video file, but the fact was lost with the link. The
  recipe page now says it beside the source, and imports set it when the
  page's only video is one we don't store. It is the source page's: gone with
  a video of the recipe's own or another source page. Not indexed, so no
  reindex. Code from before this drops the mark on a save from the edit form.
- `field: "video"` takes such a stored link off and sets the mark.
