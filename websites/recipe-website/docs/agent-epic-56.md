# Epic 56 — Roger's answers on the epic 54 and 55 confirm pages

> **This is the durable source of truth for epic 56.** Read it before
> touching the plan intent's removal path (`intents/planRemove.ts`), how an
> ask with several parts is handled, a plan being replaced, the curator's
> result cards (`editor/src/curator/ResultCards.tsx`), "I bought …" on a
> saved list, or the homepage screenshots. The orchestrator updates the
> roadmap **Status** column and the **Now** line. Workers add their phase's
> **Results** and **Traps** under their own headings, with decision
> amendments numbered by phase letter (`Da1`, `Db1`…). Background:
> `agent-epic-55.md` (55c, taking a dish off a plan: Dc1's readings, Dc2-2's
> "an ask that goes on holds nothing", which 56b replaces),
> `agent-epic-54.md` (54b, which never lets the open loop replace a plan's
> list; 54c, which brings the homepage, pantry and shopping into
> `/curator`) and `agent-epic-51.md` (intents run as plans, held writes,
> the case runner).

Status vocabulary: ✅ done · 🟡 next / in progress · ⏸️ deferred · ⤴️ superseded · 📝 proposed.

**Now:** 56a and 56d in progress (2026-12-01). The owed w03 qwen rerun
(cases e–q2) runs at the same time.

## Context

On 2026-12-01 Roger answered epic 54's confirm page (24 rows: all OK, three
with notes) and epic 55's (11 rows: 9 OK, 2 changed). The same day he
turned on SearXNG's bing and brave engines (a test search returned 54
results, with no engine unresponsive), pre-approved the curator-drive
skill's `drive.sh`, and paused the transcriptions so the GPU was
free for the qwen rerun that 55c's merge had left owed.

His words, and what each asks for:

| Row    | Answer        | Roger's words                                                                                                                                                     | Phase                  |
| ------ | ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| 55 c04 | change        | "Open up a UI showing all removals for the user to either accept individual or accept all"                                                                        | 56a                    |
| 55 c06 | change        | His pick was "Split and hold both": a compound ask is split into its parts, and each part is held as its own change to accept or skip                             | 56b                    |
| 54 b01 | OK, with note | "declare the intent to replace a group or list and then have UI show before and after to compare, with tools to either accept replacement or accept as new group" | 56c                    |
| 54 c08 | OK, with note | "Make sure to note what was done to the user so there's no surprises!"                                                                                            | 56d                    |
| 54 b03 | OK (yes)      | Add 54b's plan rule to the recipe-curator skill                                                                                                                   | 56d                    |
| 55 b02 | OK (yes)      | Homepage snapshots wait for the date line's text first                                                                                                            | 56d                    |
| 54 c10 | OK, with note | "we may need to add extra support to really plan a week with curator"                                                                                             | 56d (backlog row only) |

Every other row stays as built.

## Roadmap

| Phase | What                                                                                                     | Size | Branch                   | Status |
| ----- | -------------------------------------------------------------------------------------------------------- | ---- | ------------------------ | ------ |
| 56a   | Several removals in one ask: one held `group_remove_item` per dish, Accept per row or Accept all; case r | S–M  | `agent/56a-multi-remove` | 🟡     |
| 56b   | A compound ask split into parts, each part held on its own card; case s (after 56a)                      | M    | `agent/56b-compound`     | 📝     |
| 56c   | "Replace my X plan with …": before/after, then Replace X or Save as a new plan; case t                   | M    | `agent/56c-replace-plan` | 📝     |
| 56d   | c08's wording, the skill's plan rule, homepage snapshots wait for the date line, c10 backlog row         | S    | `agent/56d-small`        | 🟡     |

## Decisions

- **D1 — Autonomy**, as in epics 52–55: take the conservative, reversible
  choice and record it under **Roger to confirm**.
- **D2 — Nothing changes until it's accepted.** Every write the curator
  makes in this epic is held until accepted: each removal, each part of a
  compound ask, and a replacement. A held change can always be skipped.
- **D3 — Read in code where a rule will do** (55c's Dc1): the dishes, the
  parts of an ask and "replace" are read without a model call where the
  phrasing allows, so qwen can't misread them and Claude costs nothing.
  Whatever the rules can't resolve is named in the answer and never
  guessed.
- **D4 — `group_set_items` stays out of the model's loop** (54b,
  `AGENT_LOOP_HELD_BACK`). 56c's "Replace X" is a held write that code
  builds and only a person's click runs, never a call the model makes.
- **D5 — Never a real model in tests or CI.** Tests use a stand-in model.
  The w03 reruns follow each curator merge, on qwen3.5:9b only while the
  GPU is free, and on Claude only up to $2 for the whole epic.
- **D6 — No new MCP tool.** The counts stay at 59 tools, 45 pre-approved.
- **D7 — The gate is GitHub CI** (Roger, 2026-12-01). Local heavy runs go
  only through the heavy slot, and the transcription session is told.

