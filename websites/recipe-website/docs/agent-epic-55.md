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

## 55c — Take a dish off a plan

"Take the pernil off my Christmas plan" goes to Plan (54c), but Plan only
creates, so it held a new plan. Give the plan intent a remove path: resolve
the named plan and the dish in code, then hold one `group_remove_item`
(never `group_set_items`, 54b). Case q in `curator-cases.json`.

## 55d — Split's focus under clock skew

`shopping-merge.spec` "Split takes it back" failed 3/3 in 54d's forced-date
run (server clock ≠ browser clock) and passes on the real date. Find why
focus depends on time; fix it if it's real, else record why it's harmless.

### Results

**Cause: the same race as 55a, on the page's Split handler.** The test
clicks "Split all-purpose flour back into its lines" and expects focus on
the first row the merge became (`2 cups all purpose flour`'s checkbox).
`split` in `ShoppingPage/index.tsx` awaited `list.splitMerge(id)`, set the
status text, and queued `requestAnimationFrame` to focus
`[data-key="name:<key>"] input`. The rows it became exist only after React
renders the new `merges`, and an update after an `await` renders in a later
Scheduler task. If the frame comes first, `querySelector` finds nothing,
`focus()` is never called and nothing retries. The status text still
arrives, so `toHaveText` on `shopping-split-status` passed and
`toBeFocused` failed on every poll.

**Why the forced date failed it 3/3.** Not a date on the page: nothing here
reads one. With the server's clock two months ahead of the browser's, what
changes is timing and state: the action's response and its commit land
differently against the frame. I have not been able to run the forced-date
Docker run tonight (override: no local Playwright), so this is the fit to
the evidence, not a measured proof: the race is real in the code, the
unit test below fails on it with no frame at all, and 54d's note shows the
skew-only run as the only one that failed. **Roger to confirm** by rerunning
54d's forced-date `shopping-merge` run after this merges.

**Fix.** `split` bumps a `splitFocus` counter (with the decision's keys) in
the same batch as the status text; a `useEffect` on it focuses the first
row that exists, after React has committed. The same change in
`LeftOffPanel.restore` (`Layers.tsx`): its focus (the summary, or the
restored row once the last is back) also followed an `await` and a rAF; it
is now a `restored` counter and an effect.

**Left alone, on purpose.** `ChangesPanel.said` focuses the `<h2>`, which
is always mounted and focusable (`tabIndex=-1`), so an early frame is
harmless. The four `Walkthrough.tsx` handlers (`toggleEdit` x2, "Tell the
model…" x2) run synchronously inside a click, and React flushes a discrete
event's updates before the next frame, so the edit field / note box is
there when the frame fires (the Edit test's `toBeFocused` has no await in
its path and was green in the forced-date run).

**Test.** `test/shoppingFocusAfterAwait.test.tsx` stubs
`requestAnimationFrame` so no frame comes, and checks Split (the whole
`ShoppingPage`, a stubbed `splitMerge` that answers after 20 ms) and
Restore (`LeftOffPanel` in a harness that removes the entry after an
await). Both fail on the old code and pass on the new.

**Gates:** `vitest run test/shoppingFocusAfterAwait.test.tsx` through
`heavy.sh`: 2/2 on the fix, 2 failed of 2 on the old components. The
`recipe-editor` typecheck sat in the heavy queue for over 40 minutes behind
other lanes and had not started when this was committed (the change is two
hooks and a state pair; CI runs it, with the full vitest run). No Playwright locally (tonight's
override); CI's Playwright shards are the gate for `shopping-merge.spec`.

## Close-out

(Orchestrator: merges, reruns, Roger to confirm.)
