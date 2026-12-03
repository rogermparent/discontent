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

## 58d — Wishes as chips (57 d01)

Scope: plan phase 2.

- The `Wish` type, its readers and merge, and the migration from string wishes.
- The online intent and its follow-ups on Wish objects.
- `spec.wishes` on `/api/agent`.
- `WishChips` on /curator, with Run again and proposed chips.
- Online result cards that show each wish's meets and misses.

### Results

## 58b — Nutrition on the recipe and edit pages

Scope: plan phase 3.

- The Nutrition panel, including on the export as an opt-in.
- Add nutrition, bank → model, with Keep / Undo / Save to the bank and a servings estimate to keep.
- The `nutrition` job kind, `recipes nutrition`, `POST /api/recipe/<slug>/nutrition`, and Settings › Conversions › Nutrition.

### Results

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

## 58f — Content for whole-day plans

Scope: plan phase 7.

- The gaps a plan dry run on the real repo shows, filled through /curator (curator-drive).
- Preferred-source picks approve themselves; the rest stay held for Roger.

### Results

## Close-out
