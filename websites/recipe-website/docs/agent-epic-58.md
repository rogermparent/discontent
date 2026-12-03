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

**Now:** closed 2026-12-03 (main `8aedc261`; the workstation runs it). w03 on qwen3.5:9b: w–w5 and x 12/12 (2026-12-03); owed: v and the older e, j, k, g, h, s, t on qwen, and case x's judge miss on Claude.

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

| Phase | Branch                    | Size | Status  | What                                                                                                    |
| ----- | ------------------------- | ---- | ------- | ------------------------------------------------------------------------------------------------------- |
| 58a   | `agent/58a-nutrition`     | L    | ✅ #425 | The nutrition core: a USDA seed, the bank, a line's grams, a recipe's label per serving, servings.      |
| 58d   | `agent/58d-wishes`        | L    | ✅ #424 | Wishes as a construct: the `Wish` type, chips on /curator, Run again, proposed changes from follow-ups. |
| 58b   | `agent/58b-nutrition-ui`  | L    | ✅ #426 | The recipe page's Nutrition panel, the edit page's Add nutrition (bank → model), Settings, CLI, route.  |
| 58e1  | `agent/58e1-days`         | XL   | ✅ #427 | Whole-day plans: days and meal slots, cooks and portions, leftovers, components, daily targets.         |
| 58e2  | `agent/58e2-plan-curator` | L    | ✅ #429 | The plan's day grid on /curator, plan follow-ups that rerun the plan, Settings › My days.               |
| 58c   | `agent/58c-page-label`    | S    | ✅ #428 | Imports keep the page's own nutrition label; a backfill report.                                         |
| 58f   | (curator runs)            | —    | ✅      | Content via /curator, on Claude: fill the plan's gaps (breakfasts, snacks, leftover chili).             |
| 58g   | `agent/58g-online-search` | M    | ✅ #430 | The online search survives a degraded engine.                                                           |
| 58h   | `agent/58h-real-runs`     | S–M  | ✅ #431 | Nutrient floors are musts; Claude runs stay off the GPU.                                                |
| w03   | —                         | —    | 🟡      | qwen3.5:9b: w–w5, x 12/12; v and e, j, k, g, h, s, t owed.                                              |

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
  - **Amended by 58h (Dh1):** a nutrient with a number ("at least 25 g
    protein a serving", "under 400 calories") is **must** wherever it is
    read from words, a first search's included, and a page's own label is
    checked against it in code. Under the rule above, 58h's breakfast run
    held a 12 g pick for a 25 g floor.
  - **Plan chips have no Must toggle** (58e2, De2-6), and nutrient numbers
    are musts (58h, Dh1). Amended by 59c (Dc7): a plan's target, diet and
    ingredient chips have the toggle.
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
the values the tests pin. CI is the gate. Review fixes (memory freed up,
through `heavy.sh`): `vitest run` of the 16 test files the changes touch
(curatorWishes, curatorOnlineFollow, curatorOnlineSearch, jobSurfaces,
curatorCases, llmContext, the plan, compound, intent, auto-approve, picks
and search-fallback files) — 550 passed; `pnpm --filter recipe-editor
typecheck` clean; ESLint on the changed files clean. Also `tsx` assertions
of `readWish`, `nutrientNumbersMust`, `toggledWishKind` and
`labelNotPerServing` on the tests' phrases.

CI on `55cdcb14` (before the review fixes): lint, typecheck, unit tests and
the main-checkout build passed — so the Dh2 end-to-end test's assumptions
held (a bodiless Recipe node inspects without `partial`, Claude's stubbed
reading passes the grounding guard and Save ends `applied`, the fetch
stub's pass-through reaches the 127.0.0.1 pages and the SearXNG stand-in).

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

Branch `agent/58e1-days`. No new MCP tool (59 / 45 stay), no job kind, no
`indexVersion` change.

**What landed** (paths under `websites/recipe-website/`):

- **Group items** (D10) — `GroupItem` gains optional `day` (1–31, whole),
  `meal` (≤ 24 characters), `portions` (> 0, ≤ 48), `cook` and `from` (a
  word of letters, digits, `-`, `_`, ≤ 24 characters).
  - The rules and readers live in `common/util/planDayItems.ts`:
    `planLinkProblem`, `withoutDanglingFrom`, `isLeftoverRow`,
    `hasPlanDays`.
  - `GroupItemObjectSchema` checks each field. `portions`, `cook` and
    `from` are refused on a `{group}` row, and so is an item that eats
    from its own cook.
  - `checkPlanLinks` runs on `createGroup`, `setItems` and `addItem`: a
    cook id is used once, and every `from` names a cook of the plan, on
    its day or later. A failure is `validation` at `items.<n>.from`, e.g.
    "Item 1 eats `from: "c9"`, but no item in this plan says `cook:
"c9"`."
  - A removal that takes a cook off also drops the `from` links to it, in
    the same write: `removeItem` (`group_remove_item`), the plan page's
    Save (`draftItems`) and the group form.
  - The group form carries the five fields through as hidden inputs, so a
    save keeps them. `parseGroupFormData` reads them leniently: a bad
    value is left off. The form's create and update run the same link
    rule (`planLinkFormError`) and refuse a duplicate cook id or a row
    eating before its cook, as a field error on Items.
  - `group_add_item` (MCP, `POST /api/group/<slug>/items`, the CLI's
    backends) takes the five fields too, by the item schema's own
    `PlanItemFields`, and `addItem` checks the new row against the plan's
    cooks.
  - **Shopping buys each cook once** (`groupShoppingWalk`): a leftover row
    is skipped, since its cook's `scale` already buys its portions. A row
    that uses a component is its own recipe; the component is bought by
    its cook's row only.
  - **Ticks follow the row** (`tickKeys`): a cook row is `cook:<id>` and a
    row eating from a cook counts among `recipe:<slug>@<from>`, so Cook
    mode and the run sheet (the cooks only) and the whole plan give a row
    the same key.
- **The planner** — `common/util/planDays.ts`: `planDays(input, pool)`
  returns `{days, cooks, shortfalls, score}`. It is pure and seeded. The
  algorithm, in order:
  1. Components first. Each is cooked on its day (dinner unless said),
     then its users go on the next dinners inside the leftovers window.
     When there are too few users, the component itself comes back as a
     main with a different side. Then the named dishes go on their day
     and meal.
  2. Dinners: the best of the first 40 of the pool, each scored in place,
     a tie to the least used. A light main (under 450 kcal, or not
     counted) gets a side.
  3. Leftovers (on unless the ask says "no leftovers", De13). A cook
     budget turns later dinners into an earlier dinner's leftovers. Then
     each lunch eats the latest dinner cooked before it, inside the window
     counted from that dinner's **cook** (not from a leftover meal it
     follows), while the cook has room (a dinner feeds its own meal and
     one more).
  4. Breakfasts, the lunches still open and snacks, the same way as
     dinners. Then a batch breakfast or snack (De14) covers the same meal
     on the next days: min(servings ÷ people, 4) days in all, inside the
     window.
  5. Local search for 3,000 moves: one dish swapped for another of its
     pool, two meals' dishes swapped, a side added, changed or taken off,
     or a meal switched between cooked and leftovers (De15).
     - A move is kept when the score drops. Early on, a small rise is
       sometimes kept too (a seeded cooling schedule). The best plan seen
       is the result.
     - The score adds up: each day's deviation from its targets as a
       share of the bound (×10) **plus 2 for a target missed at all**;
       each meal's from its limits; **0.25 a main cooked**; **3 for the
       same dish cooked twice inside the no-repeat window, 5 for one eaten
       twice in a day** (same dish by name, De17); 3 for each meal a cook
       feeds past what it keeps for; 0.5 for each cook over a budget; and
       0.05 for each dish nothing counts.
  6. A second cook of the same dish inside the window becomes leftovers of
     the first (De16). Each cook's portions are its own meal's plus every
     meal's that eats from it — leftovers of a component's user carry the
     component too (De2). The intent scales the cook to them
     (`servingsScale`), except a batch breakfast or snack, made whole.
- **Shortfalls** come back as words:
  - "Thu: 1,610 kcal, under the 1,900 kcal floor (about 2,000 calories a
    day)."
  - "Only 1 breakfast recipe to choose from …, so … comes back."
  - "Bo Ssam comes back within 7 days: it fits the targets better than
    the other dinner recipes."
  - "None of your recipes use chili, so it comes back as a main with a
    different side."
  - A day's uncounted dishes.
- **The pool** — `common/util/planPool.ts`: `planPoolDish` gives a
  recipe's roles by tag, its `exact.perServing` from 58a, its coverage by
  weight, its servings and the components it `uses`.
  - `lineUsesDish`: a line that links the component's recipe, or names it
    as a dish.
  - Not "chili powder", "red chili flakes", "1 red chili", "chipotle chili
    in adobo" or "sweet chili sauce".
  - `batch` (De14), and `keep`: a dish the ask names or a component's
    search found is in the pool whatever its tags (a main and a lunch when
    no tag says).
- **The days mode** — `editor/controller/agent/intents/planDays.ts`.
  - **Routing.** `runPlan` sends an ask to `runPlanDays` when
    `isDaysAsk` holds and it is not a holiday's menu with no span of days.
    A compound part that carries a leave-out stays on the menu path. A
    nutrient or leftovers make a days plan only with a span or "a day" /
    "daily" (De18): "plan five high-protein dinners" stays on the generic
    path, whose judge is told "Each dish: high in protein"
    (`dishNutrientWishes`).
  - **The read.** `readDaysWords` reads the ask in code: the span, the
    start, the people, the slots, a chip for each clause `readWish` reads
    as a nutrient, diet, slot, leftovers or component, leftovers and
    their window, a cook budget and a component. "Five dinners" is five
    days of dinner; a people count ("for 4") is taken out of a clause
    before `readWish` reads it (De18). Then one model call,
    `intent_plan_days`, adds the named dishes (with their day and meal), a
    component the words missed, and nutrient or diet wishes the words
    missed (`settleDaysRead`).
  - **Candidates.** `readDaysPool` reads every recipe a role takes, with
    the gram and nutrition banks, 8 at a time (De19). A bank that can't be
    read is said in the answer's Heads up. A component's users come from a
    `recipe_search` over its name: its hits are read into the pool
    whatever their tags, and checked in code (`lineUsesDish`). The dishes
    the ask names are read the same way, so a named dish outside the
    course tags has its name, scale and nutrition. A diet goes through the
    judge, at most 24 per role.
  - **The write.** The planner, then one held `group_create`: kind
    meal-plan, named "Week of Dec 7" or "5 days from Dec 4", dated on its
    first day, at a `freeGroupSlug`.
    - Each item carries `label` ("Sun · Dinner"), `day`, `meal`,
      `portions`, and `cook`, `from` and `scale` where they apply.
    - A note says "Leftovers from Sun" or "Cook 6 portions".
  - **The answer.** Each day's totals a person against its targets ("meets
    / misses “…”"), its meals with "from Sun's" or "uses Sun's Chili", a
    **Cooking** list, then the shortfalls and what was assumed.
  - **`PlanOutcome.days`** is `{start, people, slots, days[{day, date,
weekday, meals[{meal, dishes[{slug, name, portions, cook?, from?,
uncounted?}]}], totals, meets}], cooks[{id, slug, name, day, meal,
portions, scale?, component?}], wishes, targets, shortfalls, assumed}`.
    `items` still lists every row.
  - **The card.** `/curator`'s `PlanResult` adds a plain list of the days
    ("MON 12-07 1,930 kcal · 125 g protein · meets every target") above
    its rows. 58e2 builds the grid.
- **Wishes with plan (Dd4 extended).** `spec.wishes` is taken with
  `intent: "plan"` in `startAgentRun`, `runAgentJob` and `recipes agent
--wish … --intent plan`. Such a run is never split into parts, and its
  wishes are used as written: no wish is read from the words.
- **The plan page by day** — `common/util/planDayView.ts` and
  `GroupDetailPage/PlanDays.tsx`.
  - When a row carries `day`, Plan mode opens with a **By day** panel:
    each day ("Sun, Dec 6") with its meals and dishes, each dish's line
    ("Cook ×6 portions", "From Sun's Chili", "Uses Sun's Chili"), and a
    person's totals ("≈ 520 kcal · 26 g protein … a person; not counted:
    …").
  - Then a **Cooking** panel: what to make each day, with its portions
    and scale.
  - The nutrition is read on the server (`readPlanPage`, only for a day
    plan).
  - The rows below keep their labels and gain the same line
    (`plan-row-portion`).
  - Cook mode and the run sheet go through the cooks only: a leftover row
    is eaten, not cooked again. A plan of labels only reads as before.
- **The dry run** — `editor/scripts/plan-days-dry.ts --content-dir <dir>
--ask "…" [--json] [--days N] [--people N] [--slots a,b] [--start
YYYY-MM-DD] [--seed N]`. It is read only, opens no index and uses no
  model (the ask is read in code).
- **Cases** w, w2 and w3 (`kind: "days"`) and their scorer
  `checkHeldDays`:
  - slots present or absent;
  - the days;
  - at least N items eating `from` a cook;
  - a cook used N times;
  - every item at N portions;
  - every day meeting its targets, or a shortfall naming it;
  - nothing else held, nothing written.

**Decisions**

- **De1 — `portions` is what a row eats; a cook's amount made is worked
  out.** A cook makes its own portions plus those of every row whose
  `from` names it, and its `scale` cooks that much. The page and the
  answer say it ("Cook ×6 portions"). Storing "makes" as well would be a
  second number that can disagree.
- **De2 — `from` naming another recipe's cook is a component.** That row
  is cooked itself and also eats a portion of the component: one portion
  of the component per portion of the dish. A day's totals count both. A
  `from` naming the same recipe's cook is leftovers. `cook` and `from` may
  sit on one row (the chili mac uses the chili, and is made).
- **De3 — no `indexVersion` bump.** The group index and aggregates project
  only `label` (`groupsByRecipe`) and the refs. The new fields are off the
  index like `note` and `scale`: only the detail page reads them, from the
  data file.
- **De4 — a removal drops a dangling `from`, never refuses.** Taking a
  cook off a plan (MCP, the page's Save, the form) leaves the rows that
  ate from it as rows of their own, in the same write. Writes that _add_
  a dangling link are refused.
- **De5 — people default to 1, said.** With no "for N", the plan is for 1
  and the answer says "I planned for 1 person (say “for 2” to change it)".
  58e2's My days can make it a setting.
- **De6 — "about" is ±5%; a bare amount bounds the natural side.**
  - "About 2,000 calories" is 1,900–2,100.
  - "120 g protein" (fibre, potassium, calcium, iron) is at least.
  - Sodium, sugars and fats are at most.
  - "Low sodium" or "high fiber" with no number is the label's daily
    value (sodium 2,300 mg, fibre 28 g, saturated fat 20 g, added sugars
    50 g …).
  - "No added sugar" is at most 0.
  - Words like "per meal", "each meal" or "breakfasts with …" make it a
    per-meal limit (on that slot).
- **De7 — wishes go with plan too** (Dd4 extended): through the API, the
  job and the CLI (`--wish` with `--intent plan`; without an intent it
  still means online). A plan run given wishes is never split into parts.
- **De8 — the slots are the meals the ask names to plan, else the day
  less those it skips.**
  - "Dinners, with lunches from the leftovers, no snacks" is lunch and
    dinner.
  - "I skip breakfast" is lunch, dinner and snack.
  - "Two meals a day" is lunch and dinner.
  - "Brunch on weekends" gives Saturday and Sunday brunch in place of
    breakfast and lunch.
  - A custom slot ("pre-workout") is filled from snacks.
- **De9 — breakfast-adjacent** means an `eggs` dish that is not a main,
  side or dessert (egg bites, frittatas), beside `tag:breakfast`. Breads
  are not breakfasts (most are loaves). The answer says so when a plan
  has breakfasts.
- **De10 — the start.**
  - A named component's weekday comes first: "chili on Sunday" starts the
    plan that Sunday.
  - Then a week's Monday ("my week", "next week": Week of Dec 7), the
    weekdays' Monday or the weekend's Saturday.
  - Else tomorrow.
  - Dates are UTC, as the group's date is.
- **De11 — a dish that uses the component is placed only as its user.**
  A chili dog never shows up without the chili. A component is found
  among mains and soups ("chili" is filed under soups & stews).
- **De12 — under 60% counted by weight stays out of the target maths.**
  With targets, a slot's pool is its counted dishes when it has any (all
  of them otherwise). A dish nothing counts is named on its day and in the
  shortfalls. With no targets any dish may be picked.

After review, for Roger's "flexible, real-life plans" (the first dry run
cooked 28 times in 7 days):

- **De13 — leftovers are on unless the ask says "no leftovers".** (Amended
  by 59c's Dc1: a lunch or dinner may eat any earlier lunch's or dinner's
  cook, by score.) A dinner
  feeds its own meal and the next day's lunch (`from` its cook), inside
  the window counted from the cook's day. A lunch may also eat an earlier
  lunch's cook. A dinner eats an earlier dinner only under a cook budget.
  When the ask didn't speak of leftovers, the answer says they were
  assumed. "No leftovers" (or "without", "skip", "cook every meal fresh")
  turns all of it off.
- **De14 — a batch breakfast or snack** is one whose recipe makes at
  least 6 servings, or a bread (muffins, loaves, scones). There is no
  make-ahead tag in the collection to read instead. It covers the same
  meal on the next days: min(servings ÷ people, 4) days in all, inside the
  window. It is made whole, not scaled down to the days it covers.
- **De15 — a main cooked costs 0.25 in the score, and targets still win.**
  A daily target missed at all costs 2 on top of its deviation (×10), so
  the search saves a cook only where the targets hold. The search can
  switch a meal between cooked and leftovers. Tuned on the dry run: with a
  miss costing 1, ask 1 kept a Friday 89 kcal under its floor to save one
  cook; at 2 every day meets both targets.
- **De16 — repeats cost 3, the same dish twice in a day 5** (was 1). After
  the search, a second cook of the same dish inside the window becomes
  leftovers of the first: one bigger cook. Not for a breakfast or snack
  that isn't a batch dish, and never when the ask said "no leftovers".
- **De17 — the same dish is found by name.** Fold case and accents, drop
  what's in parentheses and the words easy, best, homemade, the, my,
  classic, recipe, simple, quick, perfect, ultimate, favorite, authentic,
  a, an, and, with, of; drop a plural's "s". Two names whose word sets are
  equal or overlap by a Jaccard of at least 0.6 are one dish. "Gyudon" and
  "Gyudon (Japanese Beef Rice Bowl)" are one; "Chicken Tacos" and "Fish
  Tacos" are two.
- **De18 — a count ask is not a days plan.** A nutrient ("high-protein",
  "low-carb") or leftovers route to the days mode only with a span ("this
  week", "5 days") or "a day" / "per day" / "each day" / "daily". Without
  one, "plan five high-protein dinners" stays on the generic plan path
  and its judge reads the nutrient as each dish's. In the days mode, "N
  dinners / lunches / meals" is N days of that meal ("meals" is dinner),
  and "for N" (people) is taken out of a clause before `readWish`, so
  "low-carb dinners for 4" is not "at most 4 g of carbohydrate".
- **De19 — the pool reads 8 recipes at a time**, and says an unreadable
  bank rather than swallowing it.

**Dry run on the real repo** (read only, `plan-days-dry.ts`, 2026-12-03,
seeded by the ask). The pool, counted/all:

| Breakfast | Lunch   | Dinner  | Side    | Snack |
| --------- | ------- | ------- | ------- | ----- |
| 58/61     | 274/316 | 165/186 | 109/127 | 33/39 |

Before (the first build) and after (De13–De19), each ask once. Cooks are
main + side; leftovers are meals eaten from an earlier cook; repeats are a
dish cooked again within 7 days and the same dish twice in a day (both by
De17's names); time is the planner alone (the whole run, reading 1,016
recipes off disk, takes 4–9 s).

| Ask                                                          | Cooks before → after | Leftover meals | Targets met | Repeats / same day | Shortfalls | Planner ms |
| ------------------------------------------------------------ | -------------------- | -------------- | ----------- | ------------------ | ---------- | ---------- |
| 1. A week, about 2,000 kcal, ≥ 120 g protein, skip breakfast | 21+7 → 10+7          | 0 → 11         | 7/7 → 7/7   | 2/0 → 0/0          | 1 → 0      | 312 → 430  |
| 2. A week of dinners for 4, lunches from the leftovers       | 8+4 → 8+4            | 6 → 6          | —           | 0/0 → 0/0          | 0 → 0      | 48 → 277   |
| 3. Chili on Sunday, in three dishes                          | 27+5 → 13+7          | 1 → 15         | —           | 3/1 → 0/0          | 1 → 1      | 61 → 342   |
| 4. Plan five high-protein dinners                            | 7+5 → 5+3            | 0 → 0          | 7/7 → 5/5   | 0/0 → 0/0          | 0 → 0      | 84 → 289   |
| 5. A week for 2, no snacks, about 1,800 kcal each            | 21+1 → 10+3          | 0 → 11         | 7/7 → 7/7   | 0/0 → 0/0          | 0 → 0      | 213 → 601  |

- Ask 1 now: each lunch after Monday's is the dinner before; Spider
  Deviled Eggs and Colombian cheese fritters are batch snacks over 3–4
  days; every day 1,920–2,020 kcal and 120–159 g protein.
- Ask 3 now: White Chili on Sunday (with Monday's lunch), the St. Louis
  Slinger on Monday (its leftovers on Thursday carry the chili), the chili
  again as Tuesday's main with another side. Before, Gyudon and Gyudon
  (Japanese Beef Rice Bowl) landed on one Friday; that is gone.
- Ask 4 read as five days (it was seven, the review's finding). On
  `/curator` it now takes the generic path (De18); the row shows what the
  days planner would make of it.
- Ask 5: "each" is per person; Soft Gingerbread Cinnamon Rolls cover four
  breakfasts.

**Gaps for 58f:**

- Dishes that use a chili: only 1. The Best Chili Dog links its own Chili
  Dog Chili, a different recipe.
- High-protein snacks: 33 can be counted.
- Breakfasts: 58 can be counted; no recipe says it is make-ahead, so batch
  is read from the yield (De14).
- With no targets, light days go unnoticed (ask 3's Sunday is 930 kcal). A
  default daily range is 58e2's (My days).

**Tests** (all with stand-ins; none is a real model):

- `test/planDays.test.ts`, the planner:
  - skip breakfast and no snacks;
  - weekend slots;
  - two people;
  - leftovers within the window and not past it;
  - a component used three ways, and one with no users;
  - targets met on a pool that allows them;
  - a thin pool's shortfalls;
  - the same plan for the same seed, from either order of the pool;
  - a named dish on its day;
  - a leftover's window counted from its cook under a cook budget;
  - leftovers of a component's user carrying the component (totals and
    portions);
  - a dinner as the next lunch and a batch breakfast (De13, De14), and a
    cook a meal with "no leftovers";
  - targets still met with leftovers on (De15);
  - `sameDish` / `dishWords` and no dish twice in a day (De16, De17);
  - a second cook of a dish in the window turned into leftovers (De16).
- `test/planDays.test.ts`, the rest:
  - the pool's roles and `lineUsesDish`;
  - `planLinkProblem` and `withoutDanglingFrom`;
  - the page's Save dropping a dangling `from`;
  - `planDaysView` (labels, lines, a person's totals with an uncounted
    dish, the Cooking list, a plan of labels only, leftovers of the chili
    mac counting the chili);
  - `tickKeys` the same over the whole plan and the cooks only.
- `test/curatorPlanDays.test.ts`:
  - `isDaysAsk`, with cases g, h, s, t, "plan five vegetarian dinners"
    and De18's count asks on their old paths;
  - counts, people and "no leftovers" (De18, De13); `dishNutrientWishes`;
  - `readDaysWords` on w, w2 and w3 (on a fixed Thursday) and on slots,
    span and limits;
  - `wishTargets`;
  - `labelKeyOf`.
- `test/curatorPlanDays.test.ts`, end to end through `runAgentJob`:
  - w2's shape, scored by `checkHeldDays`;
  - w3's shape (the component, a linked user, the chili-powder dish left
    out);
  - a run given its wishes;
  - an untagged user found by the component's search, and a named dish no
    course tag takes, with its name, day and nutrition.
- `test/curation.test.ts`: the fields stored, a dangling `from` refused at
  its row, field bounds, a duplicate cook, a removal leaving no dangling
  link, and `addItem` carrying the five fields and refusing a bad link.
- `test/groups.test.ts`: the form carries the fields and drops what's
  bad; `planLinkFormError` on a duplicate cook and an early `from`.
- `test/groupShoppingWalk.test.ts`: a w2-like plan buys each cook once.
- `test/curatorCases.test.ts`: w, w2 and w3 pinned in the case list, and
  the days kind's refusals.
- `test/curatorWishes.test.ts`: `--wish` with `--intent plan`.
- `playwright/tests/plan-days.spec.ts`, a day plan written through the
  API:
  - By day with its lines and a person's totals;
  - the Cooking list;
  - the rows' lines;
  - axe;
  - Cook mode counting 3 cooks of 4 rows.

**Gates run locally:** none of the suite runners (D7: MemAvailable was
1.2–2.1 GB). ESLint and Prettier ran in the commit hook. Each new vitest
file's assertions ran under `tsx` with a small `describe` / `it` /
`expect` shim (vitest's own `expect` matchers on chai), all passing:

- `planDays` 23/23 (after the review);
- `curatorPlanDays` 10/10, end to end through `runAgentJob` on a scratch
  content directory;
- `groupShoppingWalk` 10/10, `planPage` 19/19, `groups` 40/40 and the
  new test in `curation`.

The Playwright spec has not run. CI is the gate.

**Roger to confirm:**

- A plan is for 1 person unless the ask says (De5).
- "About" is ±5%, and a bare amount reads as at least for protein and
  fibre, and at most for sodium and sugars (De6).
- A component's user eats one portion of the component per portion of
  itself (De2).
- Egg dishes that aren't a main, side or dessert count as breakfasts
  (De9).
- "My week" starts on the coming Monday; a component's day starts the
  plan (De10).
- With no daily target, the plan doesn't balance calories (dry run 2).
  Should a default range apply? (58e2's My days.)
- Leftovers by default (De13): a dinner is also the next day's lunch
  unless the ask says "no leftovers".
- Batch breakfasts and snacks (De14): 6+ servings or a bread covers up to
  4 days, and is made whole (a dozen muffins, not four). Deviled eggs
  for four days came up in the dry run: should eggs be left out?
- The weights (De15, De16): 0.25 a cook, 2 a missed target, 3 a repeat, 5
  the same dish twice in a day.
- "Plan five high-protein dinners" stays a list of five dinners (the
  generic path), not five days with a protein floor (De18).

### Traps (58e1)

- **`portions` is eaten, not made** (De1). Read a cook's amount through
  `planDaysView`'s `makes` (the page) or `DaysCook.portions` (the
  planner), never off the row.
- **A recipe with too little counted** is left out of the target maths
  but still shown. With targets, the planner keeps to counted dishes
  where a slot has any.
- **Removing a cook drops `from` links** (De4) in `removeItem`,
  `draftItems` and the form. A new write path must call
  `withoutDanglingFrom` or `checkPlanLinks`.
- **The days mode reads the ask in code before the model.** A stand-in's
  `intent_plan_days` answer only adds dishes, a component and wishes the
  words missed. A test of the read needs no model.
- **`plan.ts` ↔ `planDays.ts` import each other.** The functions are used
  only at run time, so the cycle is safe; keep it that way, with no
  top-level use.
- **A leftover row is not a cook** anywhere that counts or buys: the
  shopping walk, Cook mode and the run sheet skip it. A row with both
  `cook` and `from` (a component's user) is a cook.
- **The client imports `planAmounts.ts`**, not `planDays.ts`, for
  `amountWords`: the plan page and `/curator`'s cards stay free of the
  planner.
- **The search's weights trade cooks against targets.** Raising
  `COOK_COST` past about half of `MISS_COST` lets the search drop a target
  to save a cook; rerun the dry run's five asks after any change.

## 58e2 — The plan on /curator, and plan follow-ups

Scope: plan phase 5.

- The day grid with day totals against targets.
- Chips for targets and slots.
- A follow-up reruns the plan.
- Settings › My days.
- Cases w4 and w5.

### Results

Branch `agent/58e2-plan-curator`. No new MCP tool (59 / 45 stay), no job
kind, no `indexVersion` change, no content-repo write.

**What landed** (paths under `websites/recipe-website/`):

- **The day grid** — `editor/src/curator/PlanDaysCard.tsx`, in place of
  58e1's plain list and the plan card's rows for a days outcome:
  - a real table (`<caption>`, a column header a day, a row header a
    meal, the day totals in its `<tfoot>`), scrolling sideways in its own
    focusable region on a phone with the meal names held at its left edge
    (De2-1);
  - each cell: the dish, linked; "×N portions" on a cook; "from Mon's
    Chili" on leftovers; "uses Sun's Chili" on a component's user; "side";
    "not counted"; an empty meal is "—" with "nothing planned" for a
    screen reader;
  - the totals a person: calories, protein and every daily target's
    nutrient, each marked meets (✓) or misses (✗) by shape, colour and
    words ("misses “at least 120 g protein”", screen-reader text and a
    title), with a legend;
  - below it, what to cook each day, the shortfalls and what was assumed
    (taken out of the card's Heads up so nothing is said twice); above
    it, on a follow-up, **What changed**, a line a meal.
  - A follow-up of a saved plan shows the same grid inside 56c's
    Before/After card (`ReplacePlanCard`).
- **Chips for the plan** — `WishChips` with `mode="plan"` above a days
  plan (`RunView`): targets, skipped meals, diet, people, days, leftovers,
  a component. No Must toggle (De2-6); a chip from My days says "from My
  days". **Run again** sends the same ask with `intent: "plan"` and the
  chips (a follow-up's: after the run it followed, Dd6).
  - The outcome's chips (`planChips`) are the ask's wishes, then "7 days"
    and — said, or from My days — "for 2", and "no leftovers" from My days.
  - `readWish` reads a people count ("for 2", "for 2 now", "serves 4") as
    a new `about: "people"`; `WISH_BY` gains `settings`.
  - A run given chips (De2-7) takes the days, the people, leftovers, the
    skipped meals and a component from the chips; the words still give the
    meals named, the start, a leftovers window and a cook budget.
- **Plan follow-ups plan again** — `intents/planChain.ts` (which
  conversation; light) and `intents/planFollow.ts` (the rerun):
  - `planChain` walks up as 57d's `onlineChain` does; the first run with
    an intent of its own decides: a days plan (or a follow-up of one that
    read nothing). Where it stands: saved (its `group_create` applied, by
    57c's `savedPlan`, or a follow-up's Replace applied) or held.
  - `followUpIntent` (and `intentAtStart`, `settleIntent`, `runAgentJob`,
    `startAgentRun`) gives a follow-up the plan intent `by: "follow-up"`
    ("Planned again" on the page, "planned again" in the CLI) only when it
    asks something of the plan (De2-10): `intent: "plan"`, the plan's
    chips sent, or at least one change read (`followsPlanAsk`, in the
    light `intents/planFollowRead.ts`, asked the same way by `job.ts` and
    `runs.ts`). "Thanks" or "now find soups online" go on as before 58e2:
    the open loop (Db2). `intent: "plan"` on a follow-up of anything else
    is refused (400). Online still comes first.
  - `readPlanFollow` reads the follow-up in code, clause by clause
    (De2-2): "swap Tuesday's dinner (for something vegetarian)", "replace
    the bo ssam", "make Thursday vegetarian", "I'm skipping lunch on
    Friday", "use the chili for one more meal", "add snacks", "drop the
    protein target", "less sodium" / "more protein" / "fewer calories"
    (De2-4), "no fish", "for 2 now", any other wish `readWish` reads; "thanks"
    and the like are passed over.
    - A clause naming a day is about that day (De2-11): "no meat on
      Monday" makes Monday's meals "made without meat" (judged), "skip
      breakfast on weekends" skips Saturday's and Sunday's, and every day
      named counts ("no lunch on Friday or Saturday", "skip Friday lunch
      and Saturday dinner"; days named together stay one clause). One no
      meal-level rule reads is unread, with why ("a target holds for every
      day") — never a wish for the whole plan.
    - "Swap Mon and Tue dinners" / "swap Monday's dinner with Tuesday's"
      trades the two meals (De2-12); "change Tuesday to Thursday" or "…
      for lunch" is unread with a hint — a weekday or a meal is never what
      a dish is swapped for.
  - `planWishChanges` sets them beside the earlier chips through
    `mergeWishes`: a wish replacing one of its subject (the same nutrient,
    people, days, leftovers, or meal) is `proposed-change` (was → now),
    a new one `proposed-add`, a dropped one `proposed-drop`; "add snacks"
    drops "no snacks". `structureFrom` turns the chip changes into the
    plan's days, meals, people and leftovers.
  - **The rerun** (De2-3): every meal the follow-up doesn't touch is
    pinned (`pinsOf` → `planDays`' new `pinned`); a swapped dish is kept out
    (`exclude`); a swap's "for something vegetarian" and "make Thursday
    vegetarian" limit those meals to what the judge passes (`only`, ≤ 24 a
    role); a skipped meal is left out on its day (`skip`); one more meal of
    a cook pins the next free lunch or dinner in its window to it. A new
    diet judges the kept dishes and plans again the meals it rules out; a
    changed target plans again the days that would miss it with their kept
    meals (a trial run with no search). Seeded by the first ask and the
    follow-up.
  - **The answer**: "I planned it again with your changes, keeping every
    other meal as it was", **What changed** (`planDaysDiff`: "Tue dinner:
    Bo Ssam → Chicken Tinga", "Fri lunch: Bo Ssam → skipped", "For 2 now
    (was 1): …"), then the days as 58e1 says them.
  - **The write** (De2-5): one new held `group_create`, never
    auto-approved; when the plan before was saved, 56c's two alternatives
    instead — **Replace** (a `group_set_items` of the new days, built in
    code and held against the plan's items as they are now) or **Save as
    a new plan**. A run that writes as it goes (the CLI) holds neither and
    says so.
  - A follow-up it can't read holds nothing and names the words, with
    examples of what it reads (57a's rule); one part read and one not
    (De2-2) holds nothing too, names the unread part and says to send it
    on its own.
  - **What the follow-ups said of single meals is kept** (De2-13): the
    meals skipped, the dishes swapped out and the meals made something
    (their judged lists) are stored in the plan's `basis` and merged each
    time, so "skip Friday lunch" then "less sodium" keeps Friday's lunch
    skipped.
  - **An earlier plan still held is superseded** (De2-5): the rerun's
    `group_create` takes its name and slug and is stamped `supersedes:
{job, call}` (`planChain` reads the earlier run's pending create).
    The review saves one version at most — in one Save or across Saves,
    and from the earlier run's own review too (`supersedeGroups`, a
    cross-run `alternativePairs`; `laterVersions` reads the follow-ups of
    the run reviewed). The review marks the older `supersededBy`: the
    panel says "Older version — planned again below" (or "in a later
    follow-up") and starts it unticked, its card says so, and both keep
    their Save.
- **The planner** (`common/util/planDays.ts`): `DaysInput` gains `pinned`
  (`PlanPin`: a cook, a component's cook, leftovers of a meal, a
  component's user; and its side), `exclude`, `only` and `skip`. A pinned
  meal is placed first and never moved (its side neither); a kept leftover
  eats whatever is cooked at its meal now; a pinned component is not
  placed again; a meal with its own list takes only leftovers on it; a
  leftover whose meal is gone is left empty, never pointing at nothing.
  58e1's tests are unchanged and pass.
- **`PlanDaysOutcome`** gains each dish's `part` (main / side / dish),
  `basis` (how the plan was read: the days, start, slots, people,
  leftovers, window, budget, desserts, components — what a follow-up
  reruns from) and, on a rerun, `changes`. `runPlanDays` is now its
  steps as exported functions (`resolveDaysRead`, `componentUsers`,
  `daysPool`, `daysOutcome`, `daysAssumed`, `holdDaysPlan`), shared with
  the rerun.
- **Settings › My days** (`/settings/my-days`, under You in the settings
  nav, on every role): the meals in a day (and your own, "pre-workout"),
  people, daily targets as wishes (one a line), leftovers on or off, how
  many days they keep, cooks a week; Save, and **Use the defaults**.
  - `controller/agent/myDaysCheck.ts` (pure: `parseMyDays`,
    `targetProblem`, `cookBudgetFor`) and `myDays.ts` (`readMyDays`,
    `writeMyDays`, `clearMyDays`): `settings.json`'s `myDays`, as 53b's
    preferred sources are; checked when read (De2-8).
  - A days ask: My days' meals, people, leftovers, window and budget stand
    in for what the words don't say, and its targets for a nutrient they
    don't name — never over a run's given chips. The chips say "from My
    days", and the answer's Assumed says what came from there. A nutrient
    the ask names stands in for My days' target of that nutrient only
    (review 8); the others still apply.
- **The grid's dish links** are `inline-flex min-h-6` (24 px, WCAG 2.2's
  target size); `sameDish` moved to `common/util/dishNames.ts` (re-exported
  by the planner) so the follow-up reader needs no planner.
- **Cases** w4 and w5 (`curator-cases.json`, pinned in
  `curatorCases.test.ts`), the days kind taking `follow` + `changes` (w4)
  and `addWishes` (w5):
  - **w4**: case w, then "Swap Tuesday's dinner for something
    vegetarian" as a follow-up: intent plan by follow-up; Tue · Dinner
    changed, to a dish the judge passed as vegetarian (the outcome's
    `days.edited`, read by `editedOf`), and no other meal but one eating
    from it (`changedMeals`, against the first run's held plan); targets
    met or said.
  - **w5**: case w, then its chips with "no snacks" added, run again as
    the page sends it: lunch and dinner only.

**Decisions** (amendments, 58e2):

- **De2-1 — the grid scrolls, it doesn't stack.** Under ~600 px the table
  scrolls sideways inside its own labelled, focusable region, the meal
  names sticky at its left. Stacking by day would need a second DOM or
  `display: block` on the table's parts, which drops the row and column
  headers for a screen reader; one real table serves every reader.
- **De2-2 — a follow-up is read in code, with no model call.** Each
  clause is a wish change or a meal edit. A clause it can't read holds
  nothing and is named, as 57a's unread line does — never a guess. A
  mixed follow-up (one part read, one not) holds nothing either, names the
  unread part and says to send it on its own line or ask.
- **De2-3 — what a follow-up keeps.** Every meal it doesn't touch is
  pinned. A kept leftover follows its meal, so "swap Tuesday's dinner"
  also changes Wednesday's lunch that ate it. A swapped dish stays out of
  the rest of the plan. A new diet replans only the meals whose dishes the
  judge rules out; a changed target replans only the days that would miss
  it (their component's cook stays).
- **De2-4 — "less" and "more".** With a target, a fifth less or more
  ("at most 2,300 mg sodium" → "at most 1,840 mg sodium"; "at least 120 g
  protein" → "at least 144 g"); calories move their range a tenth. With
  none, "low X" / "high X" (the label's daily value, De6). Either replaces
  the earlier wish, shown as changed.
- **De2-5 — the write.** Unsaved: one new held `group_create` under the
  earlier plan's name and slug, stamped `supersedes` the earlier held
  call; the review saves one of the versions at most (a free slug would
  let both save under near-identical names and break 55c's "my X plan").
  The older keeps its Save, marked "Older version". Saved: Replace (held
  against the items as they are now) or Save as a new plan, 56c's card.
  Never auto-approved (53b approves only online imports).
- **De2-6 — no Must toggle on a plan's chips.** The planner holds every
  wish as a target or a filter and says a shortfall; there is no "nice to
  have" for it to weigh. The chips keep 58d's Edit, Remove, Add, Run
  again and proposals.
  - **Amended by 59c (Dc7, Roger's f04):** a target, diet or ingredient
    chip has the Must toggle — nice is weighed and said when missed — and
    the meals, days, people, leftovers and a component "shape the plan"
    with no toggle. See `agent-epic-59.md`.
- **De2-7 — a run given chips.** The chips say the skipped meals, how
  many meals a day, leftovers, the days, the people and the component; the
  words say the meals named, the start, a leftovers window and a budget.
  Removing a days or people chip falls back to the words.
- **De2-8 — My days is the editor's, not the content's.** `settings.json`
  (`myDays`), checked when read; nothing saved (or a value that no longer
  passes) is the planner's own defaults, so a plan is as 58e1 made it. Its
  targets are laid on as must chips `by: "settings"`, each but one of a
  nutrient the ask names (that one the ask's); a run's chips win over all. The cook budget is a week's; a plan of N days takes
  N/7 of it, rounded up.
- **De2-9 — `planChain` is light.** `job.ts` and `runs.ts` read it before
  any plan runs, so it holds no planner and no nutrition seed; the rerun
  (`planFollow.ts`) is loaded with the intents. So is the reader
  (`planFollowRead.ts`), which they ask too (De2-10).
- **De2-10 — a follow-up plans again only when it asks something of the
  plan**: `intent: "plan"`, chips sent, or at least one change read.
  Anything else — "thanks", "now find soups online" — is the open loop, as
  before 58e2; the page's start answer uses the same rule, so it never
  says "Planned again" while the loop runs.
- **De2-11 — a clause naming a day is that day's.** A meal-level rule
  (skip, swap, trade, make, one more meal) reads it, or it becomes a
  `makes` for the days and meals it names (a diet, or something left out:
  "made without meat"), or it is unread. Never a whole-plan wish.
- **De2-12 — "swap A and B" trades two named meals** (each kept meal
  moved, its side with it; a meal eating from a traded one follows what
  is cooked there now). "Replace A and B" plans both again. A trade that
  would eat a meal before it is cooked plans both again, said in Assumed.
  A weekday or a meal is never the dish wanted ("change Tuesday to
  Thursday" is unread: moving a day is not supported).
- **De2-13 — the follow-ups' meal edits are the plan's.** Skips, dishes
  swapped out and meals' judged lists live in `basis` and carry to every
  later follow-up; a new edit of a meal replaces its old list. A new
  diet's judged-out dishes are not kept (the diet chip says it).

**Tests** (stand-ins only, never a real model):

- `test/curatorPlanFollow.test.ts` (new, 24):
  - the planner's pins: every kept meal kept, the swapped meal planned
    again without its dish and its leftover following; `only`; `skip`; a
    kept leftover of a meal that is gone;
  - `readPlanFollow` over the brief's follow-ups, a dish by name, a
    dropped target, "more protein", "fewer calories", an unread clause;
  - `planWishChanges` (a change, an add, a drop, My days' kept),
    `structureFrom`, `planDaysDiff`;
  - `parseMyDays` (defaults, normalising, 13 refusals), `targetProblem`,
    `cookBudgetFor`; `readDaysWords` over My days and over given chips;
    `withMyDaysTargets`, `planChips`; `readWish` for people;
    `checkWishes` taking `by: "settings"`;
  - `followUpIntent` / `intentAtStart` for a plan's follow-up;
  - end to end through `runAgentJob`: a follow-up swapping one dinner for
    something vegetarian (the judge's stand-in passes only the meatless;
    w4's scorer `changedMeals` finds nothing else changed and the new dish
    one the judge passed; What changed; never approved by the curator, with
    a preferred site and its approval on); a mixed follow-up holding
    nothing and naming its unread part; "now find soups online" and
    "thanks" going to the open loop; a saved plan offered Replace
    (`group_set_items` with `expectItems`, then `group_create`) and that
    Replace failing once the plan changed; an unsaved plan superseded —
    `supersededBy` in both runs' reviews, both versions refused in one
    Save and across Saves; a skipped meal kept through a second
    follow-up; a chip edit with "no snacks" (w5's shape);
  - review 1–8's reader: a day-scoped clause ("no meat on Monday", "no
    fish on friday", "skip breakfast on weekends", every day named, a
    day's target unread), "change Tuesday to Thursday" refused, trades,
    `followsPlanAsk`; `withMyDaysTargets` per nutrient.
- `test/curatorCases.test.ts`: w4 and w5 pinned, the days kind's new
  refusals, `changedMeals`.
- `test/curatorIntents.test.ts` and `test/curatorOnlineFollow.test.ts`: a
  follow-up's refused intent is now shown with `mine` (`plan` continues a
  days plan); the refusal names the plan.
- Playwright, `curator-intents.spec.ts`: "58e2: a whole-day plan as a day
  grid" (stubbed run: headers, cells, the footer's marks, cooking,
  shortfalls and assumed said once, axe; chips with no Must and "from My
  days"; add "no fish", Run again's `POST /api/agent` as `{prompt, intent:
"plan", wishes, hold}`) and "58e2: a follow-up planned again" (What
  changed, the new cell, axe; remove "2 days", Run again with `runId` the
  plan before). `my-days.spec.ts` (new): defaults, a refused target, save,
  reload, Use the defaults, axe.

**Gates run locally** — review round (MemAvailable 1.2 GB, so none:
CI is the gate, D7; the reader checked by a `tsx` probe of the pure
functions). First round (MemAvailable 6.2–8.7 GB at the time, through
`heavy.sh`): `pnpm --filter recipe-editor typecheck` clean; vitest on the
five touched files 155/155 (`curatorPlanFollow` 17/17,
`curatorPlanDays`, `curatorCases`, `curatorWishes`, `planDays`).
The full vitest suite is CI's (the local run waited on memory). The export's `tsc`, Playwright and any baseline are CI's.
Screenshots: the settings nav gains "My days", so a settings page's
baseline may move; taken from CI's render if one does.

**Roger to confirm:**

- A follow-up's words it can't read hold nothing (De2-2), rather than a
  rerun with the rest.
- Swapping a dinner also changes the lunch that ate its leftovers (De2-3).
- "Less sodium" is a fifth under the target (De2-4); calories a tenth.
- A plan's chips have no Must toggle (De2-6).
- An unsaved plan followed up is superseded: two held versions under one
  name, the newer ticked, one saved at most (De2-5).
- My days sits under You in the settings nav, on the Pi too.
- A follow-up that asks nothing of the plan goes to the open loop, not a
  "couldn't read" answer (De2-10).
- "No meat on Monday" is judged "made without meat" for Monday's meals,
  breakfast included (De2-11).
- "Swap A and B" trades; "replace A and B" replans both (De2-12).
- A dish swapped out stays out of every later follow-up's plan (De2-13).

**Traps (58e2)**

- **A dish's `part`** is new in 58e2; an outcome from 58e1 has none, and
  `pinsOf` reads a meal's first dish as its main and the next as its
  side.
- **Given chips, the words' skipped meals are not read** ("I skip
  breakfast" in the ask, its chip removed, puts breakfast back). A test of
  a run given chips must send the slot chips it means.
- **`onlineChain` is asked first**; `planChain` only when the
  conversation is no online search. A follow-up that names a plan to take
  a dish off or to replace still takes 55c's and 56c's paths.
- **Two versions share a slug.** `planCallFor` takes the last matching
  `group_create`, so a follow-up's card is its own call and not the older
  one; a test that looks a plan's call up by slug must do the same.
- **"and" between days** is joined before the follow-up is cut into
  clauses ("Friday or Saturday" → "friday & saturday"); a reader rule that
  splits on "&" sees the parts (`partCells`).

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
    `new-recipe-imported.png` baseline. It shows on the recipe page (58c's
    display has landed).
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

Run through /curator (curator-drive) on Claude (claude-sonnet-5). No GPU
window came: the transcription held the GPU all night, so no run
used the local model. Claude spend for all of epic 58's real runs: well
under $1.

- **2026-12-03, first round**
  - Leftover chili, run `01M8XG0RQBZQFPA5VS8FY5FAWR`: approved Leftover
    Chili With Cornbread Topping.
  - Breakfasts (`01M8XFVPZ8GQ6CSDYT382VB16B`) and snacks
    (`01M8XFZ79XKXHNAJAMQ1K620XK`) found nothing: SearXNG's DuckDuckGo was on
    a CAPTCHA, Brave was suspended, and Bing matched only a query's first
    word. That led to 58g.
- **After 58g**
  - Breakfasts, `01M8XQ08FW94ZFKCT0W3B7SGRC`: approved Cottage Cheese Egg
    Bake (29 g protein) and Breakfast Burrito Bowls (32 g); held Cottage
    Cheese Breakfast Rounds (12 g, under the floor), which led to 58h's Dh1.
  - Snacks, `01M8XQ08NEZESB9MYGRQT77T1F`: cancelled. Its import loaded
    qwen3:8b on the CPU during a Claude run, which led to 58h's Dh2.
- **After 58h**
  - Snacks, `01M8XWM6ARQMCR354XGZPWQZW5`: approved Protein Snack Pack (34 g)
    and Greek Yogurt Parfait (32 g); held Strawberry Watermelon Protein
    Shake (27 g, a drink); left out a kids' snack gallery as missing the
    15 g floor. No local model was touched.

## 58g — The online search on a degraded engine

Scope: from 58f's three real runs (2026-12-03, claude-sonnet-5 through
`drive.sh start-claude`). SearXNG's DuckDuckGo was on a CAPTCHA and its
Brave suspended; Bing answered, but matched only the first word of a long
query.

- `01M8XFVPZ8GQ6CSDYT382VB16B`, "Find 4 high-protein breakfast recipes I
  don't already have, at least 25 g protein a serving; make-ahead friendly
  is a plus": the queries ("high-protein breakfast recipe at least 25g
  protein per serving make-ahead friendly") found Merriam-Webster's "high",
  Cambridge, Wiktionary, a dispensary and a school. The plan read six of
  them, held nothing, and said "I found 0 of the 4".
- `01M8XFZ79XKXHNAJAMQ1K620XK` (high-protein snacks): the same.
- `01M8XG0RQBZQFPA5VS8FY5FAWR`, "Find 3 recipes that use leftover chili as
  an ingredient, like chili mac, chili-stuffed baked potatoes or Frito
  pie": dictionaries and IMDb's _The Leftovers_ for "leftover"; it held 1,
  never searched the dishes named, and skipped Kitchen Treaty's and
  LeelaLicious' leftover-chili roundups unread.

### Results

**Built** (branch `agent/58g-online-search`):

- **Junk dropped before any read** (`intents/onlineSearch.ts`, pure).
  - `junkUrl`: dictionaries (any host with "dictionar", Merriam-Webster,
    Wiktionary, thesaurus.com, vocabulary.com, Britannica), films and
    lyrics (IMDb, Rotten Tomatoes, Genius), grammar pages, shops and
    delivery (Walmart, Target, eBay, Etsy, Instacart, Kroger, Costco,
    DoorDash, Uber Eats, Grubhub), maps and listings (`maps.*`,
    Tripadvisor, Yellow Pages, MapQuest, OpenTable), and paths that are
    never a recipe (`/dictionary/`, `/thesaurus/`, `/definition/`,
    `/lyrics/`, `/maps/`, `/dp/`, `/product(s)/`, `/listing/`,
    `/title/tt…`). `notRecipeHost`'s forums, pins and Wikipedia count too.
  - `junkResult`: a row whose title, snippet and path hold no food word of
    the ask (`foodWords`: the subject's words less kind words like "high",
    "quick", "leftover", plus the named dishes' words) and no recipe word
    (cooking words and ~70 common foods: "pork", "cheese", "flour", so
    "Croquetas de Jamón" is kept by its snippet).
  - In `searchFor`, before the preferred-site filter: a junk row is counted
    and never becomes a candidate, so it spends no read. The run says it
    once per batch: "Left out 6 search results that are not a recipe page,
    unread: merriam-webster.com, dictionary.cambridge.org, imdb.com,
    en.wikipedia.org, …". `outcome.junk` is how many (by page).
- **A search of junk is a failed search** (`outcome.searchJunk`, Dg2): the
  searches answered, junk rows outnumber the recipe-looking ones, those are
  fewer than `ONLINE_RECIPE_ROWS_PER_SEARCH` (2) per search, and the run
  found fewer than asked.
  - The answer, in 53f's words: "Web search returned no recipe pages for
    “leftover chili” (6 of its results were dictionaries, shops and other
    pages that are not recipes), so I could not look for new recipes. That
    is not “you have them all”: no recipe page was found to compare with
    yours." The Heads up: "Most web search results were not recipe pages (I
    left out 6 unread), so the search engines may be struggling; the search
    service says these engines did not answer: …. Ask again later."
  - With some found, "I found 1 of the 3 …" stays beside it.
  - `/curator`'s card heading: "Web search returned no recipe pages".
  - The case runner's reason (`searchDownReason`): "web search returned no
    recipe pages (6 results were not recipes) (down: …)".
- **Short queries** (`queryTerm` in `online.ts`, Dg3). Every query is the
  subject and "recipe" with at most one modifier of at most three words.
  - Never a modifier: a nutrient number (`nutrientNumber`: a digit and
    `readWish`'s nutrient, or a label unit — "at least 25 g protein a
    serving", "under 500 calories"); a soft wish (`softWish`: the ask's
    clause that holds it says "is a plus", "would be nice", "ideally",
    "preferably", "if possible", "optional", "not required"); a negation
    (53e's De3-1); one with nothing left once its framing ("as an
    ingredient", "friendly", "style") and the subject's own words go
    ("uses leftover chili as an ingredient" of "leftover chili").
  - They still reach the judge as lettered constraints and stay wishes
    (58d): only the search words changed.
  - One constraint: the subject's query carries its modifier ("pulled pork
    recipe slow cooker", as before). Two or more: the subject's query is
    bare ("Thanksgiving croquettes recipe") and each searchable constraint
    keeps its own search (53e's De3), so 53e's distinct picks are as they
    were. A follow-up's query carries its own first wish (57d).
  - 58f's breakfast ask now searches "high-protein breakfast recipe" (and
    "best high-protein breakfast recipe").
- **The dishes an ask names** (`namedDishes`, Dg4): after "like", "such
  as", "e.g.", "for example", "for instance" or "including", to the end of
  the sentence, split on commas, "or" and "/", each one to five words. At
  most `ONLINE_NAMED_DISHES_MAX` (4), each searched as "<dish> recipe" and
  taken in turn with the subject's results. "chili mac", "chili-stuffed
  baked potatoes", "frito pie" for 58f's ask.
- **A roundup followed when the reads come up short** (Dg5). A result that
  looks like a roundup (`looksLikeRoundup`) was skipped; now it is kept
  aside. After the reads and 53g's searches for more, while fewer pages
  fit than asked (`enough()`):
  - up to `ONLINE_ROUNDUPS_MAX` (2) roundups whose title names every food
    word of the subject (`roundupsToFollow`: "10 Leftover Chili Recipes",
    never "25 Best Thanksgiving Leftover Ideas") are read with
    `page_inspect_list`;
  - each one's links go through the checks a search result meets (the
    conversation's pages, the junk sites, files, videos, "already yours" by
    the list's `existing` and by close name, the same dish as a page kept
    by title), then `page_inspect` as any page;
  - at most `ONLINE_ROUNDUP_LINKS_MAX` (8) reads each, outside the 6-read
    cap, stopping once enough fit. The pages read go to the same judge,
    `fitsWishes` and held imports.
- `page_inspect_list` joins `INTENT_PLAN_TOOLS` (read only; no new MCP
  tool, 59 / 45 unchanged).
- **Case x** (`curator-cases.json`): 58f's leftover-chili ask, new-imports,
  count 3, minCount 1, distinct, mustUse "chili". Pinned in
  `curatorCases.test.ts`.

**Decisions**

- **Dg1 — Junk is dropped by its site or its words, before any read.**
  - The word check needs neither a food word of the ask nor a recipe word
    to keep a row: either is enough. Kind words ("high", "leftover",
    "quick") never count as food words, since a dictionary's entry for
    them names them too. A subject of kind words alone uses all of them.
  - A preferred site's rows go through it too (the engine ignored
    `site:` on 2026-12-03 and answered Merriam-Webster).
  - PDFs and roundups are not junk: a PDF is a file of recipes, skipped as
    before (53e), and a roundup is kept for Dg5.
- **Dg2 — A failed search is `searchJunk`, beside 53f's `searchDown`.**
  - `searchDown` keeps its meaning (every search returned nothing).
  - `searchJunk` needs junk to outnumber the recipe-looking rows as well as
    fewer than two of those a search: a sparse but clean search (most of
    the stand-in tests) is never junk.
  - Only when the run is short: a run that found what was asked says
    nothing of the junk beyond its step.
- **Dg3 — One modifier, and the bare subject when there are several.**
  Before, the subject's query joined every constraint's words (19 words
  for the croquettes, 53e). With two or more, each searchable constraint
  already had its own search, so the subject's query now carries none.
  Modifiers over three words are left to the judge rather than cut.
- **Dg4 — Named dishes are read in code, not by the model.** The read's
  schema is unchanged (stand-ins and 58e2's plan intent read it). "I'd
  like", "would like", "looks like", "more like that" and "like those"
  name no dish, and lists are not split on "and" ("mac and cheese").
- **Dg5 — A roundup is read through `page_inspect_list`, not 34f's
  `recipe_import_list`.** The picker and settle code (`roundupPicker.ts`,
  `roundupSettle.ts`) is the `/new-recipe` form's chunked import of ticked
  items; the curator only needs the list, then each link read and held as
  one `recipe_import` (D12: one held write per recipe, 53b's preferred
  source self-approval unchanged). `inspectList` is the same reading the
  picker shows: one request, the site's polite queue, the fetch guard.
  Links on the roundup's own site may be read even after a page of that
  site was (one page a site is the search results' rule): the site's
  queue spaces them.

**Review fixes** (Dg6–Dg10, after the first review):

- **Dg6 — `junkResult` keeps what it once dropped.** Drink words (cocktail,
  gin, rum, vodka, whiskey, tequila, syrup, juice, tea, coffee, punch, nog,
  spritz…), bun / dumpling / bao and receta / ricetta / recette / rezept are
  recipe words; a food or recipe word matches by its first five letters too
  ("croqueta" for "croquette"); a title with no Latin word (Hangul…) is
  judged by its site alone.
- **Dg7 — `namedDishes`.** A "like" that is a verb or a comparison (taste,
  smell, nothing, who, kids, people…) is skipped and the scan resumes just
  after it ("dinners we'd like, e.g. tacos" → tacos; "I'd really like, like
  hummus" → hummus); a list ends at the next marker, which starts its own
  ("like a Negroni, such as a Boulevardier" → both), and at an em or en dash.
- **Dg8 — an honest "search failed".** `searchJunk` needs nothing had and
  nothing close; with recipe-looking rows it says "few recipe pages"
  (`outcome.recipePages`), never "no recipe page was found". An errored
  search is not counted in `searches`. `notRecipeHost` matches `x.com` and
  its subdomains only (not "box.com").
- **Dg9 — a roundup's already-yours are capped** at 8 per list
  (`ONLINE_ROUNDUP_LINKS_MAX`) and the run says "…and N more on that list
  you already have."
- **Dg10 — `nutrientNumber`** needs a nutrient word with the number ("2 g of
  saffron" is an amount of a spice, not a nutrient).

**Roger to confirm** (review additions): the recipe words now include the
drinks, so a cocktail page for a food ask is read, not dropped.

**Roger to confirm:**

- a roundup's links may be read up to 8 per list beyond the 6-read cap,
  which on one slow site is about two minutes of polite reads;
- with two constraints or more the subject's query carries none of them
  (each has its own search);
- a constraint of four words or more is judged but never searched;
- the junk words: kind words ("high", "leftover", "quick", "easy", "best",
  "healthy") never make a result look like food.

**Tests** (stand-in model and search only):

- `test/curatorOnlineSearch.test.ts` (new):
  - `junkUrl` and `junkResult` on 58f's own rows (Merriam-Webster,
    Cambridge, IMDb, Wikipedia, Writing Explained, the dispensary, the
    school, the Chainsmokers' lyrics) and on rows to keep (Sally's, Forks
    Over Knives, a dish's other name);
  - `foodWords`, `nutrientNumber`, `softWish`, `queryTerm` (53e's searches
    unchanged), `namedDishes` (and the "like" that is a wish),
    `roundupsToFollow`;
  - the answer and the runner's reason for `searchJunk`;
  - case x end to end: junk for the subject's query, a page and a roundup
    (a schema.org ItemList on 127.0.0.1) for "chili mac recipe"; the junk
    never read and said, a search per named dish, the roundup followed
    until three fit, three held, case x's scorer matched;
  - every search junk: nothing read, `searchJunk` with the engines, the
    failed-search wording, the scorer's reason;
  - 58f's breakfast read: "high-protein breakfast recipe" first, no number
    or soft wish in any query, the four junk rows unread, both wishes
    lettered for the judge.
- `test/curatorOnlinePicks.test.ts`: the croquettes' subject query
  (`MAIN`, `K_MAIN`) and the no-dairy and cheese/slow-cooker queries are
  now bare (Dg3); every other assertion stands.
- `test/curatorCases.test.ts`: case x in the case list, and its fields.

**Gates run locally:** none (D7: MemAvailable 1.0–1.5 GB). Prettier on the
changed files; ESLint in the commit hook. `tsx` checks of `queryTerm`,
`nutrientNumber`, `softWish`, `namedDishes`, `foodWords`, `junkResult`,
`roundupsToFollow`, `onlineAnswer` and `searchDownReason` on 58f's own rows
printed the values the tests pin. CI is the gate.

### Traps (58g)

- The case stand-ins' searches put a word of the food in every row's
  snippet (`content: "pork"`, `"croquettes"`). A new stand-in whose rows
  have neither a food word of the ask nor a recipe word in title, snippet
  or path now drops them as junk (Dg1).
- A stand-in SearXNG that names engines as down answers a query that found
  nothing twice (53f's fallback retry). The 58g tests set
  `RECIPE_SEARCH_FALLBACK_ENGINES=off`, so each query is asked once.
- `nameWords` takes only a final "s" off ("dishes" → "dishe"), and
  `onlineSearch.ts` stems its own way ("dishes" → "dish", "potatoes" →
  "potato"): compare a row's words only with `foodWords`' output, never
  with `nameWords`'.

## 58h — What the real runs found

Scope: from the real Claude runs of 2026-12-03 (claude-sonnet-5, the
workstation on main `b75b0ecf`):

- breakfast run `01M8XQ08FW94ZFKCT0W3B7SGRC` ("… at least 25 g protein a
  serving") held Cottage Cheese Breakfast Rounds at 12 g, unmarked: the
  floor was read as a nice wish (Dd1);
- snacks run `01M8XQ08NEZESB9MYGRQT77T1F`: importing a held pick, the
  workstation's extractor loaded the local qwen3:8b although the run was on
  Claude. A transcription held the GPU, so the model ran on the CPU at
  1 tok/s and the run was cancelled by hand. Its Peanut Butter Protein Cups
  (7 g, under a 15 g floor) had the breakfast run's cause;
- w03 on Claude: case x failed "0 imports proposed" (its stored ask lacked
  58f's "that I don't already have", so `--intent auto` guessed `mine`), and
  case v failed Air Fryer Pizza Rolls, a scratch dough of self-rising flour
  and Greek yogurt, on a `mustUse` of yeast or baking powder.

### Results

**Built** (branch `agent/58h-real-runs`):

- **A nutrient number is a must** (Dh1, `wishes.ts`, `intents/online.ts`).
  - `nutrientWithNumber`: a wish `readWish` reads as a nutrient with an
    amount ("at least 25 g protein a serving", "under 400 calories",
    "between 20 and 30 g protein", "25 g protein"). "High protein" has no
    number and stays as it was.
  - `nutrientNumbersMust` makes those **must** wherever wishes are read from
    words: a first search's read (`readAsk`), and a follow-up's merged list
    (`readFollowUp`), which also lifts a nice one an outcome from before 58h
    stored. A chip's kind (`by: "you"`, `settings`) is the person's and
    stays; a run given its wishes still uses them as written (Dd4).
  - **The page's own label decides where it speaks.** `readPage` keeps the
    page's label (58c's `recipe.nutrition.perServing`, read off its JSON-LD
    by `page_inspect`) on the candidate. `pageMeetsNutrient` checks "at
    least", "at most" and "between" against it in code, units converted
    (g ↔ mg; "sugar" is the page's "sugars"; added sugars no page states).
    `meetsOf` takes the label's verdict over the judge's word, both ways;
    an unjudged page (the backfill, a stand-in) fits a nutrient number only
    when its label meets it. A page with no label, or none for that
    nutrient, keeps the judge's word (as Dg5 does for a page without
    ingredient lines).
  - **The judge sees the label**: a page's facts gain "the page's label:
    12 g protein a serving" for the nutrients the wishes name
    (`labelFacts`); with no nutrient wish the prompt is unchanged.
  - **"Enough" counts it**: a page whose label misses a must number doesn't
    count towards the reads' "enough" (`fitting`), so the reads go on for
    one that meets it; "The pages gave 1 of 3 that meet “at least 25 g
    protein a serving”" says so.
  - **Said with its number**: a page left out keeps `stated` (wish → "12 g
    protein") on `outcome.unfit`, and the answer reads "misses “at least
    25 g protein a serving” (12 g protein a serving)" — "misses", not "its
    page doesn't show", when the label showed it. A first search's musts
    read from words are "what you asked for" (heading "Left out: misses
    what you asked for"); a follow-up's and a given chip's keep 57e's and
    58d's words. Following 57e's rule: fewer, or none, said, never a pick
    under the floor; and 53b's preferred-source approval never takes a pick
    the label shows missing (`missesChecked`).
  - The chips show it as **Must** (the outcome's wish is `kind: "must"`);
    a chip the person toggles becomes theirs (`toggledWishKind`, below).
- **A Claude run's imports never load a local model** (Dh2).
  - **How an import picked its model before:** `applyLlm`,
    `readPastedText`, `assertLlmMode`, `videoFetchOptions` and the kept
    reading's key (`importReadingCache`) each defaulted to `llmConfig()`,
    the editor's own `RECIPE_LLM_*` — qwen3:8b on the workstation, whatever
    model the curator ran on; notes learning (47j) asked 47i's
    `editModels()`, local first. The online plan reads with `llm: "off"`,
    but a held pick's dry run, its Save and 53b's self-approval import with
    the default `auto`, which asks the model when the page's Recipe node
    has no body.
  - **Now** `runAgentJob` runs a Claude run's work inside `withClaudeRun`
    (`llm/agentContext.ts`, an `AsyncLocalStorage` beside 51a's
    `withAgentModel`). Inside it `importConfigIn` swaps any local config
    (Ollama or OpenAI-style) for the run's own Claude API config — or for
    none, which reads as `off` does (JSON-LD and the parsers; `force` is not
    refused, a paste is refused and says why). `importLlmConfig()` is the
    new default of every import entry point above; `applyLlm` and
    `readPastedText` apply the swap to a config handed in too.
    `notesModels()` gives notes learning the Claude API alone.
  - **A Save later** (`applyReview`) runs a held call from a Claude run
    (its transcript's start record, `claudeRunsIn`) the same way, with
    `editModels().claude` (`RECIPE_LLM_CLAUDE_API_KEY`, or the Pi's own
    Claude), or none.
  - **The backstop:** `onGpuLine` (every local call: `chat`, `chatTools`)
    refuses inside a Claude run before the GPU line is taken, `LlmError
("unconfigured", "a curator run on the Claude API never loads a local
model")`, so a path this phase missed fails loudly instead of loading
    a model.
- **The GPU placement guard today** (epic 37's D6, 40a), as asked, not
  changed: a local call takes the machine's `gpu` line (and its hooks),
  makes the call, and only **after** the answer — or after the call's
  180 s timeout — reads where the model sat (`/api/ps`, the amdgpu VRAM
  counters). Below 100% on the GPU, with a GPU hook that ran, it unloads and
  reloads once and asks again; otherwise it surfaces "the local model is
  running on the CPU" (with why: the desktop, or another program holding
  VRAM). Nothing reads free VRAM before the load, so a load while another
  program holds the card runs on the CPU until the timeout. Refusing before
  the load needs a VRAM check ahead of every local call and a fallback for
  each caller (an import's `off`, Edit with AI's Claude, the curator's
  loop): not small, so left for a backlog row. Dh2 keeps Claude runs off
  that path entirely.
- **Case x** (`curator-cases.json`): the ask is "Find 3 recipes that I
  don't already have that use leftover chili as an ingredient, like chili
  mac, …", as 58f's real ask said it; `--intent auto` now guesses `online`
  (pinned in `curatorCases.test.ts`). Otherwise unchanged.
- **Case v**: `mustUse` gains "self-rising flour" and "self-raising
  flour"; the unscored notes stay. (A first draft also had "yogurt dough",
  dropped in review: no ingredient line says it.) The scorer's `linesUse`
  reads a hyphen as a space either side, so "self-rising flour" matches
  "1 cup self-rising flour" and "self rising flour" (before, it folded the
  hyphen away and matched neither).

**Review fixes** (the orchestrator's review of `55cdcb14`):

- **A stray number is no nutrient's** (`readWish`, medium). It took the
  first number in the words, so "low calorie, ready in 30 minutes" and
  "low-calorie 30-minute dinner" became "at most 30 kcal", "high protein,
  5 ingredients or fewer" "at most 5 g protein" (inverted by "or fewer"),
  and "high-protein for 4 people" "at least 4 g" — each then an enforced
  must. Now a number counts only beside its nutrient (`nutrientNumberAt`):
  a unit after it ("25 g", "400 calories", "1,800-calorie"), a nutrient's
  words after it ("25 protein") or before it ("protein of 25 g", "calories
  under 400"), and never when a count of something else follows it
  (minutes, hours, ingredients, people, persons, servings, days, recipes,
  meals, weeks, items; "20-30 minutes" as a range too). With no such
  number, "low" / "high" decide before "or fewer" / "under", and the wish
  is the non-numeric one it was before 58h: nice on a first search.
- **The person's chip stays theirs** (medium). Ticking or unticking Must
  changed only `kind` and left `by: "ask"`, so a typed follow-up's
  `nutrientNumbersMust` lifted an unticked floor back to must.
  `toggledWishKind` (used by `WishChips`) now makes the chip `by: "you"`,
  as an edit already did (a Settings wish stays `settings`); the lift then
  touches only wishes read from words — a follow-up's new ones, and an
  earlier run's `ask` ones (a pre-58h outcome's nice floor).
- **A Claude run's job, retried from /jobs, stays off the local model**
  (minor). `retryJob` ran outside `withClaudeRun`, so a failed import of a
  Claude run, retried, read with the local model. `startSpec` now marks a
  job started inside a Claude run (`claudeRun: true` on the recorded spec,
  `CLAUDE_RUN_KEY`; no handler reads it), and `retryJob` runs a marked
  job's retry inside `withClaudeRun` with this editor's
  `editModels().claude`, or none.
- **A label that is the whole recipe's is not checked** (minor).
  `labelNotPerServing`: a serving size that says the whole recipe ("1
  recipe", "whole batch", "1 pan", "entire loaf", "total" — but not "1 slice
  (1/12 of the cake)" or "1 whole egg"), a serving size that is the
  recipe's whole yield ("12 cookies" of a recipe that makes 12), or kcal ×
  the yield's servings over `WHOLE_RECIPE_KCAL_MAX` (20,000 kcal). Such a
  label is left off the candidate, so no nutrient number is checked against
  it and the judge decides, as for a page with no label; the judge's facts
  say "the page's label may be the whole recipe's (…), not a serving's",
  and the run says "Not checking “X”'s nutrition label against what you
  asked: …" when a wish names a nutrient.
- Case v's "yogurt dough" `mustUse` entry dropped (above).

**Decisions**

- **Dh1 — A nutrient with a number is a must, wherever it is read from
  words** (amends Dd1). A number is a floor or a ceiling the person set,
  not a nice-to-have: 58h's breakfast run held a 12 g pick for "at least
  25 g protein". Where the page states its nutrition the code decides,
  either way; where it doesn't, the judge does. A chip's kind stays the
  person's, so flipping the chip to nice and running again still offers a
  close pick, marked. A number counts only beside its nutrient (the review
  fix above): a stray count ("30 minutes", "for 4 people") never makes a
  "low calorie" or "high protein" a must.
- **Dh2 — A Claude run's work never loads a local model.** Its imports read
  with its Claude API config (the run's own; at a later Save, this
  editor's `editModels().claude`), or with no model. A Claude run is chosen
  to stay off the GPU, and the GPU may be someone else's. The Claude
  reading costs a little outside the run's $1 budget (46d counts the run's
  own turns); it is logged on the import's `llm.*` step as any Claude
  reading is. A Retry from /jobs of a job the run started reads the same
  way (the spec's `claudeRun` mark).
- **Dh3 — A whole-number ask is met by a label's rounding**: "at least 25 g"
  takes a label's 24.6 g (printed as 25 g) and not 24.4 g; a decimal ask
  compares exactly. An "is" ("25 g protein"), a share ("10%") and added
  sugars are the judge's. A label is a serving's unless it says otherwise
  (the whole-recipe check above); a label that may be the whole recipe's is
  the judge's too.

**Roger to confirm:**

- Dh1: "25 g protein" with no "at least" is a must too, judged by the
  model only (the code checks floors, ceilings and ranges).
- Dh2: a Claude run's import reads a bodiless page with Claude (a few cents
  a page, outside the run's budget) rather than not at all. The other
  choice is `off` always.
- Dh2: a Save of a Claude run's held import, days later, also stays off the
  local model, even when the GPU is free.
- The placement guard: a pre-load VRAM check (refuse and fall back rather
  than run on the CPU) — added as a backlog row (`backlog.md`).
- The whole-recipe label check's limit, 20,000 kcal for a recipe's
  servings together, and its serving-size words.

**Tests** (stand-in model, stubbed `fetch`; never a real model):

- `test/curatorWishes.test.ts`: `nutrientWithNumber` over numbers and not;
  `nutrientNumbersMust` (the words' must, a chip's nice kept);
  `pageMeetsNutrient` (floors, ceilings, ranges, g ↔ mg, sugars, the
  rounding, and when it can't tell); `labelFacts`.
- `test/curatorOnlineSearch.test.ts`:
  - 58g's breakfast run now holds the two picks the judge says meet the
    floor and leaves out the two that miss it, with the floor `must` and
    "make-ahead friendly" `nice`, and "what you asked for";
  - pages with JSON-LD labels (12, 30 and 28 g protein): the judge is
    wrong both ways and the labels decide; the judge's prompt shows each
    label; the 12 g page left out with "(12 g protein a serving)";
  - one page under the floor: nothing held, said;
  - a Claude run (`model: "claude"`, a local `RECIPE_LLM_URL` beside
    `RECIPE_LLM_CLAUDE_API_KEY`): a bodiless page's held dry run reads with
    Claude (a stubbed `api.anthropic.com`), and its Save too, the local
    model never asked; `claudeRunsIn`.
- `test/llmContext.test.ts`: `applyLlm` handed the local model reads with
  the run's Claude; with no Claude it reads as `off` (and says so), `force`
  isn't refused, a paste is; `importLlmConfig` and `notesModels` by the
  run, the Pi's own Claude kept; the `onGpuLine` backstop refuses before
  any request.
- `test/curatorCases.test.ts`: case x's ask and its `online` guess, case
  v's `mustUse`, a self-rising flour dough passing, `linesUse` with hyphens.
- Review fixes: `test/curatorWishes.test.ts` — the four review phrases and
  three more read with no number (and stay nice), numbers beside their
  nutrient kept ("protein of 25 g", "calories under 400", "a 1,800-calorie
  day", "between 20 g and 30 g protein"), a number with no nutrient beside
  it an ingredient's; `toggledWishKind` (by "you", Settings kept, no lift);
  `labelNotPerServing` over whole-recipe sizes, the whole yield, the
  calorie limit and real servings. `test/curatorOnlineFollow.test.ts` —
  a first search reads the floor must, the person unticks it and runs
  again, and a typed follow-up keeps it nice. `test/jobSurfaces.test.ts` —
  a job started in a Claude run is marked (and no other), and a marked
  import retried through `/api/jobs/<id>/retry` asks no local model.

**Gates run locally:** none (D7: MemAvailable 3.9–4.1 GB). Prettier and
ESLint in the commit hook. `tsx` checks of `readWish` / `pageMeetsNutrient`
/ `labelFacts` on the test's phrases, and of `applyLlm`, `assertLlmMode`,
`readPastedText`, `importLlmConfig`, `notesModels` and the `chatJson`
backstop inside and outside `withClaudeRun` (with `fetch` stubbed), printed
the values the tests pin. CI is the gate.

### Traps (58h)

- **`AsyncLocalStorage` is the rule's carrier.** Work a Claude run starts
  outside its async chain (a timer, a queue consumer in another process)
  would not see `withClaudeRun`; the import seats run in-process and in
  the chain today (51a's `withAgentModel` relies on the same). The
  `onGpuLine` backstop only catches what runs inside the chain too.
- A test that runs a Claude run end to end must stub `fetch` for
  `https://api.anthropic.com` and pass every other request to the real
  `fetch` (the 127.0.0.1 pages, the SearXNG stand-in): the curator's Claude
  config always names the real API.
- The kept reading (38c) is keyed by the model: a Claude run's import and a
  local import of the same page keep separate readings.
- **`by` is who set a wish's kind.** Any UI change to a chip's kind or
  words must make it `by: "you"` (`toggledWishKind`, the edit), or a later
  reading of words (`nutrientNumbersMust`) may overrule the person.
- **A number in a wish's words is not its nutrient's by default.** Read it
  only beside the nutrient (`nutrientNumberAt`); a phrase the model didn't
  split ("high protein, 5 ingredients or fewer") carries other counts.

## Close-out

Closed 2026-12-03 (main `8aedc261`).

### Deployment

- **Workstation:** runs `8aedc261` (`BUILT_FROM` matches, health 200); it
  was updated three times through the heavy slot.
- **Pi:** not deployed (Roger's): `pnpm deploy:pi`. No reindex needed: no
  phase changed `indexVersion`.

### Merged

Skeleton #423; 58d #424; 58a #425; 58b #426; 58e1 #427; 58c #428; 58e2
#429; 58g #430; 58h #431.

### Real runs (58f)

See 58f's Results: one approved leftover-chili import, three approved
breakfast and four snack picks after 58g and 58h, two runs that found
nothing on a degraded search night, one cancelled for loading the local
model. Spend well under $1.

### Cases on Claude

claude-sonnet-5, scratch clone `e9f34a56`, `--intent auto`.

| Case              | Result | Note                                                                                                                                                                                                                                                                                     |
| ----------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| w, w2, w3, w4, w5 | pass   |                                                                                                                                                                                                                                                                                          |
| x (after 58h)     | fail   | 3 picks (Frito Pie, One Pot Chili Mac and Cheese, Chili Mac and Cheese); the runner flagged One Pot Chili Mac, whose ingredients name no chili (it makes chili from scratch, not from leftovers). A real miss: the judge accepts a dish named for chili that doesn't use leftover chili. |
| v (after 58h)     | fail   | The follow-up found nothing new on a degraded search night.                                                                                                                                                                                                                              |

### w03 on qwen3.5:9b (2026-12-03, 07:19–07:34)

the transcription session's operator held transcription for one window. Cases twice each,
`--intent auto`, scratch clone `e9f34a56` (clean after every run), script
`$CLAUDE_JOB_DIR/tmp/58/w03/run-qwen.sh`, results `runs-qwen-58.jsonl`:

| Case | Run 1 | Run 2 | Seconds              |
| ---- | ----- | ----- | -------------------- |
| w    | pass  | pass  | 16 / 5               |
| w2   | pass  | pass  | 5 / 5                |
| w3   | pass  | pass  | 253 / 190 (16 turns) |
| w4   | pass  | pass  | 67 / 47              |
| w5   | pass  | pass  | 10 / 9               |
| x    | pass  | pass  | 60 / 59              |

12/12, every run `done`, nothing written. x passed both runs on qwen, where
it missed once on Claude. The rerun stopped at v's first run: Claude Code's
memory guard killed the runner when free RAM fell to 159 MB (an unrelated
process and the editor; ~8 GB free a minute later), and it is not restarted
unasked. qwen3.5:9b was unloaded and the transcription session told "done, unloaded".

### Owed

- **w03 on qwen3.5:9b, the rest:** v twice, and e, j, k, g, h, s, t once
  (`DEADLINE=<epoch> run-qwen.sh 2 v`, then `… run-qwen.sh 1 e j k g h s t`),
  in a GPU window from the transcription session.
- **Case x's judge miss:** a dish named for chili that doesn't use leftover
  chili.
- **Backlog:** a pre-load VRAM check before a local model loads.

### Roger's steps

1. Look at the confirm page.
2. Optionally run the 58c backfill (dry-run only so far).
3. Set My days in Settings.
4. Deploy the Pi (`pnpm deploy:pi`).

### Confirm page

https://claude.ai/artifact/CdEDFcGR9LrrsLCG3APkMq: 45 rows across 58a–58h.

**Roger's answers (2026-12-03): 40 of 45 OK, 5 changed** (b02, c01, c03,
e07, f04), with notes on a01, c04, c05, e03, e05 and h05. They are epic 59;
see `agent-epic-59.md`.
