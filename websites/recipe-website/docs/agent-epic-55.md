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

**Now:** closed 2026-12-01 (see Close-out).

## Context

Small things found while building epics 53 and 54, done overnight on
2026-12-01 without Roger. The gate is GitHub CI (Roger, 2026-12-01: "use CI
since it frees resources for the transcription session"). Local Playwright runs are only
for what CI can't do, such as the forced-date run.

## Roadmap

| Phase | What                                                                                     | Size | Branch                   | Status  |
| ----- | ---------------------------------------------------------------------------------------- | ---- | ------------------------ | ------- |
| 55a   | `curator.spec` "save one, skip one": the review status's focus after Save, at the root   | S    | `agent/55a-review-focus` | ✅ #403 |
| 55b   | The footer's "© year" can't move full-page screenshots at 2027-01-01                     | S    | `agent/55b-year-turn`    | ✅ #402 |
| 55c   | The plan intent takes a dish off a named plan (one held `group_remove_item`), case q     | S–M  | `agent/55c-plan-remove`  | ✅ #405 |
| 55d   | `shopping-merge` "Split takes it back" loses focus when server and browser clocks differ | S    | `agent/55d-split-focus`  | ✅ #404 |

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
  - **An ask that goes on** ("… and add the ham"). Dc2-2 below replaces
    this: the removal is no longer held.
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

Amendments from the review (findings 1–4, at `a8ed54c8`):

- **Dc1-1 — More removal shapes, and a backstop so a removal never makes
  a plan.**
  - **The shapes.** `removalAsk` now also reads:
    - "take off / take out X from (of, on, in) <plan>";
    - "remove / drop / … / get rid of X on (in) <plan>". This is tried
      only after the "from / off / out of" shape, so "remove the chicken
      in mushroom sauce from my plan" keeps its whole dish;
    - "I / we don't want X on (in) <plan>".
  - **Why.** "Take off the pernil from my Christmas plan", "remove the
    pernil on …", "get rid of the pernil on …" and "I don't want the
    pernil on …" each fell through to `runPlan` and held a new plan with
    the pernil on it.
  - **The backstop** (`looksLikeRemoval`, in the dispatch). An ask
    `removalAsk` can't read, but which has a removal's words and a plan's,
    holds nothing and makes no plan. The removal's words are: "take …
    off/out", "remove", "drop" (not "drop-in"), "delete", "get rid of",
    "don't want". The plan's are "plan" and "menu". Its answer is "I
    couldn't tell which dish comes off which plan … Say it as “take the
    pernil off the Christmas plan”", with no model call. g, h, "plan
    Christmas without the pernil", "plan a take-out night menu" and "a
    menu for a drop-in party" still make plans.
- **Dc2-1 — A holiday's tag answers only for the holiday's words.**
  `plansNamed` takes the plans tagged with a holiday only when the name
  adds nothing to the holiday but a plan's words ("dinner", "menu",
  "baking", "feast", …). So "christmas dinner" finds them, and "christmas
  cookie swap" doesn't. "The thanksgiving menu and give me a plan for 8"
  found a tagged plan and held a removal from it before.
- **Dc2-2 — An ask that goes on holds nothing** (replaces Dc5's last
  bullet).
  - **What counts as a clause.** Any clause after a phrase that says
    "plan", "menu" or "week": ", and …", "and then …", "then …", "but …",
    "also …". Before, it was only a list of verbs, so "give" was missed.
    An "and" before any plan word is the plan's own name ("my soup and
    salad plan").
  - **The answer.** It names the rest: "That ask does more than take
    “turkey” off a plan (“and give me a plan for 8”), so I changed nothing
    and made no plan. Ask for one thing at a time".
  - **Why not fall back to `runPlan`?** It would hold a Thanksgiving plan,
    likely with the turkey on its menu: half the ask, and the wrong half.
- **Dc2-3 — A plan not found by its own name is named first.** When the
  plan came from its name's words or a holiday's tag, the answer's first
  sentence says which plan it took: "I took “christmas” to be the plan
  Christmas Baking.", or "… Holiday Dinner (tagged Christmas)." It says
  this for a held removal and for a single plan that lacks the dish. An
  exact name and a week's plan don't get the sentence.
