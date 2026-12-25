# Epic 66 — a quieter home, one-column curator, the export as an app, faster CI

> **This is the durable source of truth for epic 66.** Read it, and the docs
> its phases name, before touching the homepage's holidays and dated plans
> (`homepageHolidayPlans.ts`, `homepagePlans.ts`), the curator's page and its
> Build it panel (`src/curator/CuratorApp.tsx`, `BuildPanel.tsx`,
> `controller/agent/askComposer.ts`), the static export's service worker and
> browser shopping lists (`export/public/sw.js`, `export/src/shopping/`,
> `common/util/shoppingAdd.ts`), or the Recipe Playwright CI
> (`.github/workflows/playwright.yml`, `editor/playwright/support/workers.ts`,
> `editor/scripts/playwright-*.mjs`). Workers add their phase's **Results**
> and **Traps** under their own headings, with decision amendments numbered by
> phase letter (`Da1`, `Dc1`, `De1`).

Status vocabulary: ✅ done · 🟡 next / in progress · ⏸️ deferred · ⤴️ superseded · 📝 proposed.

**Now:** code closed 2026-12-18: every phase merged (PRs #54–#66; main `6b739f02`). The workstation runs `f859044e` (#63, the last merge, is CI-only and changes no editor code). The Pi stays on `f8ffb02d`; deploy it only when Roger asks. The questions below are on a confirm page; nothing is answered yet.

## Context

Roger's asks of 2026-12-18, in his words.

On the homepage (66a, 66b):

> "I find the recipe editor homepage is a bit busy above the fold. I don't find myself using the "tonight" section, maybe all suggestions features should just be on their own page maybe along with the week plan sharing a UI to construct a suggestion request prompt? "From what you have" box link is also atrociously big. We can just remove that suggestion row and go straight to holidays on home, maybe also loading in upcoming dated plans among the holidays"

> "For each holiday, show all plans tagged with that holiday made in the latest year (e.g. all 2026 Christmas tagged or all 2025 if no Christmas tag in 2026) and plans that have an explicit date show up in order along with holiday groups"

> "The search ask toggle is enough ui for search bar, making the second curator bar up top redundant"

On `/curator` and the export (66c, 66d):

> "The sticky prompt menu takes to too much space on mobile looking at results, and the forced split on desktop crams the prompt to the left even when nothing needs following up. I think one column, suggestions first, work log condensed with status readout and optional expansion under it, history as a separate page / modal so as not to distract from the curator ui, generally be more of an easy to use wizard app sort of thing. Use frontend-design. Also build out PWA and offline support for the static export including offline app support of browser stored shopping lists based on our recipes."

On CI (66t1, 66t2):

> "Any more possible opportunities to make testing and shipping quicker…" then "Start all of them including sorting out state for fixing parallel flakiness…"

On the curator and suggestions overlap (66e):

> "Maybe we should take a look at the overlap between curator and suggestions, maybe seamlessly linking the two where it makes sense?", then "Go with A as suggested"

Each phase had a read-only review before it merged, and most took review fixes. CI was the gate for nearly every phase; the heavy slot was jammed by other sessions for hours. Visual baselines were redrawn in Docker (`docker-pw.sh`, production build) and each PNG was opened.

## Roadmap

| Phase     | PR  | Branch                       | Status | What                                                                                                                                                                               |
| --------- | --- | ---------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 66a       | #54 | `agent/66a-quiet-home`       | ✅     | Home without Tonight and the Make tile: holidays with all of their latest year's plans, dated plans in date order among them; one hand-off rule from the search Ask to `/curator`. |
| 66c       | #55 | `agent/66c-curator-wizard`   | ✅     | `/curator` as one column: Ask → Working → Review, results first, a one-line work log, History at `/curator/history`, Waiting on you in the bar.                                    |
| 66d1      | #56 | `agent/66d-export-pwa`       | ✅     | The static export installable and offline: manifest, Ledger icons, a hand-written service worker, update prompt, saved recipes offline, its first Playwright suite.                |
| 66b       | #58 | `agent/66b-suggest`          | ✅     | `/suggest`: one ask built from choices, handed to `/curator` (superseded in form by 66e, which moved the builder into `/curator`).                                                 |
| 66d2      | #57 | `agent/66d2-export-shopping` | ✅     | Shopping lists stored in the browser on the export, built from the recipes, working offline.                                                                                       |
| 66t1      | #59 | `agent/66t1-ci-quick`        | ✅     | Recipe shards cut by measured time, retried tests listed on every run, two unit shards.                                                                                            |
| 66t2      | #61 | `agent/66t2-shared-build`    | ✅     | One production build, shared by the Recipe shards.                                                                                                                                 |
| 66t2      | #64 | `agent/66t2-flakes`          | ✅     | Flake fixes: axe reads a page at rest, curator-replace's sweep, the holiday hero, the reduced-motion baseline.                                                                     |
| 66t2      | #66 | `agent/66t2-stream`          | ✅     | A full page load waits for React to reveal what the server streamed.                                                                                                               |
| 66t2      | #62 | `agent/66t2-affected-specs`  | ✅     | A PR runs only the Recipe specs its changes reach.                                                                                                                                 |
| 66e       | #60 | `agent/66e-curator-builder`  | ✅     | The Suggestions builder is `/curator`'s "Build it" panel; a run keeps its choices; Change and run again; `/suggest` redirects.                                                     |
| 66t2      | #63 | `agent/66t2-parallel`        | ✅     | Per-worker servers and state; CI on six shards × two workers. #65 and #67 were measurements, superseded by it.                                                                     |
| close-out | —   | `claude/66-close`            | ✅     | This doc and CLAUDE.md.                                                                                                                                                            |

Merged in this order (main after each): #54 `c4caa1a4`, #55 `1bd4865a`, #56 `8ddf8c07`, #58 `6521e19e`, #57 `666bcd8a`, #59 `3cf38ab1`, #61 `0b3b1753`, #64 `43acd0a3`, #66 `e1f17023`, #62 `36e22db5`, #60 `f859044e`, #63 `6b739f02`. (GitHub's merge times put #56 first, an hour before #54; each SHA above is that PR's merge commit.)

## 66a — A quieter homepage

### Results

- **Tonight and the Make tile are gone from the homepage, in both apps.** The quick dinners, the "From what you have" box and the warm drink are off it. The band (date, "What are you making?", the search field with Ask, the `tag:` chips) now goes straight to the holidays. The masthead's "What can I make?" link stays. The homepage no longer computes or reads anything for Tonight. (`Tonight.tsx` and `MakeTile.tsx` were deleted in review; `tonightCandidates` stays, and 66e's Tonight's ideas reuse it.)
- **Each holiday lists its plans** (`homepageHolidayPlans.ts`, `latestYearPlans`):
  - every group filed under the holiday's term or its subtree (`tag:`'s reach, 43f, aliases included), only the latest year any of them is in, newest first;
  - headed "Plan" or "Plans", with "from 2025" when that year isn't the reader's, and the year waits for the browser's day;
  - each plan is a 44 px row: name, "· 2 recipes", then its day if it is still to come or on now, linking to the plan (this replaces the "Open the plan" buttons);
  - the editor's "Put it on the shopping list" shows only when the holiday has one plan.
