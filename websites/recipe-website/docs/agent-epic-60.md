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

**Now:** started 2026-12-04. 60a and 60b run first; 60c follows.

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
| 60a   | `agent/60a-planner-settings` | M    | 🟡     | A dinners-only plan's 600–800 kcal a dinner (c04); how many meals one cook feeds, in My days and the ask (c01).   |
| 60b   | `agent/60b-use-is-must`      | S–M  | 🟡     | "Ones that use X" in an ask is a must; "I'd like to use X" stays nice (k01).                                      |
| 60c   | `agent/60c-kind-weights`     | S–M  | 📝     | A plain name's kind can carry its own piece and cup weights (a03).                                                |
| w03   | —                            | —    | 📝     | After the merges: qwen3.5:9b on k ×3, the new plan cases and w6/w7, in a GPU window from the transcription session; Claude ≤ $1. |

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
    for that run; any calorie target — a day's or a meal's — stands in.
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
    days' cap applies. `readWish` reads "each cook … meals" and "meals
    from one pot" as leftovers, so a typed chip shapes the plan too.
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
  plan has no use for both). 59c's clean-plan rule (Dc8: every daily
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
  as a range, and the cap's phrases read as leftovers.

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

**Roger to confirm:**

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

## 60c — Kind weights (59 a03)

## Close-out
