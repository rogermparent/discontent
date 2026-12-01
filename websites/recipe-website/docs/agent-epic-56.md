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

**Decisions (56a)**

- **Da1 — The dish list, read in code (D3).** `removalAsk` is unchanged:
  its dish is everything between the verb and "off / from …", so "the
  turkey and the stuffing" is already the dish, and the clause scan
  (`splitClause`, Dc2-2) looks only after the plan's words. A dish list is
  therefore never read as an ask that goes on, and "… off the Thanksgiving
  menu and give me a plan for 8" still holds nothing (56b changes that).
  `dishList` splits the dish at commas (an Oxford comma's "and" dropped),
  then at "and", "&" and "plus", and drops a leading "the / my / both …".
- **Da2 — A whole dish first, then a run of pieces.** `dishesOnPlan`
  reads, per plan:
  - one dish, or a whole that is one row of the plan ("mac and cheese"),
    as 55c's single reading — so every 55c ask reads as before;
  - otherwise each comma's part, taking the longest run of its "and"
    pieces that is one row ("the mac and cheese and the rolls" is two
    dishes), and a piece that is none on its own: found, ambiguous, or not
    there.
- **Da3 — One held `group_remove_item` per row found**, in the ask's order;
  a row named twice ("the turkey, the roast turkey and …") is held once.
  Never `group_set_items` (D4), never a new plan.
- **Da4 — What isn't resolved is said, and the rest still held.** "Christmas
  Baking has no “pernil”, so there was nothing to take off for it. It has:
  …" (one note for every missing dish: "“pernil” or “ham”"), and "“cookies”
  could be more than one dish on …: A and B. Name the one to take off; I
  held nothing for it." When no dish is on the plan, 55c's "has no …, so I
  changed nothing" names them all. 55c's "I take one dish off a plan at a
  time" is gone.
- **Da5 — Several plans by that name.** As 55c: the one plan that has any
  of the dishes is taken. If two or more have some, the one plan that has
  **every** dish is taken; else "The dishes you named are on more than one
  plan called “christmas”: … Name the one to change; I changed nothing."
- **Da6 — The answer** is `changesAnswer`'s: "Held for your OK:", one line
  per dish, then the Heads up with what wasn't found. 55c's first sentence
  (Dc2-3, a plan found by its words or tag) is kept.
- **Da7 — The card: one list, Save per row, "Save all".** When a changes
  outcome holds two or more changes (any kind: a plan's removals, and the
  pantry's or the list's several changes too), `ChangesResult` keeps 54c's
  cards — each its own **Save** and **Skip** — and adds **Save all** under
  them, with "Saves the N changes still held. Each is its own commit: undo
  any of them from Git." Save all sends **one** `postReview` with every
  call still pending (`apply: true`); rows decided first are left out, and
  the button goes once none is pending. While it saves, the rows wait, and
  while a row saves, it waits. Its status line (`curator-save-all-status`,
  `role="status"`) says "Saved 2." (or "Saved 1, 1 failed.") and takes
  focus by 55a's pattern — a counter in the same batch as the text and a
  `useEffect`, never a frame after the await. A row's decision still
  focuses that row's own state line ("Saved. Open the plan", 54c). One
  held change looks as before. The labels follow the existing card's
  "Save", so the bulk button is "Save all", not Roger's "Accept all" (to
  confirm).
- **Da8 — The server: nothing new**, as the brief expected. A test runs a
  three-removal job and calls `applyReview` with one call: that row is
  applied, two stay pending; a second review with the other two applies
  them; the first sent again is refused ("already reviewed").
- **Da9 — Case r and the scorer.** A `change` case may now give `inputs`
  (a list) instead of `input`: one held call of `tool` per entry holding
  its fields, and no other call of `tool`. `parseCases` refuses an empty
  or non-object list and `input` with `inputs`; `caseSlugs` checks every
  entry's recipe. Case r is "take the gingerbread cookies, the snowball
  cookies and the pernil off my Christmas plan" on the scratch clone's
  Christmas Baking (six cookies, no pernil): two held removals
  (`gingerbread-cookies`, `snowball-cookies-recipe`), `group_create`,
  `group_set_items` and `group_add_item` forbidden, and the answer saying
  "has no" and "pernil".
