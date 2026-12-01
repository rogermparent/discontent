# Epic 55 — hygiene found in epics 53–54: a focus flake, the year's turn, taking a dish off a plan

> **This is the durable source of truth for epic 55.** Read it before
> touching `curator.spec`'s review focus, the footer's "© year" in
> screenshots, the plan intent's handling of a named plan, or
> `shopping-merge.spec`'s "Split takes it back". The orchestrator updates
> the roadmap **Status** column and the **Now** line; workers add their
> phase's **Results** and **Traps** under their own headings, with decision
> amendments numbered by phase letter (`Da1`, `Db1`…). Background:
> `agent-epic-54.md` (54c's intents, 54d's date-proof tests and the
> forced-date Docker run), `agent-epic-51.md` (intents as plans).

Status vocabulary: ✅ done · 🟡 next / in progress · ⏸️ deferred · ⤴️ superseded · 📝 proposed.

**Now:** 55a, 55b in progress (2026-12-01, overnight).

## Context

Small things found while building epics 53 and 54, done overnight on
2026-12-01 without Roger. The gate is GitHub CI (Roger, 2026-12-01: "use CI
since it frees resources for the transcription session"). Local Playwright runs are only
for what CI can't do, such as the forced-date run.

## Roadmap

| Phase | What                                                                                     | Size | Branch                   | Status |
| ----- | ---------------------------------------------------------------------------------------- | ---- | ------------------------ | ------ |
| 55a   | `curator.spec` "save one, skip one": the review status's focus after Save, at the root   | S    | `agent/55a-review-focus` | 🟡     |
| 55b   | The footer's "© year" can't move full-page screenshots at 2027-01-01                     | S    | `agent/55b-year-turn`    | 🟡     |
| 55c   | The plan intent takes a dish off a named plan (one held `group_remove_item`), case q     | S–M  | `agent/55c-plan-remove`  | 📝     |
| 55d   | `shopping-merge` "Split takes it back" loses focus when server and browser clocks differ | S    | `agent/55d-split-focus`  | 📝     |

## Decisions

- **D1 — Autonomy** as in epics 52–54: conservative, reversible choices,
  recorded under **Roger to confirm**.
- **D2 — Fix causes, not retries.** No retry bumps or longer timeouts to
  hide a flake. A wait on the state the app really reaches is a fix.
- **D3 — Never a real model in tests or CI**; w03 reruns follow merges of
  curator changes (55c), on qwen3.5:9b only when the GPU is free.
- **D4 — No new MCP tool**; the 59 / 45 counts stay.

## 55a — The review status's focus after Save

`curator.spec` "holds a run's writes for review: save one, skip one" fails
`toBeFocused` on `curator-review-status` now and then (seen in runs for 53e,
54a, 54c and 54d). Find why focus doesn't land, or lands and moves, and fix
the app or the wait.

## 55b — The year's turn

The footer's "© <year>" (`AppLayout`, `new Date().getFullYear()`) is
unmasked in full-page baselines. 54d measured about 50 px of the 100 px
allowance at 2027. Pin it under the test hooks 54d used, or mask it. Prove
it with the forced-date Docker run (2027-01-02).

### Results

**Db1 — pin, don't mask.** `footerYear()` (new,
`common/components/AppLayout/footerYear.ts`) returns the real year, except
under `TEST_MODE` (set by `dev:test` / `start:test`, so every Playwright
server) where it returns `BASELINE_YEAR = 2026`. `AppLayout` calls it. The
same pattern as `getEditorRole`: read at call time, never set in production.
Why not a mask: a mask paints a box over the year, which moves pixels at
today's date and means regenerating every full-page baseline in Docker; the
pin renders "© 2026" exactly as the baselines have it, so **no baseline
moves**. Real readers see the real year. A date-fixed alternative
(`page.clock`) would not help: the year is rendered on the server.

- `test/footerYear.test.ts` (vitest, 2 tests): real year outside
  `TEST_MODE`; pinned under it, across 2026-12-31 / 2027-01-01.
- `footer.spec.ts` expected `new Date().getFullYear()`; it now expects 2026
  (the pinned year), so it passes on 2027-01-01 too.
- Gates: CI is the Playwright gate (Roger's override); no local Playwright.
  The forced-date Docker proof (2027-01-02, `docker-pw-faketime.sh`) is for
  Roger to schedule; the command is in the 55b report.
- Open for 2027: when baselines are next redrawn at a later date, nothing
  to do; `BASELINE_YEAR` only needs changing if someone wants the footer in a
  redrawn baseline to read a different year (then redraw all).

**The 2027-01-02 forced-date run (53 failed) was two harness artifacts, not
time bombs.**

- _Signed-in tests to `/login`:_ the worktree had no `editor/.env.local`
  (the log's first line: "No such file"), so `AUTH_SECRET` was empty and
  every sign-in died with `BetterAuthError: You are using the default secret`
  (159 hits). Sign-in is by the UI each test (no committed session, cookie
  or storageState; the one user fixture is a bcrypt hash), so nothing in the
  suite carries a date. With `.env.local` copied in, `footer.spec` "Sign Out
  replaces Sign In" passes at 2027-01-02. Trap: `docker-pw-faketime.sh`
  silently reads an empty secret; copy `.env.local` first (as CLAUDE.md says
  for worktrees).
- _Homepage visuals:_ the masked date eyebrow (`TodayLine`'s `<time>`, empty
  until hydration) was measured at its empty 160 px box and the text
  ("WEDNESDAY 18 NOVEMBER", ~187 px) filled in after. Under faketime the
  first attempt of each homepage test fails this way and the retry passes
  (2027-01-02: 3 flaky, rest pass). The same failure happens under faketime
  at **2026-12-02**, and a real-clock Docker run of the same six specs passes
  first try, so it is the faketime harness (a slow cold hydration), not the
  year: on real CI at 2027-01-02 the browser is pinned to `BASELINE_DAY` and
  the text is the same. No code change. If the race ever shows on CI, wait
  for the eyebrow's text before `snapshotPage` (or `fixWidth` the eyebrow).

**Roger to confirm:** pinning the year in the test servers (rather than
masking) is fine; export (`recipe-website`) has no visual specs, so it
isn't pinned.

## 55c — Take a dish off a plan

"Take the pernil off my Christmas plan" goes to Plan (54c), but Plan only
creates, so it held a new plan. Give the plan intent a remove path: resolve
the named plan and the dish in code, then hold one `group_remove_item`
(never `group_set_items`, 54b). Case q in `curator-cases.json`.

## 55d — Split's focus under clock skew

`shopping-merge.spec` "Split takes it back" failed 3/3 in 54d's forced-date
run (server clock ≠ browser clock) and passes on the real date. Find why
focus depends on time; fix it if it's real, else record why it's harmless.

## Close-out

(Orchestrator: merges, reruns, Roger to confirm.)
