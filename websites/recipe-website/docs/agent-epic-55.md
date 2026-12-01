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

### Decisions (55c)

- **Dc1 — Read in code, with no model call.** `removalAsk`
  (`intents/planRemove.ts`) takes an ask only when the whole ask is the
  removal, with the verb first (after "please", "can you", …):
  - "take X off / off of / out of <plan>";
  - "remove / drop / delete / cut / scrap / nix X from (or off) <plan>".

  "Take" never goes with "from", so "take dishes from the Thanksgiving menu
  and make a plan" stays a plan. Every other plan ask ("plan Christmas
  with the pernil", "plan Christmas without the pernil", h's long ask)
  makes a plan as before. The dispatch is in `intents/index.ts`: the plan
  intent's entry tries `removalAsk` first and otherwise calls `runPlan`,
  which is unchanged. The plan, the dish and the answer are all found by
  rules, so a removal run makes no model call: qwen can't misread it, and
  it costs nothing on Claude.

- **Dc2 — The plan, by 54c's rules (Dc7-2).**
  - **A week's words.** "This / next / last week's plan" is found by its
    week (`weekAsked`, `weekPlan` from `shopping.ts`). If no plan is
    found, the answer says so.
  - **Any other plan, by its own name.** `planName` turns "my Christmas
    plan" into "Christmas", and `resolveThing` (groups only) matches the
    name, then every word of it. "Christmas" finds "Christmas Baking".
  - **A holiday, by its label or an alias.** When the name says one
    (`holidayIn`), the plans tagged with that holiday join the candidates:
    "the xmas menu" finds a plan tagged christmas. `readThingBank`'s plans
    now carry their tags for this.
  - **An exact name is the plan.** A plan whose name is exactly the one
    asked for is taken on its own; the holiday's other plans don't join.
  - **No name.** "My meal plan" with no name asks which plan.

  Several candidates are each read (`group_get`, at most 6). The one plan
  that has the dish is taken. If two or more have it, the answer names
  them and asks which, and nothing is held.

- **Dc3 — The dish, among that plan's items only.** The dish is matched
  by its slug, else by `resolveDish` over the items' names: the name,
  then every word of it, then a close name. A nested plan's row counts
  too, and is removed as `subgroup`. When two or more rows answer and
  nothing settles which, it is ambiguous: the answer names each and
  nothing is held, even where 51b's dish pick would have taken the
  likeliest. A removal is a write to a plan Roger already made, so it is
  not guessed.
- **Dc4 — Exactly one held `group_remove_item`, as a card.** The write is
  one `group_remove_item {group, recipe | subgroup}`. It is never
  `group_set_items` (54b), and the remove path has no `group_create`.
  - **The card.** The outcome is 54c's `ChangesOutcome` with
    `kind: "plan"` (`PlanChangesOutcome`). `/curator` draws it as 54c's
    change card ("The meal plan, held for your OK", "Take Pernil (Puerto
    Rican Roast Pork) off the plan “Christmas Dinner”", Save / Skip, "Open
    the plan"). `ResultCards` tells a held change from a new plan by its
    `changes` list, not by `kind`, and shows the Heads up for both.
  - **The plan's tools.** `INTENT_PLAN_TOOLS` gains `group_get` and
    `group_remove_item`, both among the 44 the loop may use. D4's 59 / 45
    are unchanged.
  - **The live steps.** Two quiet steps, "Read the plan you named" and
    "Hold the change for your OK", show only once they have run. The
    plan's preview is unchanged.
- **Dc5 — What can't be resolved is said, and nothing is held or made.**
  - **No such plan.** "I couldn't find a meal plan called “easter”, so I
    changed nothing. Your plans: …", newest first.
  - **The dish isn't on the plan.** "Christmas Baking has no “pernil”, so
    I changed nothing. It has: …"
  - **Several candidate plans, none with the dish.** The answer names
    each plan and what it has.
  - **An ambiguous dish.** "“cookies” could be more than one dish on …: A
    and B. Name the one to take off."
  - **"X and Y", where the whole isn't one dish on the plan.** "I take one
    dish off a plan at a time".
  - **An ask that goes on** ("… and add the ham"). The removal is still
    held, and the answer says the rest was not done.
