# Epic 58 — Nutrition, whole-day plans, wishes as chips

> **This is the durable source of truth for epic 58.** Read it before
> touching nutrition (`common/util/nutrition*.ts`, `conversions/nutrition.json`,
> the recipe page's Nutrition panel, the edit page's Add nutrition), meal
> plans with days and meals (group items' `day` / `meal` / `portions` /
> `cook` / `from`, `controller/agent/intents/plan.ts`'s days mode), or the
> curator's wishes (`controller/agent/wishes.ts`, `src/curator/WishChips.tsx`).
> The orchestrator updates the roadmap **Status** column and the **Now**
> line. Workers add their phase's **Results** and **Traps** under their own
> headings, with decision amendments numbered by phase letter (`Da1`,
> `Dd1`…). Background: `agent-epic-51.md` (51f, gram conversions: the seed,
> the bank, ≈ Model marks, the `grams` job; and intents as plans),
> `agent-epic-57.md` (57d/57e, online follow-ups and their wishes),
> `agent-epic-43.md` (43p1, the meal plan's Plan / Cook modes).

Status vocabulary: ✅ done · 🟡 next / in progress · ⏸️ deferred · ⤴️ superseded · 📝 proposed.

**Now:** started 2026-12-02 (evening). 58a and 58d run first, in parallel.

## Context

Roger, 2026-12-02, after answering epic 57's confirm page (all 14 OK):

> "Let's also plan some overnight work. Maybe we add better nutrition
> support with bank and AI fill-in similar to grams on ingredients, and then
> also let that drive a weekly (or other) plan with nutrition wishes?"

> "Grab more recipes if needed, also the plans should be flexible enough to
> handle alternate meal plans (e.g. "I skip breakfast" or "no snacks") also
> should be able to support explicitly asking for multi-day meals and maybe
> even component cooking (e.g. plan out a chili and use that in multiple
> dishes and/or as a main with different sides) - flexibility is important!"

And his note on 57's d01: "Maybe we put "wishes" as a defined construct
that the user can fill and model can propose changes to, such that we can
adapt to flexible language but let the user know what the result is
clearly?"

His answers to three scoping questions the same evening:

| Question                         | Answer                    |
| -------------------------------- | ------------------------- |
| Which nutrients per serving?     | The full label            |
| What a weekly plan covers        | Whole days, daily targets |
| What the curator shows of wishes | Editable wish chips       |

**Where things stood** (real repo, read only, 2026-12-02):

- 1,016 recipes with 10,833 ingredient lines. 84 lines store grams.
- 585 recipes have a `recipeYield` (201 of them drinks).
- Tags: breakfast 64, main 186, snack 45, side 68, salad 76, soup 47, sandwich 21. There is no lunch or dinner tag.
- `yieldReading` (`intents/text.ts`) doesn't strip `<Multiplyable>` markup, so the plan can't scale a recipe whose yield carries it.
- Meal plan items carry no day: days are free-text labels ("Mon · Dinner", `common/util/planPage.ts`).
- Wishes are strings, used only by online follow-ups, and have no UI.

## Roadmap

| Phase | Branch                    | Size | Status | What                                                                                                    |
| ----- | ------------------------- | ---- | ------ | ------------------------------------------------------------------------------------------------------- |
| 58a   | `agent/58a-nutrition`     | L    | 🟡     | The nutrition core: a USDA seed, the bank, a line's grams, a recipe's label per serving, servings.      |
| 58d   | `agent/58d-wishes`        | L    | 🟡     | Wishes as a construct: the `Wish` type, chips on /curator, Run again, proposed changes from follow-ups. |
| 58b   | `agent/58b-nutrition-ui`  | L    | 📝     | The recipe page's Nutrition panel, the edit page's Add nutrition (bank → model), Settings, CLI, route.  |
| 58e1  | `agent/58e1-days`         | XL   | 📝     | Whole-day plans: days and meal slots, cooks and portions, leftovers, components, daily targets.         |
| 58e2  | `agent/58e2-plan-curator` | L    | 📝     | The plan's day grid on /curator, plan follow-ups that rerun the plan, Settings › My days.               |
| 58c   | `agent/58c-page-label`    | S    | 📝     | Imports keep the page's own nutrition label; a backfill report.                                         |
| 58f   | (curator runs)            | —    | 📝     | Content: fill the plan's gaps (breakfasts, lunches, snacks) through /curator.                           |
| w03   | —                         | —    | 📝     | Curator cases on qwen3.5:9b after the curator merges.                                                   |

Order: **58a ∥ 58d** → **58b ∥ 58e1** → **58e2** → **58f**, w03 and the
close-out. **58c** takes any free slot.

## Decisions

- **D1 — nutrition is computed when shown, never stored in a recipe's
  text.**
  - Per serving: each line's grams, in order:
    1. stored grams;
    2. volume through the grams bank;
    3. weight units converted;
    4. a count through a per-piece weight.
  - Times nutrients per 100 g from the nutrition bank (seed + yours), divided by servings.
- **D2 — the full label:** calories, fat, saturated fat, cholesterol, sodium, carbohydrate, fiber, total sugars, added sugars, protein, potassium, calcium, iron.
  - Added sugars aren't in the USDA data. They are worked out in code: a line whose key is a sweetener (sugar, brown sugar, honey, maple syrup, molasses, corn syrup, agave…) counts as added, and the panel says so.
- **D3 — honest coverage.**
  - A panel always says what it counted: "From 11 of 13 lines; not counted: 1 bay leaf (no grams), saffron (not in the bank)".
  - As-needed lines (salt to taste) are named, not counted.
- **D4 — servings.**
  - From `recipeYield`, read with its markup stripped.
  - With none: "≈ N servings", estimated in code from total calories and the course (main ~550 kcal, side ~200, breakfast ~400, snack ~200, dessert ~300, soup ~300). It is marked and never stored unasked; the edit page can keep it as `recipeYield`.
- **D5 — the seed is USDA FoodData Central SR Legacy** (public domain): nutrients per 100 g and portion weights ("1 large = 50 g").
  - Built by a script into a committed JSON file. The CSV itself is not committed.
- **D6 — the bank** is `conversions/nutrition.json` in the content repo, laid over the seed and keyed like the grams bank (`gramsKeyOf`).
  - Written only by a click: Keep / Save to the bank on the edit page, or Settings. One commit each.
- **D7 — model fill-ins** (qwen3.5:9b by default, Claude as fallback):
  - Per-100 g nutrients for a missing ingredient, and a per-piece weight for a counted line.
  - Checked in code: macros agree with energy within 20%, a plausible range per nutrient, ≤ 900 kcal per 100 g.
  - Marked "≈ Model" until kept.
- **D8 — a plan is cooks and meals, not a fixed grid.**
  - A plan has days, and each day has meal slots.
    - Slots default to breakfast, lunch, dinner, snack; the ask changes them ("I skip breakfast", "no snacks", "two meals a day", "brunch on weekends").
    - Your default days are a setting (58e2).
  - **A cook** is a recipe made once for N portions.
  - **A meal** eats portions of one or more cooks. That covers:
    - multi-day meals (chili Sunday, leftovers Monday lunch);
    - component cooking (a big chili: a main with cornbread one night, chili mac another; a dish uses a component when its ingredients name or link it);
    - a main with different sides.
  - Each day's nutrition counts the portions eaten that day.
- **D9 — targets are wishes.**
  - Daily targets (a calorie range, protein at least, sodium at most, fiber at least, saturated fat and added sugars at most) and per-meal limits.
  - A shortfall is said, never hidden ("Only 5 breakfasts fit ≥ 25 g protein, so Thu and Fri repeat the egg bites").
- **D10 — group items gain optional `day` (1-based), `meal`, `portions`, `cook` (an id this item makes) and `from` (the cook it eats from).**
  - Labels are still written ("Mon · Dinner"), so every existing page keeps working.
  - `group_create`'s schema accepts the fields. No new MCP tool (59 / 45 stay).
- **D11 — wishes are a construct.**
  - Shape: `Wish {id, text, kind: "must" | "nice", about, value?, by: "ask" | "you" | "follow-up", state?: "proposed"}`.
  - Read from the ask (the model reads, code settles) and shown as chips on /curator for online and plan runs.
  - The person edits, adds, removes, or flips must ↔ nice, then Run again. A run given chips uses them as written, without re-reading the words.
  - A follow-up's changes show as proposed chips (added, dropped, changed).
  - 57e's string wishes become Wish objects, and old runs still read.
- **D12 — every held write stays held until a click** (56's D2), the nutrition bank included.

## 58a — The nutrition core

Scope: plan phase 1. A pure-code phase with unit tests.

- `scripts/build-nutrition-seed.ts` and the committed seed.
- `nutritionBank.ts`, a line's grams (`lineGrams`), `recipeNutrition` and added sugars.
- The `yieldReading` markup fix and one `servingsOf`.
- `setNutrition` / `resetNutrition`.
- A read-only coverage script run on the real repo, with its numbers recorded here.

### Results

Branch `agent/58a-nutrition`. Pure code and unit tests; no UI, no MCP tool,
no job kind, no schema change.

**What landed** (paths under `websites/recipe-website/`):

- **The seed** — `common/util/nutritionSeed.json`, built by
  `editor/scripts/build-nutrition-seed.ts <SR Legacy CSV dir>` from USDA
  FoodData Central's SR Legacy CSV (April 2018, public domain; downloaded to
  scratch, never committed).
  - **401 foods, 757 keys, 126.6 KB.** One line a food and one a key
    (`.prettierignore` keeps it that way), so a rebuild's diff says what
    moved.
  - Which row each key is: the curated `common/util/nutritionSeedMap.ts`, a
    note on every non-obvious pick.
  - Per 100 g: the 12 label nutrients (kcal, g, mg), plus `alcohol` where
    there is some.
  - `each`: piece weights from `food_portion` ("1 large", "3 cloves = 9 g",
    "stalk, medium").
  - `cup`: USDA's grams in a cup.
  - `none`: the nutrients SR Legacy leaves blank, counted as 0 (sugars 38
    foods, cholesterol 11, fibre 6, saturated fat 3, potassium 1).
- **The bank** — `common/util/nutritionBank.ts`:
  - `NUTRITION_BANK_FILE = "conversions/nutrition.json"`;
  - `readNutritionBankText` (bad JSON or bad entries named, good entries kept);
  - `nutritionTableOf` (the seed, with yours laid over it: built-in / yours /
    changed);
  - `nutritionOf` (by `gramsKeyOf`, then loosely, Da3);
  - `checkNutrients` / `checkEach` (D7).
- **A line's grams** — `common/util/lineGrams.ts`: `lineGrams(stored,
gramsTable, nutritionTable)` →
  - `{grams, how: stored | volume | weight | each, why}`, or
  - `{status: as-needed | no-amount | no-weight | heading}`.
- **The label** — `common/util/nutrition.ts`: `recipeNutrition(recipe,
{grams, nutrition})` →
  - `total` and `perServing`, rounded as a label;
  - `exact`, unrounded, for 58e1;
  - `servings`, `lines` (each with its status, grams, how and why) and
    `coverage {counted, of, byWeight}`;
  - `addedSugars.keys`.
  - Also `isSweetenerKey` and `roundLabel`.
- **Servings** — `common/util/servings.ts`:
  - `yieldReading` / `yieldCount` / `WHOLE_SERVINGS` / `PAN_SERVINGS` moved
    here from `intents/text.ts`, which re-exports them.
  - It now strips a stored yield's markup first: `<Multiplyable
baseNumber="6" /> servings` is 6, so the plan intent scales those
    recipes (the bug the brief named).
  - New `servingsOf(recipe, totalKcal?)` (D4).
- **The editor** — `editor/controller/curation/conversions.ts`:
  - `readNutritionBankChecked` / `readNutritionBank`, and `setNutrition(ctx,
{name, per100g, each?, from})` / `resetNutrition(ctx, key)`, mirroring
    grams: write lock, atomic write, one commit each.
  - The commits: "Add nutrition: gochujang, 195 kcal per 100 g", "Update
    nutrition: tahini, 595 → 600 kcal per 100 g", "Reset nutrition: tahini,
    back to the built-in 595 kcal per 100 g", "Remove nutrition: …".
  - A seed key counts as an update, as grams' does.
- **Server and export reader** — `common/controller/data/readNutritionBank.ts`.
- **The coverage script** — `editor/scripts/nutrition-coverage.ts
--content-dir <dir> [--json] [--top N]`. Read-only; it opens no index.

**Decisions** (amendments to D1–D7):

- **Da1 — the seed's file holds foods once, keyed by FDC id, and a `keys`
  map points at them** (the brief sketched one row per key). Many keys share
  a food: 757 keys, 401 foods. The loader gives the per-key view.
- **Da2 — a few house things USDA has no row for are mixes of rows by
  weight.**
  - Simple syrup (and elderflower, ginger and cucumber syrup) is sugar and
    water 1:1 by volume. Honey syrup is honey and water.
  - Cinnamon sugar, Italian seasoning, and a 100% sourdough starter.
- **Da3 — a line the bank lacks is tried loosely, and says so (`loose`).**
  - First its shopping name key (no preparation words).
  - Then that key less leading colour, size or "fresh"-type words: "1 sweet
    onion" is onion, "2 baby potatoes" is potato, "brown rice" is rice.
- **Da4 — a linked line (38d's sub-recipe form) is `linked`: named, not
  counted.** Its nutrients are the linked recipe's. 58b may choose to fold
  them in; this phase doesn't.
  - Other options' lines (45e) and `OR:` lines are `choice-skipped`.
- **Da5 — a volume line the grams bank can't weigh uses USDA's own cup
  weight** (`cup` in the seed: "1 cup", else a tablespoon × 16, a fluid
  ounce × 8 or a teaspoon × 48). Its why says "(USDA)".
  - 1,670 counted lines go this way: broth, juices, spices…
  - The grams bank still wins where it has a density.
  - A whipped cup is skipped (review fix): heavy cream's first USDA cup is
    "cup, whipped" at 120 g, now the spoons' 240 g. Rebuilt from the CSV, it
    is the only food that changed: keys `cream`, `creme fraiche`, `heavy
cream`, `whipping cream` (cup 120 → 240). Chopped, sliced and packed
    cups stay: I tried skipping them and walnuts (117 → 80), brown sugar
    (220 → 145), carrots, pecans and others moved the wrong way, since
    "1 cup chopped walnuts" is what the key means.
- **Da6 — a container with its size written ("1 (15-ounce) can") weighs its
  count × that size** (`how: weight`). A container without one goes by the
  food's `each[unit]` ("3 cloves", "2 sticks", "3 slices").
  - Canned beans are USDA's "solids and liquids", so a can's printed net
    weight is the right weight for them.
  - Grams or millilitres between the count and the container word ("2
    (400 g) cans", "2 x 400g tins", "3 (100 g) bars") are one container's
    size, so the line is the count times it (**Da12**, review fix); they
    were read as the line's total (400, not 800). The house form after the unit
    (`2 cups (<M 400/>g) sugar`, `2 eggs (<M/>g)`) is still the line's total.
  - A millilitre size ("1 (750 ml) bottle wine") counts one gram a
    millilitre, density 1: right for wine and milk, a few percent off for
    syrups.
- **Da7 — a count with no size word is the food's usual size, else medium,
  else its first whole piece.**
  - Eggs (and yolks and whites) are large, as US recipes mean them; the
    brief's default was medium.
  - A word the food has a weight for also counts: "juice of 1 lemon" is
    `lemon` (48 g of juice), and "2 chicken breasts" is `breast`.
  - A few house piece weights USDA lacks are in the map, each marked an
    estimate: a bay leaf 0.2 g, a cinnamon stick 2.6 g, a lime wedge 8 g,
    one lemon's or orange's zest, a head of garlic, a celery rib, a
    boneless breast half, a medium shallot, butternut and spaghetti squash.
- **Da11 — a range counts at its low end, as a yield does.** "2-3 eggs" is 2
  (it was 3). `parseAmount` keeps its high end for shopping, which must buy
  enough, so `lineGrams` scales the parts by low over high. Why not the
  midpoint: a label that leans low is the honest side for a range, and one
  rule for yields and ingredients is easier to explain. Roger to confirm.
- **Da13 — only the name picks a piece weight.** The words after the first
  comma, " - " or bracket ("cut into wedges", "sliced into slices") never do,
  and a part word (wedge, slice, ring, strip, sprig, leaf) weighs only as
  the line's unit or its last word ("1 lime wedge" is 8 g; "2 limes, cut into
  wedges" is 134 g, not 16).
- **Da14 — a bracketed weight after a volume wins.** "1 cup (6 oz) shredded
  cheddar" is 170 g, not 113 by the density, as "weight anywhere wins" said
  (`how: weight`). The bracket is the whole line's, not per cup.
- **Da8 — servings with no yield** are worked out from the course (D4's
  table), with these choices:
  - The first course tag in the order dessert, breakfast, snack, soup,
    bread, sauce, pizza, side, salad (as a side), sandwich (as a main),
    main wins. With none, the recipe is taken as a main.
  - Bread, sauce and pizza are epic 33's other course terms (review fix):
    bread ~200 a serving (a serving is a slice, homemade and buttered, ~150
    kcal bare), sauce ~80 (a ladle or a few tablespoons), pizza ~600 (two
    big slices or a small whole pie). Banana bread is still a dessert.
  - A drink whose yield counts no drinks ("1 pitcher") is ~150 kcal a drink.
  - With no calories to go by, it is 1 serving, marked ≈.
- **Da9 — the checks (D7), concretely:**
  - Energy within 20% of the _stated_ kcal, of 4·protein + 4·(carbohydrate − fibre) + 2·fibre +
    9·fat + 7·alcohol, or within 10 kcal for near-zero foods. Fibre at 2
    kcal is the label convention; without it spices fail.
  - Ranges per nutrient (`NUTRIENT_MAX`), kcal ≤ 900, none negative.
  - Saturated fat ≤ fat; sugars and fibre ≤ carbohydrate + 0.5 g.
  - Macros ≤ 100 g.
  - The seed builder caps USDA's sugars and fibre at the carbohydrate
    (buttermilk's 5.4 g of 4.8 g).
  - The check divides by the stated kcal, not the larger of the two (review
    fix): macros 25% over the label used to pass. Fibre stays at 2 kcal a
    gram, alcohol 7, and the 10 kcal allowance.
  - Seed rows outside the energy check, by nature, 14 of 401: vinegars
    (acetic acid), cocoa, oat and wheat bran, allspice, ground cloves, dried
    dill weed, baking powder, limes. Cloves and dill weed are new with the
    stricter check; the other 12 are the old list less none. Lard's 902 kcal
    is USDA's own, over D7's 900 for an entry.
- **Da10 — added sugars:** a key naming a sugar or a syrup ("granulated
  sugar", "maple syrup", "simple syrup", "cinnamon sugar"), plus honey,
  molasses, agave and grenadine. Never "sugar snap pea". Jam and sweetened
  condensed milk are left out.

**Keys.** All of the 50 most-used keys are in, and all of the top 100.

| Top N most-used keys | Mapped |
| -------------------- | ------ |
| 50                   | 50     |
| 100                  | 100    |
| 200                  | 194    |
| 500                  | 473    |
| 600                  | 506    |

- 82.5% of all ingredient lines key to a mapped key.
- Every grams-chart key is in but seven SR Legacy has nothing close to:
  blueberry juice, coconut flour, cookie butter, guava paste, lemon curd,
  mascarpone, matcha.
- The frequency list was counted read-only from the real repo (2,143
  distinct keys over 10,336 lines). Only the derived keys are committed:
  the map, and the top 50 in `test/nutritionSeed.test.ts`.
- A second batch, after the first coverage run, added the heaviest gaps by
  weight: mains (wings, brisket, tenderloin, pork belly, cod, salmon,
  tofu…) and sides.

**Coverage on the real repo** (`nutrition-coverage.ts`, read-only,
2026-12-02, rerun after the review fixes below; 753 recipes that are not drinks; 263 drinks left out):

| By weight (counted lines' share of the grams known) | Recipes | Share |
| --------------------------------------------------- | ------- | ----- |
| Full                                                | 482     | 64.0% |
| At least 80%                                        | 123     | 16.3% |
| Under 80%                                           | 142     | 18.9% |
| Nothing counted                                     | 6       | 0.8%  |

- Every line counted (as-needed and linked lines aside): 233 recipes
  (30.9%).
- Lines (9,589):

  | Status         | Lines | Share |
  | -------------- | ----- | ----- |
  | counted        | 7,159 | 74.7% |
  | no-grams       | 782   | 8.2%  |
  | as-needed      | 726   | 7.6%  |
  | heading        | 467   | 4.9%  |
  | not-in-bank    | 414   | 4.3%  |
  | choice-skipped | 29    | 0.3%  |
  | linked         | 12    | 0.1%  |

- Counted lines, by how their grams were found:
  - stored, 2,362;
  - the grams bank, 1,848;
  - USDA's cup, 1,669;
  - per piece, 978;
  - weight, 302.
- No grams: 763 with no way to weigh them, and 19 with no amount the reader
  can read.
  - Most of the no-way lines are keys the bank lacks, a long tail.
  - Others are herb sprigs, bunches, heads and handfuls.
- The top keys not in the bank are a long tail: mirin 13 lines, garam masala
  5, vanilla bean 5, dashi 4, gochujang 4, sambal oelek 3, msg 3, then 2
  each. By weight the gaps are oxtail and soup bones, "cooked beans", odd
  cuts, and unparseable keys ("inch thick apple slice", "total yield").
- Servings:
  - 265 read from the yield;
  - 12 a whole item's estimate;
  - 476 worked out from calories (D4's ≈).

  Many yields don't read ("1 pot", "about 4 cups").

- The median is 292 kcal a serving (recipes with any line counted).
- Run time: ~7 s for the whole repo.

**Review fixes** (seven, each with a unit test in `test/nutrition*.test.ts`
and a `tsx` check): the prep note picking a weight (Da13), a metric container
size read as the total (Da12), heavy cream's whipped cup (Da5), a bracketed
weight ignored (Da14), ranges (Da11), bread/sauce/pizza servings (Da8), and
the energy check against the stated kcal plus millilitre containers (Da9,
Da12). Effect on the real repo: stored lines 2,364 → 2,362, weight 298 →
302, median 309 → 292 kcal a serving.

**Gates.** None ran locally: MemAvailable was 1.0–1.9 GB all session, under
the worker contract's 6 GB floor. CI is the gate.

- The seed's own checks ran as small `tsx` checks of the pure functions,
  and every expectation in `test/nutrition*.test.ts` was checked the same
  way: `checkNutrients` over all 401 foods, the rekey of every map key, the
  fixture recipe's lines and totals, servings, and the bank's messages.
- New tests:
  - `test/nutritionSeed.test.ts`: the seed against its map, the top 50,
    the grams chart, sane values, energy outliers named.
  - `test/nutrition.test.ts`: `lineGrams` per path, `nutritionOf`, a
    fixture with a choice, as-needed, linked, not-in-bank and counted egg
    and weight lines, rounding, servings, the `yieldReading` markup fix.
  - `test/nutritionBankWrites.test.ts`: the checks, the file read, and
    set/reset in a scratch git repo. F30: reading creates nothing.

**Roger to confirm:**

- **Generic names.** "butter" is salted, "milk" whole, "ground beef" 80/20,
  "cream" heavy, "bell pepper" red, "chocolate" semisweet, a chicken breast
  a boneless half (174 g).
- **Eggs count as large** when the line gives no size (the brief said
  medium).
- **Spirits.** Tequila, gin and pisco are taken as 80-proof vodka, cognac as
  86-proof whiskey, and the sweet liqueurs as crème de menthe.
- **Linked lines aren't counted** (Da4).

### Traps (58a)

- **The SR Legacy CSV is 6 MB zipped.** Download it to scratch. The builder
  reads only the rows the map names (`food.csv`, `food_nutrient.csv`,
  `food_portion.csv`) and takes ~5 s.
- **`gramsKeyOf` folds a few keys.** "whole milk" is milk, "whipping cream"
  heavy cream, "brussels sprout" brussel sprout, and a curly-apostrophe
  "confectioners’ sugar" keys differently from a straight one. The seed test
  re-keys every map key as `1 cup <key>`, so a key no typed line reaches
  fails it.
- **Prettier expands the seed JSON to 8,500 lines.** It is in
  `.prettierignore`; rebuild it with the script, never format it.

## 58d — Wishes as chips (57 d01)

Scope: plan phase 2.

- The `Wish` type, its readers and merge, and the migration from string wishes.
- The online intent and its follow-ups on Wish objects.
- `spec.wishes` on `/api/agent`.
- `WishChips` on /curator, with Run again and proposed chips.
- Online result cards that show each wish's meets and misses.

### Results

**Built** (branch `agent/58d-wishes`):

- **The construct** (`controller/agent/wishes.ts`, pure, the page imports
  it too). `Wish {id, text, kind: must | nice, about, value?, by: ask |
you | follow-up, state?: proposed-add | proposed-drop | proposed-change,
was?}` and its enums; `WISHES_MAX` 12, `WISH_TEXT_MAX` 80.
  - `readWish` reads `about` and `value` in code (Dd2): nutrients (the
    full label, `WISH_NUTRIENTS`), diets, meal slots, leftovers,
    components, days, counts, courses, ingredients, else `other`.
  - `readWishes` (the model's words as objects), `wishesFromStrings` and
    `outcomeWishes` (the migration), `activeWishes`, `mustTexts`,
    `mergeWishes` (a follow-up's proposals, Dd3), `checkWishes` (Dd5) and
    `wishFromFlag` (the CLI).
- **The online intent on Wish objects** (`intents/online.ts`).
  - `OnlineOutcome.wishes` is `Wish[]`: every wish the run used and, on a
    follow-up, the earlier ones it dropped. `wishesGiven` marks a run given
    its wishes. `constraints` stays (the criteria's words).
  - A first search reads its wishes as nice. A follow-up's are settled by
    57d/57e's `mergeFollowRead`, then set beside the earlier objects by
    `mergeWishes`. `fitsWishes` binds every must wish, a first search's
    too when it was given one (Dd1).
  - `onlineChain` carries the newest run's objects as `read.wishList`
    (Dd9). An outcome from before 58d is read from its words.
- **`spec.wishes`** (Dd4, Dd5): `POST /api/agent` and `startAgentRun` take
  `wishes` with `intent: "online"` (a follow-up's too), checked by
  `checkWishes`, stored on the job's spec and passed to the plan
  (`IntentRunOptions.wishes`). The run uses them as written: the read
  still settles the dish and the count, its constraints are dropped. An
  ask given wishes is never split into parts.
- **The CLI**: `recipes agent --wish "must: no dairy" --wish "nice: under
30 minutes"` (repeatable; bare words are must) implies `--intent online`
  and refuses another intent; `--remote` sends them to the editor.
- **`/curator`** (`src/curator/WishChips.tsx`, in `RunView` above an
  online run's cards; built to take 58e2's plan card).
  - A labelled list of chips. Each has its words, a **Must** toggle
    (`aria-pressed`; not pressed is nice to have), Edit (an inline field:
    Enter or Save keeps it, Escape or Cancel leaves it) and Remove.
  - Then **Add a wish** (must by default; its own toggle) and **Run again
    with these wishes**, enabled once something changed, with Reset.
  - A follow-up's proposals are marked "added by your follow-up",
    "dropped by your follow-up" (struck through) or "changed by your
    follow-up" (was → now), each with its way back (Take it out, Keep it,
    Change it back), and "Undo the follow-up's changes" for all of them.
  - Focus goes to the field when an edit opens and back to its Edit when
    it closes, to the next chip after a remove, and to the field when
    adding. Each move is a counter and an effect after React commits
    (55a), finding its target by id.
  - Run again (`CuratorApp.runAgain`, Dd6) starts the same ask with
    `intent: "online"` and the wishes. A refusal shows on the chips of
    the run it came from.
  - The cards' "Meets …; misses …" line (53e's `meetsWords`) is
    unchanged: it is the judge's verdict on the run's wishes.
