# Epic 68 — bookmarks that follow recipes, one scale rule, a shared picker, a test-mode import check, cheaper CI

> **This is the durable source of truth for epic 68.** Read it, and
> `agent-epic-67.md`, before touching the Bookmarks page and its refresh
> (`common/util/bookmarkRefresh.ts`, `common/context/BookmarksContext.tsx`), the
> Suggestions core and the no-model picker (`common/util/suggestCore.ts`,
> `suggestPicker.ts`, `editor/controller/agent/pickerRun.ts`), the one scale
> rule (`common/util/servingsScale.ts`), the curator's test-mode fetch
> allowance (`editor/controller/urlGuard.ts`, `@discontent/url-guard`), or the
> Recipe Playwright CI's shard choice (`editor/scripts/playwright-affected.mjs`,
> `.github/workflows`). Decision amendments are numbered by phase letter
> (`Db1`, `Dr1`).

Status vocabulary: ✅ done · 🟡 next / in progress · ⏸️ deferred · ⤴️ superseded · 📝 proposed.

**Now:** code closed 2026-12-19: every phase merged (PRs #75–#78; main `1453568c`). The workstation runs `1453568c` (updated 2026-12-19, health 200). The Pi stays on `f8ffb02d`; deploy it only when Roger asks. The questions below go on a confirm page; nothing is answered yet. The w03 rerun on Claude is 49/51 (two misses, both content drift, fixed in the cases); the qwen rerun is still owed.

## Context

Roger answered the epic 67 confirm page: all 23 rows OK, with one note. The ones that asked for work, in his words:

> r02: "Should Bookmarks refresh from the current recipes and drop or mark deleted ones? (A small separate phase.)" — OK

> r04: "Relax [the curator's loopback refusal] in test mode only, to get the end-to-end check back?" — OK

> f02: "Should the editor's /curator builder fall back to this picker when no model is set up?" — OK

> f05: "The four kinds and the builder's limits are copied (a test keeps them in step). Lift them into shared code later, at the cost of one curator-cases gate run?" — OK

> f03: Suggestions scales people "to the nearest half batch (never under ½×; never under 1× for piece counts)", where the editor's curator plans use `servingsScale`. Roger's note: **"Why is this different?"** The answer: there was no reason; 67b wrote its own rule. **Now there is one rule, shared.**

> t12: "Narrowing has reached what it can … Try a cheaper full run for those (fewer, larger shards, or the full suite only on ship), or leave it?" — OK: try it, measured.

> t14: "A narrowed run of 11–13 min stays on one shard. Split it over two (about 3 min sooner, one more runner)?" — OK: split.

Kept as they are (OK on the current behaviour; nothing built): r01 (a future editor service worker never caches `/search/*`; record only), r03 (no timer), f01 (footer only), t13 (shopping seam breadth), and every a/f statement row.

## Roadmap

| Phase | PR  | Branch                      | Main after | Status | What                                                                                                                     |
| ----- | --- | --------------------------- | ---------- | ------ | ------------------------------------------------------------------------------------------------------------------------ |
| 68b   | #76 | `agent/68b-bookmarks-fresh` | `302a7240` | ✅     | Bookmarks follow the current recipes (r02): current, renamed, marked when gone.                                          |
| 68r   | #77 | `agent/68r-loopback-e2e`    | `aec97b25` | ✅     | The queued-Import end-to-end check back, through a test-mode allowance for `/uploads/` on the server's own origin (r04). |
| 68t   | #75 | `agent/68t-ci-cheaper`      | `008a81c7` | ✅     | `ceil(recorded / 10 min)` shards for a narrowed run, four shards for a PR's whole suite (t14, t12).                      |
| 68s   | #78 | `agent/68s-suggest-shared`  | `1453568c` | ✅     | One Suggestions core, one scale rule, and the `/curator` builder's no-model picker (f05, f03, f02).                      |
| t17   | —   | `claude/68-t17-ship-ready`  | —          | 🟡     | `Ship: ready` in a PR's body gets six shards, as the `ship` label does (t17).                                            |
| close | —   | `claude/68-close`           | —          | 🟡     | This doc, CLAUDE.md, and cases q and t made proof against a second Christmas plan.                                       |

Merged in the order shown (68b first, 68s last). Each phase had a read-only review and took fixes. CI was the gate; no visual baseline moved in any phase.

## 68b — Bookmarks follow the current recipes (PR #76)

### What was built

- **`common/util/bookmarkRefresh.ts` (new, pure).** `refreshBookmarks(saved, corpus, corpusAt)` reads each stored bookmark against the corpus (`/search/all`):
  - **There by slug:** `current`; the card shows the corpus's name and photo, and the stored snapshot is updated to match.
  - **Gone by slug, its `date` there:** a rename, followed. The card and snapshot move to the new slug (`renamedFrom` kept on the row).
  - **Gone, no rename to follow:** `missing`. The snapshot is kept, never dropped.
  - **No corpus** (offline, not landed, fetch failed): `saved`, shown as stored, nothing written.
  - `next` is the list to store only when it differs from what is stored, so a write never loops. A snapshot keeps only the card's fields, `{slug, date, name, image}`.
- **`BookmarksProvider`** reads the corpus through the query `SearchProvider` holds (`recipesCorpusQuery`, now exported: one cache entry, no second fetch), stores `next` in an effect and fires `BOOKMARKS_EVENT`, so the export's `SavedOffline` hears a followed rename and its worker keeps the new slug's page. The bookmark button on a renamed recipe's page shows it saved, on any page. Offline (`navigator.onLine`), nothing is read, marked or written.
- **`/bookmarks`:** a `missing` row is a muted card with the name it was saved under, a placeholder instead of the photo, no link, and a **Remove** button. Marking waits for a known-current corpus (`useCorpusChecked`): `contentFreshness.verify()` (new) reads 67r's `/search/version` unthrottled, then waits for any stale or in-flight `recipes` refetch. Without that, an editor tab whose corpus predates a recipe written elsewhere would call that recipe gone. On the export there is no endpoint and the query is fresh, so it settles at once and fetches nothing: `/bookmarks` stays the quiet page 67b's T1 takeover test relies on.

### Decisions

- **Db1: a rename is followed by the recipe's `date`, and only when that date is beyond doubt.** Nothing records old slugs (52b rewrites links in place; the old URL 404s; `previousSlug` reaches only the redirect's notice). A recipe's `date` is its creation time and every update carries it, but it is no identity: the form's "Date (UTC)" field is editable, and in the real content **38 recipes share dates** (36 on the migration's `1719670017379`, plus `queso-fundido-con-chorizo` and `refried-beans` on `1718927333616`). **Orchestrator's decision: a rename is followed only for a recipe whose date isn't shared** (`dateShared: false`, stored on the snapshot, sticky once true), no other recipe has that date now, that recipe is not saved under its own slug, and no other gone bookmark looks for it. The 38 get "Not found under this name".
- **Db2: a missing recipe is marked, not dropped.** Only Remove drops it. "No longer in your recipes" only where a rename would have been found; otherwise "Not found under this name", which doesn't assert a deletion.
- **Db3: offline is `navigator.onLine`,** not the worker's cached answers. On lie-fi the worker's copy is read; a wrong mark needs that copy to predate a bookmark and clears on the next good read. Marking never writes, so nothing is lost.
- **Db4: snapshots are written from the corpus on every page,** only when a name, photo or slug really changed, so a rename is followed wherever the bookmark button is.

### Review fixes

Round 1 (`date` is no identity): `dateShared` on snapshots (a deleted twin no longer moves the bookmark to the other twin); softer wording for twins; `savedAt` and `corpusAt` so a stale corpus never follows a rename backwards or overwrites a newer snapshot; a reused slug tries the date's rename path first, then the slug wins ("date edited on the form"); marks hold during a refetch (`verified`); an unverified corpus marks nothing (`verify()` returns `none`, `read` or `failed`); focus after Remove goes to the next card, the one before, else the "Saved" heading; every press in `bookmarks.spec.ts` goes through `expectHydrated`; the provider's context value is memoised.

### Gates

Editor typecheck and export `tsc --noEmit`: pass. vitest `bookmarkRefresh` (25 tests, plus 6 `BookmarksPage` component tests), `contentFreshness`, `specVersions`: pass. `bookmarks.spec.ts` gained one test (two recipes bookmarked, one renamed by `PUT`, one deleted; the renamed links to its new slug, the deleted is marked with no link, Remove drops it). Playwright ran in CI only.

### Traps

- **A twin-dated recipe's rename is never followed.** Only a served trace of old slugs (b01's `previousSlugs`) would fix that.
- A bookmark never yet seen current (`dateShared` absent) never follows a rename: visit `/bookmarks` once first. The e2e polls until both bookmarks carry `dateShared: false` before it renames and deletes.