- **Dc3-1 — A recipe and a nested plan of one slug are ambiguous.** In
  `dishOnPlan`, a slug that two rows share is said, not picked.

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
- **Review fixes** (Dc1-1, Dc2-1, Dc2-2, Dc2-3, Dc3-1).
  - **Code.** `planRemove.ts`:
    - `REMOVALS` (the shapes);
    - `splitClause`;
    - `looksLikeRemoval`, `REMOVAL_UNCLEAR`, `runRemovalUnclear`;
    - `plansNamed`'s `how` and its holiday-words guard;
    - `tookWords`;
    - the same-slug case in `dishOnPlan`.

    `intents/index.ts` adds the backstop to the plan dispatch.

  - **Tests.** `curatorPlanRemove.test.ts` goes from 16 to 20 tests:
    - **Readings.** The four phrasings, the two compound asks, "my soup
      and salad plan" and "the chicken in mushroom sauce" read right. The
      backstop knows three unreadable removals, and eight plan asks
      (g's, h's, take-out, drop-in) aren't taken for one. A shared slug
      is ambiguous. `plansNamed` reports how each plan was found, and the
      holiday-words guard applies.
    - **End to end.** The four phrasings each hold the removal with no
      model call and no new plan. The backstop holds nothing. Both
      compound asks hold nothing and name the rest. The first sentence
      names the plan found by words or tag, but not this week's.
- **Gates after the fixes** (host heavy slot, under load, targeted as
  asked): the six curator test files 167 / 167;
  `pnpm --filter recipe-editor typecheck` clean.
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
   is taken without asking, and the answer's first sentence names it
   (Dc2-3). When two or more have it, nothing is held.
4. Dc2-2: "take the turkey off the Thanksgiving plan and give me a plan for
   8" holds nothing and asks for one thing at a time, rather than taking
   the turkey off or making the new plan.
5. Dc1-1: an ask with a removal's words and a plan's that the curator
   can't read ("I really don't want the pernil anywhere near my Christmas
   plan") holds nothing and asks you to say it plainly. It never makes a
   plan.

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

Closed 2026-12-01, overnight. Every phase merged: skeleton #401, 55b #402,
55a #403, 55d #404, 55c #405 (main `69c69ce4`).

- **One cause, two flakes.** 55a's curator review status and 55d's shopping
  Split and Restore all focused in a `requestAnimationFrame` after an
  `await`. The frame could run before React committed the target, so focus
  went nowhere. All three now focus from an effect after commit, and each
  has a unit test that stubs the frame away. Pattern to avoid: set state
  after an `await`, then rAF-focus something that only appears in that
  render.
- **55b's forced-2027 run** (libfaketime, Docker):
  - The footer pin works.
  - The run's 49 signed-in failures were the harness: the worktree had no
    `.env.local`, so `AUTH_SECRET` was empty.
  - The homepage date line flakes on the first attempt under faketime at
    any date, and not on the real clock.
  - Trap: copy `.env.local` into the worktree before a forced-date run.
- **55c** was reviewed by a review agent. Its two detection gaps (removal
  phrasings that fell through to a new plan; compound asks) and two edge
  cases were fixed before the PR (Dc1-1 to Dc3-1).
- **Cases:** q and q2 were added. No real-model run: parakeet held the GPU
  all night (`drive.sh gpu` BUSY at every check). 55c's path makes no model
  call. The w03 rerun of e–q on qwen3.5:9b is owed when the GPU is free.
- **Claude spent:** $0.
- **Workstation:** updated to `69c69ce4` (capped heavy slot; `BUILT_FROM`
  checked, health OK).
- **Pi:** not deployed. `pnpm deploy:pi` is Roger's. No index version
  changed.
- **Confirm page:** https://claude.ai/artifact/CrCji33z6bXunzQniJNj9L
  (source `orchestrator/confirm-55.html`, db `answers`: c01–c07, a01, d01,
  b01–b02, 11 rows, five of them questions). Awaiting Roger's answers.
- **Housekeeping:** every epic 55 worktree and branch removed.