- **The answer** names a must wish the run was given as "what you marked
  must" ("**Left out: misses what you marked must**"). A follow-up's
  words keep 57e's "what your follow-up asks" (Dd7).

**Decisions**

- **Dd1 — Must or nice, by where a wish came from.** Today's behaviour,
  kept: a first search's wishes, read from its words, are **nice**
  (weighed; a close pick is offered, marked: 53e). A follow-up's own
  (57e's `added`) are **must**, and so is an earlier follow-up's carried
  on (De6). An earlier nice wish stays nice. A chip's kind is the
  person's, and a must chip binds a first search too: a page that misses
  it is left out, and fewer (or none) is said, as 57e does for a
  follow-up. A wish for variety is always nice (no one page meets it).
- **Dd2 — Code reads a wish, not the client.** `about` and `value` are
  read from the words by `readWish`, wherever a wish comes from: the
  model, a chip or the CLI. A client's `about` and `value` are checked
  for shape, then read again. `value` is `{op, amount?, upTo?, unit?,
nutrient?, item?}`: the brief's shape plus `upTo` (between's upper
  number) and `item` (what it is about: "dairy", "breakfast",
  "potatoes"), for 58e1's planner. Nutrient ids are `kcal`, `fat`,
  `satFat`, `cholesterol`, `sodium`, `carbs`, `fiber`, `sugar`,
  `addedSugar`, `protein`, `potassium`, `calcium` and `iron`. Online
  ignores `about`; the judge gets the words.
