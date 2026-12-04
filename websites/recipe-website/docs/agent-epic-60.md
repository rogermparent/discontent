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

## 60b — "Ones that use X" (59 k01)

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