- **Dc6 — Cases q and q2.**
  - **q** is Roger's ask, "take the pernil off my Christmas plan". On the
    content repo as it stands, the only Christmas plan is Christmas Baking
    (six cookies, tagged christmas), with no pernil. The right answer is
    therefore nothing held: `change` with `none`, and `group_create`,
    `group_set_items` and `group_add_item` forbidden. The answer must say
    "has no", "pernil" and "Gingerbread Cookies" (what the plan has). This
    is exactly 54c's x2 miss: it made a new plan.
  - **q2**, "take the gingerbread cookies off my Christmas plan", is the
    write. It holds `group_remove_item {group: christmas-baking, recipe:
gingerbread-cookies}`, with the same three tools forbidden.
  - The case runner needed no change, since 54c's `change` kind and
    `checkHeldChange` score both cases. Its check on the case file's slugs
    (`caseFileFaults`) checks q2's recipe.

### Results (55c)

- **Code** (editor):
  - `controller/agent/intents/planRemove.ts` (new): `removalAsk`,
    `plansNamed`, `dishOnPlan`, `runPlanRemove`.
  - `intents/index.ts`: the dispatch.
  - `intents/lists.ts`: `ChangeIntent` gains `plan`, `HeldChange.tool`
    gains `group_remove_item`, and a plan's tags are read into the bank.
  - `job.ts`: `INTENT_PLAN_TOOLS`.
  - `planSteps.ts`: the two quiet steps.
  - `src/curator/ResultCards.tsx`: `isChanges`, and the plan's heading.
  - `scripts/curator-cases.json`: q and q2.
- **Tests** (stand-in models only, D3):
  - **`test/curatorPlanRemove.test.ts`** (new). The readings:
    - removal asks and the plan asks that aren't removals;
    - the guess;
    - the plan's tools;
    - `dishOnPlan`: by slug, by name or words, ambiguous, none;
    - `plansNamed`: by name, by words, by a holiday alias.
  - **End to end through `runAgentJob`.** Each removal run makes no model
    call. The runs:
    - the pernil off "my Christmas plan": one held `group_remove_item`,
      its card's call id the review's, the plan unchanged, no new group,
      and the two live steps done;
    - the one of two Christmas plans that has the dish;
    - this week's plan by its week;
    - a plan tagged christmas, through the alias "xmas";
    - no such plan: nothing held, and the plans named;
    - no week's plan, and no plan named;
    - the dish not on the plan (case q's shape): nothing held, what the
      plan has, no new group;
    - an ambiguous dish;
    - a dish on two plans of that name;
    - "plan Christmas with the pernil" still holding a `group_create`.
  - **The scorer** passes q and q2 as the case file has them.
  - **`curatorCases.test.ts` and `curatorLists.test.ts`.** Their pinned
    case lists gain q and q2.
- **Gates** (host heavy slot, foreground, one at a time; load average
  20–40):
  - The curator test files (`curatorPlanRemove`, `curatorLists`,
    `curatorCases`, `curatorIntents`, `curatorPlanSteps`, `agentTools`):
    163 / 163, first run.
  - `pnpm --filter recipe-editor typecheck`: clean.
  - `pnpm --filter recipe-website exec tsc --noEmit`: clean.
  - `pnpm exec vitest run`: 4,901 / 4,902, 231 files.
    - **The one miss** was `urlGuard.test.ts` › "names
      RECIPE_TEST_FETCH_ALLOW, … only in tests". It timed out at 5 s while
      walking the source tree under load. It touches no 55c path, and its
      file rerun alone passed 26 / 26.
    - **The new file** (`curatorPlanRemove.test.ts`) has 16 tests.
- **Real model:** none (the GPU is parakeet's tonight). Cases q and q2 are
  in the file for the orchestrator's w03 rerun on qwen3.5:9b. Both make no
  model call, so they should pass alike on any model.
- **Playwright:** not run locally (the gate is CI). No spec changed.
  `/curator`'s new card path reuses 54c's `ChangeCard`, which
  `curator-intents.spec` covers for the pantry. No screenshot shows a
  removal run.

#### Roger to confirm (55c)

1. Dc3: an ambiguous dish ("take the cookies off the Christmas plan", with
   two cookies on it) holds nothing and names both, rather than taking the
   likeliest the way a new plan's dish pick does.
2. Dc5: one dish per ask. "Take the pernil and the ham off …" says to ask
   for each, rather than holding one removal per dish.
3. Dc2: with several plans that match by name, the one that has the dish
   is taken without asking. When two or more have it, nothing is held.

## 55d — Split's focus under clock skew

`shopping-merge.spec` "Split takes it back" failed 3/3 in 54d's forced-date
run (server clock ≠ browser clock) and passes on the real date. Find why
focus depends on time; fix it if it's real, else record why it's harmless.

## Close-out

(Orchestrator: merges, reruns, Roger to confirm.)
