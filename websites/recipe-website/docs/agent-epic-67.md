# Epic 67 — holiday plans by usefulness, a dark export with Suggestions, a fresh recipe list, narrower CI

> **This is the durable source of truth for epic 67.** Read it, and
> `agent-epic-66.md`, before touching the homepage's holiday plans
> (`homepageHolidayPlans.ts`, `homepagePlans.ts`), the static export's theme,
> service worker or Suggestions page (`export/src/pwa/`, `export/src/suggest/`,
> `common/util/suggestPicker.ts`), the browser's search queries and their
> freshness (`common/context/contentFreshness.ts`, `GET /search/version`), or
> the Recipe Playwright CI's affected-spec mapping
> (`editor/scripts/playwright-affected.mjs`, `test/playwrightAffected.test.ts`).
> Decision amendments are numbered by phase letter (`Da11`, `Dr1`).

Status vocabulary: ✅ done · 🟡 next / in progress · ⏸️ deferred · ⤴️ superseded · 📝 proposed.

**Now:** code closed 2026-12-18: every phase merged (PRs #69–#73; main `c6c7404c`). The workstation runs `c6c7404c` (BUILT_FROM, health 200, updated 2026-12-18). The Pi stays on `f8ffb02d`; deploy it only when Roger asks. The questions below go on a confirm page; nothing is answered yet.

## Context

Roger's answers on the epic 66 confirm page (41 of 47 rows were OK). The ones that asked for work, in his words:

> a05: "Yes, add a start current year plan button"

> a09: "Be smarter about it and show this year top priority, future indicated next to catch possible mistakes, then past. Practical usability first over literal consistency."

> d03: "Dark by default like the main site"

> b02 (on an OK row): "Maybe have a usable non ai version that searches metadata and can work on export but generally home editor I will use ai every time"

> t10: "Worth doing" (more seams in #62's mapping)

> t11: OK to do unasked (refresh `playwright/timings.json` from main's six × two runs)

> t04: keep two unit jobs (no change)

> t03: OK, but not this phase. The ship gate's skip needs a gate-step condition in the ship runner, whose code is not in this repo. **Not done**; it stays open until that change is made where the runner lives.

And a bug report, mid-epic:

> "when the curator imports recipes, the index doesn't pick them up. Please find the cause and fix it, and say whether recipes from earlier curator imports need reindexing."

## Roadmap

| Phase | PR  | Branch                     | Main after | Status | What                                                                                                                               |
| ----- | --- | -------------------------- | ---------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| 67a   | #69 | `agent/67a-holiday-order`  | `c360ae88` | ✅     | A holiday's plans ordered by usefulness (this year, later years marked, the latest earlier year folded) and "Start a <year> plan". |
| 67t   | #71 | `agent/67t-seams`          | `95b4db6c` | ✅     | Seams for `/shopping` and `/make` in the affected-spec mapping, an import-graph guard, shard timings refreshed, a gap-test flake.  |
| 67r   | #72 | `agent/67r-fresh-search`   | `5d91ce67` | ✅     | Roger's bug: the browser's recipe list follows new content through a `GET /search/version` stamp; queued Imports revalidate.       |
| 67b   | #70 | `agent/67b-export-dark`    | `cd037cfa` | ✅     | The export is dark by default (d03).                                                                                               |
| 67b   | #73 | `agent/67b-export-suggest` | `c6c7404c` | ✅     | Suggestions without a model on the export (b02).                                                                                   |
| close | —   | `claude/67-close`          | —          | ✅     | This doc and CLAUDE.md.                                                                                                            |

Merged in this order. Each phase had a read-only review, and most took review fixes. CI was the gate; visual baselines were redrawn in Docker and each PNG opened.

## 67a — Holiday plans by usefulness, and "Start a <year> plan"

### What was built

- **A holiday's plans are ordered by usefulness** (a09), per holiday, on the browser's day (`holidayPlanYears` in `homepagePlans.ts`, placed by `homepageDay`):
  1. **this year's**, the year of the holiday's next occurrence, all of them, a dated one filed under it first, then newest first;
  2. **a later year's**, each marked under its row ("Dated Fri 24 Dec 2027 — check the date?", a calendar-clock icon, the note the link's `aria-describedby`), so a mistyped year is noticed. A plan dated next year no longer hides this year's;
  3. **the latest earlier year's**: in the list when this year has none (eyebrow "Plans from 2025", or each row "· from 2025" when a later year's plan is listed too); folded under the list as one 44 px `<details>` row ("A plan from 2025" / "3 plans from 2025") when this year has plans. Older years aren't shown.
  - The a08 rule stays: all of a year's plans, no cap. The dated-plans list (Da2/Da4, at most 4) is unchanged.
- **"Start a <year> plan"** (a05): beside a holiday's plans when none is this year's (only an earlier year's, or only a later year's), editor only, once the browser's day is known. It opens what "Start a plan from the menu" opens (`/group/new` with the holiday's tag and a dish per course), named "Christmas 2026". Under the list on Next up; first in the button row on a Then card.
- **The server sends every plan filed under a holiday** (with its date) instead of the latest year's, and reads the pictures of each occurrence year's newest plan (`yearLeads`), any of which may lead on some day. `latestYearPlans` is gone; `FeastView.startPlanHref` became `startPlan` (the prefill), and both buttons build their href with `groupPrefillHref` in the browser.

