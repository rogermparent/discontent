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
  `dishList` (Da1-1, after the review) reads the dish as **segments**:
  - it splits at commas (an Oxford comma's "and" dropped);
  - it splits at an "and", "&" or "plus" whose dish has its own article
    ("the turkey and **the** stuffing"), and at the first "and" of the
    last part of "X, Y and Z";
  - any other "and" is weak: "fish and chips", "mac and cheese" and
    "turkey and stuffing" stay one segment, since a dish's own name may
    hold an "and".
- **Da2 — Sure matches before loose ones** (Da2-1, after the review: the
  first version let a loose whole swallow a list, and split a dish's own
  name into other dishes). `matchDish` says how a dish found its row: its
  slug, its exact name (`nameWords` alike), every word of it, or a close
  name — the last two are **loose**. `dishesOnPlan`, per plan:
  - **One segment** is read against the ask's own words, as 55c read it:
    one row (by any match), several (ambiguous), or none. The one
    exception: when every piece of a bare-"and" segment is a row by its
    slug or exact name ("fish tacos and cream pie", "mac and cheese and
    dinner rolls"), they are those rows. So "fish and chips", "cookies and
    cream pie" and "bread and butter pudding" are never split into Fish
    Tacos and Chocolate Chip Cookies, and a whole that answers several
    rows ("mac and cheese" with Baked Mac and Cheese and Mac and Cheese
    Bites) is 55c's ambiguous answer.
  - **Several segments.** A whole that is one row by its slug or exact
    name is that row ("the chicken and the dumplings"). A loose whole is
    never taken ("the turkey and the gravy" is not Make-Ahead Turkey
    Gravy alone). Each segment is read as above.
  - **A dish that could be more than one row**, when every row but one is
    another dish the ask named, is the one left: "the turkey and the
    gravy" with Roast Turkey and Make-Ahead Turkey Gravy is both. Two that
    are still unclear ("the ham and the rolls" with Glazed Ham, Ham and
    Cheese Rolls and Dinner Rolls) are each named, and nothing is held for
    them.
  - **A dish kept whole and not on the plan** gets a hint: "If you meant 2
    dishes, name each: “the fish and the chips”."
- **Da2-3 — A list is one row only by its slug or its name with the "and"
  kept** (after the re-review: `nameWords` drops "the" and "and", so "the
  turkey and the gravy" was Turkey Gravy's exact name, and only the gravy
  was held). `sureWhole` reads several dishes as one row only when the
  slug matches (a comma read as "and": "turkey, gravy" is never
  `turkey-gravy`) or `andWords` — the name's words with "and", "&", "+",
  "plus", commas and semicolons kept as "and" — is the row's own: "the
  chicken and the dumplings" is still Chicken & Dumplings. It applies to
  the whole of a list, to a bare-"and" segment and to each run of a
  cover. So "the turkey and the gravy" with Roast Turkey and Turkey Gravy
  holds both, and "the apple and the pie" with Apple Pie and Baked Apples
  holds Baked Apples and Apple Pie, each saying "(you said …)".
- **Da2-4 — A loose whole against its pieces: both readings, nothing held**
  (after the re-review; the orchestrator's call, fail safe). When a
  bare-"and" segment's whole is one row only loosely (its words, a close
  name, or a name without its "and") and its pieces, read one by one and
  settled by each other, find a row the whole didn't, the dish is
  ambiguous over both readings (`DishReading.twoWays`) and nothing is held
  for it: "On Turkey Day, “turkey and gravy” could be Make-Ahead Turkey
  Gravy, or 2 dishes: Roast Turkey and Make-Ahead Turkey Gravy. Say which
  (for 2, name each: “the turkey and the gravy”); I changed nothing." A
  piece that is still unclear is said with its rows ("“ham” (Glazed Ham or
  Ham and Cheese Rolls)"). So "turkey and gravy", "ham and rolls" and
  "turkey and stuffing" (with a Turkey Stuffing Bake) never silently leave
  the turkey or the ham on the plan. When the pieces find no other row
  ("chicken and rice" with a Chicken Rice Bowl alone), the loose whole is
  held as before, saying "(you said …)". In a list, the other dishes are
  still held. A `twoWays` reading is never settled as "the one left".
- **Da2-2 — A loose match says its words.** A removal found by every word
  or a close name says what it was found by, on its card and in the
  answer: "Take Roast Turkey (you said “turkey”) off the plan “Thanksgiving
  Dinner”", so a loose match is seen before Save or Save all. A slug or
  exact-name match reads as 55c's did ("Take Pernil (Puerto Rican Roast
  Pork) off …").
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
  `role="status"`) says "Saved 2." (or "Saved 1, 1 failed.", or "Nothing
  saved." when the reply decided none of them) and takes
  focus by 55a's pattern — a counter in the same batch as the text and a
  `useEffect`, never a frame after the await. A row's decision still
  focuses that row's own state line ("Saved. Open the plan", 54c). One
  held change looks as before. Save all is described by its "Saves the N
  changes…" line (`aria-describedby`), so two runs' buttons on one page
  are told apart. The labels follow the existing card's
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

- `controller/agent/intents/planRemove.ts`: `matchDish` (`DishHow`) under
  `dishOnPlan`, `dishList`, `readSegment`, `dishesOnPlan`, `DishReading`,
  `splitHint`; after the re-review `andWords`, `sureWhole`, `settled`,
  `eitherWay` (Da2-3, Da2-4) and `unclearNote`; `runPlanRemove` reads each plan's dishes, picks the plan
  (Da5) and, for several, `holdRemovals` (Da3, Da4); `holdRemoval` is the
  one hold both paths share, with the words of a loose match (Da2-2).
- `src/curator/ResultCards.tsx`: `useSaveAll`, `SaveAll`, and
  `ChangesResult` using them for two or more held changes.
- `scripts/agentMeasure.ts` (`ChangeCase.inputs`, `parseCases`,
  `caseSlugs`, `checkHeldChange`) and `scripts/agent-measure.ts` (passes
  `inputs`); `scripts/curator-cases.json`: case r.

**Tests** (stand-in model only, D5; no model call is made by any removal):

- `test/curatorPlanRemove.test.ts`, 20 → 38 tests:
  - **Readings.** Four dish-list asks read with no `rest`, and the compound
    one still has its `rest`; `dishList`'s segments (articles, "X, Y and
    Z", bare "and"s kept together); `dishesOnPlan` on one dish, a whole
    "mac and cheese", two and three dishes, a cover by exact names, and
    not-there / ambiguous pieces.
  - **The review's negatives** (findings 1 and 2): "the turkey and the
    gravy", "the ham and the rolls", "the turkey and the stuffing" with a
    Turkey Stuffing Bake, "the chicken and the dumplings"; "fish and
    chips", "cookies and cream pie", "bread and butter pudding", "mac and
    cheese" over two mac rows, and "fish tacos and cream pie".
  - **The re-review's negatives.** Da2-3: `andWords`; "the turkey and the
    gravy", "turkey and the gravy" and "turkey, gravy" with Turkey Gravy
    hold both; "the apple and the pie"; "chicken and dumplings" and "the
    chicken and the dumplings" still Chicken & Dumplings. Da2-4: "turkey
    and gravy" (Make-Ahead and plain), "ham and rolls" and "turkey and
    stuffing" with a Turkey Stuffing Bake each read both ways; "chicken
    and rice" kept whole; and finding 3 kept, "turkey and stuffing" with
    Roast Turkey and Cornbread Stuffing found as nothing.
  - **End to end through `runAgentJob`.** Two and three dishes hold that
    many removals, each card's call its held call, the answer one line per
    dish, nothing written and no plan made; a dish not on the plan and an
    ambiguous one named while the other is held; a dish named twice held
    once; none on the plan held nothing and named; of two plans, the one
    with every dish taken and neither asked about; the dish list with
    "and give me a plan for 8" holding nothing (Dc2-2); the review subset
    (Da8); case r scored as the case file has it; "fish and chips" off a
    plan with Fish Tacos and Chocolate Chip Cookies holds nothing and
    gives the hint, and "the fish tacos and the chocolate chip cookies"
    holds both; "turkey and gravy" holds nothing and says both readings,
    "turkey and gravy, and the rolls" holds only the rolls, and "the
    turkey and the gravy" holds both (Da2-4).
  - **The scorer** (finding 3), straight through `checkHeldChange` with
    answers that all say "pernil": a removal missing, a wrong one, an
    extra one and one held twice each miss case r.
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
test/curatorLists.test.ts test/curatorCases.test.ts`: 107 / 107 at
  `91b9ea56`; after the review and re-review fixes CI (the heavy slot
  had too little free memory to admit a local run). The re-review's
  readings were checked by hand on `dishesOnPlan` before the push.
- `pnpm --filter recipe-editor typecheck`: clean at `91b9ea56`'s parent
  code; after the review and re-review fixes CI.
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
5. Da1-1 / Da2-1: a bare "and" keeps a dish's name whole ("fish and
   chips", "turkey and stuffing"). It is read as two dishes only when each
   is a dish on the plan by its exact name; otherwise the answer says the
   plan has no “turkey and stuffing” and suggests “the turkey and the
   stuffing”. With articles ("the turkey and the stuffing") or commas, it
   is a list.
6. Da2-1: when a dish could be two rows and the ask named the other one
   ("the turkey and the gravy"), the one left is taken and held, its card
   saying “you said turkey”.
7. Re-review finding 3, kept as is (fails safe): a bare "and" between two
   dishes that are on the plan but not by their exact names ("turkey and
   stuffing" with Roast Turkey and Cornbread Stuffing) holds nothing; the
   answer says the plan has no “turkey and stuffing” and hints “the turkey
   and the stuffing”.
8. Da2-4: a bare-"and" dish found only loosely whose pieces find other
   rows holds nothing and says both readings. This also changes one 55c
   answer: "the mac and cheese" with Baked Mac and Cheese and a Cheese
   Board now asks (Baked Mac and Cheese, or Baked Mac and Cheese and Cheese
   Board) where 55c held Baked Mac and Cheese.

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
- **Dc5-2 — 56a's "Save all" never sends both of a pair.** Save all is on
  a changes card only (a replace run's card is the Before/After card, and
  a follow-up's changes are its own), so a pair can't reach it today. As a
  guard, `saveAllCalls` (`ResultCards.tsx`) leaves out a call whose
  `alternativeTo` is in the same batch; that one is its row's to save.
  Tested in `test/curatorResultCards.test.tsx`.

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

## 56e — The w03 misses: the online plan's read budget

The w03 rerun (2026-12-01, qwen3.5:9b, 27/30) missed j and k once each.
Neither case was wrong; the online plan's read budget was. Roger turned on
SearXNG's bing and brave the same day, and searches began returning
`http://go/v1/…` redirect rows (the host "go", no dot: ENOTFOUND) and
off-topic pages (britannica, calendardate). A read that failed still counted
against `ONLINE_INSPECT_MAX` (6), so:

- **j** held 2 of 3. Good pages were still unread when the budget ran out,
  one of them lost to one-page-a-site because every `go/v1` row has the
  host "go".
- **k** (run 2) held two croquettes without potatoes. Fitting pages
  (pioneerwoman, skinnytaste) were found but never read. Three pages read
  as recipes made "enough", so the plan neither read on nor ranked the
  pages that name potatoes first (Dg5's sort ran only when choosing).

The fixes are rules, with no model calls added (D3, D5).

### Results

- **De1 — Rows no page can come from are dropped at the search.**
  `unreachableHost` (`tools/webSearch.ts`) drops a result whose host has no
  dot (`go`, `localhost`, an intranet name), where SearXNG's rows are
  normalised and before `maxResults` is counted. It was chosen over
  `notRecipeHost` (`intents/text.ts`) because the open loop's `web_search`
  gets the same rows, and because a dropped row then leaves its place in the
  8 for a real one. So the online plan and the model loop never see a `go`
  row: no wasted read, and no `go` host taking one-page-a-site's slot. An IP
  literal stays: the fetch guard already refuses a private one (46a), and
  the tests' fixture pages are `127.0.0.1`. Special-use names with a dot
  (`.local`, `.internal`) are left alone: the guard and the resolver deal
  with them, and test fixtures use `.test` and `.example`.
- **De2 — A read that fetched nothing is forgiven.** `fetchedNothing`
  (`online.ts`) covers `inspect`'s "Could not fetch …" (a name that did not
  resolve, a site `SitePacer` dropped for now, a refused or reset
  connection, a timeout), the resolver's and socket's codes, and the fetch
  guard's `url_refused`. It leaves the cap the way an HTTP error does (Dg3),
  through one `forgive` under the same `ONLINE_REFUSED_FREE` (3). So a run
  still reads at most 9 pages. A page that came back without a recipe (a
  shop page, `partial`) still counts. A stopped run, a busy lock or an error
  after the fetch is not forgiven. The match is on words, not a code
  (review): `SiteDroppedError` and `inspect`'s fetch failure are both
  `import_failed`, and a new code would change the tools' documented error
  codes. A test drives the real dropped-site path (`inspectUrl` on a site
  with a machine drop) and checks that its message is the one matched, so a
  reworded message fails there. The risk: a new fetch failure worded
  otherwise would count again, which is the behaviour before 56e.
- **De3 — With an ingredient asked for, only pages that name it count
  towards "enough".** The one-word ingredient constraints
  (`constraintIngredients`, Dg5: "includes potatoes") are what code can
  read. A page fits (`fitsAsked`) when its name or ingredient lines name
  each of them. This holds even when no other page lists the ingredient, so
  three croquettes without potatoes are not enough. A page with no
  ingredient lines fits, because the code never marks a miss it cannot see
  (Dg5's review). `searchForMore` and its loop now count fits, so the
  searches for more and their reads (inside the cap) go on until N pages
  fit or the reads run out. The video gate still counts the pages read
  (review): a video past it searches for its dish and reads up to three
  pages outside the cap, so partial pages making N must not let each video
  spend them. A run still reads at most 9 pages, plus a video's stand-ins
  only when fewer than N pages were read at all, as before. With more than
  N read, the pick chooses. Dg5's "more of them first" sort now runs whenever
  a constraint is checked, on a check as well as a choice. Partial pages
  still fill in when there are too few fits, marked "misses …" as before.
  The step line says why it searches: "The pages gave 0 of 3 that name
  “potatoes”: searching for more …". A constraint the model judges ("a roux
  gravy", "saltine crumbs coating", "dairy-free") does not hold reading
  back. That stays the pick's call.
- **De4 — The case runner keeps the site drops (brief item 6 not
  built).** Back-to-back runs do carry run 1's drops into run 2 (the
  diagnosis stands): a drop lives in the process (`SiteState`) and on the
  machine's queue (`dropped.json`, 38b). A first version cleared both
  between runs. The review turned it down. It would delete drops that other
  processes (the workstation editor, the MCP server, a CLI import) wrote
  during a long rerun, and it would ask every site that refused twice once
  more per run, against 30-D5. After De2 the reset buys nothing: a "dropped
  for now" read is forgiven under the same cap, so run 2 loses no read to
  it. The runner and the queue are unchanged.
- **Optional items, left out.**
  - _Off-topic rows for the per-constraint searches_ (a title sharing no
    word with the subject). The rule would not have caught the examples:
    "Thanksgiving Day" on britannica shares "Thanksgiving" with the subject
    "Thanksgiving croquettes", and a stricter all-words rule would drop real
    dishes ("Leftover Turkey Croquettes"). Britannica is now forgiven by
    De2. Calendardate (a partial page) still costs a read.
  - _"damn" in FILLER._ It would not help. "Best Damn Oven Pulled Pork" and
    cookthestory's "Classic Pulled Pork in the Oven" score 0.857 with
    "damn" and 1.0 without it, so they are one dish either way. De1 of 53e
    setting it aside was right. Against Roger's "Pulled Pork" it scores
    0.67 or 0.8, never close.
- **Cases.** j and k stay as they are. The k shape (three partial pages
  read first, the fits on the next results page) is a unit test instead of
  a new case. The orchestrator reruns j and k on qwen after merge.
- **Tests.**
  - `test/curatorOnlinePicks.test.ts`, "the read budget (56e)":
    - `fetchedNothing` on the w03 transcripts' own error words;
    - `go/v1` rows never read, with the Bayless-shaped page after them read;
    - four reads that fetched nothing (loopback sites that hang up on
      every connection, kept listening so no other fixture gets their
      port), three forgiven, the fourth and a shop page counted, so 9 reads
      and the cap;
    - a dropped site's read through `inspectUrl`, whose real message
      `fetchedNothing` matches;
    - k's shape: three partial pages, then the fits on page 2, picked in
      their place;
    - no more fits: the partial pages offered, the fit first, misses
      marked;
    - partial pages making N with two videos after them: no video read, no
      search for a video's dish, only the two searches for more (the
      review's gate).

    Two existing tests changed with De3, and in both the code is right, not
    the old expectation. "A check" now expects the page whose lines name
    potatoes first. 53e's "lets a page of the same dish stand in" (De1-2)
    now holds the turkey croquettes, which list mashed potatoes, before
    Laylita's ham croquettes, which stand in for The Noshery's. Before 56e
    that check kept the model's order. The stand-in path it pins is
    unchanged. The first CI run of the new tests found nothing searched.
    They ran on an empty content directory, which has no indexes (F30),
    while every other run test in the file seeds a recipe first; now they
    seed one too.

  - `test/agentWebTools.test.ts`: dotless rows dropped before `maxResults`;
    `unreachableHost` keeps IP literals.
- **Gates.** CI. Nothing ran locally: the machine was short on memory (about
  2.4 GB free against the heavy slot's 6 GB floor), so the queued targeted
  vitest was stopped before it started. No Playwright either, since no page
  changed.
- **Roger to confirm.**
  - A read that fetched nothing now shares the 3 forgiven reads with HTTP
    refusals (at most 9 pages a run). Is that cap still right with bing and
    brave on?
  - With "includes potatoes" asked, the plan keeps reading until 3 pages
    name potatoes, or the reads run out. It may now read up to 6 (9) pages
    where it stopped at 3. Is the extra time all right?

## w03 — The curator cases on qwen3.5:9b

The rerun owed since 55c: cases e–q2, twice each, on main `69c69ce4` with
the scratch clone `e9f34a56`, and the GPU checked before every run. After
56a–56c merge: cases r, s and t, plus g and h. Each miss becomes a case and
a fix.

### Results

## Close-out

(Orchestrator: merges, reruns, workstation, Roger to confirm.)
