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

## 59b — Page labels (58 c01, c03, c04)

### Results

## Close-out
