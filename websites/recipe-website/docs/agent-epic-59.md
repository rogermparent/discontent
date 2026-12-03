# Epic 59 — Roger's answers on the epic 58 confirm page

> **This is the durable source of truth for epic 59.** Read it, and
> `agent-epic-58.md`, before touching nutrition defaults or choice
> comparisons (`common/util/nutrition*.ts`, the Nutrition panel), page
> labels (`common/util/pageNutrition.ts`, the backfill), or the whole-day
> planner (`common/util/planDays.ts`, `intents/planDays.ts`,
> `intents/planFollow*.ts`, `WishChips`). The orchestrator updates the
> roadmap **Status** column and the **Now** line. Workers add their phase's
> **Results** and **Traps** under their own headings, with decision
> amendments numbered by phase letter (`Da1`, `Db1`, `Dc1`).

Status vocabulary: ✅ done · 🟡 next / in progress · ⏸️ deferred · ⤴️ superseded · 📝 proposed.

**Now:** started 2026-12-03. 59a and 59c run first; 59b follows 59a.

## Context

On 2026-12-03 Roger answered epic 58's confirm page
(https://claude.ai/artifact/CdEDFcGR9LrrsLCG3APkMq, 45 rows: 40 OK, 5
changed). His notes:

| 58 row | Answer | Roger's words                                                                                                                                                                            | Phase |
| ------ | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| a01    | OK     | "These choices are good but make sure it's configurable" (plain names: butter salted, milk whole, ground beef 80/20 …)                                                                   | 59a   |
| b02    | change | "That's a solid feature to be able to compare estimated nutrition of variants" (choices counted only their first option)                                                                 | 59a   |
| c01    | change | "Sounds like we should add one, challenge me if there is any good reason not to" (only an import could set a page label)                                                                 | 59b   |
| c03    | change | "Euro kcal and us cal are the same, can we not just translate?" ("<1 g" and "1.200 kcal" were dropped)                                                                                   | 59b   |
| c04    | OK     | "Shouldn't most of these just automatically populate given the bank? Are we manually setting a label field currently rather than simply overriding when necessary?" (apply the backfill) | 59b   |
| c05    | OK     | "I don't really understand what this even means" (the closed button shows only the worked-out calories)                                                                                  | —     |
| e03    | OK     | "Doesn't have to be so strict as to always be dinner into lunch, could just be multiple dinners etc"                                                                                     | 59c   |
| e05    | OK     | "Could apply to dinner but less likely" (egg dishes count as breakfasts)                                                                                                                 | 59c   |
| e07    | change | "Around 2000 is a good default" (no daily range applied by default)                                                                                                                      | 59c   |
| f04    | change | "Why not? Can't other wishes have necessity toggled?" (plan chips had no Must toggle)                                                                                                    | 59c   |
| h05    | OK     | "Sounds good but may reverse if real use finds a reason"                                                                                                                                 | —     |

Every other row stays as built.

**What was said back in chat (2026-12-03):**

- **c01, the challenge he asked for.**
  - The one reason not to let anything write a page label freely: a page label reads as the source site's own numbers, so a model or hand-written value stored there would look sourced while being invented.
  - So a write may carry `nutrition`, but code re-reads the recipe's own source page and stores only what that page publishes. A mismatch, no source, or a page with no label is refused with a reason.
  - That closes the inspect → `create --file` gap without allowing invented labels.
- **c03.** The issue was the separator, not the unit: "1.200" could be 1,200 or 1.2.
  - Code reads it by plausibility: 1.2 kcal per serving can't be right, so it reads 1,200.
  - "<1 g" reads as under 1 g, shown as "<1 g".
- **c04.**
  - The worked-out label is automatic for every recipe: it is computed when shown, from the lines and the bank, and nothing is stored for it.
  - The page label is a separate second opinion, kept only because the source published one.
  - His OK means: build the apply step and run it.
- **c05.** The panel starts closed. Its button shows the worked-out calories ("450 kcal a serving"), and the question was whether to also show the source page's number there. His OK keeps it as built.

## Roadmap

| Phase | Branch                     | Size | Status | What                                                                                                                   |
| ----- | -------------------------- | ---- | ------ | ---------------------------------------------------------------------------------------------------------------------- |
| 59a   | `agent/59a-nutrition-pick` | M    | 🟡     | "Plain names mean" in Settings (a01); the label follows the reader's choice picks, with Compare options (b02).         |
| 59c   | `agent/59c-planner`        | M    | 🟡     | Leftovers to any later meal (e03), egg dishes at dinner (e05), ~2,000 kcal by default (e07), Must on plan chips (f04). |
| 59b   | `agent/59b-page-labels`    | M    | 📝     | Verified page-label writes (c01), "1.200" and "<1 g" read (c03), the backfill's apply step and its run (c04).          |
| w03   | —                          | —    | 📝     | The rest of 58's qwen rerun (v; e, j, k, g, h, s, t) in a GPU window; Claude runs of w–w5, x after 59c.                |