## 68r — The queued-Import end-to-end check back (PR #77)

### What was built

- **`curatorTestAllowance(env)`** in `editor/controller/urlGuard.ts` returns `{allowHosts, allowPathPrefix: "/uploads/"}` only when `TEST_MODE` is set, `PORT` is a number, and `RECIPE_TEST_FETCH_ALLOW` lists this server's origin as `localhost:<PORT>` or `127.0.0.1:<PORT>`. It keeps only those exact `host:port` entries (a bare host, another port, a non-loopback name or address, an entry with a path or credentials, a padded port are all dropped).
- **`allowPathPrefix`** is new in `@discontent/url-guard`: an allowed host is exempt only under the prefix; any other path is checked like any loopback URL and refused. `guardedFetch` checks every redirect hop the same way. The bridge runs each curator tool call inside `withImporterPathScope(prefix)` (an AsyncLocalStorage on `globalThis`, like `llm/agentContext.ts`'s stores, since Next bundles a module once per route), so the importer's own fetches for that call follow the same rule.
- **Every curator toolset uses it by default:** `agentToolset` (via `toolsetTesting()`), `intentToolset`, `heldCallTools`. An allowance passed explicitly still wins; `agent-measure` is unchanged.
- **The e2e is back** in `curator.spec.ts`: a queued Import of the fixture's naan page, clicked in "Waiting on you" (the real queued path, 62k), lands; the test polls `GET /recipes` until it links Naan with nothing revalidated by the test; then client-side clicks show Naan on `/recipes` and in "New in the collection", with a window marker proving no reload.

### Which condition enables it, and why production can't

`TEST_MODE`, `PORT` and `RECIPE_TEST_FETCH_ALLOW` must line up. Nothing that deploys sets `TEST_MODE`: not the Pi's Docker image or `run.sh`, not the workstation unit or its `workstation.env`, not `editor/.env`, `.env.local` or the ship gate. Only the `dev:test` and `start:test` scripts name it, and only Playwright's `webServer` runs them. It reads `process.env` at runtime and is not in `next.config.mjs`'s `env`, so it can't be baked into a build, and no route, CLI argument or MCP argument sets an allowance. Even on, it opens one origin (this server's own port) and only `/uploads/` there: the five TEST_MODE routes, `/` and `/api/*` stay refused to `web_fetch`, `page_inspect`, `recipe_import` and every redirect hop. `TEST_MODE` already trusts far more (`/settings/test-llm` points the model at any URL), so this adds nothing an attacker would not already have there.

### Decisions

- **Dr1: the switch is `TEST_MODE` plus `PORT` plus an exact `host:port` entry.** Not `VITEST` (unit tests keep the real default), not `NODE_ENV` (CI runs a production build), not a new variable (`RECIPE_TEST_FETCH_ALLOW` already names the fixture origin under the same source scan).
- **Dr2: the queued Import is clicked in "Waiting on you",** not posted to the API: the real queued path, and the un-stubbed `waiting.ts`'s first e2e.
- **Dr3: one e2e, not 67r's two.** The second needed a TEST_MODE route that holds a page; per-import revalidation order stays in vitest (`curatorImportQueue`). See r05.
- **Dr4: the server-side check first, then client navigation,** because `refreshEditor()` may land a moment after the call reads `applied`.
- **Orchestrator's decision (review round 1): the allowance is narrowed to `/uploads/` on the server's own origin,** for every tool and every redirect hop. So r06 needs no answer.

### Review fixes

The path prefix and the importer scope (above); the deploy scan fails on any non-comment line naming `TEST_MODE` (a JSON key, a compose entry, `editor/.env.example`); the positive cases also run through `web_fetch` (local and Claude) and `heldCallTools`, with the `..` forms and a redirect out of `/uploads/` that the server is never asked to follow; `curator.spec` nits (a recipe of the fixture's own seen first, `naanCall`, `test.slow()`); `next.config.mjs` wording corrected.

### Gates

vitest `urlGuard`, `agentLocal`, `urlGuardPackage` (53) and the bridge's neighbours (77): pass. Editor typecheck and export `tsc --noEmit`: pass. Playwright in CI: the affected-spec picker answers `full` (no rule narrows `controller/urlGuard.ts`).

### Traps

- `curatorTestAllowance` drops a bare host on purpose: vitest's `setupTests.js` sets `RECIPE_TEST_FETCH_ALLOW=127.0.0.1,localhost`, which opens the importer's guard to any port and must not reach the curator. A vitest test that wants the allowance stubs `TEST_MODE`, `PORT` and a `host:port` entry.
- `heldCallTools(ctx, testing)` reads the allowance through a default parameter; passing `undefined` explicitly still gets the default.

## 68t — CI: shards by recorded time, four for a PR's whole suite (PR #75)

### What was built

- **t14.** `shardCount` in `editor/scripts/playwright-affected.mjs` was `round(recorded / 12 min)`; it is now `ceil(recorded / 10 min)` (`MS_PER_SHARD`), at least 1, never more than the run's spec files, never more than `PR_SHARDS`. Today's seams: the curator (8.3 min) stays on 1; the shopping page and API (11.0) take 2; `/make` (11.75) takes 2; the Make parts in Drinks and Holidays (12.8) take 2.
- **t12.** `PR_SHARDS = 4`: a PR whose changes reach every spec, or one labelled `full-e2e`, runs the whole suite on 4 shards × 2 workers. `MAX_SHARDS = 6` stays for main's pushes and for a PR labelled `ship`. The suite stays on PRs. A `runShards(result, weights, { pr })` holds the choice for the unit test.

### Measurements

Path is the build, the slowest shard and the merge, without queueing. Job-minutes is those jobs' sum.

| Whole suite | Runs               | Path, median (range)             | Job-minutes      | Billed | Slowest shard |
| ----------- | ------------------ | -------------------------------- | ---------------- | ------ | ------------- |
| 6 × 2       | 16 (11 PR, 5 main) | 8.9 (7.6–10.1)                   | 32.4 (30.6–36.2) | 37     | 6.1           |
| **4 × 2**   | 4                  | 10.1 median over four (9.5–10.6) | 29.7             | 32–34  | 7.3           |
| 3 × 2       | 2                  | 12.7 (12.5–12.9)                 | 29.0 (27.9–30.2) | 31.5   | 10.3          |

The test steps add up to the same work in every shape (22–24 runner-minutes); fewer shards only save the ~1.1–1.2 min start-up each. Four × two saves about 2.8 job-minutes a run (9%; 14% billed) for about a minute more path; three × two saves under a minute more and its path passes 12 min, so four. The t14 effect on a shopping-seam PR (about 3 min sooner for about 1.5 more job-minutes) is estimated, not measured: this PR's own runs were whole-suite runs.

### Review fixes

A tie in `planShards`' DP no longer leaves shard 1 empty (a run may be empty only when there are fewer files than shards; the workflow's pick step sets `empty` and skips the run and upload steps with a notice); wording; the third and fourth 4 × 2 runs.

### Gates

`playwrightAffected` and `playwrightShards`: 41/41. Editor typecheck: pass. CI ran the whole suite on the PR four times on four shards (the last green, 1,189 passed, none flaky) and twice on three.

### Traps

- **A test title must not depend on the worker.** Playwright builds titles in the runner process too, where `TEST_PARALLEL_INDEX` is unset. `sign-in-hosts.spec.ts` named the worker's port in two titles and failed "Test not found in the worker process" whenever the file landed on worker 1; six shards had put it on worker 0. The titles now name the host only.
- `gh run rerun <run> --job <build job>` reruns just the build, the shards and the merge: the cheap way to take another sample. The jobs API for an earlier attempt is `actions/runs/<id>/attempts/<n>/jobs`.

## 68s — One Suggestions core, one scale rule, the builder without a model (PR #78)

### What was built

- **f05, the shared core.** `common/util/suggestCore.ts` holds `SUGGEST_KINDS`, `COUNT_BOUNDS`, `PEOPLE_BOUNDS`, `SuggestWish`, `BUILD_WISHES_MAX`, `BUILD_WISH_TEXT_MAX` and `wishWords`; the curator's composer re-exports them and the export's picker builds `SUGGEST_BOUNDS` from them. `common/components/SuggestControls/` holds the controls 67b copied (`Stepper`, `Check`, `Pill`, `eyebrow`). `test/suggestDrift.test.ts` is gone; `test/suggestShared.test.ts` checks the re-exports are the core's own objects and that nothing under `export/src` or `common/` imports `recipe-editor` or a path into `editor/`.
- **f03, one scale rule.** `common/util/servingsScale.ts` (moved from `editor/controller/agent/intents/text.ts`): within 10% → as written; under 1× the nearest of 1/8, 1/6, 1/4, 1/3, 1/2, 2/3, 3/4; from 1× the nearest quarter, at most 10×; **counted pieces are never under 1×**; a missing or non-positive number gives `undefined`. `countedPieces(reading)` in `common/util/servings.ts` is `reading.how !== undefined && !reading.estimate`. The plan intent, whole-day plans (`PoolDish.pieces`), the export's Suggestions and the new picker run all call it; 67b's `peopleScale` is deleted. `scaleCap` and `COOK_SCALE_MAX` are unchanged. `scale.ts` writes 1/6 as "⅙". `yieldReading` and 67b's `pieces` flag agreed on every recipe by construction (the same predicate); review then narrowed the floor on purpose (Ds1).
- **f02, the builder without a model.** With no model of any kind (`curatorSetup()` undefined, the same predicate as `agentAvailable()`), `/curator` is no longer a 404: its Ask step is `PickerAsk`, with one muted line ("No model is set up, so these are picked from your recipes' tags, times and ingredients."), the Build it panel limited to **A week of dinners**, and "Pick dinners". It POSTs `/api/agent` with the composed prompt, intent `plan` and `built`; `startAgentRun` with no model calls `startPickerRun`, which takes only that. The job is an ordinary `agent` job with `picker: true`; `pickerRun.ts` runs 67b's `readBook` and `suggest`, scales each pick by the one rule, labels them "Dinner 1…", names the plan by what it holds ("5 dinners for 2", with "3 of 5: only 3 fit." when short) and holds one `group_create` through the same held-tool bridge as a plan run, so the held card, Approve's name step, Waiting on you and "Change and run again" all work. No model is called and no fetch made. A follow-up to a picker run is refused as `usage`. `/curator/history` no longer 404s without a model. With a model, nothing changes.

### Decisions

- **Ds1: the never-under-1× floor applies to counted pieces only** (cookies, bars, rolls, dozens). Pans, pies and casseroles scale down (orchestrator's decision in review). "8 slices" and "24 pieces" read as servings, so they scale; "24 dumplings" is not read by `yieldReading` at all (no noun for it) and `PIECE_NOUNS` was left alone, since changing it would change nutrition labels' per-serving counts.
- **Ds2:** the no-model builder offers only a week of dinners: whole days need the planner's model reads, a few new dishes online needs search and a judge (s01).
- **Ds3:** the picker runs server-side as an `agent` job so its result is the same held run; its `api` is recorded as `ollama` (`LlmApi` has no "none"; usage is all zeros). Item labels are "Dinner N": the picker has no dates (s03).

### Scale changes in the curator's plans

Case h (the pernil for 6) held the gingerbread ("4 dozen cookies") at ×1/8; it is now as written. Holiday menus g, s, s2 and whole-day plans z8, w9 hold no scale for a counted-pieces cook that was under 1×. The export's Suggestions now scale like the curator (2 of 6 is ⅓, was ½; 4 of 6 is ⅔; 5 of 4 is ×1.25), and a whole item cuts where 67b kept it whole.

### Review fixes

Round 1 narrowed the floor to counted pieces (`readsAsPieces` → `countedPieces`), refused a picker run's follow-up and pick-up with and without a model, made the rule return `undefined` for non-numbers, and added the shared guard's self-test.

### Gates

Review round, 14 files, 415 vitest tests, pass (`servingsScale`, `curatorPicker`, `planDays`, `curatorPlanDays`, `groups`, `curatorIntents`, `suggestShared`, `suggestPicker`, `agentJobs`, `agentRoute`, `curatorPlanKinds`, `curatorAskComposer`, `exportPwa`, `specVersions`). Editor typecheck and export `tsc --noEmit`: clean. Playwright in CI (new `curator-picker.spec.ts`; `curator.spec` and `curator-build.spec` updated where they asserted a 404 without a model). No visual baseline moved.

### Traps

- `LlmApi` is `ollama | openai | anthropic`; a run with no model still needs one for its `config`. The picker uses `ollama` and never calls it.
- `/curator?prompt=…&intent=…` hand-offs and `?build=` are ignored without a model (the panel opens on a week).
- A vitest that touches LMDB needs `// @vitest-environment node` (the first `curatorPicker` run failed 4/6 under jsdom).

## 68 t17 — `Ship: ready` in the body gets six shards

Roger's answer to t17: "yes, 'Ship: ready' in the body also gets six shards".

- **`prMarks({labels, body})`** in `editor/scripts/playwright-affected.mjs` now makes the PR's whole-suite choice the workflow's shell made: the `ship` label or a `Ship: ready` line → the whole suite on `MAX_SHARDS` (six), as main; `full-e2e` → the whole suite on `PR_SHARDS` (four); else `null`, narrowed by the changes. The body line is treated exactly as the label, so it also runs the whole suite on a PR whose changes would narrow.
- **`shipReady(body)` uses the ship runner's own rule** (`parseShipLines` in its `ship-runner-core.mjs`, which lives outside this repo): a whole line, any case, spaces around the colon and at either end, CRLF or LF (`SHIP_READY`). "Ship: ready now" or a mention inside a sentence doesn't count.
- **The body is read when the run starts**, as the labels are: the `changes` job's step fetches both with `gh pr view --json labels,body`. The workflow doesn't run on `pull_request` `edited` (and isn't made to: editing a body would restart CI), so adding the line to an open PR, like adding the label, needs a rerun (`gh run rerun <id>`) or a push.
- **The body never touches the shell's text.** The fetched JSON goes into the `PR_JSON` env var, and the script reads it with `--marks-env PR_JSON`; nothing from the body is interpolated by `${{ }}` or expanded as code. Unreadable or empty JSON (the fetch failed) reads as no marks, as an empty label list did before.
- `--base` and `--files` are now read only when the run is narrowed, so a marked PR skips the diff.

Gates: `playwrightAffected` unit tests (two new: the runner's line rule, and the label and body each giving six shards); editor typecheck untouched (an `.mjs` script and a test). This PR's own body has no `Ship: ready` line, since the ship runner would merge it on green; its whole suite runs on four.

## w03 — the curator cases on Claude, after merge

Run on `claude-sonnet-5`, one run each, at main `1453568c`, against a scratch clone of the content at `310a96c8`.

- **49 of 51 passed**, costing $1.70, plus $0.08 for the q and t confirmation run.
- **The misses were q and t,** and both are content drift, not the code: content commit `cb17d473` added the group `2026-christmas-baking`, so "my Christmas plan" is now ambiguous between Christmas Baking and 2026 Christmas Baking.
- **Confirmed:** on a clone at `cb17d473~1`, q and t passed 2/2 each (runs `01MA6Q9EW370XATMW9DPF0C86D`, `01MA6Q9F8X6QAKFME82MZ94DGK`, `01MA6Q9FGDWEKVHXHRS4N0WK4P`, `01MA6Q9T3FFZ5KS7QA1MFN0HRE`).
- **Fixed in the cases (this close-out):** q and t now ask for "my Christmas Baking plan" (an exact name, which is the plan and not every Christmas plan), keeping what each tests. A new case **t2** keeps the old wording ("replace my Christmas plan with the pernil and a dessert") and expects nothing held and an answer that says it could be more than one plan, naming both.
- **Case h** now holds the French silk pie at ×3/4: it is a whole item, so it scales down (Ds1).
- q2 and r also say "my Christmas plan" and passed (their dish is on one plan only); they are left as they were.

## Roger to confirm

Each row goes on a confirm page.

- **b01:** a rename is followed by the recipe's date only when that date isn't shared. 38 recipes share dates, and a rename of any of them is never followed (their bookmark says "Not found under this name", with Remove). OK, or should 52b's rename record the old slug in a served map (a `previousSlugs` field in `/search/all`) so every rename is followed? That is a content-format change.
- **b02:** a deleted recipe's card shows a placeholder and no link, only the note and Remove. Should it keep its old photo?
- **b03:** offline, Saved says nothing and shows the snapshots as they were, by `navigator.onLine`. Enough, or should the export's worker also mark the cached copies it serves?
- **r05:** 67r's second dropped spec (two queued Imports, each landing on its own while the other's page is held) stays in vitest only (`curatorImportQueue`). Bringing it back needs a TEST_MODE route that holds a fixture page. Leave it in vitest?
- **s01:** with no model, `/curator`'s builder offers only A week of dinners. OK?
- **s02:** with no model, nothing links `/curator` (header, home, footer, ⌘K unchanged); you reach it by `/curator` or `/suggest`. Should a "Suggestions" link show without a model?
- **s03:** a picked plan is named by its dinners ("5 dinners for 2"; "3 of 5: only 3 fit." when short) and its items "Dinner 1…5", no weekdays. OK, or name it by the week ("Week of Dec 21")?
- **s04:** the export's Suggestions now scale like the curator (thirds, quarters, eighths under 1×; quarters above; at most 10×; within 10% as written) instead of to the nearest half. OK?
- **s05:** counted pieces stay whole; pans, pies and casseroles scale down. Case h's gingerbread (4 dozen for 6) is one batch, not ×1/8; the French silk pie is ×3/4. "8 slices" and "24 pieces" read as servings and scale. OK?
- **s06 (from the w03 run):** whole-day plans still scale yield-less piece dishes (peanut-butter-banana-muffins at 1/8, char siu bao at 2/3 in case w3) because the planner estimates their servings. Should a name or tag like muffins or buns count as pieces?
- **t15:** a PR's whole suite runs on four shards × two workers: about 9% fewer job-minutes (14% billed) and about a minute more path (all four runs under 10.6). Main and `ship` keep six. OK, or six everywhere?
- **t16:** the narrowed-run rule is now "no shard over 10 min of recorded time", so a 10–11 min run also takes two shards, not only 11–13. OK?
- **t17:** the workflow reads the `ship` label for six shards, but not `Ship: ready` in the PR body, which the ship runner also accepts. Such a PR runs its whole suite on four, costing about a minute of path. Should the body line count too? — **Answered "yes, 'Ship: ready' in the body also gets six shards"; built in 68 t17 below.**

(r06, the `/uploads/` narrowing, is recorded and needs no answer.)

## Still owed

- **The qwen w03 rerun** in a GPU window (the Claude rerun is above). Never load a local model beside the transcription lane.
- **The Pi deploy,** on Roger's ask: the Pi is on `f8ffb02d`.
- **The confirm page** for the rows above.

## Close-out

- Code closed 2026-12-19: #75–#78 merged (main `1453568c`); the workstation is on it and healthy. No reindex was needed in any phase.
- This close-out: this doc, CLAUDE.md, and `editor/scripts/curator-cases.json` (q and t name Christmas Baking; new case t2 for the ambiguous wording).