## 56a — Several removals in one ask (55 c04)

"Take the turkey and the stuffing off the Thanksgiving plan" holds one
`group_remove_item` for each dish it can resolve (55c refuses several
dishes at `runPlanRemove`, `planRemove.ts:434`). The card lists every
removal with its own Accept and Skip, plus "Accept all", which sends one
review with every call. The review path already takes a subset
(`applyReview`, `review.ts:652`: calls left out stay pending), so the
server needs nothing new. A dish that isn't on the plan, or matches more
than one item, is named in the answer and never guessed. Case r.

### Results

## 56b — A compound ask, split and held (55 c06)

"Take the turkey off the Thanksgiving plan and give me a plan for 8" is
split into its parts in code. The first response lists the parts. Each part
runs through its own intent with its writes held, on its own card, accepted
or skipped by itself. This replaces 55c's Dc2-2 ("an ask that goes on holds
nothing"). The case runner scores every part. Case s. 56b starts after 56a
merges, because it builds on 56a's card for several changes.

### Results

## 56c — Replace a plan, with before and after (54 b01)

"Replace my Christmas plan with …" is recognised in code. The new list is
built the way a new plan is (`runPlan`, `plan.ts:637`), then held with a
before/after comparison (the Before/After `<dl>` of
`common/components/ShoppingPage/MergeProposals.tsx`) and two actions:

- **Replace Christmas**: one held write that sets the plan's items, run
  only on that click;
- **Save as a new plan**: the `group_create` a plan holds today.

Replacing a shopping list the same way is noted as the next step, and
built here only if it turns out small. Case t.

### Results

## 56d — Small items

- **54 c08.** When "I bought eggs" ticks eggs on a saved list
  (`boughtChanges`, `intents/lists.ts`), the answer names the list, links to
  it, and says the eggs were ticked on that list, not added to what's on
  hand. A note that they were already ticked names the list too.
- **54 b03.** 54b's plan rule (never replace a plan's whole list; add or
  remove one item at a time) goes into the meal-plans section of
  `.claude/skills/recipe-curator/SKILL.md`.
- **55 b02.** Homepage screenshots wait for the date line's text before the
  snapshot: give `TodayLine` a test id, and wait on it in `visual.spec.ts`,
  `mobile.spec.ts` and `empty-state.spec.ts`.
- **54 c10.** A backlog row: "planning a week with the curator", in Roger's
  words, with what it would take. It's not built in this epic.

### Results

- **54 c08.** `boughtChanges` (`intents/lists.ts`): a tick on a saved list
  now reads "Tick eggs on the saved list “Thanksgiving”, not added to what's
  on hand", its card links `/shopping?list=<id>` ("Open the saved list
  “Thanksgiving”", from `shoppingListHref`), the step line says the same,
  and the run's answer adds the link after the line. "Already ticked" names
  its list ("on the saved list “Thanksgiving”"; the main list keeps "the
  shopping list"). The main list's wording is unchanged, so
  `curator-intents.spec.ts` (a stubbed run on the main list) needed no
  edit; no case in `curator-cases.json` pins the text. When `list` is
  given (no scan), its name is looked up so it is never shown as an id.
  Tests (`test/curatorLists.test.ts`): the saved-list case pins the words,
  href and answer; a new case pins the already-ticked note.
- **54 b03.** The recipe-curator skill's meal-plans section says a plan is
  never replaced whole, that a new plan is `group_create`, that a named
  plan changes one item at a time, and that replacing on purpose is 56c's
  "Replace" path with Roger's click. It sits in a `claude-code-only` block:
  the editor's Claude already has `PLAN_RULE`, so the generated skill text
  and the prompt hashes are unchanged (no regeneration).
- **55 b02.** `TodayLine`'s `<p>` has `data-testid="today-line"`. A
  `waitForTodayLine(page)` helper in `playwright/support/visual.ts` waits for
  its `<time>` to be non-blank; it runs before the homepage snapshots in
  `visual.spec.ts` (three-recipes, two-pages, season rail, both footer
  tests), `mobile.spec.ts` (both) and `empty-state.spec.ts`. The export site
  renders the same `HomeIntro`, so the id is there too; no export test needs
  it. The `<time>` stays masked and nothing else changes, so no baseline
  moves (specs only, not run here: CI).
- **54 c10.** A backlog row, "Planning a week with the curator", with
  Roger's words and the open questions. Not built.
- **Gates.** Targeted vitest and `recipe-editor` typecheck, see the PR.
- **Roger to confirm.** A saved list's change now reads "…, not added to
  what's on hand": is that the wording he wants?

## w03 — The curator cases on qwen3.5:9b

The rerun owed since 55c: cases e–q2, twice each, on main `69c69ce4` with
the scratch clone `e9f34a56`, and the GPU checked before every run. After
56a–56c merge: cases r, s and t, plus g and h. Each miss becomes a case and
a fix.

### Results

## Close-out

(Orchestrator: merges, reruns, workstation, Roger to confirm.)
