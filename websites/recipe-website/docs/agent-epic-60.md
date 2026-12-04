# Epic 60 — Roger's answers on the epic 59 confirm page

> **This is the durable source of truth for epic 60.** Read it, and
> `agent-epic-59.md`, before touching the whole-day planner's defaults and
> leftover cap (`common/util/planDays.ts`, `intents/planDays.ts`, Settings ›
> My days), how an online search reads its wishes (`controller/agent/wishes.ts`),
> or plain-name kinds and their weights (`common/util/nutritionPlainNames.ts`,
> the nutrition bank). The orchestrator updates the roadmap **Status**
> column and the **Now** line. Workers add their phase's **Results** and
> **Traps** under their own headings, with decision amendments numbered by
> phase letter (`Da1`, `Db1`, `Dc1`).

Status vocabulary: ✅ done · 🟡 next / in progress · ⏸️ deferred · ⤴️ superseded · 📝 proposed.

**Now:** closed 2026-12-04 (main `9bd11871`; the workstation runs it). qwen w03 7 of 7; the confirm page is in the Close-out.

## Context

On 2026-12-04 Roger answered epic 59's confirm page
(https://claude.ai/artifact/4fEcLF9QEC1vUTcpLuyGCb, 21 rows, all OK). Two
rows carry a note, and four rows asked a question:

| 59 row | Answer          | Roger's words / the question                                                                                                                                                           | Phase |
| ------ | --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| a03    | OK + note       | "It's fine to keep that by default but we should probably allow for overriding weights with variants" (a choice changes what 100 g holds, not what one weighs; 59's Da2)               | 60c   |
| c01    | OK + note       | "This is a fine default but probably should be able to configure it" (a cook feeds two meals, or three when its recipe makes three meals' servings; 59's Dc1/Dc9)                      | 60a   |
| c04    | OK (a question) | Should a dinners-only plan aim at a share of the default, about 600–800 kcal a dinner? Yes.                                                                                            | 60a   |
| k01    | OK (a question) | Should an ingredient the ask says to _use_ ("ones that use potatoes") be a must, so the answer says "2 of 3", as a follow-up's own wish already is (57e)? The coating stays nice. Yes. | 60b   |
| b05    | OK (a question) | Whole-batch page labels stay as the page publishes them.                                                                                                                               | —     |
| b06    | OK (a question) | The 52 pages whose sites refused the backfill are left; no retry.                                                                                                                      | —     |

Every other row stays as built.

## Roadmap

| Phase | Branch                       | Size | Status | What                                                                                                              |
| ----- | ---------------------------- | ---- | ------ | ----------------------------------------------------------------------------------------------------------------- |
| 60a   | `agent/60a-planner-settings` | M    | ✅     | A dinners-only plan's 600–800 kcal a dinner (c04); how many meals one cook feeds, in My days and the ask (c01).   |
| 60b   | `agent/60b-use-is-must`      | S–M  | ✅     | "Ones that use X" in an ask is a must; "I'd like to use X" stays nice (k01).                                      |
| 60c   | `agent/60c-kind-weights`     | S–M  | ✅     | A plain name's kind can carry its own piece and cup weights (a03).                                                |
| w03   | —                            | —    | ✅     | After the merges: qwen3.5:9b on k ×3, the new plan cases and w6/w7, in a GPU window from the transcription session; Claude ≤ $1. |

Order: **60a ∥ 60b** → **60c** → the workstation update, w03, the
close-out.

## Decisions

- **D1 — every held write stays held until a click** (56's D2).
- **D2 — defaults stay as built; each note adds a way to change them**
  (a03, c01): nothing moves for someone who sets nothing, except the two
  answered questions (c04, k01).
- **D3 — no new MCP tool** (59 / 45); no `indexVersion` bump unless a
  phase shows it needs one.

## 60a — The planner (59 c01, c04)

### Results

Branch `agent/60a-planner-settings`. No new MCP tool (59 / 45 stay), no
job kind, no `indexVersion` change, no content-repo write.

**What landed** (paths under `websites/recipe-website/`):

- **A plan of one main meal aims at its share** (c04, Da1, Da2) —
  `intents/planDays.ts` (`withCalorieDefault`, `DEFAULT_MEAL_SHARES`,
  `onlyMainMeal`).
  - With no calorie target from the ask, the model's read or My days, a
    plan whose only main meal is dinner (snacks aside) gets the wish
    "dinners with 600–800 calories": a per-meal kcal target on dinner, a
    person, **nice**, `by: "default"`, on a chip marked default.
  - A lunches-only plan gets "lunches with 400–700 calories", a
    breakfasts-only one "breakfasts with 300–500 calories" (Da2). Brunch
    alone, or a meal of your own, gets none.
  - It is 59c's 2,000 in every other way: My days' **Aim for about 2,000
    kcal a day when nothing says** turns both off (its hint now says so);
    a run given its chips never adds it, so removing the chip turns it off
    for that run; any calorie target — a day's or a meal's — stands in,
    except (Da6, review) My days' for a day.
  - Assumed says it with how to change it: "Nothing set a calorie target,
    and dinner is the only meal planned, so I aimed each dinner at 600–800
    kcal a person — its share of a 2,000 kcal day — as a nice-to-have:
    change it on its chip (or mark it Must), take the chip off for no
    target, or set your own in Settings › My days, where the default can
    be switched off."
  - The planner weighs it as any nice per-meal target (Dc4: 10 × the
    deviation, a meal at a time), and (new, `planDays.ts` `render`) a nice
    per-meal target's miss is said meal by meal in `unmet`, as Dc3's day
    is: "“dinners with 600–800 calories” (nice to have) isn't met at Tue
    dinner (540 kcal, 60 kcal under)." Never a shortfall.
  - `readWish` reads an en dash as a range ("600–800 calories" was 800
    ±5%), so the chip's own words read back as 600–800.
- **How many meals one cook feeds** (c01, Da3, Da4).
  - **The planner** (`common/util/planDays.ts`): `DaysInput.mealsPerCook`
    (2–4, `MEALS_PER_COOK_DEFAULT` 3 when absent) and `mainCookCap`: a
    lunch or dinner cook feeds at most that many meals, and past two only
    as many as its recipe makes servings for (servings ≥ meals × people —
    59c's `BIG_COOK_MEALS_MAX` check for any cap). The default plans as
    59c did. Dc9's 0.15 a meal past the second, a cook budget lifting the
    cap, and De16's merge needing room (`capOf`) all hold. Batch
    breakfasts and snacks and a component keep their own rules.
  - **Settings › My days** (`myDaysCheck.ts`, `MyDaysForm.tsx`): **One
    cook feeds up to** 2 meals / 3 meals (the default) / 4 meals, radios in
    the Leftovers fieldset with a hint (past two only on enough servings;
    an ask can say its own; a cook budget lifts it). Stored as
    `mealsPerCook` with My days' other settings, checked by `parseMyDays`
    on the server ("Meals one cook feeds is a whole number from 2 to 4");
    a My days saved before 60a reads as 3. A saved 2 or 4 is said in the
    answer ("From your days (Settings › My days): one cook feeds up to 2
    meals").
  - **The ask** (`mealsPerCookIn`): "cook once, eat three times" (and
    "eat twice"), "leftovers for 3 days", "each cook should last 2 meals",
    "no more than 2 meals from one pot", "4 meals per cook" set it for the
    run, over My days. Read in code next to the other plan words, and its
    words are taken out of the rest of the read — before 60a "each cook
    should last 3 meals" planned **3 days of dinners** and "no more than 2
    meals from one pot" 2 (the meal count of De18). A number over 4 is
    held at 4 and said; 1 is no cap.
  - **Its chip** is a leftovers chip: the ask's own clause when it says the
    number, else "cook once, eat up to 3 times" in place of the "cook once"
    the clause split made. It **shapes the plan**: no Must toggle (Da4).
    Run again reads the cap back from the chip; with the chip removed, My
    days' cap applies. `readWish` reads what `mealsPerCookIn` reads ("each
    cook should last 3 meals", "no more than 2 meals from one pot") as
    leftovers, so a typed chip shapes the plan too — the patterns live in
    one module, `controller/agent/mealsPerCook.ts`, which both import.
  - A follow-up keeps the cap (`DaysBasis.mealsPerCook`;
    `structureFrom` sets it from a new chip and drops it with a removed one).
- **The dry run** (`scripts/plan-days-dry.ts`) applies the share as a run
  with no My days does, takes `--meals-per-cook N` for My days' cap, and
  measures each dinner's kcal (main and side), how many dinners sit in
  600–800, and the most meals one lunch or dinner cook feeds.
- **Cases w8 and w9** (`curator-cases.json`, pinned in
  `curatorCases.test.ts`; scorers in `agentMeasure.ts`):
  - **w8**: "Plan 4 days of dinners" → four days of dinners only, a
    default per-meal kcal wish on dinner, each dinner inside it or named
    in `unmet` ("Tue dinner"), and the answer says "600–800"
    (`defaultShare`, `defaultShareNotes`). It depends on the
    workstation's My days as w7 does.
  - **w9**: "Plan my week, each cook should last 3 meals" → seven days of
    lunch and dinner (not three), the plan holding a cap of 3
    (`basis.mealsPerCook`) and no lunch or dinner cook feeding more
    (`mealsPerCook`, `mealsPerCookNotes`).
  - w6's words now say its dinners aim at the share.

**Decisions**

- **Da1 — a plan of dinners alone aims each dinner at 600–800 kcal, nice,
  by default** (Roger's c04: yes). It is a per-meal target, not a day's,
  so a dinner with a side counts whole and a leftover dinner may take a
  side to reach it (Dc10). It is said as 59c's 2,000 is and switched off
  by the same checkbox and the same chip removal; any calorie target the
  ask, chips or My days name stands in, a meal's included (a dinner-only
  plan has no use for both) — but not My days' for a day (Da6). 59c's clean-plan rule (Dc8: every daily
  target) is unchanged: the share does not keep the planner running more
  runs. On the real repo every dinner of every one-meal ask met it.
- **Da2 — a lunches-only plan aims at 400–700 kcal a lunch, a
  breakfasts-only one at 300–500 a breakfast.** The same reason as Da1:
  a plan of one meal is that meal's planning, and with no target a lunch
  is as likely 250 kcal as 1,200 (ask 8 before: a 129 kcal dinner). The
  ranges are shares of a 2,000 kcal day (about 15–25 % breakfast, 20–35 %
  lunch, 30–40 % dinner). Brunch alone and meals of your own get none:
  there is no agreed share, and they are rare.
- **Da3 — My days' "One cook feeds up to" is 2, 3 or 4, and 3 by
  default**, which is exactly 59c's rule generalised: N meals at most,
  past two only on N meals' servings. So "2" means never a third meal,
  "4" a fourth when the recipe makes four meals' servings, and nothing
  moves for someone who sets nothing (D2). It is a cap, not a goal: Dc9's
  0.15 a meal past the second stays, so a cook feeds three or four only
  when that saves a cook (the dry run's "cook once and eat three times"
  plan has no cook past two; "4" took the real week from 15 cooks to 12).
- **Da4 — the ask's words set the cap for the run, as a chip that shapes
  the plan.** It is structural, like leftovers (Dc7): the plan is built to
  it, there is nothing to weigh, so no Must toggle. "Leftovers for 3
  days" is now a cap of 3 meals, not a 3-day window; "leftovers for up to
  3 days" and "within 3 days" stay the window. One chip carries the
  number, so Run again reads the same cap.
- **Da5 — 60b's `wishes.ts` touched twice, minimally:** the en dash read
  as a range, and the cap's phrases read as leftovers (through
  `mealsPerCookIn`, review fix 1).
- **Da6 — on a plan of one main meal, My days' daily calories give way to
  the meal's share** (review, the orchestrator's call from Roger's c04
  reasoning: "the 2,000 kcal is for a day's eating, and dinner is only
  part of it"). On a dinners-, lunches- or breakfasts-only plan
  (`oneMealShare`), a My days calorie target **for the day** (nice or must)
  is left out (`DaysRead.myDaysKcalAside`) and the meal's share applies in
  its place — still nice, `by: "default"`, on its chip — and Assumed says
  so: "Your My days calories (“about 2,000 calories a day”) are for a whole
  day, and dinner is the only meal planned, so each dinner aims at 600–800
  kcal a person instead — its share — as a nice-to-have: change it on its
  chip (or mark it Must), or take the chip off for no target." A calorie
  target in the ask or the chips still replaces the share (as before, and
  then My days' is not set aside: the ask's stands in for it); My days'
  per-meal calorie targets and its other nutrients apply unchanged. With
  My days' default switched off, the day's calories are still left out and
  no share is added: "… so this plan leaves them out." Brunch alone keeps
  My days' calories (it has no share). The share is a fixed range, not
  scaled from My days' number (1,800 a day still aims at 600–800). The dry
  run applies no My days targets, so its table doesn't move.

**Dry run on the real repo** (read only, `plan-days-dry.ts` on the
content repository, 2026-12-04). Before is main's planner and read
(`fb3e503d` + the epic 60 skeleton; copied out of the repo for the run and
deleted after), after is this branch. `--start 2026-12-07` except ask 3
(its own Sunday, as 59c ran it). Cooks are main + side; a dinner's kcal is
its main and side a person; "most" is the most meals one lunch or dinner
cook feeds. Asks 1–7 are 59c's.

| Ask                                                      | Read before → after        | Cooks       | Leftover meals | Dinner kcal          | Dinners in 600–800 | Most  |
| -------------------------------------------------------- | -------------------------- | ----------- | -------------- | -------------------- | ------------------ | ----- |
| 1. A week, about 2,000 kcal, ≥ 120 g protein, skip bkfst | the same                   | 8+6 → 8+6   | 13 → 13        | 838–1,231 → the same | 0/7 → 0/7          | 3 → 3 |
| 2. A week of dinners for 4, lunches from the leftovers   | the same                   | 7+7 → 7+7   | 7 → 7          | 722–1,383 → the same | 2/7 → 2/7          | 3 → 3 |
| 3. Chili on Sunday, in three dishes                      | the same                   | 13+4 → 13+4 | 15 → 15        | 314–1,089 → the same | 1/7 → 1/7          | 2 → 2 |
| 4. Plan five high-protein dinners ¹                      | + the dinner share         | 3+0 → 3+5   | 2 → 2          | 475–581 → 728–792    | 0/5 → 5/5          | 2 → 2 |
| 5. A week for 2, no snacks, about 1,800 kcal each        | the same                   | 10+2 → 10+2 | 11 → 11        | 502–982 → the same   | 1/7 → 1/7          | 2 → 2 |
| 6. Plan 4 days of dinners, leftovers welcome (w6)        | + the dinner share         | 2+2 → 2+0   | 2 → 2          | 183–765 → 663–758    | 1/4 → 4/4          | 2 → 2 |
| 7. Plan my week (w7)                                     | the same                   | 11+4 → 11+4 | 17 → 17        | 466–982 → the same   | 3/7 → 3/7          | 3 → 3 |
| 8. Plan 5 days of dinners                                | + the dinner share         | 3+2 → 3+0   | 2 → 2          | 129–570 → 605–660    | 0/5 → 5/5          | 2 → 2 |
| 9. Plan my week, cook once and eat three times           | + a cap of 3 (the default) | 12+6 → 12+6 | 16 → 16        | 723–853 → the same   | 5/7 → 5/7          | 2 → 2 |
| 10. Plan my week, each cook should last 3 meals (w9)     | 3 days of dinners → a week | 2+1 → 12+3  | 1 → 16         | 564–944 → 475–814    | 0/3 → 1/7          | 2 → 2 |
| 11. Plan my week, no more than 2 meals from one pot      | 2 days of dinners → a week | 1+1 → 12+6  | 1 → 16         | 681–870 → 621–901    | 1/2 → 5/7          | 2 → 2 |
| 12. Plan my week, My days' cap 2                         | + a cap of 2               | 11+4 → 12+5 | 17 → 16        | 466–982 → 526–918    | 3/7 → 2/7          | 3 → 2 |
| 13. Plan my week, My days' cap 4                         | + a cap of 4               | 11+4 → 10+2 | 17 → 18        | 466–982 → 288–1,017  | 3/7 → 3/7          | 3 → 3 |
| 14. Plan 5 days of dinners, My days' cap 4               | + the share, a cap of 4    | 3+2 → 3+0   | 2 → 2          | 129–570 → 605–660    | 0/5 → 5/5          | 2 → 2 |

¹ In a run, "plan five high-protein dinners" stays on the generic plan's
path (De18); the dry run plans every ask as days.

Asks 1–3, 5 and 7 plan exactly as before: nothing moves for a whole-day
plan that sets nothing (D2). Every day of the whole-day asks still meets
its daily targets; no ask has a shortfall or an `unmet` line. A dinner of
dinners alone sits a little lower in the share (605–660) than a single
cook plus a side would make it, because a leftover dinner (0.1) beats a
cook (0.25) plus a side. With a cap of 4 the same dinner never feeds a
third or fourth night (Dc9: 0.1 + 0.15 is a cook), so asks 8 and 14 are
the same plan. The planner took 0.28–1.21 s, as before; the whole run
(reading 1,016 recipes off disk) 2.7–4.1 s.

**Tests** (stand-ins only, never a real model):

- `test/planDays.test.ts`, "planDays (60a)": `mainCookCap` for caps 2, 3
  and 4 and the servings check (one person and two), `mealsPerCookOf`;
  a plan holding a cap of 2, a fourth meal from one cook under 4 on 12
  servings and never on 3; a cook budget lifting a cap of 2; De16's merge
  into a first cook with room unset and not under 2; a nice dinner share
  picking the dinners that meet it, and a miss under and over said in
  `unmet` with how far, never a shortfall.
- `test/curatorPlanDays.test.ts`, "plan: 60a's share and cap":
  - the share for dinners (and with snacks), lunches and breakfasts, none
    for brunch or a whole day; switched off by My days, by a meal's or a
    day's calorie target and by My days' calories, kept beside another
    nutrient;
  - Assumed's share sentence, and a cap of 6 held at 4 and said;
  - each cap phrase read (2, 3 or 4), seven days kept, one leftovers chip
    that reads back as the same cap, "cook once and eat three times" one
    chip; the window and "1 meal" no cap; "one cook" no cook budget;
  - My days' cap (said when 2, not when 3), the ask over it, and given
    chips over it — removed, My days' again;
  - end to end through `runAgentJob`: w8's shape (the share chip, its
    target, Assumed, the scorer passing) and w9's (seven days, the cap in
    the basis, the chip, the scorer passing);
  - the w8 and w9 scorers on hand-made outcomes, passing and failing.
  - 59c's tests updated: dinners now take the share (w6's shape), and the
    "2,000" they must not say is the daily default's sentence.
- `test/curatorPlanFollow.test.ts`: `parseMyDays`' `mealsPerCook`, its
  refusals (1, 5, 2.5, "3"), and a 58e2-era settings file reading as 3.
- `test/curatorCases.test.ts`: w8 and w9 pinned, and their fields'
  refusals.
- `test/myDaysForm.test.tsx` (jsdom, new): the three radios, 3 checked by
  default, the hint as the group's description, a saved 4 shown, 2 picked
  and saved (the action mocked).
- `test/curatorWishChips.test.tsx` (jsdom): the share chip has Must and the
  default mark; the cap chips (the ask's words and the made one) shape the
  plan.
- Playwright:
  - `curator-intents.spec.ts` "60a: a dinners-only plan's share …": a
    stubbed dinners-only run — no lunch row, the miss in Nice to have, not
    met, the share in Assumed, the share chip default with Must off, the
    cap chip shaping the plan, axe; the share made a must and Run again's
    `POST /api/agent` (route intercept) carrying it `by: "you"` beside the
    cap chip.
  - `my-days.spec.ts`: the radios' default, 2 saved, kept across a reload,
    and 3 again after Use the defaults.

**Gates run locally**, in the heavy slot once MemAvailable rose past 6 GB
(it was 1.2–1.7 GB while building, when the touched node files ran under
`tsx` with 59c's `describe` / `it` / `expect` shim):

- `pnpm --filter recipe-editor typecheck` and `pnpm --filter recipe-website
exec tsc --noEmit`: clean.
- `pnpm exec vitest run`: 5,548 of 5,549 passed, 257 of 258 files. The one
  failure was `urlGuard.test.ts`' whole-tree source walk timing out at 5 s
  on a loaded machine (it reads every file, nothing of 60a's).
- Playwright (`curator-intents.spec.ts`' new 60a test, `my-days.spec.ts`)
  is CI's. No screenshot is expected to move: My days' page has none, and
  the curator spec's new test takes none.

**Review fixes** (after the orchestrator's review; main's 60b merged in
first):

1. **The cap's words, one module.** 60a's wider `LEFTOVERS` alternative
   (`(each|every|one|a) (cook|pot|batch) … meals`) read "one pot meals",
   "a batch of soup for weekday meals", "one cook per day, simple meals"
   and "a cook book recipe for meals" as leftovers — so "Plan 5 days of one
   pot meals" got a Must leftovers chip, a typed "one pot meals" chip lost
   its Must toggle, and the follow-up "make them one pot meals" became a
   no-op wish instead of unread. `readWish` now reads only what
   `mealsPerCookIn` reads (a verb — last, feed, cover, stretch — and N
   meals; N meals from / per a cook, pot or batch; cook once, eat N times;
   leftovers for N days), from `controller/agent/mealsPerCook.ts`, which
   `intents/planDays.ts` imports (and re-exports) too. The five phrases
   are pinned as negatives in `curatorWishes.test.ts`,
   `curatorPlanDays.test.ts`, `curatorWishChips.test.tsx` and
   `curatorPlanFollow.test.ts`.
2. **An uncounted dinner, said once.** The share's miss loop now skips a
   meal with an uncounted dish (it read "Mon dinner (0 kcal, 600 kcal
   under)"); the day's "… isn't counted" line says it once, and goes under
   `unmet`, not shortfalls, when every target is the planner's own default
   (`PlanTarget.by: "default"`, set by `wishTargets`), and says "its meal's
   totals" when no target is a day's. A target of anyone's own keeps it a
   shortfall, as before. A nice per-meal target whose misses were said meal
   by meal no longer adds the thin-pool "Only N dinners meet …" line too.
   The w8 scorer counts an uncounted line for that day as said. A
   follow-up's "targets changed" check ignores `by`, so a plan saved before
   this doesn't replan.
3. **Da6** (above): My days' daily calories give way to the share on a
   one-meal plan.
4. **Rollback** (below).

**Rollback:** `parseMyDays` now always saves `mealsPerCook` with My days.
Code before 60a refuses unknown keys, and `readMyDays` then falls back to
all defaults — so rolling the editor back past 60a resets My days (slots,
people, leftovers, targets, everything) until it is saved again there, or
`mealsPerCook` is taken out of the settings file by hand.

**Roger to confirm:**

- Da6: on a plan of dinners (or lunches, or breakfasts) alone, your My
  days calories for a day are set aside and each dinner aims at its share
  (600–800) instead, said in Assumed; the ask's own calories still win.
  With the default switched off, the plan has no calorie target at all.
- Da1: a plan of dinners alone aims each dinner at 600–800 kcal a person,
  nice to have, on a chip marked default; a dinner off it is said ("Tue
  dinner (540 kcal, 60 kcal under)"), never held. My days' "about 2,000"
  checkbox turns it off too.
- Da2: a lunches-only plan aims at 400–700 kcal a lunch and a
  breakfasts-only one at 300–500 a breakfast; brunch alone gets none.
- Da3: My days' **One cook feeds up to** 2, 3 (the default) or 4 meals;
  past two only when the recipe makes enough servings for each meal.
- Da3: it is a cap, not a goal — "cook once, eat three times" lets a cook
  feed three, and the planner still takes a third meal only when it saves
  a cook. Should the ask's words make it a goal instead?
- Da4: "leftovers for 3 days" now means one cook feeds 3 meals; "leftovers
  for up to 3 days" (or "within 3 days") is still how long they keep.
- Da4: the cap's chip shapes the plan, so it has no Must toggle.
- Da4: a cap over 4 in the ask is held at 4, and the answer says so.

## 60b — "Ones that use X" (59 k01)

### Results

- **The reading** (`controller/agent/wishes.ts`: `boundSpans`,
  `boundInAsk`, `askBoundMust`), run in code after the read, beside 58h's
  `nutrientNumbersMust` (online `readAsk` only). A wish read from the ask
  (`by: "ask"`, nice) becomes **must** when every one of its own words
  lies in a span the ask attaches to the recipe:
  - "ones / recipes that (also) use / have / include / contain / feature /
    call for X", "that are made with / based on X";
  - "made / cooked / baked / prepared with / from / using X";
  - "with X" — never after "serve / pair / go / help me / along / well" nor
    before "my / our / friends / family / kids …";
  - "using X" when it is the dish's ("croquettes using leftover turkey") —
    never after "in / of / about / try / like / love / prefer / consider"
    ("I'm also interested in using saltine crumbs");
  - "X-based" (the X).

  Each list goes on by commas, "and", "or" and "plus" to the end of its
  sentence (or a "but"), and stops at a relative clause ("with tomato
  sauce that are quick"), a part that starts a new clause or names
  examples ("I'd …", "we …", "it …", "if …", "ones that …", "with …",
  "like …", "such as …", "something …") or holds a hedge. A trigger with a
  hedge before it in its clause ("maybe with X", "ideally ones that use X")
  binds nothing, nor a part with one ("with X if possible", "…, X would be
  a bonus", "with nuts or not"); a part that is only a hedge ("…, if you
  have any", "…, optional") takes the item before it too. `with` binds
  nothing before "or without" or "a side of". The list is read into groups
  (`boundLists`): each "and" item, its "or" alternatives one group; a list
  ending ", or X" (or "A, B or C" with no "and") is one group (Db9).
  Matching folds, drops framing words ("uses", "includes", "the", "or",
  "either", 2-letter words) and stems plurals (potatoes = potato), so
  qwen's "potatoes" and Claude's "includes potato" both match the ask's
  "potatoes". A wish is bound when its words lie in the groups it touches,
  it covers each touched group whole (every alternative), and no touched
  item is about the set.

- **Case k**: qwen3.5:9b's read ("bechamel or roux gravy", "potatoes",
  "saltine crumbs coating") now gives the gravy and the potatoes **must**,
  the coating nice; Claude's ("uses bechamel or roux gravy", "includes
  potatoes", …) the same. The run then holds only picks meeting both and
  says "2 of 3" with the rest under **Left out: misses what you asked for**
  (58d/57e's machinery, unchanged). The chips show the two Must toggles on,
  `by: "ask"`; nothing on the card is new, so no Playwright.
- **Replaying 59's three k runs** (`tmp/59/w03/runs-qwen-59.jsonl`) by
  their judged meets: run 1 would hold 1 (Williams-Sonoma's Turkey
  Croquettes; cheaprecipeblog's missed the gravy, food.com's the potato),
  runs 2–3 would hold 1 (cheaprecipeblog's; food.com's misses the potato)
  — before 60b they held 3, 2 and 2 with misses. The reads go on looking
  for more potato pages (56e's `fitting`), so a night with more of them
  gives more; the orchestrator's w03 rerun measures it.
- **Case x** ("Find 3 recipes that use leftover chili as an ingredient,
  like chili mac …") reads its one wish as must too; the examples after
  "like" are no part of it. Its pin holds as before (every pick meets it).
- **Case k's `good` note** says the musts and "2 of 3"; `mustUse:
["potato"]` and `minCount: 1` stay. No case k2 (Db6).
- **Tests** (stand-in model only):
  - `curatorWishes.test.ts` "60b (Db1–Db3)": both k sentences on both
    reads (variety nice), 19 asks positive and negative, chips by
    `you` / Settings / default / follow-up / a dropped one untouched (and a
    chip unticked stays nice), a first search's must carried down a
    follow-up and lifted by "… instead", a nutrient number still must.
  - `curatorOnlinePicks.test.ts` "60b (Db1)": k's ask with a judge that
    says all three pages meet the gravy and potatoes — the Diner Style
    page's lines name no potato, so it is left out, two held, "2 of 3",
    "Left out", "Only 2 of the pages I read meet what you asked for
    (“bechamel or roux gravy”, “potatoes”)"; and the same run with the
    potatoes chip the person's, nice (`by: "you"`, given): all three held,
    the Diner Style one marked with its miss.
  - `curatorWishes.test.ts` "60b review (Db9–Db11)": 25 more — a choice
    ("beans or lentils", "either beef or turkey", "pumpkin, cinnamon, or
    nutmeg", k's "bechamel" alone), "with or without", "or not", "if you
    have any", "optional", "a side of", "that are quick", "mix-ins" and
    "methods" alone in k, and a 57a ":" list.
  - The 53e–56e k pins run `NICE_ASK` (Db7), but two run `ASK` with the
    must shape (review): 56e's read budget (the reads go as far as
    before, the judge's three potato picks held) and the Laylita stand-in
    (the Noshery's dry run fails; Laylita, unjudged, can't show the roux
    or the potatoes and is left out — Db4).
- **Gates run locally: none** — MemAvailable was 1.2–2.6 GB all session,
  under the 6 GB floor. The reading was checked with `tsx` on the cases
  above (all as pinned); CI runs typecheck, vitest and the shards.

### Decisions

- **Db1 — what the ask attaches to the recipe is a must**, read in code
  after the model's read, only for a first search's `by: "ask"` wishes
  (Roger's 59 k01: yes). A wish matches a span when every one of its own
  words is in it; a paraphrase with a word the ask lacks stays nice
  (conservative: a must the ask didn't say would drop good pages).
- **Db2 — a preference stays nice**: "I'm (also) interested in using X",
  "I'd like to try X", "thinking of using X", and anything hedged
  ("maybe", "ideally", "preferably", "bonus", "if possible", "would be
  nice", "optional"). "I'm interested in ones that use X" is a must: the
  "ones that use" attaches X to the recipe, whatever leads the clause.
- **Db3 — a variety wish stays nice** ("a variety of different mix ins
  and methods": 53e's `asksForVariety`, passed as `aboutTheSet`). It is
  about the set; 53e's De2 already keeps it out of each pick's checks and
  the chips show it nice. Review: read on the wish's words and on the list
  item it matched, so a read of "mix-ins" or "methods" alone stays nice.
- **Db4 — "a bechamel or roux gravy" is a must, judged as the judge
  judges it** (the brief's recommendation). It is no ingredient line the
  code can read (`constraintIngredients` is none), so a page the judge
  never saw (a backfill, a stand-in) is left out for it ("its page doesn't
  show"), as a follow-up's unreadable wish already is (57e).
- **Db5 — follow-ups keep 57e**: a follow-up reads no first-ask words
  again; a first search's must carries down through 57e's earlier wishes
  (`read.wishes`), and "… instead" or a new dish lifts it as before. A
  run from before 60b keeps its stored nice (no re-reading; Dh1 re-reads
  nutrient numbers only).
- **Db6 — no case k2.** k already holds the "I'm also interested in using
  saltine crumbs" sentence, so a real run of k tests both sides; the
  reading is pinned by unit tests instead of a GPU run.
- **Db7 — the 53e–56e pins run k in a preference's words** (`NICE_ASK`:
  "I'm interested in a bechamel or roux gravy, potatoes, …"): they pin
  weighing nice wishes (close picks marked with their misses), which 60b
  no longer does for Roger's own words; 60b's own pins run `ASK`.
- **Db8 — "with X" binds** (the brief lists it): "2 pulled pork recipes
  with cheese in the slow cooker" now makes both wishes must;
  "Thanksgiving croquettes with potatoes and a saltine coating, no dairy"
  makes the potatoes and "no dairy" must (the coating too when the read
  says "saltine coating"; "saltine crumb coating" has a word the ask
  lacks).
- **Db9 — an "or" is a choice, never an "and"** (review): a wish that
  names only some alternatives of a group stays nice — "beans" of "soups
  with beans or lentils", "beef" of "either beef or turkey", "pumpkin" of
  "pumpkin, cinnamon, or nutmeg", "bechamel" or "roux gravy" alone of k's
  "a bechamel or roux gravy" — since the ask lets a recipe have the other.
  The whole choice in one wish ("beans or lentils") may be must, as k's
  "bechamel or roux gravy" is; the judge then judges the choice. A comma
  list ending ", or X", or "A, B or C" with no "and" in it, is one choice
  (conservative: an ambiguous list gives fewer musts).
- **Db10 — a hedge after its item counts** (review): "with or without
  X" and "with X or not" bind nothing; a part that is only a hedge ("if
  you have any", "if you like", "optional") unbinds the item before it.
  "With a side of X" binds nothing (a side dish, not the recipe's), and a
  relative clause ends a list ("with tomato sauce that are quick").
- **Db11 — a 57a ":" list binds nothing**: "soups that use:\n- white
  beans\n- kale" is read line by line (each line its own sentence), so
  its items stay nice. Low risk (57a splits such a list into one ask, and
  the model's read still weighs them); left as is.

### Roger to confirm

- **k01** — "ones that use a bechamel or roux gravy, potatoes, …" makes the
  gravy and the potatoes must, "I'm also interested in using saltine
  crumbs for the coating" stays nice, the variety stays the set's. OK?
- **Db4** — the gravy as a must: replaying 59's qwen runs, k would hold 1
  of 3 on a night like that (two of the potato pages missed the gravy by
  the judge). Keep the gravy must, or make only the potatoes must (an
  ingredient line the code can check)?
- **Db8** — "with X" counts as attaching ("pulled pork with cheese", "soup
  with white beans"). Too broad, or right?
- **Db2** — "I'd like ones that use X" is a must (the "ones that use"
  decides), "I'd like to try X" is not. Right line?
- **Db9** — an "or" is a choice: "beans" alone of "soups with beans or
  lentils" stays nice, "beans or lentils" as one wish is must; "pumpkin,
  cinnamon or nutmeg" reads as one choice. OK?

## 60c — Kind weights (59 a03)

### Results

Branch `agent/60c-kind-weights`. No recipe schema change, no MCP tool (D3:
59 / 45 stay), no `indexVersion` change, no job kind, no content-repo
write.

**What landed** (paths under `websites/recipe-website/`):

- **The bank file's `weights`** — `conversions/nutrition.json` gains a map
  keyed `"<plain name>/<kind>"` (a plain name never holds a "/", so the
  first one splits "ground beef/85/15"), each `{each?, cup?}`:
  `{"chicken breast/with skin": {"each": {"breast": 200}}}`. Only kinds
  with a weight set are stored; an old file with no map reads as today's,
  and a write with none set writes no `weights` key.
  - `common/util/nutritionBank.ts`: `KindWeights`, `kindWeightKey`,
    `kindOfWeightKey`, `kindWeightsBuiltIn` (today's weights, seed only),
    `kindPieceWords`, `kindTakesCup`, `checkKindWeights`,
    `readKindWeights`, `kindKeysOf`.
  - `readNutritionBankText` reads and checks it; an unknown plain name or
    kind, a word the kind isn't weighed by or a weight out of bounds is
    left out and named as the file's problem, which refuses writes as a
    bad entry or choice does. `readNutritionBankData` passes it on, so
    every label reader (`nutritionTableOfBank`: the recipe page and the
    export, the plan page, the whole-day planner, the edit page's preview
    and `withModelValues`, the `nutrition` job, `recipes nutrition`, the
    backfill and the coverage scripts) counts it with no change of its
    own.
- **The table** (`nutritionTableOf(entries, defaults, weights)`): a plain
  name's keys carry its kinds' weights (`kinds`), and the kind counted
  gets its own over the plain name's, word by word (`withKindWeights`),
  marked `yourWeights`.
  - **Chosen**: plain "2 chicken breasts" with "with skin" chosen and a
    200 g breast of yours is 2 × 200 g. The built-in kind takes a weight
    of yours the same way (a 180 g skinless breast).
  - **Named on the line** (Da1): "2 skin-on chicken breasts" is with skin's
    200 g whatever is chosen; "2 skinless chicken breasts" under a with-skin
    choice is skinless's own (174 g, or yours for skinless).
  - **A kind's own keys** (`kindKeysOf`): many kinds have seed keys of
    their own ("skim milk", "nonfat milk", "fat free milk", "yellow bell
    pepper", "light cream", "light cream cheese"…), which a typed line
    reaches without passing the plain name. They take the kind's weights
    too. A key on the kind's row that names no kind — "poblano pepper" on
    green, "creme fraiche" and "whipping cream" on heavy cream — is left
    alone: a key counts when the kind's `words` name it, or, for cream's
    kinds (no words), when it holds the kind's label.
  - **Eggs** (Da3): a size kind's weight is that size's whatever the
    choice, since a line's size word can name any. "egg" and "egg wash"
    take it; a yolk or white (USDA gives them only large) is its large
    weight scaled by yours over USDA's 50 g egg — a 46 g medium egg makes a
    15.6 g medium yolk where Da3 made 15 g. It replaces the scaled weight
    for that size only.
  - A person's own entry for a key still wins over the choice and the
    weights.
- **Weighing** (`lineGrams.ts`): a piece or container counted by a weight
  of yours says "(your weight)" — "2 × breast, 200 g each (your weight)" —
  and the line is `yourWeight` (`NutritionLine`), never "a house estimate
  of one piece" in the details. A kind's cup of yours is used **before
  the grams bank**: "1 cup milk" with a 244 g whole-milk cup is "244 g a
  cup × 1 cup (your weight)" where King Arthur's 227 g stood.
- **`setNutritionKindWeights(ctx, {name, option, each?, cup?})`**
  (`controller/curation/conversions.ts`): checked against `PLAIN_NAMES`
  and the bounds, under the write lock, one commit — "Nutrition: with skin
  chicken breast weighs 200 g a breast (yours)", "Nutrition: medium egg
  weighs 46 g each (yours)", "… weighs as built in again" — or none when
  nothing moved. What is given replaces the kind's weights; nothing given
  clears them. Every bank write now carries the entries, the choices and
  the weights (`writeNutritionBank` takes the bank whole).
- **Settings › Conversions › Nutrition › Plain names mean** —
  `KindWeightsEditor.tsx`: under each plain name's select, a closed
  **Weights** disclosure ("Weights (yours set)" when some are). Each kind
  is a fieldset named by its label (a "yours" tag when set): one field a
  piece word ("One breast (g)", "One stick (g)", "One large bell pepper
  (g)", "One medium egg (g)"), a cup field ("A cup (g)") on every food
  kind, placeholders today's weight ("none" where there is none), Save and
  Clear. A refusal is said under the kind (`role="alert"`, the fields
  `aria-invalid` and described by it); a save is said in the section's
  status line. `nutritionDefaultRows(defaults, weights, grams)` gives each
  row its `kinds`; a cup's "today" is the grams bank's for the plain name
  first, as a plain line's cup is weighed. `readNutritionDefaultRows(ctx)`
  answers both actions, so a choice's answer keeps the weights shown.
- **The CLI**: `recipes nutrition` lists neither the choices nor the
  weights (it prints a recipe's label, what the bank lacks and what it
  didn't count), and no command sets a choice, so neither gains a flag
  (Dc5).

**Decisions** (amendments, 60c):

- **Dc1 — a kind's weights are the person's, and none are built in.**
  Settings › Weights only. 59a's Da2 stays the default (D2). Where SR
  Legacy has its own figure for a kind (from the 58a CSV's
  `food_portion.csv`), the seed's plain-name weight is used today:

  | Kind                      | SR Legacy                                                                           | Today (the plain name's)                            |
  | ------------------------- | ----------------------------------------------------------------------------------- | --------------------------------------------------- |
  | Chicken thigh, with skin  | "thigh with skin" 193 g                                                             | 149 g ("thigh without skin")                        |
  | Chicken breast, with skin | "½ breast, bone removed" 145 g (a half: 290 g a breast), and 87 g "yield from 1 lb" | 174 g, the house's (skinless has no breast portion) |
  | Bell pepper, yellow       | "pepper, large" 186 g                                                               | 164 g (red's large)                                 |
  | Milk, skim                | 245 g a cup                                                                         | 227 g (King Arthur's milk) / 244 g (whole)          |
  | Milk, 2% and 1%           | 244 g a cup                                                                         | the same                                            |
  | Butter, unsalted          | stick 113 g, cup 227 g                                                              | the same                                            |

  A line that keys as the kind's own row ("yellow bell pepper", "skim
  milk") already counts that row's USDA weights; only a plain line, or one
  whose kind words fold into the plain key ("skin-on chicken breasts"),
  takes the plain name's.

- **Dc2 — a kind's cup of yours beats the grams bank.** The grams bank (King
  Arthur's, or yours) is keyed by the line and knows no kinds, so without
  this a cup of yours for skim milk would never count on "1 cup milk" with
  skim chosen. A cup of yours is the most specific weight there is.
- **Dc3 — a kind's own keys take its weights**, by its words (or cream's
  labels), never a stand-in on the same row. Without it, "1 cup skim milk"
  — Roger's own example — keys as `skim milk` and would miss the setting.
- **Dc4 — eggs' sizes**: a weight of yours for a size is that size's
  everywhere (any line's size word), and a yolk or white of that size is
  scaled from it (USDA's large part × yours ÷ 50 g). Other sizes keep
  theirs; with no weight of yours for the chosen size, Da3's scaling
  stands.
- **Dc5 — no CLI flag**: the CLI neither lists nor sets plain-name choices,
  so the weights stay a Settings change, as the choices are (Da9).
- **Dc6 — a line naming a kind builds from the key's own seed row**, so it
  never inherits the chosen kind's weights (`named` used the chosen
  kind's facts as its base), as Da2 says ("only when the plain name has
  none are the kind's used" — the counted kind's). With nothing set it can
  move only a line that names a kind other than a chosen, non-built-in
  one, keys as the plain name and is counted by a piece or cup the plain
  name lacks — say "1 container Greek yogurt, nonfat" with low fat chosen:
  low fat's 200 g container before, nonfat's 170 g now. 60c didn't read
  the real bank (the content repo is off-limits to workers), so whether
  any such choice is set there is unchecked.
- **Dc7 — Save replaces, Clear removes.** A kind's fields are its weights:
  Save stores what is filled in (an empty field is today's weight), and
  all empty is the same as Clear. One commit either way.

**Gates.** CI is the gate (D7). Run locally, through `heavy.sh` (the slot
admitted each at 6 GB free or more):

- `vitest run test/nutritionKindWeights.test.ts test/nutritionPick.test.ts
test/nutritionBankWrites.test.ts`: 3 files, 43 tests, all passing.
- `vitest run test/nutrition test/gramsBankWrites test/gramsRoute
test/pageNutrition test/planPage test/suggestGrams test/planDays
test/curatorPlanDays`: 19 files, 340 tests, all passing.
- `pnpm --filter recipe-editor typecheck`: clean.
- The export's `tsc`, the whole vitest suite and Playwright (dev and
  production) are CI's.

New: `test/nutritionKindWeights.test.ts` — none set is today's table (key by
key); a kind weight changes the grams, the label and the details named on
the line and chosen; the built-in kind's own weight; a cup over the grams
bank and a kind's own keys (skim), a stand-in left alone (crème fraîche);
eggs' sizes and the scaled yolk and white, Da3 kept without one; a
person's entry winning; the bounds and words refused (an unknown plain
name or kind, a word, 0 and 20 kg pieces, 0 and 1,001 g cups, a cup on a
size); stored weights read and an old file; `setNutritionKindWeights`'
commits, no-ops and clears in a scratch repository with the entries and
choices kept both ways, its refusals and a hand edit; F30; the Settings
action signed in only, and a choice's answer keeping the weights.
Playwright, `nutrition.spec.ts` "Kind weights (60c)": the Weights
disclosure closed, then open with the 174 g placeholder, axe; a 20 kg
breast refused inline (`aria-invalid`); 200 g saved, said, kept across a
reload ("Weights (yours set)"); the recipe's button 350 → 400 kcal a
serving and its details "2 × breast, 200 g each (your weight)", axe. No
screenshot is expected to move: Settings › Conversions has none, and the
disclosure is closed.

**Review fixes** (the read-only review, after `942f8c53`):

- **Focus after Save and Clear** (the main one). A kind's row was keyed by
  its saved weights, so an answered Save or Clear remounted it and the
  focus fell to `<body>`; Clear also went `disabled` once nothing was set,
  and every control was `disabled` while a save ran. Now the row is keyed
  by its kind and resets its fields to what was kept during render; busy
  is `aria-disabled` (a click or Enter then does nothing), as is Clear with
  nothing to clear, and the fields are `readOnly` while busy. Each answer
  — saved or refused — bumps a counter, and an effect focuses the kind's
  first field after React commits it (55a's rule: no
  `requestAnimationFrame` after an `await`).
- **A negative weight said inline.** The form is `noValidate`, so the
  browser's own tooltip for `min=0` no longer stops the submit before the
  server's refusal ("a cup of with skin chicken breast must weigh 1–1,000
  g") is said beside the kind.
- **A kind's own cup as today's.** Settings' cup placeholder for a kind
  with keys of its own (`kindKeysOf`) is what its own line counts — the
  key that says the kind ("skim milk") first, then the shortest; the
  grams bank's cup, else its USDA row's — so skim shows 245 g, as "1 cup
  skim milk" counts, not plain milk's grams-bank 227 g. A kind with no
  keys keeps the plain name's grams-bank cup, else its built-in one.
- **The Weights summary** is a 24 px target (`min-h-6 py-1`).

Tests added: the rows' skim (245 g) and fat-free cream cheese (288 g)
cups and "1 cup skim milk" counted at 245 g (vitest); in "Kind weights
(60c)", a −5 g cup refused inline with the focus on the first field,
`toBeFocused` after Save, Clear and Enter, and Clear `aria-disabled` once
nothing is set. No local gates: MemAvailable was under 2 GB, so CI is the
gate (D7).

**Roger to confirm:**

- **Dc1**: no kind ships its own weight, though SR Legacy gives a skin-on
  thigh 193 g against the skinless 149 g a plain "chicken thigh" counts.
  Should "with skin" chicken thighs ship 193 g?
- **Dc2**: a cup of yours for a kind beats the grams bank — even a grams
  entry of yours for "milk".
- **Dc3**: "skim milk", "yellow bell pepper", "light cream" and the other
  kind keys take the kind's weights; "creme fraiche", "whipping cream" and
  "poblano pepper" (which share a kind's USDA row) don't.
- **Dc4**: a weight of yours for large eggs moves large yolks and whites
  too (17 g × 57 / 50 = 19.4 g).
- **Weights is closed by default** under each plain name, with a piece field
  per word the plain name is weighed by (a bell pepper's large, medium,
  small and ring; a chicken breast's breast, piece and package) and a cup.

## Close-out

Closed 2026-12-04 (main `9bd11871`).

| PR   | What                                                                    |
| ---- | ----------------------------------------------------------------------- |
| #440 | Skeleton: Roger's 59 answers and the roadmap                            |
| #441 | 60b: "ones that use X" in an ask is a must                              |
| #443 | 60c: a plain name's kind can carry its own weights                      |
| #442 | 60a: a one-meal plan's calorie share, and how many meals one cook feeds |

- **Reviews.** Each phase had a read-only review before merge, its fixes
  made by the worker or a fresh finisher:
  - 60b: an "or" read as "and" ("beans or lentils" made both must) and
    "with or without X" made X must — both blockers; a variety wish
    leaking through as must; the real k ask's must path untested.
  - 60c: no blockers; it compared about 302,000 line-and-choice cases with
    no weights set and found only Dc6's own line moved. Focus was lost
    after Save or Clear; the browser's own check pre-empted the inline
    error; a kind's cup placeholder; a 24 px target.
  - 60a: "one pot meals" and the like read as a leftover cap; an uncounted
    dinner shown as 0 kcal and a shortfall; My days' daily calories beat
    the share on a one-meal plan (now Da6: the share takes over).
  - The orchestrator fixed one CI failure on #442: the spec's last axe pass
    read a button mid-transition (contrast 3.83–4.48 across retries), so
    `axeClean` in `curator-intents.spec.ts` now moves the pointer away and
    waits for finite animations.
- **Workstation:** updated to `9bd11871` through the heavy slot
  (`BUILT_FROM` matches, `/api/health` 200). Not deployed to the Pi
  (Roger's). No `indexVersion` change, so no reindex. Rolling back past
  60a resets My days (60a's rollback note).
- **qwen w03** (qwen3.5:9b, think off, 12,288, main `9bd11871`, scratch
  clone `e9f34a56` clean after every run; the transcription session's window, then "done,
  unloaded"): **7 of 7**.

  | Case | Runs | Passed | Median | Note                                                    |
  | ---- | ---- | ------ | ------ | ------------------------------------------------------- |
  | k    | 3    | 3      | 27 s   | each held 1 of 3: gravy and potatoes must, saltine nice |
  | w6   | 1    | 1      | 12 s   |                                                         |
  | w7   | 1    | 1      | 5.7 s  |                                                         |
  | w8   | 1    | 1      | 5.2 s  | four dinners at 600–800                                 |
  | w9   | 1    | 1      | 5.7 s  | each cook lasts 3 meals                                 |

  59's k misses (a pick with no potato) are gone; the price is fewer
  picks on a thin night (Db4, on the confirm page).

**Confirm page:** https://claude.ai/artifact/R1UyYU6bjWNiAgwi8cxhpu (13
rows; three ask a question: whether "cook once, eat three times" should be
a goal, whether the gravy stays a must in k, and whether USDA's skin-on
weights ship as built-ins).

**Roger's steps:** the Pi deploy when he likes (`pnpm deploy:pi`); nothing
else.