- **Da10 — The Playwright spec is in `curator-intents.spec`**, not
  `curator.spec` as the brief said. `curator.spec`'s runs are the open
  loop on a stand-in Ollama with one fixture recipe and no plans, and a
  removal makes no model call; `curator-intents.spec` already drives
  every intent's cards from stubbed job results (54c's pantry "Save and
  Skip", 55c's removals reuse the same card), and its review stub refuses
  a decided call as `applyReview` does. The real review path is the
  vitest above.

**Code** (editor):

- `controller/agent/intents/planRemove.ts`: `dishList`, `dishesOnPlan`,
  `DishReading`; `runPlanRemove` reads each plan's dishes, picks the plan
  (Da5) and, for several, `holdRemovals` (Da3, Da4); `holdRemoval` is the
  one hold both paths share.
- `src/curator/ResultCards.tsx`: `useSaveAll`, `SaveAll`, and
  `ChangesResult` using them for two or more held changes.
- `scripts/agentMeasure.ts` (`ChangeCase.inputs`, `parseCases`,
  `caseSlugs`, `checkHeldChange`) and `scripts/agent-measure.ts` (passes
  `inputs`); `scripts/curator-cases.json`: case r.

**Tests** (stand-in model only, D5; no model call is made by any removal):

- `test/curatorPlanRemove.test.ts`, 20 → 31 tests:
  - **Readings.** Four dish-list asks read with no `rest`, and the compound
    one still has its `rest`; `dishList`'s splits; `dishesOnPlan` on one
    dish, a whole "mac and cheese", two and three dishes, a run kept whole,
    and not-there / ambiguous pieces.
  - **End to end through `runAgentJob`.** Two and three dishes hold that
    many removals, each card's call its held call, the answer one line per
    dish, nothing written and no plan made; a dish not on the plan and an
    ambiguous one named while the other is held; a dish named twice held
    once; none on the plan held nothing and named; of two plans, the one
    with every dish taken and neither asked about; the dish list with
    "and give me a plan for 8" holding nothing (Dc2-2); the review subset
    (Da8); case r scored as the case file has it, and a run holding only
    one of the two missed.
- `test/curatorLists.test.ts`: the change-case list gains r, and `inputs`'
  parse errors and `caseSlugs`. `test/curatorCases.test.ts`: the pinned
  case list gains r.
- **Playwright** (`curator-intents.spec`, "56a: several removals as one
  list…"): four held removals and a Heads up about the pie; Save one row
  (its state line focused), Skip one, then Save all — which posts only the
  two still pending in one review, says "Saved 2." on the focused status
  line, and leaves no button. Not run locally (D7); CI's Recipe shards run
  it.

**Gates** (host heavy slot, foreground, targeted as asked):

- `pnpm exec vitest run test/curatorPlanRemove.test.ts
test/curatorLists.test.ts test/curatorCases.test.ts`: 107 / 107, first
  run.
- `pnpm --filter recipe-editor typecheck`: clean.
- **Real model:** none. Case r makes no model call, so it should pass alike
  on qwen3.5:9b and Claude in the orchestrator's w03 rerun.

#### Roger to confirm (56a)

1. Da7: the bulk button says **"Save all"** (the rows keep the card's
   "Save" and "Skip"), not "Accept all". There is no "Skip all".
2. Da7: "Save all" shows for any run that holds two or more changes — the
   pantry's and the shopping list's too — not only a plan's removals.
3. Da5: with two plans by the name, each having some of the dishes, the
   one that has every dish is taken without asking.
4. Da4: a dish that isn't on the plan, or could be more than one of its
   dishes, is named and the others are still held, rather than holding
   nothing until the ask is put right.
5. Da2: "the mac and cheese and the rolls" is two dishes when the plan has
   a "Mac and Cheese"; with no such row, "mac" and "cheese" are read as
   two dishes and each is looked for.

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

## w03 — The curator cases on qwen3.5:9b

The rerun owed since 55c: cases e–q2, twice each, on main `69c69ce4` with
the scratch clone `e9f34a56`, and the GPU checked before every run. After
56a–56c merge: cases r, s and t, plus g and h. Each miss becomes a case and
a fix.

### Results

## Close-out

(Orchestrator: merges, reruns, workstation, Roger to confirm.)
