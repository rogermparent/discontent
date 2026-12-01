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

### Results

**Cause: focus never landed.** `ReviewPanel`'s `submit` set the status
text (`setSaid`) after `await postReview(…)` and then queued
`requestAnimationFrame(() => statusRef.current?.focus())`. A state update
after an `await` has no event around it, so React 19 gives it the default
lane and renders it in a later Scheduler task (a `MessageChannel`
message), not synchronously. Chromium can run a due frame's rAF callbacks
before that task. When it did, the `<p>` was still empty, and its
`empty:hidden` class made it `display: none`. Focusing an element that
isn't rendered does nothing, so focus stayed on the body, where the
unmounting Save button had left it. Nothing tries again. Then React
committed "Saved 1, skipped 1.", which is why `toHaveText` passed and
`toBeFocused` read "inactive" on all 14 polls for 5 s. On a busy runner
(Docker, CI, a heavy machine) the frame wins the race more often. That
fits the flake showing up only in loaded local Docker runs.

Ruled out:

- **A remount.** The text survived. A remounted panel would have said
  nothing, because `said` is local state.
- **`router.refresh()`.** `onReviewed` refreshes the server-rendered runs
  list. It keeps client state, and the node is the same one.
- **Something taking focus away.** I read every `.focus()` on the page:
  RunView's heading/status-on-open effect (deps `focusOnOpen`, `id`), the
  follow-up box's run-ended effect (it returns early for a run that was
  already loaded and not running), ReviewNotes (only after a note is
  added), ResultCards (only for a card's own decision) and CuratorApp's
  example fill. None of them runs on a panel Save, and there's no
  `autoFocus` on the page. The failure screenshot (`54c-pw-results/…`)
  shows the view still scrolled to where Save was clicked and no focus
  ring anywhere.
- **Hydration.** The test waits with `expectHydrated` on the checkbox and
  clicks it before Save.

**Fix (app).** Each answered Save now bumps an `answered` counter in the
same batch as `setSaid` and `onSaved`. A `useEffect` on `answered`
focuses the status line after React has committed the text, as
ResultCards' `lineRef` already did. There is no rAF anywhere in the path.
The spec is unchanged: its wait (`toHaveText`, then `toBeFocused`) was
always the right one. Retries and timeouts are unchanged (D2).

**Test.** `test/curatorReviewPanel.test.tsx` adds "the status line after
Save (55a)". It stubs `requestAnimationFrame` so that no frame ever
comes, which is the extreme of "the frame comes at the wrong time", and
also what a backgrounded tab does. Then it saves and expects the status
line focused, reading "Saved 1.". It fails on the old code (focus stays on
the body; 1 failed, 5 passed) and passes on the new (6/6).

**Gates:** `vitest run test/curatorReviewPanel.test.tsx` through
`heavy.sh`: 6/6, and red on the old code as above. Per tonight's override,
no local Playwright, host or Docker. CI's Checks and Playwright workflows
are the gate for typecheck, the full vitest run and `curator.spec`.

**Evidence:**

- The local Docker runs' `error-context.md` and `test-failed-1.png` under
  `~/.cache/content-engine-pw/{54a-fix,54c-pw,54c-conf}-results/curator-Curator-holds-a-ru-…`.
- The 53e and 54a Results.
- GitHub's Playwright runs for 53e–54d never showed this test as flaky or
  failed. Their flakes were `jobs`, `mirrors-card`, `term-edit` and
  `shopping-merge`.

**For 55d.** The shopping `ChangesPanel.said` (`Layers.tsx`) and three
`Walkthrough.tsx` handlers use the same pattern: set state, then focus in
a rAF. Where the target exists before the state lands, it is harmless.
Where the target appears, or stops being `display: none`, only after the
commit, it is the same race.

## 55b — The year's turn

The footer's "© <year>" (`AppLayout`, `new Date().getFullYear()`) is
unmasked in full-page baselines. 54d measured about 50 px of the 100 px
allowance at 2027. Pin it under the test hooks 54d used, or mask it. Prove
it with the forced-date Docker run (2027-01-02).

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