Order: **59a ∥ 59c** → **59b** → the workstation update, the backfill run,
w03, the close-out.

## Decisions

- **D1 — every held write stays held until a click** (56's D2). The c04 backfill is a write Roger approved; it runs through the running editor, paced, in one commit.
- **D2 — a page label is only ever the page's own.** Any path that writes one re-reads the source page.
- **D3 — no new MCP tool** (59 / 45); no `indexVersion` bump unless a phase shows it needs one.

## 59a — Nutrition choices (58 a01, b02)

### Results

## 59c — The planner (58 e03, e05, e07, f04)

### Results

Branch `agent/59c-planner`. No new MCP tool (59 / 45 stay), no job kind, no
`indexVersion` change, no content-repo write.

**What landed** (paths under `websites/recipe-website/`):

- **Leftovers to any later meal** (e03, Dc1) — `common/util/planDays.ts`.
  - A lunch or dinner may eat any earlier lunch's or dinner's cook inside
    the window, while the cook has room (`DINNER_MEALS_MAX`, still its own
    meal and one more) and its dish fits the meal: a lunch-only salad is
    never a dinner (`fitsMeal`). A breakfast or snack still eats only an
    earlier batch cook of the same meal (De14).
  - The fixed "each lunch eats the latest dinner before it" step is gone.
    In its place, a pass over lunches and dinners in the plan's order tries
    each cook a meal may eat and keeps the best score. An open lunch always
    eats one when one has room. A cooked dinner switches only when that
    scores better. Lunches come before dinners in a day, so a plan with
    lunches still mostly has dinner → next lunch, and a plan of dinners
    gets dinner → a later dinner.
  - The search gains a move that reassigns a leftover meal to another cook
    it may eat. A swap (one dish, or two meals' dishes) is refused when a
    meal eating its leftovers couldn't eat the new dish (`eatersFit`).
  - Two weights break ties (`mealCosts`):
    - `LEFTOVER_SAME_MEAL_COST` 0.1: a leftover eaten at the meal it was
      cooked for (the same dinner two nights), for variety;
    - `LEFTOVER_AGE_COST` 0.02 for each day past the next.
      Both are under `COOK_COST` (0.25), so a leftover that saves a cook still
      wins.
  - After the search, a **polish** (`POLISH_ROUNDS` 3) tries each meal with
    every dish of its pool's first `GREEDY_CANDIDATES` and every cook it may
    eat, keeping the best.
  - The search now runs **twice** from the same start (`PLAN_RESTARTS` 2,
    one seeded stream), keeping the best plan. A leftover now ties two
    days together, which makes one day harder to fix by random moves. The
    planner's time is 0.2–0.7 s on the real repo; the whole dry run was
    already 2–4 s.
  - "No leftovers", the window and a cook budget work as before.
- **Egg dishes at dinner** (e05, Dc2) — `planPool.ts`.
  - An `eggs` dish that is no main, side or dessert (De9) is now a dinner
    too: `isEggDish`, and `PoolDish.eggs`.
  - As a dinner it costs `EGG_DINNER_COST` 0.5, which is more than a cook,
    so a main comes first. It is taken only when the targets or a thin pool
    make it the better plan.
  - A light one gets a side, as any light main does.
  - The answer's Assumed names each egg dinner ("An egg dish can be a
    dinner too, though a main comes first: Shakshuka (Tue)"). The
    breakfasts line says egg dishes may also be a dinner.
- **About 2,000 kcal by default** (e07, Dc3) — `intents/planDays.ts`.
  - `withCalorieDefault` adds "about 2,000 calories a day" (1,900–2,100 a
    person) as a **nice** wish `by: "default"` (a new `WISH_BY` value). It
    applies when nothing else sets a daily calorie target: not the ask, not
    the model's read, not My days.
  - It applies only when the plan's meals are a whole day: lunch (or brunch)
    and dinner (`plansWholeDays`). A plan of dinners alone gets none.
  - It is not added to a run given its chips. A default chip the person
    removed stays removed.
  - The chip says **default**.
  - The answer's Assumed says: "Nothing set a calorie target, so I aimed
    for about 2,000 kcal a day a person, as a nice-to-have: change it on its
    chip (or mark it Must), or set your own in Settings › My days, where the
    default can be switched off."
  - A calorie target in My days stands in for the default (58e2's rule,
    nutrient by nutrient).
- **Must on plan chips** (f04, Dc4–Dc7).
  - **Nutrient targets.** `PlanTarget.kind` is `"must"` (or absent) or
    `"nice"`.
    - A must is scored as before: `MISS_COST` + 10 × the deviation, and a
      miss is a shortfall.
    - A nice target weighs its deviation alone (`NICE_WEIGHT` × it; half a
      must's for a per-meal limit). A miss is said in `DaysPlan.unmet`, not
      in the shortfalls: "“about 2,000 calories a day” (nice to have) isn't
      met on Fri (1,885 kcal)."
    - The grid still marks the day ✗, muted, as "misses “…” (nice to
      have)".
  - **Diet and ingredient wishes.**
    - A must filters, as before: `dietPool` keeps what the judge passes.
    - A nice one is judged on its own over the same bounded lists. A dish it
      rules out stays in the pool marked `misses`, and each meal eating it
      costs `NICE_MISS_COST` 1.
    - With only nice diets, the pool is what was judged, so an unjudged
      dish can't read as meeting the wish.
    - The answer says which dishes miss it: "“vegetarian” (nice to have)
      isn't met by Bo Ssam (Tue dinner, Wed lunch)."
    - A follow-up's new diet rules kept dishes out only when it is a must.
  - **Defaults** (`wordsKind`, `withMyDaysTargets`):
    - a nutrient read from the ask's words is a must when it carries a
      number (Dh1), else nice ("high protein");
    - a diet, an ingredient left out, a slot, leftovers or a component is a
      must;
    - My days' targets are nice unless **Hold these targets as musts** is
      on;
    - the default calories are nice.
  - A chip the person toggles becomes theirs (`toggledWishKind`, 58h): a
    toggled default chip is `by: "you"`, while a My days chip stays
    `settings`.
  - **`WishChips` in plan mode** (`shapesPlan`).
    - A nutrient, diet or ingredient chip has the Must toggle. So does Add
      a wish's field, unless the words shape the plan.
    - The meals, days, people, leftovers and a component **shape the
      plan**: no toggle, and the chip says so. The legend says what must
      and nice mean on a plan.
    - The card adds a **Nice to have, not met** list between Shortfalls and
      Assumed.
- **Settings › My days** (`myDaysCheck.ts`, `MyDaysForm.tsx`): two
  checkboxes, both checked by `parseMyDays`.
  - **Hold these targets as musts** (`targetsMust`, off).
  - **Aim for about 2,000 kcal a day when nothing says** (`calorieDefault`,
    on).
  - The leftovers hint now says a lunch or dinner may eat an earlier one's.
- **Cases w6 and w7** (`curator-cases.json`, pinned in
  `curatorCases.test.ts`):
  - **w6**: "Plan 4 days of dinners, leftovers welcome". Four days, dinner
    only, no lunch, breakfast or snack, and at least one item eating `from`
    a cook (a dinner's).
  - **w7**: "Plan my week". `targets` and a new `defaultKcal`: the outcome
    holds a daily kcal wish `by: "default"`, every day meets it, and the
    answer says "2,000" (`defaultKcalNotes`).
  - `checkHeldDays`' targets check now also takes an `unmet` line naming
    the day, for a nice target.
- **The dry run** (`scripts/plan-days-dry.ts`) applies the default as a run
  with no My days does, unless `--no-calorie-default`. It prints the wishes
  with their kinds and the `unmet` lines (`~`), and its measures gain the
  day's kcal range and `unmet`.

**Decisions**

- **Dc1 — Leftovers go to any later lunch or dinner, by score** (amends
  De13).
  - A cook still feeds its own meal and one more (`DINNER_MEALS_MAX`)
    unless a cook budget lifts the cap. That keeps "multiple dinners" to
    two of the same dish, not a pot eaten all week.
  - The dish must fit the meal it is eaten at.
  - Ties go to variety (0.1 for the same meal again) and freshness (0.02 a
    day past the next).
  - Breakfasts and snacks keep De14's batch rule.
  - De16's merge (a second cook of the same dish in the window becomes
    leftovers of the first) still skips a cook others eat from: merging
    its eaters too would push the first cook over its cap.
- **Dc2 — An egg dish is a dinner at a cost of 0.5.** That is twice a
  cook's cost, so the planner picks a main whenever one fits as well, and
  an egg dish when the targets or too few mains call for it. It is said in
  Assumed. A ranking rule (mains first, eggs only when no main is left)
  would ignore the targets.
- **Dc3 — The calorie default applies to whole days only.**
  - Lunch (or brunch) and dinner must both be planned. A 2,000 kcal day
    can't be met by dinners alone, and holding dinners to it would fill the
    plan with misses.
  - It is nice to have, `by: "default"`.
  - It is not added to a run given its chips, so removing the chip turns it
    off for that run. My days' checkbox turns it off for every plan.
  - A My days calorie target, or one the ask names, stands in for it.
- **Dc4 — Must or nice on a target.**
  - Must: as before (`MISS_COST` 2 + 10 × the deviation; a shortfall).
  - Nice: 10 × the deviation with no `MISS_COST`, said in `unmet`.
  - A small nice miss (1%) costs about a cook's 0.25, so the plan trades a
    nice target against an extra cook. A must target never makes that
    trade.
- **Dc5 — A nice diet is judged, kept and costed.** Each nice diet or
  ingredient wish is judged on its own (one judge call per role and wish,
  the same ≤ 24 lists as a must). A "no" marks the dish's `misses`; 1 a
  meal eaten. With must and nice diets together, the must filters first
  and the nice is judged on what passed.
- **Dc6 — The defaults of a kind** (f04).
  - From the ask's words: a nutrient with a number is a must (Dh1), one
    without is nice; every other wish is a must.
  - My days' targets are nice unless Settings says must.
  - The default calories are nice.
  - A chip the person toggled is theirs.
  - The same wish read by the model (`settleDaysRead`) takes the same
    kinds.
- **Dc7 — Amends 58e2's De2-6: plan chips have the Must toggle,** except
  the chips that shape the plan: meals, days, people, leftovers and a
  component. Those say "shapes the plan" in place of the toggle. A plan
  is built to them; there is nothing to weigh.

**Dry run on the real repo** (read only, `plan-days-dry.ts`, 2026-12-03).
Before is main's planner (58e1–58h), after is this branch. Asks 1–2 and
4–7 used `--start 2026-12-07`. Ask 3 was run from its own Sunday: with `--start` its chili
lands on the last day and no dish can use it, before and after alike.
Cooks are main + side; "met" is days meeting every daily target; "kcal" is
a person's lowest–highest day.

| Ask                                                          | Cooks before → after | Leftover meals | Met       | kcal before → after       | Notes after                                       |
| ------------------------------------------------------------ | -------------------- | -------------- | --------- | ------------------------- | ------------------------------------------------- |
| 1. A week, about 2,000 kcal, ≥ 120 g protein, skip breakfast | 10+7 → 11+7          | 11 → 10        | 7/7 → 6/7 | 1,920–2,020 → 1,890–2,090 | Thu 1,886 kcal, a shortfall (see the seeds below) |
| 2. A week of dinners for 4, lunches from the leftovers       | 8+4 → 7+7            | 6 → 7          | — → 6/7   | 250–1,730 → 1,890–2,070   | default applied; Fri 1,885 said as nice, not met  |
| 3. Chili on Sunday, in three dishes                          | 13+4 → 12+7          | 15 → 16        | — → 7/7   | 870–2,090 → 1,910–2,010   | default applied                                   |
| 4. Plan five high-protein dinners                            | 5+3 → 3+0            | 0 → 2          | 5/5 → 5/5 | 320–980 → 480–580         | dinners eat dinners; "high-protein" now nice      |
| 5. A week for 2, no snacks, about 1,800 kcal each            | 10+3 → 9+3           | 11 → 12        | 7/7 → 7/7 | 1,720–1,880 → 1,720–1,860 |                                                   |
| 6. Plan 4 days of dinners, leftovers welcome (w6)            | 4+3 → 2+2            | 0 → 2          | —         | —                         | Tue and Thu are the dinner before; no lunch rows  |
| 7. Plan my week (w7)                                         | 14+3 → 13+5          | 14 → 15        | — → 7/7   | 870–1,790 → 1,930–2,080   | default applied and met every day                 |

Ask 1's own seed lands on a day 14 kcal under its floor. The old planner
did as badly on other seeds, so this is the search's spread, not a
regression. Ask 1 over seeds 1–6:

| Planner               | Days meeting both targets | All met and no repeat |
| --------------------- | ------------------------- | --------------------- |
| 58e1 (before)         | 6, 7, 6, 7, 6, 7          | 1 of 6 seeds          |
| 59c (2 runs + polish) | 7, 6, 7, 7, 7, 6          | 3 of 6 seeds          |

Without the restarts and the polish, 59c's first build had the old
planner's spread (one of six seeds clean). The planner's time was
0.2–0.7 s.

**Tests** (stand-ins only, never a real model):

- `test/planDays.test.ts`:
  - De13's test now counts seven lunch and dinner cooks for fourteen meals
    (each feeds two). De16's: five dinners of two dishes give two
    dinner-to-dinner leftovers, three cooks and the thin-pool shortfall.
  - `planRoles(["eggs"])` is breakfast and dinner.
  - New "planDays (59c)" tests:
    - dinners eating dinners with no lunch slot, each cook feeding two at
      most, and "no leftovers" cooking every one;
    - a lunch-only dish never a dinner's leftovers, over five seeds;
    - an egg dish not taken at dinner beside mains, and taken once when
      only two mains are left;
    - a must target's miss as a shortfall and a nice one's as `unmet`,
      with the same day marks;
    - a nice target still met where the pool allows;
    - a nice wish's `misses`: avoided over two dinners, and said when a
      third dinner can only repeat a dish or miss the wish.
- `test/curatorPlanDays.test.ts`:
  - w3's shape now takes the chili's leftover meal on any later lunch or
    dinner inside the window.
  - New: `wordsKind` and the read's kinds.
  - New: `withCalorieDefault`: whole days only, a named target or My days'
    calories stand in, switched off, and a per-meal limit not counting.
  - New: `withMyDaysTargets` nice or must, and `plansWholeDays`.
  - New, end to end through `runAgentJob`:
    - w6's shape, scored by `checkHeldDays`;
    - w7's shape: the default chip, its target nice, Assumed's words, the
      light seed's misses in `unmet` and none in the shortfalls, the
      targets scorer passing and `defaultKcal` naming the misses;
    - a run given a nice "vegetarian": the judge's "no" dishes kept, the
      meatless one planned, and the miss said.
  - New: `defaultKcalNotes`.
- `test/curatorPlanFollow.test.ts`: `parseMyDays`' defaults and the two new
  fields with their refusals; My days' targets are nice.
- `test/curatorCases.test.ts`: w6 and w7 pinned, and `defaultKcal`'s
  refusal.
- `test/curatorWishChips.test.tsx` (jsdom), new "WishChips on a plan":
  - the Must toggle on a target and a diet, none on a slot or people,
    which say "shapes the plan", and the default chip marked;
  - toggling both and Run again's payload (`by: "you"`);
  - Add a wish's Must offered for "no fish" and not for "no snacks".
- Playwright:
  - `curator-intents.spec.ts` "58e2: a whole-day plan as a day grid" now
    expects two Must toggles; "I skip breakfast" and "2 days" shaping the
    plan; the protein chip (My days') toggled to nice, with axe; and Run
    again's `POST /api/agent` (route intercept) carrying `kind: "nice"`
    for it.
  - `my-days.spec.ts`: the two checkboxes' defaults, saved toggled, kept
    across a reload and reset.

**Gates run locally:** none of the suite runners (D7: MemAvailable was
3.6–4.1 GB). Each touched vitest file except the jsdom one ran under `tsx`
with a `describe` / `it` / `expect` shim (vitest's own `expect` matchers on
chai), all passing:

- `planDays` 29/29;
- `curatorPlanDays` 17/17, end to end through `runAgentJob` on a scratch
  content directory;
- `curatorPlanFollow` 24/24;
- `curatorCases` 44/44;
- `curatorWishes` 96/96.

`curatorWishChips` (jsdom), typecheck, Playwright and any baseline are
CI's. No screenshot is expected to move: the day grid's spec takes no
screenshot, and My days' page has none.

**Roger to confirm:**

- Dc1: a cook still feeds two meals at most, so "multiple dinners" means
  the same dinner two nights, not three. A cook budget lifts the cap, as
  before.
- Dc1: with lunches in the plan, the planner still mostly gives a dinner
  to the next lunch, and sometimes a lunch's main to a later dinner. That
  happens when it saves a cook.
- Dc2: an egg dish at dinner costs twice a cook, so it shows up only when
  the mains can't do as well.
- Dc3: the 2,000 kcal default is for whole days only (lunch and dinner).
  A plan of dinners alone gets none.
- Dc3: the default is nice to have. A day 15 kcal off is said, not held.
- Dc4: a nice target trades against cooks: a 1% miss weighs about as much
  as one more cook.
- Dc5: a nice diet costs 1 a meal: the planner prefers a dish that meets it
  even at the price of up to four more cooks, but not of a must target.
- Dc6: "high protein" (no number) is nice on a plan now; it was must. A
  number is still must.
- My days' targets are nice unless you tick **Hold these targets as
  musts**.
- The search runs twice and is polished: 0.2–0.7 s of planning where it
  was 0.2–0.3 s.

## 59b — Page labels (58 c01, c03, c04)

### Results

## Close-out