- **A plan with an explicit date is its own entry, in date order among the holidays** (`homepagePlans.ts`, `homepageDay`):
  - drawn as a holiday's card: the day as its calendar leaf, a "Plan" eyebrow, the name linking to the plan, "in 26 days" (or "on now" while a whole-day plan runs), its count and its lines' pictures;
  - a dated plan before Next up sits above it, any other among Then's cards, by date;
  - a dated plan filed under a holiday the page shows goes under that holiday instead, first in its list and with its date;
  - past plans drop off, as past holidays do; "On the plan" and Featured leave out any plan shown above.
- **65f's "Ask the curator" field is gone.** Its job moved to the search bar's Ask (`HomeAsk`), by the rule ⌘K uses (`curatorOffers` in `controller/agent/handoff.ts`). With the curator set up, an ask goes to the curator when it opens with ⌘K's request words ("find …", "import …", "add … recipes") or the curator's own `auto` guess (`guessAsk`, no model) places it on any intent but `any`. The offer is a 44 px link, "Ask the curator: “…”", to `/curator?prompt=…&intent=<guess>`.
- **"Waiting on you (N)" is a small link at the end of the date line** (`HomeWaitingLink`, 44 px).

### Decisions

- **Da1 — what counts as an explicit date.** A group carries one date; one saved with none gets the save moment, and that is not a plan for that day. The server has no clock in this: it hands over the latest-dated meal plans, each marked with its shape (`explicitShape`, midnight UTC) and whether it has whole days, and the browser decides at render time (`datedEntry`). A plan is a dated entry when its date is after the render time, or it has the day shape and its day hasn't ended, or it has whole days and its last day hasn't ended.
- **Da2 — window and caps.** The holidays' own window (`COMING_UP_WINDOW_DAYS`, 180 days); at most 4 dated plans (`PLAN_LIMIT`); the route reads the by-date pages past the head, up to 20, and keeps the 48 latest-dated meal plans (`DATED_CANDIDATES`).
- **Da3 — every plan shows once.** Dated and filed under a holiday on the page: under the first such holiday (Next up, then Then in order), with its date. A plan shows a day only when its date was set (`explicit`).
- **Da4 — order.** A dated plan goes above Next up only when strictly sooner (the holiday wins a tie); one after the "After that" holiday isn't shown; with no holiday in the window, the dated plans show on their own.
- **Da5 — "made in" is the group's `date`, read in UTC**, as the plan page's `planStart` reads it.
- **Da6 — which groups count.** A holiday's list counts any group filed under it; dated entries count meal plans only.
- **Da7 — the export loses Tonight too.** The component is shared, and the export has no curator or Suggestions page. Dated and holiday plans show there without the shopping button.
- **Da8 — no Tonight-only code on the homepage path.** `rotate` and `dayNumber` stay, unit-tested, for 66b.
- **Da9 — one hand-off rule for ⌘K and the home Ask**, built on the curator's own guess; `?intent=` is a front-end parameter (nothing in `controller/agent/intents/*` changed). Enter on the home Ask goes to the curator only for an explicit request (`curatorTakesEnter`): an opener, or a curator verb first with a guess. "christmas menu", "recipes with lime" and "dinners for two" stay Ask's, with the offer a click away.
- **Da10 — Then's grid is two even columns**, since it holds holiday and plan cards in any mix.

### Review fixes

- **Time bomb:** no `Date.now()` in the server's selection (Da1), so a fixture plan can't drop out in January.
- **Candidates:** a hand-set form date (Dec 24 18:00) still shows; a dozen undated saves crowd out nothing.
- **A plan twice, an undated plan's day, the lead's pictures:** one set of placed slugs; `PlanView.explicit` from the server; a view with lines is never replaced by one without.
- **`?intent=` on `/curator`** (the `handed` state): pressed only while the ask is the one handed off; editing releases it.
- Nits: `HomeWaitingLink` drops `-my-3`; the offer has a polite live region; `curator-reach.spec` checks the opened `/curator`.

### Traps