### Decisions

- **Da11, the New Year edge** (two-sided since review). "This year" is the year of the holiday's next occurrence on the browser's day: on 18 December 2026 New Year's is 2027's, and on 26 December Christmas is 2027's. A plan's year used to be its date's calendar year, so a New Year's plan saved on 10 December 2026 would read as last year's and the card would offer "Start a 2027 plan" beside the plan just made. **A plan now serves an occurrence** (`planOccurrenceYear`), read from its date's UTC day:
  - **just after** a holiday (its day or up to `PLAN_AFTER_DAYS`, 14, later): that occurrence's year. A Christmas plan logged on 2 January 2026 is Christmas 2025's; a New Year's Eve plan saved at 8 pm in New York on 31 December (1 January in UTC) is that eve's;
  - else **in the run-up** to an occurrence at most `PLAN_LEAD_DAYS` (180, the homepage's own window) ahead: that occurrence's year;
  - else the day's own year.

  Clock-free: a property of the plan and its holiday's rule, so the server can group the leads. The past is labelled by the holiday: "Plans from Christmas 2025", "A plan from New Year's 2026".

- **Da12, the past when this year has plans: the latest earlier year's only, folded.** "What did we make last year" is the practical question at holiday time, and a folded row costs one line. Folded plans count as shown (Da3: once on the page). A featured plan is kept out of the fold (review): Featured shows it. The fold waits for the browser's day and shows only under a list that shows.
- **Da13, the year in the new plan's name.** "Start a 2026 plan" names the plan "Christmas 2026": last year's plan likely took the bare "Christmas" and its slug. The no-plans prompt keeps the bare name.
- **Da14, the start button shows whenever the holiday has no plan for this year**, including when the only plan is a later year's (likely a mistyped year). "Has a plan for this year" counts a plan filed under two holidays and listed under the earlier one (review: the years are read from every plan filed under the holiday, and only the list drops what is shown above; `PlanYears.thisYear`).
- **Lead reads are bounded** (review): the server reads the pictures of each occurrence year's newest plan only for the highest year and the years from two before the server's next occurrence on (`yearLeads(rows, rule, fromYear)`). The order stays the browser's.
- **Each date travels once** (review nit): `HomeDayProvider` takes the same plan-view record `Feasts` draws and builds the holidays' `{slug, date}` lists itself.
- The year-dependent words ("from 2025", "Dated … — check the date?", "Start a 2026 plan") wait for the browser's day, as every date on the page does (66a). The order is computed on the server's day for the first render and redone on the browser's.

### Review fixes

Two-sided Da11 (the "just after" and "run-up" rules above); the start button counting a plan filed under two holidays; a featured plan kept out of the fold; the lead reads bounded; one date per plan on the wire.

### Gates

- Editor typecheck and export `tsc --noEmit`: pass.
- vitest, the touched files (`homepageHolidayOrder67a` new, `homepagePlans66a`, `homepage48e`, `fixes47h`): 4 files, 65 tests on the first push, 69 after review. New cases with a fixed day: this year only, next year only, both, past only, dated-under first, the New Year edge (18 and 26 December and 1 January; a December New Year's plan is the coming year's, a January one its own; the 180-day boundary; 2 January moves the start year to 2028), the year leads, the day's list; and the review cases (two holidays, the fold and a featured plan, a 2 January Christmas log, the 14-day edge, a 01:00 UTC New Year's Eve plan).
- Playwright: CI only. `homepage-feasts.spec` gains a 67a test (this year's first, a 2027 plan marked and described, last year's folded and opened, no start button, axe) and an editor test for "Start a 2026 plan" and its `/group/new?name=Christmas+2026&tags=christmas…` href. No baseline moved: the homepage screenshots use fixtures with no group filed under a holiday.

### Traps

- A spec's `not.toContainText("from 2025")` on the whole list also reads the fold's summary; check the eyebrow (`#home-plans-christmas`) alone.
- `DayFeast.plans` is now `{slug, date}[]`, and `HomepageDay`'s `next` and holiday entries carry `planYears`; unit fixtures that passed slugs had to change.

## 67t — CI narrowing seams, timings, and a gap-test flake

### What was built

