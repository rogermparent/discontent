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

## 59b — Page labels (58 c01, c03, c04)

### Results

## Close-out