- **Dd3 — A follow-up's changes are proposals the run used.**
  `mergeWishes` works on what `mergeFollowRead` settled (57d's Dd4,
  57e's De1 and De6):
  - a wish the follow-up added is `proposed-add`;
  - an earlier one the run no longer uses ("… instead", a new dish, the
    6-wish cap) is `proposed-drop`, listed last;
  - a wish that rewords an earlier one (the same words but for framing:
    "uses potatoes" for "includes potatoes") is `proposed-change` with
    the earlier words as `was`. It replaces them: the run uses the new
    words alone, where 57e weighed both.
    "Dairy is fine now" is still not read as a drop (57d's Dd4, Roger's
    d01): "no dairy" stays, and its chip is now where to remove it.
- **Dd4 — A run given wishes uses them as written.** `spec.wishes`
  (with `intent: "online"` only, else 400; a job given them otherwise
  ignores them and says so in its log) skips every reading of wishes.
  The same read call still runs for the dish and the count, and its
  constraints are dropped. An empty list means no wishes at all. Such an
  ask is one search, never split into parts (57a).
- **Dd5 — `checkWishes`, never trusting the client.** A list of at most 12. Each wish is an object of known keys with `text` (1–80 characters
  once whitespace is collapsed, no control characters) and `kind`; `by`,
  `about`, `value`, `state`, `id` and `was` must have known shapes when
  sent. A `proposed-drop` is left out, other marks are cleared, a
  repeated wish (folded words) goes, and ids are made unique. A bad list
  is `usage`, 400, naming the wish and why.
- **Dd6 — Run again is a new run of the same ask, not a follow-up of the
  run shown.** Changing a wish and running again should be able to bring
  back a page the person saw. For a first search it is a new ask on the
  run's model. For a follow-up it is a follow-up of the run _that_ one
  followed, with the follow-up's own words (so the conversation's
  earlier picks stay left out, 57d's Dd5). It keeps the run's newer web
  tools. Nothing is written until a click (D12).
- **Dd7 — How a must miss is said.** A follow-up read from its words
  keeps 57e's wording ("what your follow-up asks"). A run given its
  wishes says "what you marked must".
- **Dd8 — Chips on every online result**, also with no wishes ("None:
  each pick was judged by the dish alone." and Add a wish), so a wish can
  be added to any search. This moves `curator-online-cards-e2e.png`.
- **Dd9 — The chain carries objects.** `onlineChain` reads the newest
  outcome's wishes (none dropped, no marks) as `read.wishList`, and, for
  a 58d outcome, their words as `read.constraints`, a wish for variety
  included (it was dropped before, and would now show as dropped).
  Older outcomes are read as before, bounded 12 × 80 (was 6 × 60).
- **Review fixes** (a new commit after the first review):
  - a chip's id is one past the highest `you-N` in the draft (a Run again
    remounts the chips, and a counter from 0 repeated `you-1`);
    `checkWishes` already re-ids duplicates;
  - `checkWishes` with `keepStates` (a stored outcome read back) takes up
    to 2 × `WISHES_MAX`: a follow-up's outcome keeps its dropped
    proposals, so 6 used + 7 dropped is 13 and was read as none; a
    client's list stays at 12;
  - Reset closes the add form and clears a refused Run again's error
    (`onResetError`); undoing the follow-up's changes focuses Add a wish
    when there is no Run button;
  - an online outcome now stores `wishes: []` when the run used none (all
    framing), so `outcomeWishes` no longer falls back to its `constraints`
    as nice chips; before 58d an empty list was never stored.
- **Roger to confirm:**
  - a must chip binds a first search too (fewer or none said rather than
    a pick that misses it);
  - a reworded wish replaces its earlier words, where 57e weighed both;
  - Run again is a new run of the ask (or of the follow-up after the run
    it followed), not a follow-up of the run on screen;
  - `--wish` with bare words is must.

**Tests** (stand-in model only):

- `test/curatorWishes.test.ts` (new):
  - `readWish` over nutrient phrases, diets, negatives, slots, days,
    counts, courses and ingredients;
  - `readWishes`, and `mergeWishes` over 57e's cases: an added wish, "…
    instead" dropping, "dairy is fine now" keeping, a rewording becoming
    a must change, De6's carried wish, a new dish;
  - `checkWishes`' sixteen refusals, its re-reading and marks;
  - the migration from words, and `--wish` through `agentCommand`.
- `test/curatorWishChips.test.tsx` (new, jsdom): the chips and their
  marks, editing with focus there and back, Escape, removing with focus
  to the next chip, adding, the ways back, Run again's payload, an old
  outcome's words as chips, and no wishes.
- `test/curatorOnlineFollow.test.ts`: 57e's assertions on
  `outcome.wishes` now read `mustTexts` and the marks. New end to end
  through `runAgentJob`:
  - a first search given wishes (no hickory from the read in any query
    or pick, a must binding, a nice missed and marked, the wording);
  - an empty list;
  - a follow-up's proposals under "instead";
  - a follow-up given wishes;
  - `startAgentRun` refusing wishes without `online`, or that fail
    `checkWishes`.
- `playwright/tests/curator-intents.spec.ts`, "58d: the wishes as chips"
  (a stubbed follow-up run): the marks, edit, keep, add with must off,
  axe twice, and Run again's `POST /api/agent` (route intercept) as
  `{prompt, runId: <the run it followed>, intent: "online", wishes,
hold}`.
- Case v and its scorer are unchanged: `agentMeasure.ts` and the cases
  read no `wishes`.

**Gates run locally:** none (D7: MemAvailable 1.6–1.8 GB). Prettier and
ESLint on the changed files. A `tsx` check of `readWish`, `mergeWishes`
(through `mergeFollowRead`), `checkWishes` and `outcomeWishes` printed
the values the tests pin. CI is the gate.

**Traps**

- `OnlineOutcome.wishes` changed shape (words → objects, and must only →
  all). Read it through `outcomeWishes` / `mustTexts`, never as strings.
- The React compiler's lint (`react-hooks/refs`) refuses a callback-ref
  factory that writes `ref.current` during render, so `WishChips` gives
  each focus target an id and the effect finds it with
  `document.getElementById`.
- A follow-up still caps its constraints at `FOLLOW_CONSTRAINTS_MAX` (6).
  A chip run with more wishes, followed up, shows the rest as dropped.

## 58b — Nutrition on the recipe and edit pages

Scope: plan phase 3.

- The Nutrition panel, including on the export as an opt-in.
- Add nutrition, bank → model, with Keep / Undo / Save to the bank and a servings estimate to keep.
- The `nutrition` job kind, `recipes nutrition`, `POST /api/recipe/<slug>/nutrition`, and Settings › Conversions › Nutrition.

### Results

Branch `agent/58b-nutrition-ui`. No recipe schema change, no MCP tool (59 /
45 stay), no `indexVersion` change.

**What landed** (paths under `websites/recipe-website/`):

- **The panel's data, on the server** — `common/util/nutritionPanel.ts`:
  - `nutritionPanelOf(recipe, tables)` / `panelOf(recipe, result)`: the 13
    rows in label order (saturated fat under fat; fibre, total sugars and
    added sugars under carbohydrate), per serving rounded as a label and
    the whole recipe unrounded for the scaler; the servings; the coverage
    line and what wasn't counted (D3); each line's story (grams, how, key,
    loose, house piece weight, source, status). None when no line counts.
  - `missingNutritionOf`: what the model could be asked, one ask a key
    (`nutrients`, `each` or `both`, with the piece word), and the lines
    nothing here counts (no amount; a volume with no grams a cup).
  - `withModelValues` / `modelEntryOf`: a model's values laid over the
    bank as ≈ (unsaved), and the entry a kept value saves.
- **Seed-free types** — `common/util/nutritionLabel.ts`
  (`NutritionPanelData`, `roundByUnit`). Client components import only it
  and `import type` from the bank's modules, so the 127 KB seed stays on
  the server. 58a's `roundLabel` now calls `roundByUnit`.
- **58a's label** — `NutritionTables.pending` (Db3) and each line's `from`.
- **The recipe page** — `common/components/View/Nutrition/` (`NutritionPanel`,
  `NutritionFacts`), last in the ingredients rail (`Ingredients`' new
  `footer`), on the editor and the export. `RecipeView` takes
  `nutritionBank`; both recipe pages read it (`readNutritionBankEntries`,
  the export at build, as Df6 reads the gram bank).
- **The edit page** — "Add nutrition" beside "Add grams":
  `common/components/Form/Ingredients/NutritionAddPanel.tsx`, its state and
  surface in `nutritionContext.tsx` (`NutritionProvider`, mounted above the
  form's keyed shell in `edit/form.tsx`), the actions in
  `edit/nutritionActions.ts` (preview, start, result, save to the bank).
- **The model step** — `editor/controller/llm/nutritionModel.ts`
  (`askNutrition`): one `chatJson` call per key, a JSON schema for what it
  lacks (the 12 label nutrients and alcohol per 100 g, `grams_each`, `why`),
  up to 8 reference rows (the bank's foods sharing a word, then flour,
  butter, egg and sugar), every answer through `checkNutrients` /
  `checkEach`. The `nutrition` job kind (spec, result, runner, label "look
  up nutrition for N ingredients of <slug>", the GPU line on a local model
  and none on Claude, listing, attention "nutrition lookup", /jobs' icon),
  on `editModelFor` as grams is (qwen3.5:9b on the workstation, Claude
  without a local model).
- **Settings › Conversions › Nutrition** — `NutritionEditor.tsx`, a second
  card: your entries (Yours / Changed (was N kcal), with their source),
  Reset / Remove, and Add (a name, the 12 values, optionally one piece's
  weight), checked by `setNutrition` on the server. `nutritionBankRows` in
  `conversions.ts`; `setNutritionAction` / `resetNutritionAction`.
- **CLI and route** — `recipes nutrition <slug> [--model]` (`--json` is the
  global flag) and `POST /api/recipe/<slug>/nutrition {model?}`, one seat
  (`controller/curation/nutritionRecipe.ts`). The label alone is
  read-scoped; `model` needs a write token. Never writes: with `model` the
  answers come back as `suggested`, with the label they would make
  (`withSuggested`, ≈).

**Decisions** (amendments, 58b):

- **Db1 — the panel is last in the ingredients rail**, under the list it
  counts. From `lg` the rail is sticky and scrolls itself (42c1), so an
  open label never pushes the steps down or out of reach; below `lg` it
  follows the ingredients. One DOM for every layout; print hides it.
- **Db2 — "opt-in like Show grams" is the reader's opt-in**: a `Nutrition`
  heading and a button that says the calories ("450 kcal a serving",
  `aria-expanded`), closed until the reader opens it, on the editor and
  the export alike (Df6: the bank reaches the export with no site switch).
  Open or closed (`recipe-nutrition-open`) and per serving or the whole
  recipe (`recipe-nutrition-view`) are kept in the browser and read after
  mount (U1). Not a `<summary>` with a heading in it: a summary is a
  button, and the heading is lost to a screen reader.
- **Db3 — ≈ Model marks only values not in the bank yet.** A bank entry is
  written only by a click (D6, D12), so `from: "model"` in the bank means
  the model's, kept: no ≈, and the details say "the model's, kept". 58a's
  line `estimate` (every `from: "model"`) is now `tables.pending`, the keys
  the edit page or the CLI lay in unsaved.
- **Db4 — where ≈ shows**: a per-serving value when the servings are worked
  out (D4) or any model value counts; a whole-recipe value only with a
  model value in it. The summary button carries the same ≈.
- **Db5 — alternatives count each set's first option** (58a), and the panel
  says so ("Counted with the first option of each choice"); it doesn't
  follow the reader's picks.
- **Db6 — linked lines stay not counted** (Da4), named "a linked recipe".
- **Db7 — the model is asked once a key**, for what the key lacks:
  nutrients (not in the bank), a piece's weight (in the bank, a counted
  line with no weight for it), or both. The piece word is the line's
  container ("bunch"), else the size it names, else `medium` — what
  `lineGrams` looks up. A `both` answer whose nutrients are refused makes
  no mark: a piece's weight with nothing to weigh it by counts nothing.
- **Db8 — "Save to the bank" writes the kept answer with `from: "model"`**
  for its nutrients. A piece's weight alone is saved with the bank's own
  nutrients and source (`usda:<id>`), its other piece weights merged in
  (an entry's `each` replaces the seed's whole, so they must be carried).
- **Db9 — the model's marks don't hold the recipe's Save**: they change no
  recipe text (grams' do). "Keep as the yield" writes `recipeYield` into
  the form — saved with Save, undoable on the panel until then. The Yield
  editor (Lexical) reads its value once, so the panel bumps its `key` to
  show what it wrote.
- **Db10 — the edit page's label is worked out on the server**
  (`nutritionPreviewAction`, 400 ms after the form rests), with the marked
  values laid in; they are checked again there (`checkNutrients`,
  `checkEach`) and a bad one is dropped, never laid.
- **Db11 — Settings lists your entries only.** The seed's 757 keys would
  ship to the browser; the recipe page's details and `recipes nutrition`
  show a built-in's values. Add with a name you have changes it (one
  commit, "Update nutrition: …"); there is no per-row edit.
- **Db12 — `recipes nutrition` has no `--dry-run`**: it never writes.
- **Db13 — coverage wording**: "From all N lines." when everything counted;
  "From 14 of 16 lines (97% by weight)." otherwise, the percent rounded
  down and left out when every gram it could find counted (salt to taste
  has no weight to share). No panel when no line counts.

**Gates.** Run locally through the heavy slot when memory allowed:
`pnpm --filter recipe-editor typecheck` and `pnpm --filter recipe-website
exec tsc --noEmit` clean; vitest on the six touched files (the four new
ones, `jobs.test.ts`, `nutrition.test.ts`) 100/100. The full vitest suite,
Playwright and the baselines are CI's. The tests' expected numbers came
from `tsx` runs of the pure functions (450 / 1,790 / 3,580 kcal for the
spec's cake).

- vitest: `test/nutritionPanel.test.ts` (the data, the asks, laid values),
  `test/nutritionModel.test.ts` (`askNutrition` on a stand-in: good,
  out-of-range, energy mismatch, null, failed call, shape, piece; the job
  kind), `test/nutritionRoute.test.ts` (the route's scopes, suggestions
  never written, the CLI's text and JSON), `test/nutritionActions.test.ts`
  (Settings' add / refuse / reset / remove; the edit page's preview and
  Save to the bank); `test/jobs.test.ts`' kind list.
- Playwright: `nutrition.spec.ts` (the panel per serving and scaled, the
  details, the choices kept on reload; Add nutrition with the stand-in
  model, Keep, Save to the bank, Keep as the yield; Settings add, refuse,
  remove; axe on each). The stand-in answers the new system prompt.
- Visual baselines: the edit form's (`edit-form-populated`,
  `edit-form-overwrite`, `markdown-source-mode`) gain the "Add nutrition"
  button, and the recipe pages' (`recipe-detail-signed-in`,
  `-signed-out`, `featured-recipe-detail-signed-in`) the closed panel
  (recipe-6's salt and water count: "≈ 0 kcal a serving"). Taken from
  CI's render.

**Review fixes (58b).**

- **A piece weight alone saves for the seed's odd rows.** 28 seed foods
  (lime and its wedge / juice / sliced forms, lard, cocoa, the vinegars,
  clove, baking powder) fail the energy check by nature (Da9's named
  exceptions), so "Save to the bank" of just a weight was refused when the
  built-in nutrients went back through `setNutrition`, and `readEntry`
  would have dropped the saved entry on the next read. `isBuiltInPer100g`
  (from `usda:*`, equal to `builtInNutritionOf(key)`) skips only the energy
  check in both; every range, fat-share and sum check stays, and anything a
  person or model supplies that differs is checked in full (tests: `lime`
  saves, a changed lime is refused).
- **The "drops one that doesn't add up" test could fail.** It used `salt`,
  which the form lists as "salt to taste" (never counted). It now drops a bad
  `gochujang` set (counted line stays uncounted, nothing laid) and counts it
  with a good one.
- **Over 30 ingredients, or a long line, no longer refuses the ask.** The
  panel asks the first 30 and says how many were left for a second ask; the
  server cuts a line's text instead of refusing.
- **The panel's heading is an h3**, under the Ingredients section's h2.
- **An odd recipe makes no panel** (`safeNutritionPanel` in the recipe
  view: logged once per slug) rather than breaking the page or the export
  build.

### Traps (58b)

- **A bank entry is checked again when read.** `readEntry` runs
  `checkNutrients`, so a saved row that fails is dropped silently; any
  exception to a check must be made on both the write and the read.
- **Lexical reads a controlled value once.** `form.setFieldValue` changes
  the posted value (the hidden input) but not what the editor shows; remount
  it (`key`) to show a value written from outside.
- **Keep the seed out of the browser.** A client component imports only
  `nutritionLabel.ts` and types (`import type`) from `nutritionBank.ts`,
  `nutritionPanel.ts` and `nutrition.ts`; a value import of any of those
  ships the seed.

**Roger to confirm:**

- **Closed by default** (Db2): the panel opens on a click and remembers it
  per browser. The other reading: open on the editor, opt-in on the export.
- **The first option of each choice** (Db5), not the reader's picks.
- **Linked lines** (Da4, Db6): fold in the linked recipe's label, scaled by
  the line's amount, or keep naming them?
- **A kept model value is saved as the model's** (Db8), shown as "the
  model's, kept" in Settings and the details, without ≈.

## 58e1 — Whole-day plans

Scope: plan phase 4.

- The group item fields and the plan page by day.
- The plan intent's days mode: the model reads wishes, and code picks candidates per slot, works out nutrition per portion and runs a deterministic planner (targets, variety, leftovers, components).
- One held `group_create`.
- Cases w, w2 and w3.

### Results

## 58e2 — The plan on /curator, and plan follow-ups

Scope: plan phase 5.

- The day grid with day totals against targets.
- Chips for targets and slots.
- A follow-up reruns the plan.
- Settings › My days.
- Cases w4 and w5.

### Results

## 58c — The page's own nutrition label

Scope: plan phase 6.

- A JSON-LD `NutritionInformation` kept as `nutrition` on an imported recipe and shown beside the computed panel.
- A backfill dry-run report.

### Results

Branch `agent/58c-page-label`. The data path, the import, the form, the
backfill report and the display ("From the source page" beside 58b's panel)
have landed.

**The display** (`nutritionPanel.ts` `pagePanelOf`, `View/Nutrition`):

- **Server side:** `panelOf` reads `recipe.nutrition` and adds `page` to the
  panel's data: the page's values by row key, its serving size, and the
  calorie comparison (`labelDifference` against the worked-out row, Dc6).
  Numbers and words only, so the seed stays out of the client bundle. A
  label with no value, or a recipe without one, adds nothing.
- **Per serving:** a "From the source page" column beside "Worked out" (a
  real `<thead>` with column headers; a nutrient the page didn't state is a
  dash read as "not stated"). Colours are tokens.
- **The whole recipe:** the page's numbers are per its serving, so that view
  hides the column and says so.
- **The serving size** and "read off the page when it was imported; not
  checked" sit under the table, in both views.
- **Differ:** calories more than 25% apart show "The page and the
  worked-out label differ." with both numbers, the gap, and (when the
  servings are D4's ≈) that this can account for it. Neither is preferred.
- **The closed button** keeps the worked-out calories ("450 kcal a
  serving"). The page's calories show only once the reader opens the panel.
- **Not done:** a recipe where no ingredient line counts still shows no
  panel, though it has a page label. A page-only panel is a small follow-up.
- **Tests:** `test/nutritionPanel.test.ts` (no label, values and serving
  size, within and past 25% both ways, no calories to compare, an empty
  label) and a Playwright check in `nutrition.spec.ts` that imports the
  fixtures' naan page (200 calories, "1 piece (70g)"), opens the panel,
  checks the column, the serving, the differ note against the displayed
  numbers, the whole-recipe line, and axe. Not run locally (memory); CI is
  the gate.

**What landed** (paths under `websites/recipe-website/`):

- **The reader:** `common/util/pageNutrition.ts`.
  - `readNutrientValue` reads schema.org strings in 58a's units: "250 kcal",
    "250 calories", "1046 kJ", "9 g", "320mg", "1,200 mg", "2,5 g", "0.4 g"
    of sodium (400 mg), and a bare number in the nutrient's own unit.
  - `pageNutritionOf` reads a JSON-LD `nutrition` block, or an array's first
    block that has a value. Ids are 58a's, plus `transFat` and `unsatFat`
    (pages state them; the worked-out label doesn't count them), and
    potassium, calcium and iron where a plugin publishes them.
  - `checkPageNutrition` checks a stored or posted label again.
  - `labelDifference` says how far apart the two calorie counts are, and
    whether that is more than 25% (`LABELS_DIFFER`).
  - `savedPageNutrition` is the form save's rule (Dc4).
- **The schema:** `Recipe.nutrition?: {source: "page", perServing,
servingSize?, readAt}`, per serving. It lives on the data file only, as
  `source` does (Dc2).
- **The import:** `mapRecipePage` maps a Recipe node's `nutrition`. When a
  page has several of its own nodes (38c), each node gets its own label.
  - The single, batch, list (`importList`) and linked (50e) imports pass it
    to `createRecipe` / `buildRecipeWrite` as the `pageNutrition` option.
  - A dry run's `recipe` shows it. `inspect` / `page_inspect` show it in
    `recipe`, read-only; it is never in `draft`.
  - The model's paths (Dc3):
    - a model reading on top of a page's JSON-LD (`mergeExtraction`) keeps
      the page's label and never takes one from the reading;
    - a model's split reading (36e) carries none;
    - "Import as one" (`mergeReadings`) carries none.
- **The form:** an import's label rides to the create in a hidden
  `nutrition` field (JSON), the way the picture URL does. `parseFormData`
  checks it; an unreadable value is no label, not an error. `RecipeFormData`
  carries it, so a failed save keeps it.
- **The backfill report:** `editor/scripts/nutrition-from-sources.ts
--content-dir <dir> [--limit 40] [--seed 58] [--json]`. The pure parts are
  in `scripts/nutritionFromSources.ts`. **A dry run: it never writes.**
  - Candidates are food recipes (drinks left out, as in 58a's coverage)
    whose source link is a web page (not a video host) and that hold no page
    label.
  - It draws a seeded random sample, then orders it one site at a time in
    turn.
  - It asks one page at a time, through the importer's own path:
    `pacedRequest` (15 s between requests to a site, machine-wide; a site
    that refuses twice is dropped), `fetchPageStep` (the SSRF guard) and
    `mapRecipePage`. A label it finds is the one an import would keep.
  - It compares calories a serving with `recipeNutrition`'s, for every row
    and for a "well counted" subset: servings read from the yield, and at
    least 80% of the known grams counted.

**Decisions**

- **Dc1 — Only code writes a page label (through the tools).**
  - `RecipeInputSchema` and `RecipePatchSchema` don't take `nutrition`
    (they are strict, so it is a `validation` error). Those are the schemas
    behind `recipe_create` / `recipe_update`, the API, `create --file` and
    the curator's tools.
  - The import seats pass it as an option, never as an input field.
  - So no model and no write through those seats can make or change one,
    and the MCP tool schemas, the agent's tool view and the 59/45 tool counts don't
    change.
  - One door remains: a signed-in client's crafted form create can post a
    label in the hidden field. It goes through `checkPageNutrition`: the
    same caps and parts-within-wholes, and a `readAt` in the past or at most
    a day ahead.
  - The cost: `inspect` → edit the draft → `create --file` loses the label.
    Only `import` keeps it.
- **Dc2 — No `indexVersion` bump.** Nothing indexes `nutrition`:
  `buildIndexValue` picks its fields by name, and the label is read from the
  data file when shown. So nothing is reindexed, and recipes without a label
  are untouched on disk.
- **Dc3 — A label belongs to one Recipe node.**
  - A model's reading over the page keeps the page's label: it is the same
    page's.
  - A text the model split into several recipes is not one node's, so it
    carries none. Neither does "Import as one".
- **Dc4 — A form save:**
  - a create takes the posted label (the import's);
  - an update keeps the stored one, whatever the form posts. The form never
    changes it, and a tab opened before the label was stored can't drop it.
  - The label is unseen on the form: a visible line would move the
    `new-recipe-imported.png` baseline. It shows on the recipe page once the
    display lands.
- **Dc5 — What reads, what's dropped:**
  - "<1 g", "less than", fractions, ounces and a unit of the wrong kind are
    dropped, field by field.
  - So is a value past its per-serving cap (`PAGE_NUTRIENT_MAX`: 5,000 kcal,
    500 g fat, 20,000 mg sodium…), and a part bigger than its whole (by more
    than 0.5 g): saturated, trans or unsaturated fat over fat; sugars or
    fibre over carbohydrate.
  - A share ("13 %DV", "100 %") is not an amount: dropped.
  - "1.200" (a dot, exactly three digits, a non-zero lead) is thousands in
    Europe and 1.2 elsewhere: for kcal and mg it is **dropped, not
    guessed**. "0.125" and "1.5" read; grams are unaffected.
  - Saturated, trans and unsaturated fat together over the fat (a gram of
    slack): the parts go, the fat stays.
  - An array of blocks is read one level deep; a nested array is no block
    (and cannot overflow the stack).
  - The serving size is kept as written, up to 80 characters.
  - Precision: kcal to 0.1; g and mg to 0.01.
- **Dc6 — "Differ" compares calories a serving, as a share of the page's**
  (`(worked − page) / page`, more than 25% either way). It is per serving
  on both sides, so a page whose servings differ from the worked-out ones
  differs for that reason alone. The report flags the rows whose servings
  are D4's ≈.

**The backfill report on the real repo** (read-only, 2026-12-03, `--limit
40 --seed 58`, ~5 minutes). The content repo's HEAD and working tree were
unchanged after the run.

- **Candidates:** 580 food recipes with a source page and no label.
  Skipped: 263 drinks, 164 with no source, 9 video sources.
- **The 40 pages asked** (21 sites; Sally's 14, King Arthur 3):

  | Outcome                                                         | Pages |
  | --------------------------------------------------------------- | ----- |
  | Failed (two 403s, one 402 from Serious Eats, one fetch failure) | 4     |
  | No Recipe node (both newengland.com)                            | 2     |
  | A Recipe node but no nutrition                                  | 19    |
  | A nutrition label (every one states calories)                   | 15    |
  - **Sally's mostly publishes none:** 2 of her 14 pages had a label.
  - Overall, 15 of the 40 pages had a label (38%); outside Sally's, 13 of
    26 (half).

- **Worked-out vs the page,** calories a serving, `(worked − page) / page`:

  | Rows                                                   | n   | Median | Quartiles    | Median gap either way | kcal median (quartiles) | > 25% apart |
  | ------------------------------------------------------ | --- | ------ | ------------ | --------------------- | ----------------------- | ----------- |
  | All compared                                           | 15  | −15%   | −27% to +23% | 31%                   | −22 (−123 to +53)       | 8           |
  | Well counted (servings from the yield, ≥ 80% of grams) | 5   | −15%   | −20% to +14% | 20%                   | −22 (−48 to +35)        | 2           |
  - The widest gaps go with estimated servings: pistachio cream +64% (a
    "28 g" serving), 1-bowl baked oatmeal +50%, white chocolate macadamia
    tart −35%.
  - Where the servings are the yield's and most grams are counted, the
    labels mostly sit within 20%: turkey gravy −15%, turkey sweet potato
    chili +14%, pumpkin cheese ball −20%, Mediterranean dense bean salad
    −2%.
  - The two well-counted rows that differ are Moroccan lentil salad (−42%,
    "1 cup" servings) and black bean quinoa salad (+34%).

- **What it says for a backfill:** about 220 of the 580 candidates (~38%)
  would gain a label, fewer from Sally's. The page's and the worked-out
  labels disagree by more than 25% about half the time, mostly where the
  servings are estimated, so showing both, marked, is the right default.

**Tests** (stand-ins only; no network, no model):

- `test/pageNutrition.test.ts`:
  - the reader over 18 strings that read and 14 that don't;
  - the block: every nutrient, junk dropped, caps, parts over wholes,
    arrays, serving sizes;
  - `checkPageNutrition`, the hidden field's text and the save rule;
  - `labelDifference`;
  - the mapping on a JSON-LD fixture, with none and with junk;
  - two Recipe nodes, two labels;
  - `mergeExtraction` keeps the page's and never the reading's;
    `mergeReadings` carries none;
  - `toDraft` carries none, and both write schemas refuse `nutrition`;
  - `parseRecipeFormData` with the hidden field;
  - the report's candidates, sample (seeded, order-free, round-robin), row
    and summary.
- `test/pageNutritionWrites.test.ts` (the curation harness):
  - an import stores the label; its dry run shows it, with none in the
    draft;
  - a page with none stores none;
  - an update and a rename keep it;
  - `createRecipe` / `updateRecipe` with `nutrition` are `validation`;
  - `inspectUrl` shows it in `recipe` and not in `draft`.
- `test/pageNutritionForm.test.tsx` (jsdom): the form renders the hidden
  field from an imported recipe, and the posted FormData parses back to the
  same label. No field without one.

**Gates run locally:** none. MemAvailable was 0.8–6.9 GB and mostly under
the 6 GB floor. Prettier and ESLint ran (commit hook). `tsx` checks of the
reader against the e2e fixtures (naan, katsudon, carnitas, nachos), the
form parse, `compareRow` and `paceKey` printed the values the tests pin. CI
is the gate.

**Roger to confirm:**

- **Dc1:** a page label is the importer's. No model and no write through
  the API, CLI or MCP can set one, and `inspect` → `create --file` drops it.
  A crafted form create can post one, bounded by the same checks.
- **Dc4:** the form never changes a stored label, and it doesn't show the
  page's label before Save.
- `<1 g` is dropped, not read as 0 or 0.5.
- **A backfill:** apply it, a confirm-page row? It would be about 220
  recipes at 15 s a request per site (Sally's alone ~1 h). It would write
  only `nutrition`, one commit per run, with `readAt` the run's time. The
  dry run says about 220 of the 580 candidates would gain a label, fewer
  from Sally's; no apply step exists yet.
- The recipe page shows the page's label only once the panel is open, and
  the closed button stays on the worked-out calories. Show both on the
  button?
- The edit form still shows no page label (Dc4), so it moves no baseline.

## 58f — Content for whole-day plans

Scope: plan phase 7.

- The gaps a plan dry run on the real repo shows, filled through /curator (curator-drive).
- Preferred-source picks approve themselves; the rest stay held for Roger.

### Results

## Close-out