`editor/scripts/playwright-affected.mjs` (#62's mapping) gains four seams in shared code (t10) and one for the shard timings:

| Seam                                         | Files                                                                                                                                       | Specs it runs                                                        |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| the shopping page                            | `common/components/ShoppingPage/*` except `AddToShopping` and `useShoppingList`; the `/shopping` route; `shoppingAsk.ts`, `shoppingTidy.ts` | specs that say "shopping": 20 of 124, 28 % of recorded time, 1 shard |
| the shopping API                             | `editor/src/app/api/shopping/**`                                                                                                            | the same 20                                                          |
| the Make page                                | `MakePage/{index, MakeSuggestions, TagPicks, TagSearch, stapleLimits, tagTree, useSavedStaples}`; the `/make` route                         | specs that say "/make": 15, 26 %, 1 shard                            |
| the Make page's parts in Drinks and Holidays | `MakePage/{KindMenu, MakeQuestion, MakeResults, MakeTicker, Toast}.tsx`                                                                     | "/make", "/drinks" or "/holidays": 19, 30 %, 1 shard                 |
| the shard timings                            | `editor/playwright/timings.json`                                                                                                            | none                                                                 |

Everything else in those two directories still runs the whole suite: `AddToShopping` and `useShoppingList` are rendered by the recipe, group, groups, featured-recipe, home and curator pages; `MakePage/{kinds, makeMath, scope, useInventory, AddField}` reach the root layout and `instrumentation.ts`; `make.css` is `@import`ed by both apps' `globals.css`. To let seamed files reach `RULES`, `FULL`'s `common/` pattern now leaves out `components/ShoppingPage/` and `components/MakePage/`.

**The import-graph guard.** A rule in shared code declares who may reach its files, and `test/playwrightAffected.test.ts` holds it to that against the source on every unit run:

- **`importedFrom`:** the test builds the recipe site's import graph (1,289 code files read through TypeScript's own scanner, `ts.preProcessFile`). For each of a rule's files, every module that imports it, directly or not, must be another of its files or match `importedFrom`. A later import from another page, the CLI, MCP, the root layout or `instrumentation.ts` fails the test.
- **`calledFrom`** (the shopping API, reached by URL, not import): every source file that contains `/api/shopping` must be the seam's own, the `/shopping` route, `ShoppingPage/index.tsx`, `editor/(cli|mcp)/`, or a spec that says "shopping".
- Every site-internal import must resolve, so the graph can't silently miss an edge. A guard lists the guarded rules by name, so a new seam in shared code must add one of the two. Every file `FULL`'s `common/` pattern lets through (40 today) must fall to a guarded rule or to none.
- The spec side was traced by hand: a spec reaches `/shopping`, `/make`, `/drinks` or `/holidays` by naming the URL, and `mentioning` is a case-insensitive substring match that errs wide.

**Measured** (replayed over main's merges since 2026-11-20, 120 recipe PRs; 66t2 counted 114): narrowed 34 before, **35** after (one gained, #404, 55d's Split and Restore on `/shopping`). Why only one: 18 of the full-suite PRs touched `ShoppingPage/` and none touched `MakePage/`, and all but #404 also touched code every page reaches. The larger finding: of the 85 PRs still on the full suite, 75 touch a module the root layout or `instrumentation.ts` imports (the layout reaches 407 of the site's 1,144 modules, instrumentation 338). No directory seam moves many more PRs; the next step would be a different backstop (t12). Other groups looked at and not added: the `jobs`, `git`, `settings` and `new-recipe` route directories (never changed without global files, and reached by clicking through panels), `fixtures/llm/standInModel.ts` and `src/settings/index.ts` (global).

**t11, timings refreshed.** `timings.json` now holds each spec's median over three green full-suite runs on six shards × two workers: #67's measurement run (50287055776), #63's attempt 3 (50292202459) and main at `6b739f02` (50297835266); `suggest.spec.ts` (removed in 66e) dropped. Estimated over six shards the cut is 7.2 / 7.0 / 6.6 / 7.3 / 7.2 / 7.0 min (max / mean 1.04, the old cut 1.22). Total recorded time is 42.0 min, up from 28.5, since two workers run each test about 1.7× slower. Two follow-ons: `MS_PER_SHARD` went from 6 to 12 min of recorded time (so a seam stays on one shard), and `playwright-timings.mjs` prints its estimates over six shards.

**The gap-test flake.** `curatorOnlinePicks.test.ts` ("searches no negated constraint, and spaces the open-web searches") read "expected 119 to be ≥ 120" on #69's CI: it timed when a stand-in received each search, so a late arrival shortened the next gap. `online.ts` now spaces searches through `searchSpacing = { now, pause }`, and the test spies both onto a fake clock and asserts the waits asked for are exactly `[150, 150, 150]`. It still fails with `RECIPE_SEARCH_GAP_MS=0`.

### Decisions

- A seam in shared code must prove its reach in the unit test (`importedFrom` or `calledFrom`); a manual trace alone isn't enough there.
- `MS_PER_SHARD` is 12 min of two-worker time, about 6 min of a shard's test step (t14).
- Only the shard timings were added beyond the four seams.

### Review fixes

The review found no false narrowing today. It found the guard could pass on an incomplete graph: imports are read by TypeScript's scanner, not a regex (a comment's quoted word had swallowed `editor/controller/ask/urls.ts`'s import of `MakePage/kinds`; now a regression check); every rule that matches under `common/` must have `importedFrom`; the graph walks all of `websites/recipe-website` (skipping symlinks, `node_modules`, `.next`, `out`, `test-*` data dirs); `calledFrom` also scans both `public/` dirs, which found `editor/mcp/server.ts`; the shard plan has a unit check (longest shard within 2 min of the mean and under 10 min, 7.3 today); negative fixtures prove both stray checks fail; the README names the carve-outs.

### Gates

`vitest run test/playwrightAffected.test.ts test/playwrightShards.test.ts`: 36 / 36 after review (26 + 10). `curatorOnlinePicks`: 39 / 39. Editor typecheck passed (`online.ts` changed). This PR changes `scripts/playwright-*`, which is in `FULL`, so CI ran the whole Recipe suite on it.

