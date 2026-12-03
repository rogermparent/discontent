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
