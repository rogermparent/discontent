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

**Now:** closed 2026-12-03 (main `d20d941d`; the workstation runs it). The backfill ran (271 labels); qwen w03 10 of 11 (k is confirm k01).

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
| 59a   | `agent/59a-nutrition-pick` | M    | ✅     | "Plain names mean" in Settings (a01); the label follows the reader's choice picks, with Compare options (b02).         |
| 59c   | `agent/59c-planner`        | M    | ✅     | Leftovers to any later meal (e03), egg dishes at dinner (e05), ~2,000 kcal by default (e07), Must on plan chips (f04). |
| 59b   | `agent/59b-page-labels`    | M    | ✅     | Verified page-label writes (c01), "1.200" and "<1 g" read (c03), the backfill's apply step and its run (c04).          |
| w03   | —                          | —    | ✅     | The rest of 58's qwen rerun (v; e, j, k, g, h, s, t) in a GPU window; Claude runs of w–w5, x after 59c.                |

Order: **59a ∥ 59c** → **59b** → the workstation update, the backfill run,
w03, the close-out.

## Decisions

- **D1 — every held write stays held until a click** (56's D2). The c04 backfill is a write Roger approved; it runs through the running editor, paced, in one commit.
- **D2 — a page label is only ever the page's own.** Any path that writes one re-reads the source page.
- **D3 — no new MCP tool** (59 / 45); no `indexVersion` bump unless a phase shows it needs one.

## 59a — Nutrition choices (58 a01, b02)

### Results

Branch `agent/59a-nutrition-pick`. No recipe schema change, no MCP tool
(59 / 45 stay), no `indexVersion` change, no job kind.

**What landed** (paths under `websites/recipe-website/`):

- **Plain names mean (a01)** — `common/util/nutritionPlainNames.ts`:
  `PLAIN_NAMES`, each a plain name, the bank keys that follow it, its
  built-in kind (58a's pick) and its kinds, each an SR Legacy row (`fdcId`)
  or, for eggs, a size:

  | Plain name     | Kinds (built in first)                                  |
  | -------------- | ------------------------------------------------------- |
  | butter         | salted · unsalted                                       |
  | milk           | whole · 2% · 1% · skim                                  |
  | ground beef    | 80/20 · 85/15 · 90/10 · 93/7                            |
  | cream          | heavy · light · half-and-half                           |
  | bell pepper    | red · green · yellow                                    |
  | chocolate      | semisweet · bittersweet (60–69%) · milk · dark (70–85%) |
  | chicken breast | skinless · with skin                                    |
  | eggs           | large · medium · extra-large                            |
  | yogurt         | whole milk · low fat · nonfat (added)                   |
  | Greek yogurt   | whole milk · low fat · nonfat (added)                   |
  | sour cream     | regular · light · fat free (added)                      |
  | cream cheese   | regular · low fat · fat free (added)                    |
  | ground turkey  | 93/7 · 85/15 · fat free (added)                         |
  | chicken thigh  | skinless · with skin (added)                            |

- **The seed** gains the 22 rows the kinds need (401 → 423 foods, 757 → 780
  keys, 126.6 → 133.1 KB), rebuilt from the same CSV with
  `build-nutrition-seed.ts`. Each has keys where a typed line reaches one
  ("skim milk", "yellow bell pepper", "bittersweet chocolate", "light sour
  cream"…); seven have none (85/15, 90/10 and 93/7 beef, 85/15 and fat-free
  turkey, breast and thigh with skin), since "85/15 ground beef" keys as
  `ground beef` (below). The energy outliers are the same 14.
- **The bank file** — `conversions/nutrition.json` gains `defaults`
  (`{"butter": "unsalted"}`), only the choices that differ from the built-in
  one. `readNutritionBankText` reads and checks it (an unknown name or kind
  is left out and named as the file's problem, which refuses writes as a bad
  entry does). `nutritionTableOf(entries, defaults)` lays the choices over
  the seed, then the entries; `nutritionTableOfBank(bank)` takes a read
  whole. Every label reader now reads both (`readNutritionBankData`: the
  recipe page and the export, the plan page, the whole-day planner, the edit
  page's preview and Save to the bank, the `nutrition` job, `recipes
nutrition`, the coverage scripts). `readNutritionBankEntries` stays for a
  list of entries alone.
- **`setNutritionDefault(ctx, {name, option})`** in
  `controller/curation/conversions.ts`: checked against `PLAIN_NAMES`, under
  the write lock, one commit — "Nutrition: plain “butter” is unsalted (built
  in: salted)", "… is salted again (built in)" — or none when nothing moved.
  Every bank write now carries the other half of the file (an entry's write
  keeps the choices, a choice's keeps the entries).
- **Settings › Conversions › Nutrition › Plain names mean** —
  `PlainNamesEditor.tsx`: a Radix select a plain name, labelled by it, the
  built-in kind marked "(built in)", the chosen row's USDA name under it, a
  status line. `setNutritionDefaultAction` answers the rows as they now are.
- **The label follows the pick (b02).**
  - `recipeNutrition(recipe, tables, picks?)` counts the picked options
    (`cookPicks`: none, "All" or an unknown pick is each set's first), and
    a counted line carries its own nutrients (`amounts`).
  - `nutritionPanelOf` adds `choices` (`withChoices`): the sets, the label
    on each path of picks (`paths`, by `nutritionPathKey`: per serving,
    whole, servings, coverage, added sugars, the path's lines, the page
    label's comparison, and each picked option's own share a serving:
    kcal, protein, fat, carbs, lines counted of its lines), and the lines
    no default path shows. Worked out on the server; the browser swaps
    numbers (`panelForPicks` in the seed-free `nutritionLabel.ts`). The
    crust in the spec carries 2 paths; the 3-set, 64-combination case 10.
  - The recipe page's panel reads the reader's pick (`useChoices`): the
    closed button's calories, the rows, the servings, the coverage, the
    details and the page-label comparison follow it. "Counted with the
    first option of each choice" is now "Counted with Oil crust (Fat)." (and
    "; where all options show, the first is counted" under "All").
  - **Compare options**, a disclosure under the coverage: per set a table
    (caption the set's name; Option, Calories, Protein, Fat, Carbohydrate,
    "Label, kcal" column headers; the option as a row header, "(counted)"
    on the pick, "N of M lines counted" when not all are).
  - The edit page's Add nutrition shows the same comparison (its label is
    the first options). Its preview now passes a heading's `choice`
    through, so an option's lines are that option's there too (they all
    counted before, whatever the note said).
  - Each line's story says what its plain name was counted as: "plain
    “butter” is unsalted (your choice)", "… is salted (built in)", "2% milk,
    as the line says".

**Decisions** (amendments, 59a):

- **Da1 — a line that names its kind is that kind, whatever the choice.**
  `gramsKeyOf` folds "whole milk", "2% milk", "1% milk", "85/15 ground
  beef", "lean ground beef", "skin-on chicken breasts" and "boneless
  skinless chicken breasts" into the plain key, so before 59a "2% milk"
  counted as whole and "85% lean ground turkey" as 93%. The kinds' `words`
  are read off the line (markup undone): one kind named is that kind; two
  ("whole or 2% milk") is the choice. A person's own entry for the key wins
  over the words. Labels move on recipes whose lines say "2%", "1%",
  "85/15", "90% lean", "skin-on" and the like — toward what they say.
- **Da2 — a food kind swaps what 100 g holds, not what one weighs.** The
  plain name's piece and cup weights stay (two chicken breasts are 2 × 174 g
  with or without the skin counted; a cup of skim milk weighs as whole).
  Only when the plain name has none are the kind's used.
- **Da3 — eggs' choice is the size a count with no size means** (58a Da7's
  `usual`), for eggs, yolks and whites. USDA gives a white and a yolk only
  "large", so a medium or extra-large one is the large weight scaled by the
  whole egg's (44 / 50, 56 / 50): a medium yolk 15 g.
- **Da4 — only choices that differ from the built-in are stored.** Choosing
  the built-in kind takes the line out of `defaults`, so a later change of
  a built-in reaches everyone who never chose. A stored choice is kept as
  chosen.
- **Da5 — added plain names**: yogurt, Greek yogurt, sour cream, cream
  cheese, ground turkey and chicken thigh, the generics in the seed map
  with an obvious family in SR Legacy. Left out: cheese (too many kinds to
  be one choice), flour, rice, oil and sugar (the plain name is one food).
- **Da6 — every path is worked out when there are at most 32
  combinations** (`NUTRITION_PATHS_MAX`). Past that, each set's options
  are, with the other sets on their first; a pick of two or more
  non-default options then shows the first options' label and says so, and
  Compare options compares with the other sets on their first. No recipe
  in the collection is near the cap (58a counted 29 option lines in all).
- **Da7 — "All" counts each set's first option**, as the cook view and
  shopping do (G2), and the panel says so.
- **Da8 — an option's share** is its own lines (its heading's section) on
  the path where it is picked, divided by that path's servings; "Label,
  kcal" is the whole label a serving with that option and the other sets
  as picked. Rounded as a label, so a share and the label's difference can
  differ by the rounding.
- **Da9 — `recipes nutrition` and the route stay on the first options.** No
  `--pick` yet; the CLI prints one label.

**Gates.** None ran locally: MemAvailable was 3.4–4.1 GB all session, under
the contract's 6 GB floor. CI is the gate.

- The pure functions were checked with small `tsx` runs: every
  expectation in `test/nutritionPick.test.ts`'s pure half (the table with
  choices, named kinds, the egg sizes, the paths and shares, the cap), and
  the spec's numbers (420 / 330 kcal a serving, 200 / 110 kcal shares, 184
  → 4 mg sodium with unsalted butter).
- New: `test/nutritionPick.test.ts` (plain names against the seed, the
  stored choices read, the table with a choice, piece weights and sizes,
  named kinds, the label on a pick, the panel's paths and `panelForPicks`,
  the cap, `setNutritionDefault`'s commits in a scratch repository, F30,
  the Settings action, the edit page's preview with a heading's choice).
  Changed: `nutritionBankWrites.test.ts` (a read carries `defaults`),
  `nutritionSeed.test.ts` (a food no key points at must be a plain name's
  kind).
- Playwright, `nutrition.spec.ts`: the label follows the pick and back,
  Compare options' cells, axe; Settings' Butter select saves, reads back,
  and the recipe's sodium and details follow, axe.
- Review fixes: the Settings select now catches a rejected action and says
  "Couldn't save: …"; past the cap, Compare options says "Worked out with
  the other choices on their first option." when a row's label came from
  that path (`comparePathOf`, a vitest on the panel data); a Playwright
  check of Compare options on the edit page's Add nutrition panel.
- Visual baselines: `alternatives.spec.ts`'s `?pick=pretzels` full-page
  snapshot may move (the closed button's kcal follows the pick); replaced
  only from CI's render after reading the diff, if at all.

**Roger to confirm:**

- **The added plain names** (Da5) and their kinds; "dark" chocolate as
  70–85% and "bittersweet" as 60–69%; an orange bell pepper as yellow.
- **A named kind beats the choice** (Da1), and "whole or 2%" is the choice.
- **Piece weights stay the plain name's** (Da2).
- **Compare options is closed by default** under the coverage line, and
  shows calories and the three macros only.

## 59c — The planner (58 e03, e05, e07, f04)

### Results

Branch `agent/59c-planner`. No new MCP tool (59 / 45 stay), no job kind, no
`indexVersion` change, no content-repo write.

**What landed** (paths under `websites/recipe-website/`):

- **Leftovers to any later meal** (e03, Dc1) — `common/util/planDays.ts`.
  - A lunch or dinner may eat any earlier lunch's or dinner's cook inside
    the window, while the cook has room and its dish fits the meal: a
    lunch-only salad is never a dinner (`fitsMeal`). A breakfast or snack
    still eats only an earlier batch cook of the same meal (De14).
  - A cook has room for its own meal and one more (`DINNER_MEALS_MAX` 2),
    or two more when its recipe makes three meals' servings (servings ≥ 3
    × people, `BIG_COOK_MEALS_MAX` 3; review 2). Each meal past the second
    costs `LEFTOVER_THIRD_MEAL_COST` 0.15.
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
    eat, and (review 1a) each dinner's side added, swapped or taken off,
    keeping the best.
  - A leftover dinner may take a fresh side (review 1a): the search's side
    move and the polish no longer skip it. Without that, a dinner that ate
    an earlier one's was one main and nothing else, and a day of two
    leftovers fell under its calories with nothing the search could add.
  - **Multi-start** (review 1b, `planDays` over `planOnce`): up to
    `PLAN_RESTARTS` 6 runs, each from its own greedy start on a seed
    derived from the ask's (`restartSeed`: run 0 the ask's own, run k
    `seed × 31 + k`), each searched and polished; the lowest score is
    kept. After `PLAN_RESTARTS_MIN` 2 runs, the first clean plan stops the
    rest: every daily target met (must and nice) and no dish cooked twice
    inside the no-repeat window. No clock decides anything (the same ask
    plans the same days); a run over `PLAN_SLOW_MS` 3 s is logged
    (`console.warn`), never cut. A trial run (`iterations: 0`, the
    follow-up's check) is one run. `DaysPlan.runs` says how many ran.
  - De16's merge (a second cook of the same dish in the window becomes
    leftovers of the first) now also needs room on the first cook
    (review 2); it still skips a cook others eat from.
  - A must's miss says how far off (review 1d): "Thu: 1,886 kcal, 14 kcal
    under the 1,900 kcal floor (about 2,000 calories a day)"; a nice one's
    `unmet` line too ("Fri (1,885 kcal, 15 kcal under)"). The tolerance
    stays `PLAN_ABOUT`'s 5%.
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
  - It applies only when the plan's meals are a day's eating: dinner and at
    least one other main meal — breakfast, brunch or lunch
    (`plansWholeDays`; review 3: "I skip lunch" gets it too). A plan of
    dinners alone, with snacks or not, gets none.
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
    - A nice target weighs its deviation alone (`NICE_WEIGHT` 10 × it). A
      miss is said in `DaysPlan.unmet`, not in the shortfalls: "“about
      2,000 calories a day” (nice to have) isn't met on Fri (1,885 kcal,
      15 kcal under)."
    - A per-meal target ("breakfasts with at least 25 g protein") weighs
      each meal as a daily one weighs a day (review 6): a must's miss
      `MISS_COST` + 10 × the deviation, a nice one's 10 × it. Per-meal
      musts predate 59c (58e1); until now a must's miss weighed its
      deviation alone (1×, less than a cook for a small miss), so a batch
      breakfast a hair under the floor beat three cooks.
    - The grid still marks the day ✗, muted, as "misses “…” (nice to
      have)".
  - **Diet and ingredient wishes.**
    - A must filters, as before: `dietPool` keeps what the judge passes.
    - A nice one is judged on its own over the same bounded lists. A dish it
      rules out stays in the pool marked `misses`, and each meal eating it
      costs `NICE_MISS_COST` 1. At most `NICE_DIETS_JUDGED_MAX` 3 nice
      diet or ingredient wishes are judged (review 7): each is a judge call
      a role. The rest are not weighed at all, and Assumed says so: "A
      plan weighs at most 3 nice-to-have diet or ingredient wishes, so “no
      mushrooms” wasn't weighed at all: mark it Must to hold it."
    - With only nice diets, the pool is what was judged, so an unjudged
      dish can't read as meeting the wish.
    - The answer says which dishes miss it: "“vegetarian” (nice to have)
      isn't met by Bo Ssam (Tue dinner, Wed lunch)."
    - A follow-up's new diet rules kept dishes out only when it is a must.
    - A follow-up's new or changed words take the ask's kinds
      (`planWishChanges`, review 5): "make it high protein" is nice, "at
      most 1,840 mg sodium" and "vegetarian" musts.
  - **Defaults** (`wordsKind`, `withMyDaysTargets`):
    - a nutrient read from the ask's words is a must when it carries a
      number (Dh1), else nice ("high protein");
    - a diet, an ingredient left out, a slot, leftovers or a component is a
      must;
    - My days' targets are nice unless **Hold these targets as musts** is
      on — and a My days saved before 59c, with targets and no flag, reads
      as on (review 8): its targets were musts and stay musts;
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
  - **Hold these targets as musts** (`targetsMust`, off for targets saved
    with it; a saved My days with targets and no flag reads as on).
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
    answer says "2,000" (`defaultKcalNotes`). Its `good` says it depends on
    the workstation's My days: a saved calorie target, or the default
    switched off, fails it.
  - `checkHeldDays`' targets check (review 4) goes target by target: a
    must's miss needs a shortfall on its day naming the target; a nice
    one's an `unmet` line naming the target and the day. An `unmet` line
    never excuses a must.
- **The dry run** (`scripts/plan-days-dry.ts`) applies the default as a run
  with no My days does, unless `--no-calorie-default`. It prints the wishes
  with their kinds and the `unmet` lines (`~`), and its measures gain the
  day's kcal range and `unmet`.

**Decisions**

- **Dc1 — Leftovers go to any later lunch or dinner, by score** (amends
  De13).
  - A cook feeds its own meal and one more (`DINNER_MEALS_MAX`), or two
    more when its recipe makes three meals' servings (`BIG_COOK_MEALS_MAX`,
    review 2), unless a cook budget lifts the cap. Never a pot eaten all
    week.
  - The dish must fit the meal it is eaten at.
  - Ties go to variety (0.1 for the same meal again) and freshness (0.02 a
    day past the next).
  - Breakfasts and snacks keep De14's batch rule.
  - De16's merge (a second cook of the same dish in the window becomes
    leftovers of the first) still skips a cook others eat from (its eaters
    may sit past the first cook's window), and now also needs room on the
    first cook: with a cap of 3 it would otherwise make a fourth meal.
- **Dc2 — An egg dish is a dinner at a cost of 0.5.** That is twice a
  cook's cost, so the planner picks a main whenever one fits as well, and
  an egg dish when the targets or too few mains call for it. It is said in
  Assumed. A ranking rule (mains first, eggs only when no main is left)
  would ignore the targets.
- **Dc3 — The calorie default applies to a day's eating only.**
  - Dinner and at least one other main meal (breakfast, brunch or lunch)
    must be planned (review 3). A 2,000 kcal day can't be met by dinners
    alone, and holding dinners to it would fill the plan with misses.
  - It is nice to have, `by: "default"`.
  - It is not added to a run given its chips, so removing the chip turns it
    off for that run. My days' checkbox turns it off for every plan.
  - A My days calorie target, or one the ask names, stands in for it.
- **Dc4 — Must or nice on a target.**
  - Must: as before (`MISS_COST` 2 + 10 × the deviation; a shortfall).
  - Nice: 10 × the deviation with no `MISS_COST`, said in `unmet`.
  - A 1% nice miss costs 0.1; a cook's 0.25 is a 2.5% miss, about 50 kcal
    on a 2,000 kcal day. So a plan takes a nice miss of up to ~50 kcal to
    save a cook, and cooks again for more. A must never makes that trade:
    any miss costs 2 first.
  - Per-meal targets weigh each meal as a daily target weighs a day
    (review 6): a must's miss `MISS_COST` + 10 × the deviation, a nice
    one's 10 × it. Per-meal musts predate 59c (58e1); they weighed the
    deviation alone (1×), so a small miss cost less than a cook.
- **Dc5 — A nice diet is judged, kept and costed.** Each nice diet or
  ingredient wish is judged on its own (one judge call per role and wish,
  the same ≤ 24 lists as a must). A "no" marks the dish's `misses`; 1 a
  meal eaten. With must and nice diets together, the must filters first
  and the nice is judged on what passed. At most 3 nice ones are judged
  (`NICE_DIETS_JUDGED_MAX`, review 7: at most 15 calls, 5 roles × 3); a
  fourth and on are **not weighed at all** — not by words either, since
  a dish's words can't tell "vegetarian" — and Assumed names them with
  "mark it Must to hold it" (a must is one combined call a role).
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
- **Dc8 — Deterministic multi-start** (review 1b). Six runs at most, each
  its own greedy start on `restartSeed(seed, k)`, the best score kept;
  stop after two once one is clean (every daily target, must and nice,
  met and no repeat). "Clean" counts nice targets too, a deliberate
  widening of the review's "every must met": a nice miss is said, and
  more runs often find a plan that meets it (w7's default) for a few
  hundred ms. No wall-clock budget: a clock would make the same ask plan
  different days on a busy machine. Over 3 s is logged only.
- **Dc9 — A third meal from one cook** (review 2): only when the recipe
  makes three meals' servings, and each meal past the second costs 0.15.
  That is more than `LEFTOVER_SAME_MEAL_COST` 0.1, so the same dinner a
  third night (0.1 + 0.15 = a cook's 0.25) never wins on its own; a
  dinner eaten at the next lunch and a later one does when it saves a
  cook. This is "could just be multiple dinners etc" with a limit.
- **Dc10 — A leftover dinner may take a side** (review 1a). It had none
  (58e1 put a side only on a cooked dinner), which made a day of
  leftovers short of its calories with no move to fix it — the cause of
  most of ask 1's misses once dinners could eat dinners. A side is its own
  small cook, as on any dinner.
- **Dc11 — My days saved before 59c keep their musts** (review 8): no
  `targetsMust` flag and some targets reads as on; the form then saves
  the flag, so only targets saved with it off are nice.

**Dry run on the real repo** (read only, `plan-days-dry.ts`, 2026-12-03,
after the review's fixes). Before is main's planner (58e1–58h), after is
this branch. Asks 1–2 and 4–7 used `--start 2026-12-07`. Ask 3 was run
from its own Sunday: with `--start` its chili lands on the last day and no
dish can use it, before and after alike. Cooks are main + side; "met" is
days meeting every daily target; "kcal" is a person's lowest–highest day.
The planner took 0.24–0.99 s (main's: 0.05–0.43 s); every ask stopped
after two runs.

| Ask                                                          | Cooks before → after | Leftover meals | Met       | kcal before → after       | Notes after                                      |
| ------------------------------------------------------------ | -------------------- | -------------- | --------- | ------------------------- | ------------------------------------------------ |
| 1. A week, about 2,000 kcal, ≥ 120 g protein, skip breakfast | 10+7 → 9+7           | 11 → 12        | 7/7 → 7/7 | 1,920–2,020 → 1,950–2,090 | the first build's Thu miss (1,886) is gone       |
| 2. A week of dinners for 4, lunches from the leftovers       | 8+4 → 7+7            | 6 → 7          | — → 7/7   | 250–1,730 → 1,940–2,080   | default applied and met every day                |
| 3. Chili on Sunday, in three dishes                          | 13+4 → 12+3          | 15 → 16        | — → 7/7   | 870–2,090 → 1,910–2,050   | default applied                                  |
| 4. Plan five high-protein dinners                            | 5+3 → 3+0            | 0 → 2          | 5/5 → 5/5 | 320–980 → 480–580         | dinners eat dinners; "high-protein" now nice     |
| 5. A week for 2, no snacks, about 1,800 kcal each            | 10+3 → 9+3           | 11 → 12        | 7/7 → 7/7 | 1,720–1,880 → 1,720–1,890 |                                                  |
| 6. Plan 4 days of dinners, leftovers welcome (w6)            | 4+3 → 2+2            | 0 → 2          | —         | —                         | Tue and Thu are the dinner before; no lunch rows |
| 7. Plan my week (w7)                                         | 14+3 → 11+6          | 14 → 17        | — → 7/7   | 870–1,790 → 1,910–2,080   | default applied and met every day                |

**Ask 1 over 30 seeds** (review 1c; seeds 1–30, `--start 2026-12-07`,
each planner with its own pool code; main's planner was copied out of the
repo for this and deleted after). "Both" is days meeting the kcal and the
protein target; "clean" is all seven met with no repeat or same-day dish.

| Planner                              | Days meeting both | Seeds 7/7 | Clean | Main cooks (avg) | ms avg (max) | Runs (avg) |
| ------------------------------------ | ----------------- | --------- | ----- | ---------------- | ------------ | ---------- |
| 58 (origin/main)                     | 198/210           | 20/30     | 17/30 | 11.0             | 169 (249)    | 1          |
| 59c's first build (2 runs + polish)  | 201/210           | 21/30     | 18/30 | 10.1             | 342 (526)    | 1          |
| 59c after review (multi-start, Dc10) | 210/210           | 30/30     | 30/30 | 8.9              | 481 (655)    | 2.0        |

Dc10 is what lets the cap of 3 (Dc9) in: in a synthetic week (lunch,
dinner, snack; about 2,000 kcal and ≥ 120 g protein; 20 seeds), the cap
of 3 without sides on leftover dinners met 7/7 on 4 seeds, with them on
all 20 (and in 2 runs each).

**Tests** (stand-ins only, never a real model):

- `test/planDays.test.ts`:
  - De13's test: 14 lunches and dinners take 5–8 cooks, none feeding more
    than three. "Cooks for two" no longer pins "each lunch the dinner
    before": no more than six cooks, each leftover inside the window.
  - De16's: for three (8 servings, a cap of 2), five dinners of two dishes
    give two leftovers, three cooks and the thin-pool shortfall; for one
    (a cap of 3), two cooks feeding two and three, no shortfall.
  - `planRoles(["eggs"])` is breakfast and dinner.
  - "planDays (59c)" tests:
    - dinners eating dinners with no lunch slot, each cook feeding two at
      most, and "no leftovers" cooking every one;
    - a lunch-only dish never a dinner's leftovers, over five seeds;
    - an egg dish not taken at dinner beside mains, and taken once when
      only two mains are left;
    - a must target's miss as a shortfall, with how far under, and a nice
      one's as `unmet`, with the same day marks;
    - a nice target still met where the pool allows;
    - a nice wish's `misses`: avoided over two dinners, and said when a
      third dinner can only repeat a dish or miss the wish;
    - review 2: the same dinner never three nights, a cook feeding three
      meals in a lunch-and-dinner week, never three for two people; a
      merge never into a cook with no room;
    - review 6: a per-meal must never takes a batch breakfast 0.1 g under
      it, a nice one does;
    - review 1a: a leftover dinner takes a fresh side to meet a target;
    - review 1b: the same seed plans the same days, two runs when clean,
      six when a must can't be met, one on a trial run.
- `test/curatorPlanDays.test.ts`:
  - w3's shape: at most one later lunch or dinner eats the chili itself
    (with users that feed three meals, maybe none).
  - `wordsKind` and the read's kinds.
  - `withCalorieDefault`: a day's eating only — dinner and breakfast,
    brunch or lunch, so "I skip lunch" gets it (review 3) — a named
    target or My days' calories stand in, switched off, and a per-meal
    limit not counting.
  - `withMyDaysTargets` nice or must, and `plansWholeDays`.
  - Review 7: four nice diets, three judged (one call each), the fourth
    named in Assumed.
  - End to end through `runAgentJob`:
    - w6's shape, scored by `checkHeldDays`;
    - w7's shape: the default chip, its target nice, Assumed's words, the
      light seed's misses in `unmet` and none in the shortfalls, the
      targets scorer passing and `defaultKcal` naming the misses; and
      (review 4) the same outcome with the target made a must, or the
      `unmet` line not naming it, failing the scorer;
    - a run given a nice "vegetarian": the judge's "no" dishes kept, the
      meatless one (2 servings, two dinners at most) planned, and the miss
      said.
  - `defaultKcalNotes`.
- `test/curatorPlanFollow.test.ts`: `parseMyDays`' defaults and the two new
  fields with their refusals; My days' targets are nice; a settings file
  as 58e2 wrote it (targets, no flags) read through `readMyDays` as musts,
  saved again as musts, and nice once saved with the flag off (review 8);
  a follow-up's "high protein" nice and its number and diet musts
  (review 5).
- `test/curatorCases.test.ts`: w6 and w7 pinned, and `defaultKcal`'s
  refusal.
- `test/curatorWishChips.test.tsx` (jsdom), "WishChips on a plan":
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
3.9–4.2 GB at each check; two early single-file vitest runs of
`planDays.test.ts` went through `heavy.sh` before the gate was scripted).
Each touched vitest file except the jsdom one ran under `tsx` with a
`describe` / `it` / `expect` shim (vitest's own `expect` matchers on
chai), all passing:

- `planDays` 34/34;
- `curatorPlanDays` 18/18, end to end through `runAgentJob` on a scratch
  content directory;
- `curatorPlanFollow` 25/25;
- `curatorCases` 44/44; `agentMeasure` 17/17;
- `curatorCompound` 21/21, `curatorPlanReplace` 26/26,
  `curatorPlanRemove` 38/38.

`curatorWishChips` (jsdom), typecheck, Playwright and any baseline are
CI's. No screenshot is expected to move: the day grid's spec takes no
screenshot, and My days' page has none.

**Roger to confirm:**

- Dc1/Dc9: a cook feeds two meals, or three when its recipe makes three
  meals' servings (a 6-serving chili for two). The same dinner a third
  night only when the targets call for it; dinner, the next lunch and a
  later lunch when it saves a cook. A cook budget lifts the cap, as
  before.
- Dc1: with lunches in the plan, the planner mostly gives a dinner to the
  next lunch, and sometimes a lunch's main to a later dinner, when that
  saves a cook.
- Dc10: a leftover dinner may get a fresh side (a salad with Tuesday's
  stew), as a cooked dinner may. It had none before.
- Dc2: an egg dish at dinner costs twice a cook, so it shows up only when
  the mains can't do as well.
- Dc3: the 2,000 kcal default is for a day's eating: dinner and another
  main meal (breakfast, brunch or lunch). A plan of dinners alone gets
  none — should it get a nice dinner share instead, about 600–800 kcal a
  dinner?
- Dc3: the default is nice to have. A day 15 kcal off is said ("15 kcal
  under"), not held.
- Dc4: a nice target trades against cooks: a miss up to about 50 kcal on
  2,000 weighs less than one more cook.
- Dc4: per-meal musts ("breakfasts with at least 25 g protein") now hold
  each meal as a daily must holds a day; before, a small miss cost less
  than a cook.
- Dc5: a nice diet costs 1 a meal: the planner prefers a dish that meets it
  even at the price of up to four more cooks, but not of a must target.
  At most three nice diet wishes are weighed; a fourth is named in
  Assumed and not weighed.
- Dc6: "high protein" (no number) is nice on a plan now, from the ask or
  a follow-up; it was must. A number is still must.
- Dc11: My days' targets are nice unless you tick **Hold these targets as
  musts** — except a My days you saved before 59c, which keeps them as
  musts (the box shows ticked).
- Dc8: up to six runs, stopping after two at a clean plan; 0.24–0.99 s of
  planning on the real repo where main's took 0.05–0.43 s.

## 59b — Page labels (58 c01, c03, c04)

### Results

Branch `agent/59b-page-labels`. No new MCP tool (59 / 45 stay), no
`indexVersion` change; one new job kind (`nutrition-backfill`, 22 kinds)
and one new route (`/api/nutrition-backfill`).

**What landed** (paths under `websites/recipe-website/`):

- **Verified page-label writes (c01, D2)** —
  `editor/controller/curation/pageLabel.ts`.
  - `RecipeInputSchema` and `RecipePatchSchema` take `nutrition`
    (`PageLabelInputSchema`): `{source?: "page", perServing, servingSize?,
readAt?, lessThan?}`, strict, at least one nutrient, no `null`. So
    `recipe_create` / `recipe_update` (MCP and the curator's tools),
    `/api/recipes` and `/api/recipe/<slug>`, and `create` / `update
--file` all accept one. Both MCP descriptions say it is verified
    against the source page; a patch's also says a move to another page
    drops the old page's label.
  - **What a write stores** is never what it sent. `verifyPageLabel`
    reads the recipe's `source.url` again — `pacedRequest` (the site's
    polite queue), `fetchPageStep` (the SSRF guard), `parsePage` — picks
    the page's node as an import maps it (`pageNodeLabels`, 58c's Dc3),
    and stores that node's label with `readAt` the time it was read. The
    sent values are only compared (`labelDifferences`: ±5 kcal, ±1 g or
    mg).
  - **Refused, nothing written:**
    - values beyond rounding, or a nutrient the page doesn't state:
      `validation`, each named ("calories 260 kcal against the page's 200
      kcal; iron 2 mg: the page states none");
    - no source, a source that isn't a web page, or a video: `validation`;
    - a page with no label, no recipe, or several recipes none of which is
      this one: `validation`;
    - a page whose recipe can't be told to be this one (Db6, the review's
      D2 blocker): `validation`, "can't be told to be this recipe's: the
      page's recipe "Lemon Cake" isn't named as this one, and another
      recipe cites the page (Lemon Cake)";
    - a page that couldn't be read: `import_failed`, "…Nothing was
      written; try again."
  - Dry runs (`previewCreateRecipe` / `previewUpdateRecipe`) check it as
    the write would.
  - **An update** (`labelForWrite`): none sent keeps the stored label; the
    stored label sent back (`recipe_get`'s, or within rounding of it) is
    kept with no request; new values are checked; a patch that moves
    `source` to another page (by `sourceUrlKey`) and sends none drops the
    old page's label.
  - **The page's reading stands for half an hour** in the process that read
    it (`pageLabelMemo.ts`, on `globalThis`), keyed by the address fetched
    (`memoKey`: host, path and query, its parameters sorted — not
    `sourceUrlKey`, which drops the query, so `?id=1` never stands for
    `?id=2`). `parsePage` remembers every
    page an import, a dry run, `inspect`, a roundup or the form's import
    reads; the check reads that before asking the site. So the form's Save
    of an imported recipe, and inspect → create in the editor's curator,
    ask the site once.
  - **Drafts carry the label's values** (`toDraft`: `{source, perServing,
servingSize}`), so `inspect --out draft.json` → `create --file`
    keeps it — verified. A local model's view leaves it out: `recipe_create`
    omits `recipe.nutrition` (`LOCAL_TOOL_TEXT`), and `page_inspect` /
    an import dry run's `draft` drop it (`localResult`), so qwen's token
    line is unchanged.
  - **The edit form** (`actions/index.ts`, `savedLabel`): a create checks
    the hidden field's label against the page (the import's own reading,
    by the memo) and stores the page's; one that doesn't check is left
    out and the recipe saved. An update keeps the stored label (the hidden
    field carries it back, no request), drops it when the source moved to
    another page, and checks a field made to say something else (kept as
    stored when it doesn't check).
  - **The picker's "Import N selected"** (the `form-batch` job): its picks
    come back from the browser with their readings, a label included —
    a door 58c's review didn't name. `checkedPickLabels` checks each against
    the page (the memo) and drops, with a job-log warning, one that isn't
    the page's.
- **"1.200" and "<1 g" (c03)** — `common/util/pageNutrition.ts`.
  - `readNutrientReading` reads a value as an amount, a bound ("<1 g",
    "&lt;1 g", "< 1 g", "less than 1 g", "under 1g": half the bound,
    `lessThan`), or a "1.200" both ways (`ambiguous`, in the nutrient's
    unit, kJ and g → mg converted first).
  - `resolveAmbiguous` keeps the one reading a serving can hold (Db7);
    `pageNutritionOf` settles calories first, then the mg nutrients with
    the label's other values as context (`isDish`).
  - `PageNutrition.lessThan` marks each bound;
    `checkPageNutrition` keeps the marks of the nutrients it keeps.
  - The panel (`pagePanelOf` → `NutritionPagePanel.lessThan`, through
    `panelForPicks`) shows "<1 g" in the page column, read as "less than
    1 g"; the value counted and compared is 0.5.
  - "1,5 g" reads 1.5 as before; "1.200 g" is still 1.2 g.
- **The backfill's apply (c04)** —
  `editor/controller/curation/nutritionBackfill.ts`, the
  `nutrition-backfill` job, `recipes nutrition-backfill [--apply]
[--limit N] [--resume] [--seed S]` (`cli/commands/nutritionBackfill.ts`)
  and `/api/nutrition-backfill`.
  - Without `--apply`, 58c's dry run (seeded sample, `--limit` 40, the
    same report, `dryRun: true`, nothing written); its pages are now read
    with the label check's node choice (by name), a page of several with
    none named "which".
  - With `--apply`: every candidate (58c's `candidatesOf`: food, a
    source page, not a video, no label), one site at a time in turn
    (`inTurnByHost`, slug order within a site), each page read on the
    site's queue at the `batch` tier and its label picked as a write's is
    (`readSourceLabel`). Every recipe is grouped by the page it cites
    (`citersByPage`, by `sourceUrlKey`, drinks and labelled ones counted),
    so a candidate is written only when the page's recipe is named as it
    or it is the page's only citer; the rest are `ambiguous` (Db6).
  - A label found is stored with `setPageLabel` (`recipes.ts`): the
    stored record with `nutrition` laid on, no uploads, no text normalised
    — the commit's diff is the label alone. A recipe that changed while its
    page was read (gone, labelled, moved, renamed — its node was picked by
    the old name — or made a drink) is left and recorded `changed`.
  - **One commit per 25 labels** (`BACKFILL_BATCH`), after their pages
    are read, never while one is: "Add page nutrition labels: 25 recipes
    (sallysbakingaddiction.com 9, kingarthurbaking.com 4, 6 more sites)".
  - **The record**: `<jobs dir>/nutrition-backfill/<hash of the content
dir>.json` holds each recipe's outcome (`written`, `no-label`,
    `no-recipe`, `which`, `ambiguous`, `failed`, `changed`), saved as each
    is decided.
    `--resume` skips what it holds except `failed`; without it an apply
    starts a fresh record. `--limit` caps the pages read; the answer says
    how many are left.
  - **Cancel** (the job's Cancel, `recipes jobs cancel <id>`) ends the
    wait for the next page; the labels already read are written and
    committed on the way out, and the record kept.
  - Through the editor: `POST /api/nutrition-backfill` starts the job
    (202, `{job}`; `--apply` needs a write token; a read token's dry run
    reads at most 200 pages, `READ_TOKEN_DRY_RUN_MAX` — each is a request
    to someone's site), `GET ?job=` follows it. The HTTP backend follows
    every 3 s; Ctrl-C stops following only.
  - The local backend runs it in-process, and **refuses `--apply` unless
    the content directory is named** (`--content-dir` or
    `CONTENT_DIRECTORY`; `resolveBackendConfig`'s `contentDirectoryNamed`):
    the default is `editor/content`, the real repo through the symlink,
    beside the workstation editor's write lock (epic 33's trap). The
    refusal points to `RECIPE_API_URL`. A dry run runs anywhere.

**Decisions** (amendments, 59b):

- **Db1 — A page label is verified against a fresh reading of its page**
  (D2): ±5 kcal and ±1 g or mg is the label's own rounding; what is
  stored is the page's, read now. The client's `servingSize`, `readAt`
  and `lessThan` are taken (so `recipe_get`'s label can be sent back) and
  ignored.
- **Db2 — The process's own reading stands for 30 minutes**
  (`PAGE_LABEL_MEMO_MS`, 200 pages): what code read off the page, never
  what a client sent, so the stored label is still the page's. Another
  process asks the site.
- **Db3 — The form never fails a save over a label.** A create's label
  that doesn't check is left out (the backfill can add it later); an
  update keeps the stored one. Nobody typed it, and a site that is down
  must not stop a recipe being saved.
- **Db4 — A label goes with its page.** A patch (or a form save) that moves
  `source` to another page drops the stored label unless it sends one,
  which is checked against the new page. `nutrition: null` stays refused.
- **Db5 — A draft carries the label's values** (amends 58c's Dc1: "a
  create takes none"). The local model's view drops them.
- **Db6 — A label is stored only for the page's node that is this
  recipe** (amended by the review's D2 blocker: a one-recipe page's label
  had gone to every recipe citing it — lemon-glaze, split off lemon-cake's
  page, took the cake's). `pickPageLabel`:
  - a node **named as the recipe** (`dishWords` / `sameDish`, De17: the
    same words, else the same dish) — the closest; among several named
    alike, the one the sent values match — and **no other recipe citing
    the page named as it as closely** ("Lemon Cake with Lemon Glaze"
    cited by lemon-cake and lemon-glaze: neither);
  - or the page's **only** node when **no other recipe in the repo cites
    the page** (`othersCiting` / `citersByPage`, by `sourceUrlKey`; a
    create's or an update's own slug aside, a batch's other picks added) —
    so a renamed recipe keeps its page's label.
  - Else refused: several nodes, none named, `which`; one that can't be
    told, `ambiguous` (the backfill's outcome too). Values alone never pick
    a node any more.
  - The importer's own path is unchanged: it already gives a model-split
    component none (`importRecipe.ts`).
- **Db7 — Amends Dc5.**
  - "<1 g" (and "< 1 g", "less than 1 g", "under 1g", any unit) reads as
    half the bound, `lessThan`; shown as the page wrote it, counted as the
    half. A bound of 0, or a bound on a "1.200", doesn't read.
  - A "1.200" (a dot, three digits, a non-zero lead) for kcal or mg is read
    both ways and converted to the nutrient's unit; only the block settles
    it (`resolveAmbiguous`; a value alone, `readNutrientValue`, doesn't).
  - **Calories (amended in review):** when the label states fat,
    carbohydrate and protein, the reading closest to their Atwater
    estimate (4·carbs + 4·protein + 9·fat, `atwaterKcal`), if within 30%
    of it (`ATWATER_TOLERANCE`) and under the cap; else dropped. Without
    all three macros a "1.200 kcal" is dropped (Dc5 as before) — a bare
    "1.200 kcal" says nothing either way.
  - **mg nutrients:** a reading is held when it is within the nutrient's
    cap and, for the decimal one, not under 5 for sodium, potassium and
    calcium when the label is a dish's (≥ 50 kcal, or ≥ 10 g of fat,
    carbohydrate and protein). Exactly one held is the value; both or
    neither is dropped.
  - **Cholesterol is not a dish nutrient** (review): a vegan dish has
    none and 1,200 mg a serving is past six eggs, so a "1.200 mg" of
    cholesterol (both readings under its cap) is **dropped**, dish or not.
    "12.500 mg" is still 12.5 (12,500 is past the cap).
  - So "1.200 kcal" with 45 g fat, 120 g carbohydrate, 60 g protein
    (1,125) is 1,200; "5.021 kJ" likewise 1,200 kcal; "12.500 kcal" with
    20 g / 40 g / 10 g (380) is dropped — not 12.5 as this section first
    said; "1.200 mg" of iron 1.2, of sodium on a dish 1,200, of sodium on a
    label that says nothing else dropped; "1.200 g" of sodium 1,200 mg.
- **Db8 — The picker's batch checks its picks' labels** (the door above),
  as the form's create does: dropped when they aren't the page's.
- **Db9 — The apply reads first and commits after**, 25 to a commit, so
  the write lock is held for the writes alone (`withBatchCommit`'s rule).
  A batch of fewer is committed at the end, at a cancel, or after a
  failure. Its job is `batch` tier on the `site` resource, so a person's
  import goes first.
- **Db10 — `--resume` asks failed pages again**, not the rest it decided;
  a recipe labelled since is no candidate either way, so an apply run
  twice writes nothing the second time.

**Review fixes** (after the first commit, `06f55f6a`): Db6 and Db7
amended above; the memo's key; a local `--apply` refused without a named
content directory; a read token's dry run capped at 200 pages; `changed`
catches a rename and a recipe made a drink; `savedPageNutrition` removed
(58c's form helper, which only its own test still called once the form
moved to `labelForWrite`).

**Dry run on the real repo** (read only, 2026-12-03,
`recipes nutrition-backfill --limit 5 --content-dir <the content repo>`,
the CLI in-process; the content repo's HEAD `cb40dda4` and its clean tree
were the same after; the job record went to a scratch `RECIPE_JOBS_DIR`):

- Candidates 580 (skipped: drink 263, no source 164, video 9, has a label
  5 — imports since 58c).
- 5 pages on 4 sites, 1 failed (carrot-ginger-soup: fetch failed); a
  Recipe node 4; a label 2 (ultimate-egg-salad-sandwich 369 kcal against
  484 worked out, servings ≈; croque-monsieur 658 against 531); no label 2
  (Sally's christmas-sugar-cookies, peppermint-bark).

**The run (orchestrator, after merge, 2026-12-03).** The workstation was
updated to `d20d941d` (`BUILT_FROM`, `/api/health` 200), then the dry run
and the apply went through the running editor (`recipes --remote
http://localhost:3000 nutrition-backfill [--apply] --json`), so the write
lock was the editor's own (epic 33's trap never came up).

- **Dry run** (job `01M8YC3CJRWWKQZFKED2HE36W3`, seed 58, 40 pages): a
  label 15, no label 19, no recipe 2, failed 4 (HTTP 403 ×2, 402, fetch
  failed); no `ambiguous`. Of the 15, the page's kcal against the
  worked-out one: median −15%, middle half −27% to +23%.
- **Apply** (job `01M8YCAV7KS853ZVH2D9CKVC35`, all 580 candidates, 0
  resumed, 0 left):

  | Outcome   | Recipes |
  | --------- | ------- |
  | written   | 271     |
  | no label  | 244     |
  | failed    | 52      |
  | no recipe | 13      |
  - 11 commits in the content repo, `07a5aa7d`..`144f8ee3` ("Add page
    nutrition labels: 25 recipes (…)", the last 21), on top of
    `cb40dda4`; the workstation synced them to the Pi's remote.
  - **Checked after:** the 11 commits touch exactly 271 `recipe.json`
    files; in every one `nutrition` is the only key that changed, its
    `source` is `page`, and none is a drink.
  - **Failures** are sites that refuse a script: HTTP 402 (allrecipes,
    seriouseats) and 403 (cookieandkate, thekitchn and cookingwithria,
    each dropped for the run after two refusals, 38's polite rule).
    `--apply --resume` asks them again; most will refuse again.
  - **What the pages say, stored as said:** a few labels are a whole
    batch, not a serving — pasta-roller-phyllo 3,870 kcal,
    four-ingredient-flour-tortillas 2,160 (both within 2% of their own
    macros, so not misreads); prime-rib 2,174 kcal is the page's "1 of 6
    servings". pumpkin-bread-pudding's page states no calories. No
    `lessThan` came up.

**Tests** (stubbed `fetch`, no network, no model):

- New `test/pageLabelWrites.test.ts` (a scratch git repository):
  - a create stores the page's label (not the sent one, within rounding),
    `readAt` now, one request;
  - refusals: values beyond rounding (named), no source / not a page / a
    video (no request), no label, no recipe, HTTP 500 and a thrown fetch
    ("try again"); nothing written;
  - a dry run checks; import dry run → create from its draft asks once
    (the memo);
  - an update sending the stored label back asks nothing; new values are
    checked; a move to another page drops it, another spelling of the
    same page keeps it;
  - `pickPageLabel` (by name, values only among nodes named alike,
    `which`, `no-label`, `no-recipe`), and the review's D2 cases: a
    one-recipe page's label for lemon-cake but not lemon-glaze, a renamed
    sole citer, a node two citers are named like (neither), the same words
    beating the same dish; a create of the split-off recipe refused, the
    cake's update stored; `labelDifferences`, `labelForWrite`,
    `checkedPickLabels`;
  - the memo's key: `?id=1` never stands for `?id=2`;
  - the apply: two commits for three labels at a batch of 2, their
    messages, `nutrition` the only change, the record; a cancel during the
    first page commits it, `--resume` writes the rest, a second
    `--resume` asks only the failed page and commits nothing; `--limit`
    and `left`; a recipe moved, renamed or made a drink while its page was
    read is `changed`; a shared page written only for the recipe it names
    (lemon-cake), the rest `ambiguous` (lemon-glaze; a food recipe beside a
    drink citing the page), the page read once; a local `--apply` without
    a named content directory refused, a dry run not; the dry run writes
    nothing and no record; the commit message's sites.
- New `test/nutritionBackfillRoute.test.ts` (the route, tokens minted, the
  job a stand-in): a read token's dry run capped at 200 pages and refused
  an apply; a write token's dry run may ask for more.
- `test/pageNutrition.test.ts`: the bounds and the "1.200" cases read
  (and the ones that still don't); "1.200 kcal" settled by the macros
  (1,200 near them, 1.2 on a label whose macros come to 1.2, "12.500 kcal"
  against 380 dropped, 31% off dropped, no or partial macros dropped);
  cholesterol's "1.200 mg" dropped; the block settling sodium, potassium,
  iron, cholesterol and grams of sodium; `lessThan` kept by
  `checkPageNutrition`; the draft's label and the schemas' new field (and
  what they still refuse).
- `test/pageNutritionWrites.test.ts`: the drafts now carry the label; the
  made-up label is refused for its missing source.
- `test/nutritionPanel.test.ts`: the panel's `lessThan`, the half compared.
- `test/jobs.test.ts`: the new kind, its label, `batch` tier and `site`.
- No Playwright: the form shows nothing new, and the panel's "<1 g" is a
  data-level change (`nutrition.spec.ts`'s naan states "1g").

**Gates run locally:** none of the suite runners — MemAvailable was
2.4–5.7 GB at every check, under the 6 GB floor. ESLint and Prettier on
the changed files. The touched vitest files ran under `tsx` with a
`describe` / `it` / `expect` shim (vitest's own matchers on chai):
`pageLabelWrites` 19/19, `pageNutrition` 85/85, `pageNutritionWrites`
6/6, `nutritionPanel`'s page-label block 5/5, `jobs`' kind test 1/1,
`linkedImport` 13/13; `curation` 90/105, `agentTools` 11/12, `mcp` 39/40
and `agentLocal` 14/15 with every failure the shim's (spies and fake
timers it lacks) — `curation`'s D8 import boundary among the passes. The
agent tools now measure 21,539 schema chars + 31,844 description chars.

After the review fixes, with memory above the floor, through `heavy.sh`:
`pnpm --filter recipe-editor typecheck` and `pnpm --filter recipe-website
exec tsc --noEmit` clean; vitest `pageLabelWrites`, `pageNutrition`,
`nutritionBackfillRoute`, `pageNutritionWrites`, `nutritionPanel` 136/136,
and `curation`, `mcp`, `jobs`, `agentTools`, `agentLocal`, `cliJson`,
`curationHttp`, `linkedImport`, `specVersions`, `jobSurfaces` 334/334. The
full vitest run and Playwright are CI's. The real-repo dry run above
predates the review's Db6: a page several recipes cite now reads
`ambiguous` unless the page's recipe is named as the candidate.

**For the run after merge** (the orchestrator's, after the workstation
update): `RECIPE_API_URL=<the workstation editor> RECIPE_API_TOKEN=<a write
token> pnpm --silent recipes nutrition-backfill --apply` (about 580 pages;
Sally's ~1 h at 15 s). `recipes jobs log <job> --follow` shows each page;
`--apply --resume` carries on after a cancel.

**Roger to confirm:**

- Db3: a label on the form that doesn't check is dropped without a word
  (create), or the stored one kept (update) — never a failed save.
- Db4: moving a recipe's source to another page drops its page label.
- Db5: `inspect` drafts carry the label, so a create from one reads the
  page again (once a half hour in the editor).
- Db6: a page label goes only to the recipe the page's node is named as,
  or to a page's only citer; a recipe split off a one-recipe page, or one
  sharing a page with a differently named recipe, gets none (`ambiguous`)
  — fewer labels, none wrong.
- Db7: "<1 g" stored as 0.5 and shown "<1 g"; a "1.200 kcal" taken only
  when it is within 30% of the label's macros, and dropped without all
  three; a "1.200 mg" settled by what a serving can hold (5 the floor for
  sodium, potassium and calcium on a dish); a "1.200 mg" of cholesterol
  dropped, not read as 1.2.
- Db10: `--resume` asks failed pages again.
- A read token's dry run reads at most 200 pages.

## Close-out

Closed 2026-12-03 (main `d20d941d`).

| PR   | What                                                                          |
| ---- | ----------------------------------------------------------------------------- |
| #434 | Skeleton: Roger's 58 answers and the roadmap                                  |
| #436 | 59c: the planner — leftovers to any meal, egg dinners, 2,000 kcal, Must chips |
| #435 | 59a: plain-name defaults, the label follows the pick, Compare options         |
| #437 | 59b: verified page-label writes, "1.200" and "<1 g", the backfill's apply     |

- **Reviews.** Each phase had a read-only review before merge; its
  blockers were fixed by a fresh finisher. 59c: 20 of 30 seeded plans met
  every day's targets → 30 of 30 (multi-start, Dc8), and a scorer hole.
  59a: a Select's swallowed failure. 59b: a one-recipe page's label could
  reach every recipe citing that page (Db6), the memo ignored the query,
  "12.500 kcal" read as 12.5 (Db7), and a local `--apply` could write the
  real repo through the symlink.
- **Workstation:** updated to `d20d941d` through the heavy slot
  (`BUILT_FROM` matches, `/api/health` 200). Not deployed to the Pi
  (Roger's); no `indexVersion` change, so no reindex.
- **The backfill (c04):** run on the real repo through the running editor,
  271 page labels in 11 commits that changed only `nutrition` (59b's "The
  run").
- **Claude cases** (claude-sonnet-5, after 59c, scratch clone `e9f34a56`
  clean after each): w, w2–w7 and x, 8 of 8, $0.08 in all.
- **qwen w03** (qwen3.5:9b, think off, 12,288, main `d20d941d`, scratch
  clone `e9f34a56` clean after every run; the transcription session's window, 2026-12-03
  18:37–18:52 UTC, then "done, unloaded"): **10 of 11**, plus k twice more.

  | Case | Runs | Passed | Median |
  | ---- | ---- | ------ | ------ |
  | v    | 2    | 2      | 33 s   |
  | e    | 1    | 1      | 60 s   |
  | j    | 1    | 1      | 54 s   |
  | k    | 3    | 0      | 26 s   |
  | g    | 1    | 1      | 41 s   |
  | h    | 1    | 1      | 69 s   |
  | s    | 1    | 1      | 93 s   |
  | t    | 1    | 1      | 40 s   |
  | w6   | 1    | 1      | 8.1 s  |
  | w7   | 1    | 1      | 5.1 s  |
  - **k (the croquettes) is not a 59 regression.** Every run held three
    picks, one of them Bird's Thanksgiving Leftover Croquettes (food.com),
    which has no potato; the answer says it misses "potatoes". The three
    wishes ("bechamel or roux gravy", "potatoes", "saltine crumbs
    coating") are nice, as the constraints were before 58d, and a nice
    wish has always let a partial fit fill the count. k passed when search
    found enough potato croquettes (56: 2/2) and failed when it didn't
    (53's rerun; 55: 1/2, a ham croqueta). So it is a question for Roger
    (confirm k01): should an ingredient the ask says to _use_ be a must,
    so the answer says "2 of 3", as a follow-up's own wish is (57e)?

**Confirm page:** https://claude.ai/artifact/4fEcLF9QEC1vUTcpLuyGCb (21
rows; four ask a question: a dinners-only plan's share of the default,
whole-batch page labels, retrying the 52 refused pages, and k01 above).

**Roger's answers (2026-12-04):** all 21 OK. Notes on a03 ("allow for
overriding weights with variants") and c01 ("should be able to configure
it"); yes to c04 (a dinners-only plan's 600–800 kcal a dinner) and k01
("ones that use X" is a must); b05 and b06 stay as built. Built in epic 60
(`agent-epic-60.md`).

**Roger's steps:** the Pi deploy when he likes (`pnpm deploy:pi`); nothing
else.