### Traps

- **`FULL` is checked before `RULES`**, so a seam inside `common/` needs a carve-out in `FULL`'s `common/` pattern, not only a rule.
- **GitHub keeps only a rerun's own artifacts.** To keep an earlier attempt's `playwright-results`, download it before rerunning. #63's attempts 1 and 2 had none left, so #67's measurement run stood in; "four runs" became three.
- `playwright-timings.mjs` with no `--run` takes main's latest green runs, which were still mostly 4 × 1; refresh with explicit `--run` ids until six × two runs fill the last six.
- The 66t2 graph walker skipped any directory named `test-*`, which hides the editor's `settings/test-llm` routes; the unit test walks named source roots instead.
- Both apps' `globals.css` `@source` all of `common/components`, so class names in seamed files are written out whole, and no other page may rely on a class only they name.
- Another wall-clock gap test of the same kind: `test/importList.test.ts` ("spaces inspect and import on the real clock") expects at least 290 ms between stubbed fetches with 10 ms of slack. Not changed; the same `now` / `pause` seam in the polite queue would fix it.

## 67r — The browser's recipe list follows new imports (Roger's bug)

### What we found

Roger said the curator's imports weren't picked up by the index. On 2026-12-18 the servers were fresh: all 1,151 recipes on disk were served on both the workstation and the Pi. **No reindex is needed**, for earlier curator imports or any other.

The cause was in the browser. `SearchContext` fetches `/search/all` (about 476 KB), `/search/groups`, `/search/terms` and `/search/ingredients` with `staleTime: Infinity`, in a `QueryClient` that survives client navigation, and nothing ever invalidated them. A tab that had loaded search, ⌘K or Make never saw a recipe added later, whether by a curator Import, the form, the API or a sync, until a full reload (the installed app may go days without one).

Separately, a **queued curator Import never revalidated Next's cached pages.** The job's `revalidateContentWrite` ran after the Save had answered "queued", in a detached promise whose `revalidateTag` was dropped with the request (trap 37-T26). The tag-cached `/recipes`, the home page, `/tags/*` and `/search/terms` stayed stale until another write.

### What was built

