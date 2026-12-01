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

**What it does.** "Replace my Christmas plan with the pernil and a
dessert" now holds two choices on one card, and writes nothing until one
is clicked. Without a model call, the plan intent reads the ask, finds the
plan the way 55c does, and reads that plan's dishes (`group_get`). It then
builds the new list exactly as a new plan is built, and holds two writes:
**Replace Christmas Baking**, one `group_set_items` on that plan that the
plan's code built, and **Save as a new plan**, the `group_create` a plan
holds today. The card shows Before (the plan now) and After (the new
list). Each row is marked Kept, Added or Dropped in words, and a dropped
row is also struck through. A line under the lists sums it up ("1 added,
3 dropped."). The answer says the plan already exists, that nothing has
changed yet, and what Replace, Save as a new plan and Skip each do.

- `intents/planReplace.ts` (new): `replaceAsk`, `runPlanReplace`,
  `rowsNow`, `replaceAnswer`. It is wired into `intents/index.ts` after
  55c's `removalAsk` and before its `looksLikeRemoval` backstop.
- `intents/plan.ts`: `runPlan` is split. `buildPlan` does steps 1–6 and
  the name and tags, on an `ask` (by default the person's) with a fallback
  name. `runPlan` builds, then holds the `group_create` as before
  (`planGroupInput`, `planGroupItems`). `planAnswer` is split into
  `planItemLine` and `planHeads` and takes a `lead`. `PlanOutcome` gains
  `replaces` (`PlanReplaced`: the plan, how it was found, its rows now, and
  the ids of the two held calls). `freeGroupSlug` is exported. A new
  plan's output is unchanged, since the old 51b–55c tests still pass.
- `intents/planDiff.ts` (new, browser-safe): `planDiff` and `diffWords`,
  used by the answer and the card.
- `IntentRun.tool(name, input, {alternativeTo})` and
  `AgentHeld.alternativeTo` mark the second held call as the first one's
  alternative. `held.ts` `alternativePairs` reads the pairs both ways.
- `review.ts` `applyReview` refuses, before anything runs, a Save that
  would apply both of a pair, or one whose other choice is already
  applied. Skipping is always allowed.
- `job.ts`: `INTENT_HELD_ONLY_TOOLS = ["group_set_items"]` is added to
  `intentToolset` on a held run only, through `recipeAgentTools`, held.
  `INTENT_PLAN_TOOLS`, `AGENT_LOOP_HELD_BACK` and the loop's toolset are
  unchanged (D4, D6: no new MCP tool, still 59 / 45).
- `src/curator/ReplacePlanCard.tsx` (new): `ReplacePlanResult`. Edits to
  `ResultCards.tsx` are kept small for 56a's merge: one import, four lines
  in `cardCallIds` (both held calls belong to the card, so no review panel
  shows beside it), and one branch in `ResultCards`.
- `planSteps.ts`: a quiet "replace" step ("Hold the replacement for your
  OK") on `group_set_items`. Since the review fixes the plan's steps are
  listed in the order a run takes them: "Read the plan you named" ("its
  dishes as they are now", for 55c's removal too) first, then the new
  list's steps, then Replace before the plan's own hold.
- `held.ts` `heldPhrase`: a held `group_set_items` now reads "Replace the
  dishes of the plan “Christmas Baking”" (the plan's name, which the
  plan's code stamps on the held call; a slug when no name was stamped).
  Before, it read "Change a plan", because it looked for `input.slug`,
  which the tool doesn't have.
- Case runner: `ChangeCase` takes `alsoHeld` (tools each held exactly once
  beside `tool`) and `onlyHeld` (no other held write), in `agentMeasure.ts`
  and `agent-measure.ts`. **Case t**: "replace my Christmas plan with the
  pernil and a dessert", scored as one held `group_set_items`
  `{group: christmas-baking}`, one held `group_create`, nothing else held,
  no `group_add_item` / `group_remove_item`, no commit, and an answer that
  says "already a meal plan" and "Replace Christmas Baking".

**Decisions.**

- **Dc1 — the replace ask, read in code (D3).** The verbs are "replace
  <plan> with", "redo / re-do / remake / rework / rebuild <plan> as / from
  scratch with", "swap (out) <plan> (out) for", "start <plan> over with /
  as", "start over (on) <plan> with", and "make <plan> just / only …
  (instead)" or "make <plan> from scratch with" (Dc1-1 narrowed "redo" and
  "make"). The plan
  phrase needs "my", "the", "our", "this", "that" or "your", up to five
  name words, then "plan" or "menu" (or "the plan for X"). No name word
  may be on, in, from, off, with, into or onto, so "replace the pernil on
  my plan with the ham" is a dish swap and stays a new-plan ask. "Of" is
  allowed ("Week of May 4"). "Plan Christmas like last year's plan", "make
  a plan for Christmas instead" and a bare "replace my Christmas plan"
  aren't replace asks. `removalAsk` still runs first.
- **Dc2 — what the new list reads.** `buildPlan` reads "Plan <the plan's
  name>: <the new list>" ("Plan christmas: the pernil and a dessert"), not
  the replace verb. The plan's name keeps a holiday's menu, date and tag.
  When neither the model nor a holiday names the new plan, it is "<old
  name> (new)", and a name equal to the old plan's gets " (new)", so two
  plans never answer to one name. `freeGroupSlug` makes the slug free.
- **Dc3 — Replace sets the dishes only.** `group_set_items` carries items
  only, so the plan's name, date, tags, description and picture stay as
  they are. The answer and the card both say so. No second held
  `group_update` for the new list's tags or date (case t scores one held
  `group_set_items` and nothing else).
- **Dc4 — `group_set_items` only for a held plan's code.** It is in the
  plan intent's tools only when the run holds. The open loop never has it
  (`agentToolset`, both APIs, held or not; tested). A model that calls it
  in the loop gets the loop's "unknown tool" error; tested with a stand-in
  model. On a run that writes as it goes (the CLI's `recipes agent`), a
  replace ask holds and writes nothing. It says that replacing a plan waits
  for your OK on the curator page, and still shows the plan now and the
  new list.
- **Dc5 — one of the two, enforced on the server.** The card sends one
  review with both decisions: the chosen call applied, the other skipped.
  Skip sends both skipped. `applyReview` refuses both, or the second after
  the first, as `validation` ("… are two choices for one change: save one
  of them, not both."). The mark is set only by `IntentRun.tool`.
  `heldPreview` takes nothing from a model's answer, so a loop call can't
  mark one.
- **Dc6 — the shopping list isn't built here.** "Replace my shopping list
  with …" has no set-all write the curator may hold: `shopping_clear` is
  held back (E1). It would be a held `shopping_remove` per line plus a
  `shopping_add`, across layers and saved lists. That is not a few dozen
  lines on top of the card, so it is a backlog row ("Replace a shopping
  list through `/curator`").
- **Dc7 — Before and After compare by recipe.** A recipe (or nested plan)
  on both lists is Kept, even if its label or scale changes; both lists are
  shown whole with their labels. A missing recipe on the old plan shows
  "(missing)" and counts as dropped.
- **Dc8 — what's found, and when nothing is held.** No plan by that name:
  an ordinary new plan (one held `group_create`), whose answer starts "I
  couldn't find a meal plan called “easter”, so there was nothing to
  replace: this is a new plan instead." Several plans: nothing held, and
  the answer links each ("“christmas” could be more than one plan: …").
  "My meal plan" with no name: nothing held, and the answer asks which. A
  plan found by its words or a holiday's tag is named first, as in 55c
  (Dc2-3). If the new list finds nothing: nothing held, and the plan is
  unchanged.
- **Dc9 — focus (55a).** After a decision, the card's state line takes
  focus through a counter and a `useEffect`, once the decided words have
  rendered. There is no rAF.

**Review fixes** (on `ff289170`; the decisions they add or amend).

- **Dc1-1 — "redo" and "make … instead" only in their whole-list forms**
  (review 4, the orchestrator's call). "Redo my Christmas menu with a
  lighter dessert" read as a replace, and the whole plan became one
  dessert. Now "redo / rework / remake / rebuild <plan>" counts only with
  "as …" or "from scratch (with / as / :) …", and "make <plan> …" only
  with "just" / "only" ("make my Christmas plan just the pernil and a
  pie instead") or "from scratch with …". "Redo X with <one tweak>",
  "make my Christmas menu a lighter dessert instead" and "make my
  Christmas plan the pernil and a pie instead" go the ordinary plan way:
  one held `group_create`, the old plan untouched. "Replace", "swap out"
  and "start over" are unchanged.
- **Dc1-2 — every word a plan phrase starts with is stripped from its
  name** (review 5). `planName` (`shopping.ts`) stripped "the", "my" and
  "our" only, so "replace that Christmas plan with …" looked for a plan
  called "that christmas". It now strips "this", "that" and "your" too —
  but "this week's plan" stays "this week", which `weekAsked` reads. 55c's
  removal and 54c's shopping list use the same `planName`.
- **Dc7-1 — a kept dish keeps its row** (review 3). `planGroupItems` wrote
  a kept dish as `{recipe, label: "Dish"}`, so Replace lost the row's
  label, note and scale. `carryKept` (`planReplace.ts`) now gives a dish
  on both lists the old row's label (every label a plan's code gives is a
  default: "Dish", "Main"…), and its scale and note unless the ask said
  how many it serves (then the ask's scale and "8 servings" note win). The
  same list goes to Replace and to Save as a new plan. `PlanItem` and
  `PlanRowNow` gain `note`; the card shows "Note: …" under a row in Before
  and After, and the answer's Now and As you asked lines show "×2 (“bake
  the day before”)". Dc7 (Kept by recipe) is unchanged.
- **Dc10 — Replace never overwrites a plan that changed since the run**
  (review 1). The held `group_set_items` carries `held.expectItems`: the
  plan's items as they stood when it was held, in order (a recipe's slug,
  a nested plan's `group:<slug>`; `planItemKeys`, `planDiff.ts`), stamped
  by `IntentRun.tool` as `alternativeTo` is. `applyReview` reads the plan
  again (`group_get`) just before it runs the call
  (`replacedPlanChanged`); if the keys differ, or the plan can't be read,
  the call fails — "The plan changed since this run (now: …), so nothing
  was written; ask again." — and nothing is written. The card shows it as
  Failed with those words. A label or note changed in between is not
  caught (the keys are the dishes). A write landing between the re-read
  and the set is not caught either: the window is one Save's two tool
  calls.
- **Dc11 — a new list that goes on holds nothing** (review 2; 55c's
  Dc2-2, until 56b). `replaceAsk` ran before the removal backstop, so
  "replace my Christmas plan with the pernil but drop the cookies" was a
  replace, and the read could pick the very dish to leave out. Now a list
  with "but", "except", "without", "minus", "other than", "apart from",
  "instead of", "leave out", "not the", a second clause ("and / then /
  also / , / ;" before a verb such as take, add, put, remove, drop, make,
  plan, keep) or a removal's words (55c's `REMOVAL_WORDS`) is split into
  `list` and `rest`, and `runPlanReplace` holds nothing, makes no model
  call, and answers "I read this as replacing “my christmas plan” with “the
  pernil”, but the ask goes on (“but drop the cookies”), so I changed
  nothing and made no plan … One card for each part of an ask is coming;
  for now, ask for the whole new list …, then the rest." A dish name
  holding "drop" ("lemon drop martinis") is caught too: safe, if wordy.
- **Dc5-1 — a follow-up run's panel ticks one of the pair** (review 6).
  The card takes both calls only on the replace run's own page; on a
  follow-up run the review panel listed both ticked, and Save was refused
  whole. Now the panel ticks the first and leaves the call whose
  `alternativeTo` names it unticked; ticking one unticks the other. Each
  of the two says "One of two choices for one change, with “…”: one of
  them is saved at most.", and whether it is ticked.

**Tests.**

- `test/curatorPlanReplace.test.ts` (new, 16 tests). The replace ask is
  read for 11 phrasings, and 11 non-replace asks (plain plan asks, dish
  swaps, a bare "replace my plan") are not. Each is a plan ask by the rules
  and no removal. The diff and `rowsNow` are checked. `group_set_items` is
  in a held plan's tools, not an unheld one's, and in no loop toolset. End
  to end through `runAgentJob` on a stand-in model:
  - Replace and Save as a new plan are held with `alternativeTo`, and
    nothing is written (case t's scorer passes).
  - The review's Replace runs `group_set_items` and skips the create; name,
    tags and date are kept.
  - Save as a new plan makes the group and leaves the old one as it was.
  - Both in one Save are refused whole, and the second after the first is
    refused.
  - An unknown plan becomes a new plan with the note.
  - Several plans hold nothing.
  - An unheld run holds nothing.
  - "Plan Christmas with the pernil" still makes a plain plan.
  - The open loop isn't offered `group_set_items`, and its call is an
    error.
- `test/curatorCases.test.ts`: the case list adds t.
- `playwright/tests/curator-replace.spec.ts` (new; CI runs it). Real runs
  on `three-recipes-groups`, with a stand-in Ollama that answers the plan
  read. "Replace my Week of May 4 plan with the third recipe" shows Before
  (three rows, dropped, one missing) and After (Third Recipe, added), with
  no review panel beside it and axe clean. Replace writes the plan's items
  (`GET /api/group/week-of-may-4` → `third-recipe`), with the state line
  focused. A second run's Save as a new plan makes `week-of-may-4-new` and
  leaves the old plan's three items.

- Review fixes (`test/curatorPlanReplace.test.ts`, now 26 tests;
  `test/curatorReviewPanel.test.tsx`, 3 more):
  - Dc1-1: the whole-list forms read (5 more phrasings), the tweak forms
    don't (5 more), and "redo my Christmas menu with a lighter dessert"
    holds one `group_create` and leaves Christmas Baking as it was.
  - Dc1-2: `planName` for this / that / your and a week; "replace that
    Christmas plan with the pernil" holds the pair on Christmas Baking.
  - Dc7-1: `carryKept` (label, scale and note kept; the ask's servings
    win; a nested plan's row ignored), `rowsNow` reads a note, and end to
    end a kept row's label, scale and note go to both held calls, the
    outcome and the answer.
  - Dc10: `planItemKeys` and `sameItemKeys`; Replace's `expectItems` is
    the plan's three cookies; a dish added between the run and the review
    fails Replace with "The plan changed since this run (now: … Sugar
    Cookies) …" and the plan keeps all four; another plan changing doesn't
    stop it.
  - Dc11: seven asks that go on split into list and rest; four end to end
    make no model call, hold nothing, write nothing and say so.
  - Review 7: case t's run lists "Read the plan you named" first and
    Replace before the plan's hold, and the phrase names the plan.
  - Dc5-1 (panel): the pair starts ticked / unticked with the note,
    ticking the other unticks the first and Save sends one, and left as
    it starts Save sends Replace alone.

**Gates: CI.** One local `heavy.sh pnpm --filter recipe-editor typecheck`
ran and found two errors in `buildPlan`: a default `ask = ask` left by
renaming `run.prompt`. Both are fixed, and the fix was not re-run locally.
The targeted vitest (`curatorPlanReplace`, `curatorPlanRemove`,
`curatorCases`, `curatorIntents`, `curatorResultCards`,
`curatorPlanSteps`, `curatorHeld`) waited 41 minutes for the heavy slot
and was stopped unrun when the machine ran short of memory (2026-12-01,
the orchestrator's call). So CI's Checks (typecheck, full vitest) and its
four Recipe shards (`curator-replace.spec`) are the gate. No local
Playwright. Case t isn't run on a real model here: the orchestrator's
w03 rerun scores it on qwen3.5:9b. The review fixes weren't run locally
either (no heavy runs while memory is short): only `tsx` checks of
`replaceAsk`, `planName`, `carryKept`, `planItemLine` and the steps' order,
and a parse of every changed module. CI is the gate.

**Roger to confirm.**

- c1: Replace changes the plan's dishes only. Its name, date and tags stay
  as they were, even when the new list would be tagged for a holiday
  (Dc3).
- c2: Save as a new plan, when the ask gives no name, is "<plan> (new)"
  ("Christmas Baking (new)"); a holiday ask keeps its own name
  ("Christmas 2026") (Dc2).
- c3: on the CLI (a run that writes as it goes), a replace ask writes
  nothing and points to `/curator` (Dc4). The other way would make the new
  plan beside the old one.
- c4: Before and After match by recipe, so a dish whose label or scale
  changes reads Kept (Dc7).
- c5: replacing a shopping list waits in the backlog (Dc6).
- c6: "redo my Christmas menu with a lighter dessert" makes a new plan of
  the dessert, beside the old one; only "redo … as / from scratch" and
  "make … just / only …" replace (Dc1-1).
- c7: a replace ask that goes on ("… but drop the cookies", "… except the
  gingerbread") holds nothing and asks for the whole new list, until 56b
  splits compound asks (Dc11).
- c8: a dish on both lists keeps the old row's label, scale and note,
  unless the ask says how many it serves (Dc7-1).
- c9: if the plan changed between the run and your click, Replace fails
  and says to ask again, rather than writing over the change (Dc10).
- c10: on a follow-up run's panel, Replace starts ticked and Save as a new
  plan unticked; tick one to untick the other (Dc5-1).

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