- The phone hand-off overflowed by 1 px: the offer link's nowrap line set the page's min-content at 394 px on a 393 px phone. It wraps now, and the test names what sticks out.
- `ask.spec` waited on the Make tile; it waits for the home search field to hydrate.
- The palette opens over the homepage, so `command-palette.spec`'s baselines move with it (42f's trap).
- Twelve baselines were redrawn: `homepage-three-recipes`, `-two-pages`, `-season-rail`, the two footers, `homepage-mobile`, `homepage-season-mobile`, `footer-mobile`, `homepage-empty` and three palette frames.

## 66c — `/curator` as a one-column wizard

### Results

- **One column on every width**, 48rem and centred, no rail and no sticky footer. Under one bar: **Curator**, _New ask_, _Waiting on you (N)_, _History_.
  - **Ask** (`/curator`) is step 1: a short line, the strip, the ask box (intent chips and the guess, who answers, newer web tools, Start), then "What it will do".
  - **The run** (`?run=<id>`) covers Working and Review.
  - **Waiting on you** (`?show=waiting`) is 65e's list with One at a time, unchanged except where it sits.
- **The Ask → Working → Review strip** is the wizard's spine: one row on every width; a phone shows only the current stage's note.
- **A run leads with what it suggests** ("What it suggests", a real `h3` that takes focus when the run ends): Continue with Claude, the result cards with wish chips and Run again, the answer and found recipes, the held changes' Review, What changed. Nothing back says so.
- **Under the suggestions, the work log in one line** (`WorkLog.tsx`): a status mark, the status line (still the page's one polite live region), the step count, elapsed time and cost ("about $0.04", "free" for a local model), Stop while live. **Show steps** opens today's full log; it stays in the DOM while folded.
- **What next, last and never pinned:** the follow-up box shows once the run has ended, with a transcript to carry on.
- **History is its own page, `/curator/history`:** 44d/48b's list (All / To review / Changed), read server-side from the job store, now 50 runs instead of 20. The filter is in the URL.
- **Every URL keeps working:** `?run=`, `?prompt=`, `?show=review` (now Waiting on you), `?show=changed` (redirects to History on Changed), the manifest shortcut and masthead link (the ask), `/share` (untouched). New: `?ask=` (an alias of `?prompt=`) and `?intent=<kind>`; neither starts a run.
- The home field's Waiting link is `/curator?show=waiting`.
- No change to the curator itself: nothing in `controller/agent/*`, no API change.

### Decisions

- **Dc1:** History is a page, not a modal: linkable, Back works, and read only when opened.
- **Dc2:** `/curator` opens on Ask. N is 65h's cheap count (`/api/agent/waiting/count`).
- **Dc3:** Waiting on you keeps 65e's picked-row pane at 1280 px and up (Roger OK'd it, x01), in a `max-w-6xl` frame.
- **Dc4:** The log is folded by default, even while the run works; the readout names the running step.
- **Dc5:** Focus on end moves to "What it suggests".
- **Dc6:** The follow-up applies when the run has ended, on the run shown, with a transcript (the server's own rule).
- **Dc7:** `?ask=` and `?intent=` were added (main had only `?prompt=`), fill and press only; `?prompt=` stays canonical.

### Review fixes

- The bar's waiting count is read again on each view change, each decision (`CURATOR_DECIDED_EVENT`) and when a run ends holding changes.
- Focus at a run's end is never taken from an open log; a change of view moves focus to the ask box or the bar's title.
- "Nothing to review" never shows while held changes are unread; the query survives sign-in; a 57a lines run reads "N asks, one per line".
- Merged with 66a: `?intent=` is pressed only while the ask is the one handed off, and counts only with an ask, never as `any`.

### Traps

- The log's contents stay in the DOM while folded: `toHaveCount` and `toContainText` still work, but `toBeVisible` and clicks need **Show steps** first (the `showSteps` / `showCalls` helpers in `curator.spec`).
- The bar's waiting count depends on earlier tests' runs, so it sits outside `curator-main`, which the snapshots capture.
- The Stop test read the Button's height mid-transition when the viewport flipped to a phone (`transition-all` animates `min-height`); it polls now. `curator-gpu-full` never called `resetData`; it does.
- Baselines: `curator-idle` is now the Ask step; `curator-phone` is 1492 px tall where it was 1842.

## 66d1 — The static export, installable and offline

### How it is built and served

Built by the editor's Export page (Settings › Export › Build): `pnpm run build` in `export/` with `CONTENT_DIRECTORY` set, to `export/out/`. Deploy ran `netlify deploy --no-build` (Cloudflare Pages since 2026-12-23: [deploy-export.md](deploy-export.md)). `pnpm start` runs `serve out -l 3001`: a service worker works on `http://localhost:3001` on the same machine, not on `http://<host>:3001` from another device (not a secure context; d01). No `basePath`, `trailingSlash` or `assetPrefix`; the `force-static` route handlers become extensionless files (`/search/all`, `/recipes/page/N`, …).

### Results

- **The manifest** (`export/src/app/manifest.ts`): named from `NEXT_PUBLIC_SITE_TITLE` ("Recipe Book" by default), `id`, `start_url` and `scope` `/`, `standalone`, colours from the baked site theme (`pwa/themeColor.ts`, the editor's 64a rule). No share target, no shortcuts.
- **The Ledger icons (64a2),** the same files byte for byte; `generate-pwa-icons.ts` writes both apps' copies and a unit test checks they match.
- **The layout:** `viewport-fit=cover`, a `theme-color` per mode, `appleWebApp`, safe-area padding, `<ServiceWorker/>` and `<SavedOffline/>`.
- **The service worker, `export/public/sw.js`,** hand-written as 64b's is, registered as `/sw.js?build=<stamp>` so each build is a new worker:
  - only a whole 200 is kept; every `put` and trim is caught; a `Range` request is never handled;
  - **shell, per build (`shell-<build>`):** `/`, `/search`, `/bookmarks`, `/offline`, the five search JSON files, the manifest and icons, plus the `/_next/static` files those pages name. Install fails unless the shell and search data came, and the previous worker stays in charge;
  - `/_next/static/*` cache-first (800 entries, trimmed oldest first, sparing files a kept page names); pages network-first, newest 100 in `pages-v1`; data network-first; photos cache-first, the 150 used last;
  - **saved recipes** (`saved-v1`): the page, every `srcset` size of its main photo and its static files, kept regardless of the page limit, fetched again after a new build, dropped when unsaved (`SavedOffline` sends the slugs from `recipe_bookmarks`); the first save calls `navigator.storage.persist()`;
  - never cached: `/app-version`, RSC fetches, other origins, non-GETs.
- **Update ready — Reload** (`pwa/ServiceWorker.tsx`): an old page never brings its older worker back; `/app-version` is checked on visible, online and every 30 minutes; a waiting worker of the page's own build takes over quietly; Reload asks first while a kitchen timer runs.
- **`/offline`** links to Saved recipes, Search and Home; `public/_headers` sends `/sw.js`, the manifest and `/app-version` with `no-cache`.
- **The export's first Playwright suite** (it had none): `playwright.export.config.ts`, `serve-export.mjs` (two production builds stamped `test-a` and `test-b`, served from `editor/test-export`), `pwa.spec.ts` and `update.spec.ts` (7 tests), and a `Recipe export (PWA)` CI job. **Deploy now refuses an `out/` holding `.playwright-export`.**

### Decisions and traps

- The export has its own twins of the editor's worker, registrar and theme colour, because it can't import the editor. To unify later: lift `appColors`/`themeColorMeta` into `common/` (mind #42's rule that "system" reads dark for the editor only) and share one registrar hook.
- A `distDir` outside the package breaks CSS resolution, so each test build is moved after it is built.
- Left for later: `recipePath` encodes a slug with `encodeURIComponent` while pages link it as written (they differ only for URL-escaped characters); install fetches a shared chunk once per shell page; the first page visited before the worker controls it is not kept.

## 66b — A Suggestions page

`/suggest` built one plain-text ask from a few choices and opened `/curator` with it filled in and its intent picked (`?prompt=…&intent=…`, 66a's hand-off), never starting a run. Beside it sat Tonight's ideas and a slim What can I make? row. **66e moved all of it into `/curator`; `/suggest` is now a redirect.** What survives is the composer and the decisions.

### Results

- **The builder:** Tonight, A few new dishes, A week of dinners, Whole days, each with only the controls its ask reads. The ask is an editable field; typing in it pauses the choices ("Use my choices again", "Back to my text").
- **The composer** (`askComposer.ts`, pure and browser-safe):

| Choice                     | Composed ask                                                                         | Intent                      |
| -------------------------- | ------------------------------------------------------------------------------------ | --------------------------- |
| Tonight, using what I have | "What can I make for dinner tonight?"                                                | pantry                      |
| Tonight, without           | "Which of my recipes would work for dinner tonight?"                                 | mine                        |
| A few new dishes           | "Find N new [weeknight] recipes I don't already have[, made with A][, maybe with C]" | online                      |
| A week of dinners          | "Plan N dinners this week for P[, kinds…]"                                           | plan (a one-meal days plan) |
| Whole days                 | "Plan N days for P[, kinds…]"                                                        | plan (whole days)           |

The kinds offered: "fish twice", "a bean or lentil dinner", "a couple of meatless nights", "lots of greens".

- **Nav:** "Suggestions" in the footer's Manage column and as a ⌘K destination, only where the curator is set up.

### Decisions

- **Db1:** every phrase is one the curator's code reads, checked by running the composed asks back through `guessAsk`, `askedCount`, `askTimeWish`, `boundInAsk`, `isDaysAsk`/`readDaysWords`, `servingsFor` and `readPlanKind`.
- **Db2:** controls dropped where nothing reads them: people for Tonight and new dishes, time for plans, "use what I have" outside Tonight, a Must on plan kinds (a count is a must, a weight nice, 63f), "tonight" as a count, "a few dishes" from my own recipes (mine reads no count).
- **Db3:** a week of dinners says "this week" so it is a one-meal days plan (60a's 600–800 kcal share); "plan my days" is not a days ask.
- **Db4:** nav in the footer and ⌘K, not the masthead (six controls already fill 768 px; a masthead entry would move every full-page baseline).
- **Db5:** the day's turn is the reader's day: the server draws the rows for its day and the days either side, and a client island picks (`TonightPick`, `useToday`).
- **Db6:** wishes cap at 8, each one clause of up to 60 characters, without commas or full stops except inside a number.
- **Db7:** each must is its own "made with" clause, because the curator's reader cuts a joined list where an item isn't a thing; a must it won't hold says "read as nice to have".
- **Db8:** a kind needing more dinners than the plan has is struck through and left out ("Needs 2 dinners; left out."); a meatless count equal to the dinners says the whole plan goes vegetarian.

### Review fixes

One dinner is "Plan 1 day of dinners for P"; each must its own clause; kinds that can't fit are said; Tonight's day is the browser's; the pause is marked by a tag and a note, with a polite live region.

## 66d2 — Shopping lists in the browser, built from the recipes

### Results

- **The add, in `common/`** (`common/util/shoppingAdd.ts`, pure): `collectShoppingAdd` applies the editor's add rules (sub-recipes, scale and picks, plans through `walkGroupRecipes` with nested plans, variations, fill-ins, leftovers not bought twice, the same warnings and caps). `gatherShoppingSources` runs at build and bakes into each page what an add from it could read, so an add needs no server and works offline. **The editor's seat is not changed** (#42 rewrote it); a unit test checks the baked sources add exactly what the content does.
- **The lists** (`common/util/browserShoppingLists.ts`): one record per list (id, name, items, per-list aisle choices, `v: 1`); `main` first, a lowercase ULID for the rest, at most 50 lists, 2,000 lines each.
- **The store** (`export/src/shopping/store.ts`): IndexedDB `recipe-shopping`, one `readwrite` transaction per change; localStorage where IndexedDB won't open; memory where neither will (the page says the list won't be kept). A `BroadcastChannel` tells other tabs.
- **"Add to list"** on recipe pages (the Ingredients header) and plan pages (a Shopping list panel in the rail through a new `shoppingPanel` slot); both honour scale and picks and offer the shared list picker, with new opt-in `listsLive` and `touch` props the editor doesn't pass.
- **`/shopping` on the export:** lists as 44 px buttons with counts, New list, Rename, Delete, Add a line (typed), the editor's merged view with the default rules and water left off, the shared row, a Checked fold with Clear checked, and Export list (Share, Copy as text, Download .txt). Shopping is in the masthead, sheet and footer. `/shopping` is in the worker's shell.
- **No store names in the export:** `browserListSettings` builds `stores: []` itself and never reaches `DEFAULT_SHOPPING_SETTINGS`. The built export was checked for them (see Still owed).

### Review fixes

- Every linked recipe is baked: all links on a line, each side of each "X or Y" line, each plan row's fill-in. A read that throws fails the build.
- An aborted transaction rejects; the connection reopens once; `onversionchange` closes it; `open` times out after 4 s and falls back; a failed read keeps the lists last read and says so.
- Records are versioned: a newer or unreadable record is never written over; a localStorage store it can't parse refuses writes.
- The last-used list is shared across the add controls and `/shopping`; focus moves to the heading after Make, Rename and Delete.
- Nits: a refused typed line stays in the box; Copy checks `navigator.clipboard`.

### Traps

- The 50-list cap can race across two tabs (51, harmless); localStorage writes can interleave in the same tick (IndexedDB has no such gap).
- Each recipe and plan page carries its baked sources, so a big plan's page is bigger; not measured further.
- The build's `common/` guards forbid certain words in comments (`curation/shopping`, `on-hand`); two comments had to be reworded.
- 66d1's saved-photo offline test went offline before the photos were kept; it waits for the `/__saved__/` record now.
- Not done: no sync with the editor's list (the item shape is shared, so a later "send to the editor" could post to #42's endpoints); no stores, on-hand fold, layers, tidy or walkthrough.
- Printing came later: Print, beside Download, and the browser's own Print both give the list's name, how many to buy and the lines by aisle with empty boxes. A page that should print dark on white whatever the theme takes `print-paper` (`export/src/app/globals.css`).

## 66e — The builder in `/curator`'s Ask step

Roger picked option A: the Suggestions builder moves into `/curator`, a run keeps the choices that built it, and `/suggest` becomes a redirect.

### Results

- **Build it, under the ask box.** Pressing **Plan meals**, **Find new recipes online** or **What's on hand** opens a "Build it · …" panel (`BuildPanel.tsx`) under the box and above Start. It holds only that kind's controls (the dinners or days, people, kinds with their fit notes; how many, Weeknight and wishes; Tonight). It writes into the same box, which stays editable; typed over, the panel is marked paused (66b's rules). Close (×), another kind or "Use the guess" closes it.
- **The composer moved,** `controller/suggest/askComposer.ts` → `controller/agent/askComposer.ts`, with `checkBuilt`, `buildParam`, `BUILD_OPENS` and the wish caps; `suggestHref` is gone. `controller/agent/intents/*` is untouched.
- **The choices go with the run** (the one server change): `POST /api/agent` takes `built`, checked by `checkBuilt` and kept in the job's spec beside the prompt. Only with a new ask: with `runId` or a pick-up it is `usage` (400), as is a bad one. Nothing that runs the ask reads it.
- **Change and run again:** a finished plan or online run with `built` shows it under What next, first. It opens the Ask step with the panel set to that run's choices and the model picked; nothing runs until Start.
- **One wish-chip component:** 58d's `WishChips` is also the panel's wishes; 66b's own is gone.
- **Tonight's ideas** replace the generic examples on the Ask step, only while the box is empty (the quick dinners, warm drinks in season, the slim What can I make? row).
- **`/suggest` redirects** to `/curator?build=plan`, carrying its query. `?build=` takes `plan`, `online`, `pantry`, or `week`, `days`, `dishes`, `tonight`. The footer's and ⌘K's Suggestions point at `/curator?build=plan`.

### Decisions

- **De1:** the four choices sit on the intent chips: Plan meals opens A week of dinners (Whole days beside it), Find new recipes online opens A few new dishes, What's on hand opens Tonight; Search my recipes opens no panel (mine reads no count) and, with Tonight open, unticks "Use what I have"; any other kind closes it.
- **De2:** the stored choices are the composer's own `AskSpec`, round-tripped through JSON and checked on both sides by one pure function; no text is parsed. Kept only when they wrote the ask as sent; a pick-up doesn't carry them.
- **De3:** one `WishChips` with a builder mode (`onChange`, `note`, `max`, `textMax`); a run's chips behave as before.
- **De4:** 44 px targets on every wish-chip control, so a chip is 44 px where it was 36 (this moved `curator-online-cards`).
- **De5:** Change and run again sits first in What next.
- **De6:** `/suggest` stays a route; with an ask handed, the redirect adds no `build=plan`, and `?build=` is ignored beside a handed ask whose intent the panel doesn't build.
- **De7:** the panel keeps its choices while closed; × also takes `?build=` off the address, so the Suggestions link opens it again.
- **De8:** the server keeps `built` only when `composeAsk(built).prompt` equals the prompt and `intentFor(built)` the intent.

### Review fixes and traps

- **A form inside the ask's form.** The panel sits in the ask's `<form>`, so Enter in the chips' "New wish" started a run. In the panel the chips' small forms are groups (`ChipForm`): Enter saves and nothing submits. This also explained shard 4's stray shopping-ask and tag-pages failures.
- **Contrast while paused.** 66b dimmed paused choices to 60 %, which failed contrast. They aren't dimmed; the rule goes dashed and muted, with the tag and the note.
- The phone baseline hides the header's "Waiting on you" count (it is whatever earlier specs left held).
- w03 is not owed for this phase: `runs.ts` changed only to check and keep `built`, and nothing that reads an ask changed.
- Baselines: `curator-build-e2e` and `curator-build-phone-mobile` (new), `curator-idle-e2e` (764 px tall now) and `curator-online-cards-e2e`.

## CI — 66t1 and 66t2

### The numbers

A Recipe CI run went from a **24.0 min median** (main before, run created to merge done) to **about 8.6 min** (the whole run) with no queueing; build plus slowest shard plus merge is 7.8–8.2 min. Three green runs in a row on #63, each with an empty `flaky.json` (run 50292202459: first attempt and two full reruns, shard jobs 4.0–5.9 min, peak memory 5.1–5.5 GiB of 16).

The four setups, measured on one main (`36e22db5`), except 4 × 1 which is main's last green run (`43acd0a3`). Path is the build, the slowest shard and the merge, without queueing; minutes.

| Shards × workers             | Run         | Path    | Shard jobs | Job-minutes |
| ---------------------------- | ----------- | ------- | ---------- | ----------- |
| 4 × 1                        | 50283727294 | 13.6    | 9.0–10.8   | 39.7        |
| 4 × 2                        | 50286966016 | 10.8    | 6.3–8.2    | 30.2        |
| 6 × 1 (#65)                  | 50287026151 | 10.2    | 6.1–7.8    | 41.3        |
| **6 × 2** (#67, kept as #63) | 50287055776 | **8.9** | 4.2–6.0    | **29.2**    |

And the earlier steps: main under `next dev` had shard jobs of 13.6–29.7 min (longest median 23.2); one shared production build (#61, four shards) gave a 13.0 min run; six shards (#65) 11.2.

- With two workers each test runs about 1.7× slower (two servers and two browsers share 4 vCPU), yet the shard clears its files sooner and pays its setup once. Six × two uses the same six runner slots as six × one for about 30 % fewer job-minutes.
- The build takes 1.6–2.2 min; a shard's setup is about 55 s. When five PRs share the runners, queueing adds minutes.

### 66t1 — the quick round (#59)

- **Recipe shards cut by measured time** (`playwright-shards.mjs`, `playwright/timings.json`): spec files, in name order, into consecutive runs, the cut whose longest run is shortest by recorded time; each shard runs `playwright test --test-list` on its files. Every shard computes the same cut, so each file runs once (124 files, 1,174 tests). `PLAYWRIGHT_BLOB_OUTPUT_NAME` names each shard's report.
- **Name order, not largest-first:** under `next dev` a spec pays to compile the pages it opens first, so scattering neighbouring specs raised total cost (85–88 job-minutes against 81.7). A warm-up allowance was a guess fitted to noise and was dropped. Refresh with `node scripts/playwright-timings.mjs [--runs N]`.
- **Retried tests in plain sight:** the merge job writes "Recipe Playwright: retried tests" (flaky, never-passed, 15 slowest files) to the run summary and one warning annotation; `results.json` and `flaky.json` go up as `playwright-results` for 30 days. Retries stay at 2 (`mirrors-card.spec` needed both twice in 24 runs).
- **Unit tests in two vitest shards,** and `cliJson.test.ts` (332 of 436 s, each test spawning `pnpm exec tsx`) split into `cliJson` and `cliImport` with a shared `cliProcess.ts` (bodies byte-identical). The split alone barely helped; the second runner did. Unit job median 5.9 min before, the longer shard 3.4–4.6 after.
- The honest result: the longest shard wasn't measurably shorter (runner speed moves a shard ±25 % within one run); the cut removes the systematic part (about 1–1.5 min). The big lever was 66t2.
- The ship gate (`.ship-runner.json`) was left alone (t03).

### 66t2 — build once, share it (#61)

The build job ("Recipe build (main-checkout shape)") runs in the shards' Playwright image, keeps its main-checkout-shape check, and tars `.next` (without its cache and trace; the tar keeps `.next/node_modules`' relative links) as a one-day artifact. Each shard waits for it, unpacks it and runs with `PLAYWRIGHT_BUILD=1 PLAYWRIGHT_PREBUILT=1`, so the config starts only `next start`. Every editor route is dynamic, so the test env reaches the server when it starts; CI sets none of `next.config.mjs`'s baked `env` values. No baseline moved.

### 66t2 — affected specs only (#62)

- **The mapping** (`editor/scripts/playwright-affected.mjs`, tested by `test/playwrightAffected.test.ts`): the `changes` job picks the specs and the shard count (one per 6 min of recorded time, at most `MAX_SHARDS`, 6 after #63); the shards cut only those with `playwright-shards.mjs --only`.
- **The whole suite runs** on main's pushes; on PRs labelled `full-e2e` or `ship`; on a changed path under `packages/`, any `package.json`, the lockfile, the workflows, `common/`, the editor's root layout and server start-up, the Playwright image, the suite's support code, config, fixture users and scripts, the build config or `public/`; and on any recipe-site path no rule narrows.
- **Narrowing rules:** a spec or its baselines runs itself; a content fixture runs the specs that name it; the curator, MCP and CLI run the specs that mention "curator", "mcp" or "cli/index.ts" (the curator's settings add `/settings/tools`); the static export, unit tests, `.claude/`, scripts and prose run no editor spec.
- The required check `lint` still reports; a skipped shard counts as success; the merge job runs only when shards ran. **Escape hatch:** the `full-e2e` label, then push or rerun.
- Over the last 114 recipe PRs the seams narrow 34, nearly all curator PRs, to about a sixth of the suite; an import graph would have run everything for 110, because the root layout and `instrumentation.ts` reach every module.

### 66t2 — per-worker servers and state (#63)

- `playwright/support/workers.ts` gives each Playwright worker its own server and state. `PLAYWRIGHT_WORKERS=n` starts n servers (ports 3019 to 3019 + n − 1); worker k talks only to server k. Each pair owns its content, settings (sessions and sign-ins), job store (queue, proc, DRM directories) and the git remotes and clones its specs make. Slot 0 keeps the old names (`test-content`, …); slot k is `test-workers/<k>/…`. Slots are keyed by the **parallel index**, so a restarted worker finds its own server again.
- The `baseURL` and `request` fixtures, `tasks.ts` and `resetData` follow the slot (the fixture pages' `localhost:3019` image links are rewritten to the worker's port); the global setup fingerprints every slot's port. `sign-in-hosts.spec` and `curator-gpu-full.spec` use the helpers. No spec was marked serial. More than one worker requires the prebuilt build (under `next dev` n servers would each compile every page).
- **What two workers exposed:** `edit-form-frame.spec.ts:91`'s screenshot showed the fixture page's address, which names the worker's port (the source field is masked, baseline regenerated); `make.spec.ts:971` found a hidden second copy of the Make page beside the visible one after an Add (it reads the visible staples panel).

### Flakes, by root cause (#64, #66)

Counts come from 17 green main and PR runs before this round (66t1's list covered 24).

| Test                                                                       | Flaky in       | Root cause                                                                                                                                                                                            | Fix                                                                                                              |
| -------------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `curator-replace.spec.ts:136`                                              | 9 / 17         | axe `target-size` "partially obscured": a history link under the pinned header, where the page stops depends on how many runs the shared job store lists.                                             | #64: the sweep runs with the sticky chrome released, then restores it.                                           |
| `my-days:20`, `accessibility:137/:169`, `make:573`, `ask:238`              | 4, 3+1, 1, 2   | axe `color-contrast` read mid-transition (3.25–4.46 against 4.5); under `next start`, `accessibility:137` failed every attempt and turned main red after #61.                                         | #64: `settleAnimations` waits until no finite animation runs; `expectNoViolations` and the sweeps call it first. |
| `reduced-motion.spec.ts:24`                                                | new under prod | next-themes' `disableTransitionOnChange` sets `transition: none` for a frame after hydration; the baseline read 0 s.                                                                                  | #64: the baseline is polled.                                                                                     |
| `holidays:214`, `ask:424`, `make:971`                                      | new under prod | React streams a server-suspended boundary as `<div hidden id="S:n">` and reveals it in batches after `load`; until then the page holds the fallback and the content, and a strict locator meets both. | #66: the `page` fixture's `goto` and `reload` wait until no hidden `S:` div is left.                             |
| `tag-pages.spec.ts:177`                                                    | 2              | A 500 from `next dev`'s `loadManifest` reading a manifest mid-write.                                                                                                                                  | #61: no `next dev` in CI.                                                                                        |
| `jobs:347`, `mirrors-card:11`, `term-edit:26`, `new-recipe:35`, `git:1050` | 3, 3, 2, 3, 2  | Waits that ran out while `next dev` compiled a route or an action.                                                                                                                                    | #61. None has recurred on a production run.                                                                      |
| `shopping-lists.spec.ts:278`                                               | 1 / 17         | Not confirmed (a second Add went to "Party", not the new "Picnic").                                                                                                                                   | None; not seen on production.                                                                                    |
| `sync-upkeep.spec.ts:32`                                                   | 0 / 17         | Not seen in this round's window (it failed 3/3 once in 66t1).                                                                                                                                         | None.                                                                                                            |

### Traps (CI)

- `--test-list` paths are relative to the config's `testDir` (`playwright/`); a file-argument filter is a path regex (`cook.spec` also matches `precook.spec`).
- Without `--shard` the blob reporter names every shard's file the same; `PLAYWRIGHT_BLOB_OUTPUT_NAME` per shard avoids a merge overwriting them.
- Under `next dev` a spec's time depends on what ran before it in its shard; timings carry the cut they were measured under. Runner speed varies 20–30 % within a run; judge a cut over several runs.
- **An experiment branch pushed at a PR's head SHA** attached its cancelled push-triggered `lint` to that commit and blocked #61. Always add a commit first.
- **Main went red right after #61 merged:** `next start` reached the axe popover mid-animation every time. A production-mode switch needs its flakes rerun on the new mode before merging.
- Under the 66e merge, `curatorOnlinePicks`' "spaces the open-web searches" is load-sensitive (47 ms, 8 ms against 120 ms); a rerun passes. It is not touched here.
- **Recovery:** killing a Playwright run mid-flight now also leaves `test-workers/`; CLAUDE.md's `rm -rf` line includes it (t08).

## Roger to confirm

On a confirm page, not here. One line each; the answers will be the next epic's.

**66a**

- a01 — the home search's Ask hands curation asks to `/curator` (65f's field gone); or a three-way Search | Ask | Curator switch.
- a02 — ⌘K and the home Ask offer the curator whenever its guess isn't `any`.
- a03 — what counts as a dated plan (Da1); or an explicit "plan for this day" choice on the group form.
- a04 — the plan's year is read in UTC.
- a05 — last year's plans hide the "Start a plan" prompt; a "Start a 2026 plan" beside them?
- a06 — the export loses Tonight and the Make tile too.
- a07 — at most 4 dated plans; none past the "After that" holiday.
- a08 — a holiday lists all of its latest year's plans, no cap.
- a09 — a plan dated next year hides this year's while this year's holiday is Next up.
- a10 — a hand-set date shows until that moment passes.

**66b**

- b01 — Suggestions in the footer and ⌘K only.
- b02 — the builder needs the curator (a 404 without a model).
- b03 — "a few new dishes" always searches online.
- b04 — Tonight's two asks.
- b05 — the kinds offered.
- b06 — a new wish starts as a must.
- b07 — typing over the ask freezes it against the choices.
- b08 — answered in review: the quick dinners turn by the reader's day.
- b09 — a must the curator won't hold stays in the ask, marked "read as nice to have".

**66c**

- c01 — Waiting on you at 1280 px keeps its pane; or one column; or the picked card under the list.
- c02 — the work log opens by itself while working?
- c03 — History as a page, or a modal?
- c04 — "suggestions first" as the run's order, or Waiting on you as the landing when N > 0?
- c05 — "This run's kind of ask" in a "Not what you meant?" disclosure?
- c06 — keep both `?prompt=` and `?ask=`?
- c07 — History lists 50 runs: right?
- c08 — Waiting on you's sticky Import / Skip bar on a phone: keep it pinned?

**66d**

- d01 — where is the export served? Over plain HTTP on the LAN it can't install or go offline; is the Netlify site live?
- d02 — the installed app is named after the site title.
- d03 — the app's colours follow the site theme's default mode, "system" reading light.
- d04 — Deploy refuses an `out/` left by a test run.
- d05 — Shopping in the export's masthead for every reader.
- d06 — lists per browser, never synced; a later "send to the editor"?
- d07 — Print on the export's list, as the editor has?

**66e**

- e01 — Search my recipes opens no panel.
- e02 — the panel opens paused over your own words.
- e03 — "Continue with Claude" doesn't carry the choices.
- e04 — every wish chip is 44 px, including a finished run's.
- e05 — Change and run again in What next, or at the head of the results.
- e06 — the Suggestions link opens Plan meals.
- e07 — Tonight's ideas only while the box is empty.

**CI (t-series; t01, t02, t05, t06, t07 are answered or settled in the results)**

- t03 — the ship gate's build: skip it when the PR touches no build input, or when CI's build passed on the same tree; otherwise keep it.
- t04 — the unit job as two jobs: acceptable for the runner budget?
- t08 — CLAUDE.md's recovery line adds `test-workers` (done in this PR).
- t09 — should the ship gate add the `full-e2e` label? A `ship` PR already gets the full suite.
- t10 — more seams in #62's mapping: `common/components/ShoppingPage/` and `MakePage/`.
- t11 — refresh `timings.json` from main's six × two runs once a few have landed.

## Still owed

- **A qwen w03 run in a GPU window** (from epic 65; the lane never paused, never beside it). No phase here changed code that reads an ask (66e's `runs.ts` change only checks and keeps `built`).
- **A "Hannaford" check of the built export** — done 2026-12-18, read-only: `pnpm --filter recipe-website build` from the close-out worktree exited 0, and a case-insensitive grep of `export/out` for "hannaford" and "market basket" found no matches in 235 files.
- **The Pi deploy, when Roger asks.** The Pi runs `f8ffb02d`; 66a–66e change the editor. The workstation runs `f859044e`.
- A look in a real browser, desktop and phone, at the new `/curator` wizard, the Build it panel and the installed export (the specs run on stand-ins); and where the export is served over HTTPS (d01).
- The confirm page for the lists above.

## Close-out

| PR       | What                                                                              |
| -------- | --------------------------------------------------------------------------------- |
| #54      | 66a: a quieter homepage, holidays with their plans, dated plans in order (merged) |
| #55      | 66c: `/curator` as a one-column wizard (merged)                                   |
| #56      | 66d1: the static export installable and offline (merged)                          |
| #58      | 66b: a Suggestions page (merged; moved into `/curator` by 66e)                    |
| #57      | 66d2: shopping lists in the browser, built from the recipes (merged)              |
| #59      | 66t1: shards by measured time, retried tests listed, two unit shards (merged)     |
| #61      | 66t2: one production build, shared by the shards (merged)                         |
| #64      | 66t2: flake fixes, axe at rest and the rest (merged)                              |
| #66      | 66t2: a full load waits for React's streamed reveal (merged)                      |
| #62      | 66t2: affected specs only (merged)                                                |
| #60      | 66e: the Suggestions builder in `/curator`'s Ask step (merged)                    |
| #63      | 66t2: per-worker servers and state, six shards × two workers (merged)             |
| #65, #67 | 66t2 measurements, superseded by #63                                              |
| —        | Close-out: this doc, CLAUDE.md                                                    |

- **Gates.** CI was the gate; the heavy slot was held for hours, so most phases ran no full local suite. Prettier and eslint ran on commit. No phase used a real model or the GPU, and nothing from the content repo is committed here.
- **Roger's steps:** answer the confirm page; deploy the Pi when he wants it (`pnpm deploy:pi`); the workstation already runs `f859044e`. No reindex. On a first pull, `rm -rf test-content test-settings test-remotes test-clones test-jobs test-workers` from `websites/recipe-website/editor` if a Playwright run was ever killed.