1. **A content stamp on the server.** `packages/cms/lmdb/contentStamp.ts`: `indexEnvironmentPaths(registry, dir)` lists every LMDB environment the registry owns (each type's content index, paginations and aggregates, taxonomies included); `readContentStamps` hashes each environment's `dev:ino:lastTxnId` plus `birthtimeMs` and `size` (`-` when it has no data file yet) into one 12-hex stamp per content type. `GET /search/version` (public like the other `/search/*`, `no-store`, `force-dynamic`) answers `recipes:…,featured-recipes:…,pages:…,groups:…,tag-terms:…`. The site's wrapper is `editor/controller/contentVersion.ts`.
2. **The browser invalidates only when its stamps move.** `common/context/contentFreshness.ts` (the `ContentFreshness` class, no React), mounted by `common/components/AppLayout/ContentFreshnessSync.tsx` in `AppProviders` ahead of `SearchProvider`. It checks on `visibilitychange` to visible (always), on window focus and client route change (at most once every 30 s), and on the first route change after any form `submit` (unthrottled: the editor's forms redirect once they have written). A move invalidates the content queries (`recipes`, `groups`, `terms`, `recipe-ingredients`, `term-descriptions`); TanStack keeps their data and refetches only what is on screen, with no empty flash. The editor's layout passes `contentVersionUrl="/search/version"`; the export passes nothing, so the sync does nothing there. A 404 or a non-stamp answer is never asked again; a failed read is tried again.
3. **Per-type stamps.** Each query maps to the types its document reads from (`recipes` and `recipe-ingredients` to recipes; `groups` to recipes and groups; `terms` to recipes, groups and tag-terms; `term-descriptions` to tag-terms), so a group write refetches groups and terms only, and a featured or page write refetches nothing.
4. **Each document carries its own stamps.** Every editor `/search/*` document sends `x-content-version`, computed before the read, so a write landing during a read makes the document look older, never newer. The client compares each document's own stamps with `/search/version`; there is no page-wide baseline and no mount-time check. A document without a header counts as stale.
5. **Same tab, at once** (`refreshContent()`): `postReview` calls it on success (the curator's Save, Import, Import all, One at a time and Waiting on you); `useRefreshWhenQueuedEnds` calls it when a queued call's id leaves the set (62k's queued Imports landing); `useAgentRun` calls it when a watched run ends (the curator's own preferred-source approvals); `JobsLiveChip` calls it when a live job id is gone (`GET /api/jobs/live` also returns `live`, the sorted ids), which covers writes after the page that started them is gone: `/import/batch`, CLI or MCP imports, a reindex, a sync. It reads the stamp first, so a Skip costs nothing.
6. **Server caches, per import.** `applyReview` / `startQueuedImport` take `background(done)` (the review route passes `after()`) and `revalidate`, called once each import is recorded `applied`, best effort. The review route passes `refreshEditor()`, the loopback `POST /api/internal/refresh` the sync runner uses. `/search/terms` and `/search/term-descriptions` now read uncached (`common/controller/data/uncachedTagReads.ts`), so a write from another process isn't hidden by the editor's tag cache. The shared corpus read carries its own version (`readSearchCorpus(stamp)`), so a request joining a read begun before a write is told the older version.

### Decisions

- **Dr1, the stamp is LMDB's own transaction id, per environment.** Everything `/search/*` serves is read from these environments, and every write that can change them commits a transaction to one of them (create, update, delete, rename and their dependents, group, term and featured writes, reindex; git pull, sync, revert and restore end in a reindex, and so do the Pi's post-receive hook and the workstation's foreign-HEAD reindex). `mdb_env_info` reads the shared meta page, so another process's write shows at once (a unit test checks it with a child process), and the inode covers a replaced index directory. Cost: one `stat` and one `getStats` per environment, about 20 here, no corpus read. Rejected: Git HEAD or the indexed-head stamp (not in a non-repository content directory, and HEAD moves before the reindex that follows a pull), `data.mdb` mtime (4–8 ms granularity, so two writes in a tick could share it), a new write counter (everything above already exists).
- **Dr2, no periodic timer.** Checks come from visibility, focus, route changes and the explicit same-tab calls. A tab left in front untouched catches up on its next one (r03).
- **Dr3, forms by one capture-phase `submit` listener**, not wiring each form.
- **Dr4, the curator Playwright case approves a held `recipe_create`** (the stand-in model already scripts one, and the Save goes through the same `postReview` path), not the brief's held `recipe_import`; see Ee6 below.

### Also checked: other browser copies that never refresh

- **Editor service worker (64b):** none exists yet. The export's `sw.js` (66d1) puts `/search/*` in a per-build shell and serves data network-first, which is fine (r01 asks about 64b).
- **IndexedDB:** the pre-42s search index database is deleted on load; no other content copy.
- **localStorage:** Bookmarks (`recipe_bookmarks`) store a full recipe snapshot each, so a renamed, re-photographed or deleted recipe shows its old copy on `/bookmarks` forever. Not in this bug's path; listed, not fixed (r02). The shopping list, inventory, recent searches and view preferences are the user's own state.
- **Server pages** (home "recently added" and the like) are server-rendered with tag-cached reads that writes revalidate; Next 16's client router cache keeps dynamic pages for 0 s. Only back/forward restores a cached render.
- **Remaining gap (r03, narrowed):** an editor write that runs as no job (an MCP `recipe_create` straight at the content directory) reaches an open tab on its next focus, visibility change or route change. The job poll does not catch it.

### Review fixes

Round 1: queued Imports revalidate the server caches (37-T26); `JobsLiveChip` refresh; `/search/terms` and `term-descriptions` uncached; each document carries its stamps (no baseline race); queued ends by the set of ids, not their count; `contentStamp.ts` maps only ENOENT to `-` (anything else rethrows, so the route answers 5xx); per-type stamps; the index build waits for both corpus halves (one rebuild per write). Round 2: the shared read's own version; a failed fetch no longer poisons the stamps (`null` counts as stale); a stamp error never breaks a document (served without the header); `invalidateContentQueries` passes `{cancelRefetch: false}`; each queued Import revalidates as it lands (two Imports in one Save: the first is revalidated while the second is still `queued`); the jobs chip compares id sets; `refresh()` after a failed `/search/version` invalidates everything on screen.

### Tests

- Unit: `contentStamp.test.ts` (real engine and registry in a tmpdir: covers every index; an empty directory gives a stable stamp and creates no index (F30); moves on create, update, rename, delete, group and term writes and reindex, not on reads; moves on another process's write; `chmod 000` rethrows), `contentFreshness.test.tsx` (baseline, throttle, visibility, submit-then-route, refresh, 404, failed read, invalidation keeps data), `curatorImportQueue` (the per-import order), `curatorReviewRoute` (`revalidate` calls `refreshEditor`, `background` goes to `after()`), `jobsBoard` (the ids).
- Playwright: `search-fresh.spec.ts` (the stamp moves on an API write and not on a read, with `no-store`; `/search` with a typed query shows a recipe created through `POST /api/recipes` after `visibilitychange`, with no reload, and ⌘K finds it), `curator.spec.ts` (a held create Saved, ⌘K finds it with no reload), `curator-intents.spec.ts` (Import all queued, the imports land, `/search/all` is fetched again, no reload).

### Gates

Editor typecheck and export `tsc --noEmit`: pass. vitest, 12 files and 154 tests (round 1), 7 files and 103 tests (round 2): pass. After merging main, `playwrightAffected`, `playwrightShards`, `curatorOnlinePicks`: 75 pass. Docker Playwright (CI's image, production build) `curator.spec` and `search-fresh.spec`: 12 passed. Because `packages/cms` changed, the affected-spec picker runs the whole Recipe suite.

### Traps

- `contentStamp.ts` opens each environment through `openCachedEnvironment` after `environmentExists`, so the reader never creates one (F30). Don't drop that check.
- `refreshContent()` and `ContentFreshness` reads are serialised: a forced read starts after any read in flight, so it sees writes made after that read began.
- **`/search` hides the banner's ⌘K button** (`nav.tsx`, `onSearch`). A spec that opens ⌘K there fails; click the banner's Recipes link first (a client-side move that keeps the tab and its queries).
- **Ee6: the agent's fetch guard refuses loopback, so no Playwright spec can run a server-side curator import of a fixture page.** The agent toolset gets a loopback allowance only from `AgentToolsetTesting`, which nothing in the editor sets (44e); `RECIPE_TEST_FETCH_ALLOW` opens the importer's guard, not the curator's. Two specs and a TEST_MODE route built on it were removed after failing on CI, and the cover moved to vitest. **Not covered end to end:** a fresh request context really expiring `/recipes` after a queued Import. Opening the agent guard under TEST_MODE would allow it but reverses Ee6, which is Roger's call.
- An import-looking ask word (`\bimport\b`) sends an ask to the online intent; only an ask with an address goes to the loop.
- Save a failed CI run's artifacts before any rerun (see 67t's trap); the three new specs' artifacts were saved first.

## 67b — The export: dark by default, and Suggestions without a model

### PR #70 — dark by default (d03)

- `export/src/pwa/exportTheme.ts` (new): with no theme, or no mode baked in, the export is **dark**. A mode the owner saved still wins, and a reader's own toggle wins over that. The layout passes `defaultMode` to `AppLayout`, so next-themes' inline script sets `class="dark"` before first paint: no light flash. The manifest `theme_color` / `background_color` and the `theme-color` meta follow `exportTheme`, and "System" reads as dark in the manifest. The editor does the same since 69x, which took it from closed PR #42. The service worker's last-resort offline HTML is dark.
- Review fixes: the shared theme editor treats a preset as a look (applying a built-in or saved preset keeps the mode already set; with nothing saved the editor starts with no mode, so a first Save bakes none, and the toggle shows nothing pressed with a note "Not set: the editor follows the device, and the read-only site starts dark."); `ThemeColorSync.tsx` sets the `theme-color` meta to the light or dark masthead colour on each mode change and navigation; the worker's fallback page follows a baked Light (System: dark plus a light media query), the layout passing the baked mode to `<ServiceWorker mode>`.
- Gates: vitest `exportPwa` + `pwaManifest` 38/38, typechecks pass, the export suite in Docker 15/15, CI green.

### PR #73 — Suggestions without a model (b02)

- **`common/util/suggestPicker.ts`** (pure, seeded, browser-safe): `readBook` reads tags plus their terms' ancestors; kinds come from `planKinds.dishKinds`, counted kinds are quotas and "lots of greens" a weight; weeknight is the recipe's own times at 45 minutes or less (with none, the `quick` tag); wishes match a tag or term, the name, or an ingredient line, "no X" excludes, Must filters and nice weighs; a repeated main-ingredient family is weighed down and no recipe appears twice. `suggest`, `swapPick` (keeps the slot's kind) and `peopleScale` (servings to people, nearest half, minimum ½×).
- **`common/util/suggestSources.ts`**: the add rebuilds each recipe from the search documents plus a small baked **extras** document, `/suggest/sources` (a line that links a recipe, a heading's `choice`, fill-ins, steps only when their groups make alternatives, servings). The picks go on as one plan (`SUGGEST_PLAN`) through `collectShoppingAdd` and `addToBrowserList` (66d2). Every real recipe rebuilt from the index plus its extras adds exactly what the whole recipe adds: 1,146 of 1,146, compared as JSON at 2×.
- **The page:** `export/src/app/(recipes)/suggest/page.tsx`, `.../suggest/sources/route.ts` (force-static), `export/src/suggest/SuggestApp.tsx` and `controls.tsx`. The set is a ledger card (time in the margin, why-tapes, a servings and scale tape, Swap per row, Shuffle, a met/short report, "Add all N to a shopping list"). The Choose rail is below the set on a phone and sticky at `lg`. Choices, seed and any swapped set are kept in `localStorage` (`suggest-v1`) through `useSyncExternalStore`. The service worker's `SHELL_PAGES` gains `/suggest` and `SHELL_DATA` gains `/suggest/sources` (install fails without them), so it works offline.
- The editor keeps its AI builder in `/curator` unchanged.

**Decisions**

- **The footer, not the masthead** (`exportFooterItems` in `siteNav.ts`, keyed on `NEXT_PUBLIC_RECIPE_APP`, export only): the masthead is full at `md`, a new entry would move every masthead baseline in both apps, and the editor has `/curator`.
- **`askComposer.ts` is not touched**: any change under `editor/controller/agent/` triggers the 240-minute qwen curator-cases gate. `SUGGEST_KINDS` (the four phrases) is a copy, and the builder's Stepper, Pill and Check are copied into the export's `controls.tsx`, since `editor/src/curator` is out of the export's reach. `planKinds` is shared, as the curator uses it; `test/suggestDrift.test.ts` guards the copy.
- `START_SEED = 1`, so the first set is the same until Shuffle. A new wish starts as a must. People scale to the nearest half.
- **The 62e line rule in Suggestions** (review): a line match is weaker than a tag or name match (0.3 against 0.6 for a nice wish), and a line never meets a food followed by sauce, stock, broth, bouillon, oil, paste, powder, flour, seasoning, sprouts or extract (`onlinePicks`' list, copied). Wishes resolve label, slug or alias through `buildTermLookup` (singular and plural); a wish that folds to nothing is reported.
- **The dinner rule** (review): dinners are mains, soups, pizza and sandwiches, savory pies (a `pie`/`pies` tag, or pie or quiche in the name, not under dessert or bread), egg dishes (59c, breakfast ones too), a salad with a main ingredient, or a recipe with no course. "A few dishes" is any food but the `sauce` course and names ending in brine, syrup, stock, broth, marinade, rub, dressing or vinaigrette. A drink is read from its own `drink` tag first.
- **The extras design** (review): each extra carries its line's flattened text (`common/util/suggestExtra.ts`), and the rebuild applies it only to a line that reads the same, its own place first, else the first unclaimed match, so mismatched builds can't misplace a link or choice. Piece yields (`SuggestExtra.pieces`) keep `peopleScale` at 1× or more.

**Review fixes:** Swap keeps focus (rows keyed by place); a People-only change keeps swaps, and the `avoid` map is persisted with the set; Swap keeps every held quota (a swapped pick says it fills its quota only when it does); the drift guard; nits (offline Add asserts lines and scale, focus after Remove, "no X" hides Must, h2 headings, 44 px links to `lg`).

**Measurements** (real book, a depth-1 scratch clone of 1,146 recipes, read-only, since deleted):

|                                                   | bytes     | gzip    |
| ------------------------------------------------- | --------- | ------- |
| `/suggest/sources` extras (465 recipes have some) | 53,740    | 14,351  |
| whole ingredient lines, had they been baked       | 1,223,321 | 184,515 |
| `/suggest`-only JS (3 chunks, fixture build)      | 68,262    | 25,406  |

Picking adds no data: it reads `/search/all`, `/search/ingredients` and `/search/terms`, already baked and cached. After the review's line-text extras, `/suggest/sources` is 60 KB on disk. **Store names:** a case-insensitive grep for "hannaford" and "market basket" over the built `out/` (fixture build, 449 files) finds nothing; the real content's JSON has none either.

**Real-content export builds** (a scratch clone, `output: "export"` under the 8 GB heavy cap):

| run     | machine | result     | total | page generation      | page timeouts (>60 s)                                   |
| ------- | ------- | ---------- | ----- | -------------------- | ------------------------------------------------------- |
| main #1 | busy    | **failed** | 299 s | stopped at ~730/1711 | 66 (`/featured-recipe/*`, `/recipes/[page]`, `/tags/*`) |
| #73 #1  | busy    | finished   | 142 s | 1713/1713 in 2.1 min | 0                                                       |
| main #2 | quieter | finished   | 29 s  | 1711/1711 in 20.3 s  | 0                                                       |
| #73 #2  | quieter | finished   | 51 s  | 1713/1713 in 28.9 s  | 0                                                       |

`/featured-recipe` timeouts follow machine load, not the branch (main failed under load too). #73 adds two pages, and its static generation ran 8.6 s longer on the quieter machine (`/suggest/sources` reads every recipe once).

**Tests:** `suggestPicker.test.ts` (seeded determinism, kinds as quotas, weeknight as a time, wishes on tags, names and ingredients, never the same recipe twice), `suggestDrift.test.ts`, and the export fixture `export-pwa` grows ten recipes (two fish, beans and lentils, chicken ×2, risotto, chili, white bean and greens soup, cookies) and tags on six. New `suggest.spec.ts`: week + Swap + Shuffle, weeknight + a wish, Add all at the people's scale, offline reload + Swap + Add, axe in light and dark, three `@visual` baselines (phone light, phone dark, desktop 1280, each PNG opened). Export suite in Docker 23/23; after review vitest (`suggestPicker`, `suggestDrift`, `exportPwa`, `exportShopping`, `exportInventoryGuard`) 78/78; CI green on the head.

**Traps**

- **T1, Chromium's 5-minute lame-duck takeover with DevTools attached.** With 11 or more recipes in `export-pwa`, `update.spec`'s "a page of the newest build takes over quietly" never activated build b under a `/search` page in headless Chromium, even after 3 minutes. Worker a had no pending `waitUntil` or `respondWith`; main with 6 recipes passes, 11 fails, and the new build's page at `/bookmarks` passes at 11. Measured on 2026-12-18 in Docker (CI's image, 16-recipe fixture, polling every 5 s): build b took over at **301 s**, Chromium's 5-minute cap on waiting for the old worker to go idle. The test now navigates to `/bookmarks`, and its comment cites the rule. Product impact: on a busy `/search`, a waiting worker takes over within 5 minutes, at the next load, or once the tab closes (f07).
- **T2:** `docker-pw.sh` mounts only `playwright/tests/__screenshots__`. Export baselines come from `*-actual.png` in `~/.cache/content-engine-pw/<name>-results`, copied into `playwright/export/__screenshots__/suggest.spec.ts/`; the image build copies the worktree, so the next run uses them.
- **T3:** `seededDraw` first XORed the seed into the FNV basis as well as hashing it as text, so seeds 1–9 cancelled out and drew alike. It now hashes the seed only as text.
- **T4:** the export's react-hooks lint refuses setState in an effect; kept state is read with `useSyncExternalStore`, as `SearchContext` does.
- An experiment branch needs to sit at a PR's head SHA to reproduce its CI; main merged into a review's branch can move the result (#70 and #73 each merged `5d91ce67` before landing).
- A full production export of the real clone failed once on a busy machine (see the table); the JS size comes from the fixture build because the JS doesn't depend on content.

## Roger to confirm

On a confirm page, not here. One line each; the answers will be the next epic's.

**67a**

- a11 — a plan saved within 180 days before a holiday that falls early the next year (New Year's, Valentine's, Easter) is that next year's (Da11).
- a12 — with plans this year, only the latest earlier year's show, folded as one row ("A plan from 2025"); older years aren't on the home page (Da12).
- a13 — "Start a 2026 plan" names the plan "Christmas 2026" (Da13).
- a14 — the start button also shows when the only plan is dated a later year (Da14).
- a15 — a later year's plan is marked "Dated Fri 24 Dec 2027 — check the date?" under its row, in muted text with an icon.
- a16 — a plan saved up to 14 days after a holiday is that holiday's (Da11's "just after").

**67b**

- f01 — Suggestions lives in the export's footer only; also the masthead, or the home page?
- f02 — should the editor's `/curator` builder fall back to this picker when no model is configured?
- f03 — people scale each recipe from its servings to the nearest half (minimum ½×); a recipe with no servings is added as written.
- f04 — a new wish starts as a must; "nice" only weighs.
- f05 — `SUGGEST_KINDS` and the controls are copies. Lift them into `common/` later, at the cost of one curator-cases gate run?
- f06 — what counts as a dinner, and what "a few dishes" excludes (the dinner rule above).
- f07 — T1 measured: under a busy `/search` page a waiting worker takes over at Chromium's 5-minute cap. Fine as it is?
- f08 — applying a saved theme preset keeps the current mode, not the mode it was saved with.
- f09 — with no saved theme the Appearance mode toggle shows nothing pressed ("Not set: …") until the owner picks one. (An owner-saved System theme stays System on the export. The editor does the same since 69x, which took the rule from closed PR #42.)
- f10 — a line match for a nice wish weighs half a tag or name match (0.3 against 0.6).

**67r**

- r01 — when 64b's editor service worker is built, `/search/*` and `/search/version` should be network-only, or network-first at most. Agree?
- r02 — should `/bookmarks` refresh its saved snapshots from the corpus, and drop or mark deleted recipes? A separate small phase if wanted.
- r03 — there is no periodic check while the tab stays in front untouched; it catches up on focus, visibility and route changes. Enough, or should an open `/search` page also check every few minutes?
- r04 — relax the agent's loopback fetch refusal in test mode only, to restore an end-to-end test of a queued curator import?

**67t**

- t12 — narrowing has reached what seams can do (35 of 120 recipe PRs narrow; 75 of the other 85 touch code the root layout or the job runner imports). Is the next step worth taking: a cheaper backstop for the rest (a full run on fewer, larger shards, or only on `ship`), or leave it here?
- t13 — the shopping seam runs every spec that says "shopping", including `accessibility`, `curator-intents` and the plan specs. Is that breadth OK, or only specs that open `/shopping`? Narrower is cheaper but misses a spec that gets there through a "Shopping list" link.
- t14 — a narrowed run of 11–13 min recorded time (about 5.5–6.5 min of test step) stays on one shard. Split it over two (about 3 min sooner, one more runner)?

## Still owed

- **A qwen w03 run in a GPU window** (carried from epic 65; never beside the transcription lane). No phase here changed code that reads an ask (`askComposer.ts` was deliberately left alone).
- **The Pi deploy, when Roger asks.** The Pi runs `f8ffb02d`; 67a, 67r and 67b change the editor or the export. The workstation already runs `c6c7404c`.
- **The dropped end-to-end check of a queued Import expiring `/recipes`** (Ee6, above): vitest pins the order and the route's wiring, but no spec runs the Next runtime's fresh request context.
- **t03**, the ship gate's skip: needs a gate-step condition in the ship runner, whose code is outside this repo.
- A look in a real browser at the export's Suggestions page and the dark first paint, desktop and phone.
- The confirm page for the lists above.

## Close-out

| PR  | What                                                                                     |
| --- | ---------------------------------------------------------------------------------------- |
| #69 | 67a: holiday plans by usefulness, "Start a <year> plan" (merged, `c360ae88`)             |
| #71 | 67t: seams for `/shopping` and `/make`, timings, the gap-test flake (merged, `95b4db6c`) |
| #72 | 67r: the browser's recipe list follows new imports (merged, `5d91ce67`)                  |
| #70 | 67b: the export is dark by default (merged, `cd037cfa`)                                  |
| #73 | 67b: Suggestions without a model on the export (merged, `c6c7404c`)                      |
| —   | Close-out: this doc, CLAUDE.md                                                           |

- **Gates.** CI was the gate; heavy local runs were limited to Docker baselines and repros. No phase used a real model or the GPU, and nothing from the content repo is committed here.
- **Roger's steps:** answer the confirm page; deploy the Pi when he wants it (`pnpm deploy:pi`); the workstation already runs `c6c7404c`. **No reindex**, for 67r or anything else (the servers were fresh).
