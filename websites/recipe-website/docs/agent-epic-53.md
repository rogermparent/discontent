# Epic 53 — Roger's epic 52 answers built: plans for N, preferred-source imports, cut-off names, a shorter Claude prompt

> **This is the durable source of truth for epic 53.** Read it before
> touching the curator's plan intent or case runner
> (`editor/controller/agent/intents/*`, `editor/scripts/agentMeasure.ts`),
> held writes and their review (`held.ts`, `review.ts`), the curator's
> prompt (`skillText*.ts`), the shopping tidy, or ingredient-name
> suggestions on the edit page. The orchestrator updates the roadmap
> **Status** column and the **Now** line; workers add their phase's
> **Results** and **Traps** under their own headings, with decision
> amendments numbered by phase letter (`Da1`, `Db1`…). Background:
> `agent-epic-52.md` (its Close-out and Roger's answers), `agent-epic-51.md`
> (intents as plans, the case runner, curator-drive, preferred sources in
> 51g), `agent-epic-50.md` (the shopping tidy), `agent-epic-45.md` (marked
> suggestions on the edit page).

Status vocabulary: ✅ done · 🟡 next / in progress · ⏸️ deferred · ⤴️ superseded · 📝 proposed.

**Now:** 53a and 53c in progress (2026-11-30).

## Context

Roger answered epic 52's confirm page on 2026-11-30: all 21 rows OK. Two
were questions he answered yes (e02, e04), the four 52f proposals were
approved (w01–w04), and d01 carried a note. w01 (every curation ask through
`/curator`) and w03 (rerun the cases after curator code changes, unasked)
change how Claude Code works; 53a writes w01 into the skill and CLAUDE.md.

## Roadmap

| Phase | What                                                                                                                                          | Size | Branch                    | Status |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------- | ---- | ------------------------- | ------ |
| 53a   | "for N" after a dish scales the whole plan (e02); the scorer counts a held create with a source URL (e04); w01/w03 in the skill and CLAUDE.md | S    | `agent/53a-plan-for-n`    | 🟡     |
| 53c   | A cut-off ingredient name ("butterm") settled from the recipe's own steps (d01)                                                               | S    | `agent/53c-cutoff-names`  | 🟡     |
| 53b   | Imports from preferred sources approved by the curator itself (w02)                                                                           | S–M  | `agent/53b-auto-approve`  | 📝     |
| 53d   | A shorter curator prompt for Claude, measured (w04, ≤ $3)                                                                                     | M    | `agent/53d-claude-prompt` | 📝     |

## Decisions

- **D1 — Autonomy** as in epic 52: the conservative, reversible option at a
  real choice, recorded under **Roger to confirm**.
- **D2 — No new MCP tool**; the 59 / 45 counts stay.
- **D3 — Never a real model in tests or CI.**
- **D4 — Marked, not silent** (`ai-changes-need-approval`): 53c's
  suggestions are marked and accepted by a person. 53b is the one exception
  Roger approved (w02), and its imports are still marked as approved by the
  curator on the run.

## 53a — Plans for N, the scorer, the skill

Scope: in the plan intent, a count after a named dish ("the pernil for 6")
sets the whole plan's servings, so the other courses scale too; "2
servings of the tart" plus "a simple side" (case g) still scales only the
tart. The case runner's new-imports check also counts a held
`recipe_create` with a `source.url` not already in the bank. The
`curator-drive` skill and CLAUDE.md say every curation ask goes through it
(w01) and that the cases are rerun after curator code changes (w03).

### Decisions (53a)

- **Da1: the plan's servings come from the ask's words before the model's
  read** (`planServings` in `intents/plan.ts`; Roger's e02). Until now the
  plan took the read's `servings`, and each named dish took its own
  `servings` or else the plan's (51b Db13). Two reads broke that.
  Claude (52e, h run 3) gave "the pernil for 6" to the pernil only, so the
  breakfast and the dessert were not scaled. qwen3.5:9b (51b's real g runs)
  gave "2 servings of the tart" to the whole plan, so the side came out
  ×1/3. Now, in code:
  - a **"for N"** anywhere in the ask (`servingsFor`: "the pernil for 6",
    "dinner for six people", "for two of us") sets the whole plan's
    servings, and every course scales to it. A "for N" that counts meals
    or time is not a count of people ("for 5 dinners", "for 2 days", "for
    6pm", "for 6:30"), and neither is "for 2 servings of the tart". When
    several "for N"s disagree ("the pernil for 6 and the tart for 2"), the
    plan gets no count from the words.
  - **"N servings of <dish>"** (`servingsOfDishes`) belongs to that dish
    alone. A dish whose words match it takes that count. The read's plan
    count is dropped when it is only that number and the ask has no "for
    N". So g's side gets no servings, as Db13 meant.
  - Otherwise the read's counts stand, as before.
  - The read's system prompt also says that a count after a named dish is
    the whole plan's.
- **Da2: plan cases can score servings.** `PlanCase` gains `servings` (the
  whole plan: every item's note says "N servings") and `dishServings`
  (slug → a dish's own count, which wins over `servings`). With either one
  set, every item must say exactly what they give it, and an item they give
  nothing must say no servings. Case h has `servings: 6`. Case g has
  `dishServings: {"cranberry-curd-tart": 2}`, so a side that says "2
  servings" fails. Before this, h's scorer checked only the tag, the pernil
  and the item count, so it passed Claude's run 3 (where the 6 went to the
  pernil alone). Now that run fails. `dishServings` slugs count as case
  slugs (`caseFileFaults`). A loop run that writes `slug:Label@2` items
  carries no note, so it now fails g and h on servings.
- **Da3: a held `recipe_create` that cites a page counts as an import**
  (Roger's e04). `proposedImports` now returns each `recipe_import` and
  each `recipe_create` whose `recipe.source.url` is an http(s) URL, in call
  order. Each entry carries a `tool` field. One source counts once across
  both tools (the same `sourceUrlKey`). The checks are the same as for an
  import: held, not a source already in the bank (`callUrls` now passes a
  create's `source.url` to `existingBySource`), and not a name close to one
  in the bank. A create that cites no page (no source, a name only, a
  non-http URL) is not an import, so the count stays short.

### Results (53a)

- **Code:** `editor/controller/agent/intents/plan.ts` (`servingsFor`,
  `servingsOfDishes`, `planServings`, the read's prompt line),
  `editor/scripts/agentMeasure.ts` (`PlanCase.servings` / `dishServings`
  and their parsing, `groupItemServings`, `createdSourceUrl`, `callUrls`,
  `proposedImports` with creates), `editor/scripts/agent-measure.ts` (passes
  the new facts through), `editor/scripts/curator-cases.json` (g and h, as
  Da2 says).
- **Skills (w01/w03):** `curator-drive/SKILL.md` has a new description
  (every curation ask: import, find, plan, organize) and a new "When to use
  it" section. Direct tool calls stay for editing a recipe's text, a
  one-field fix, and git, or when Roger says so. When the editor is down or
  the GPU is busy, it tells Roger and waits rather than falling back to the
  tools. Step 9 is now "After curator code changes, rerun the cases",
  unasked: qwen3.5:9b when the GPU is free (never pausing the transcription
  lane), Claude only up to $1 a run, and each miss becomes a case and a
  fix. `recipe-curator/SKILL.md` has a new description and a
  claude-code-only note that names it the direct route, not the default
  for curation asks. CLAUDE.md's curator-drive paragraph says the same.
  `generate-skill-text` was rerun and left `skillText.generated.ts`
  unchanged, because the frontmatter and claude-code-only sections are
  cut from it. No specVersions pin touches these files.
- **Tests:** `test/curatorIntents.test.ts` has 4 new tests:
  - the readings: "for N", what is not "for N", "N servings of";
  - `planServings` on both models' reads of g and h;
  - h end to end with Claude's read: every item "6 servings", the pernil
    ×3/4, the gingerbread ×1/8, h's scorer passing;
  - g end to end with qwen's read: the side unscaled and g's scorer
    passing.

  `test/curatorCases.test.ts` has 5 new tests and grows 3:
  - new: a create that cites a page counts; one with no page does not; a
    create whose source you have, whose name is close to yours, or that
    was written fails; an import and a create of one page count once;
    servings scoring (h's 52e run 3 fails, g's side "2 servings" fails);
  - grown: the case file pins g's and h's new fields; parsing refuses bad
    `servings` / `dishServings`; `caseFileFaults` covers `dishServings`.

- **Gates** (heavy slot, load average about 20):
  - `pnpm --filter recipe-editor typecheck`: clean.
  - `pnpm --filter recipe-website exec tsc --noEmit`: clean.
  - `pnpm exec vitest run`: 4,709 / 4,718 passed, 222 files. The 9
    failures were in four files this phase doesn't touch (`cliJson`,
    `editFormRoundTrip`, `editorAuthNext`, `stepUsesForm`): 7 timeouts and
    2 timing assertions in the auth limit windows. Run again alone, those
    four files passed 85 / 85.
  - The two curator files: 77 / 77.
  - Playwright: not run, since nothing in the UI changed.
  - No real model was run. The orchestrator reruns the cases after merge.

#### Roger to confirm (53a)

1. Da1: any "for N" counts of people sets the whole plan's servings, not
   only one after a dish's name ("Christmas dinner for 6" does too). When
   two "for N"s disagree, neither is used.
2. Da1: when the read's plan count is the same number as an "N servings of
   <dish>" and the ask has no "for N", the count is that dish's only, so
   the other courses are left unscaled.
3. w01: the homepage strip, the pantry ("I bought Gnista") and the shopping
   list stay with the recipe-curator description's direct asks. w01 named
   import, find, plan and organize. Should those go through `/curator`
   too?

## 53c — Cut-off names from the steps

Scope: when an ingredient line's name is not a known ingredient and is a
prefix of exactly one word in that recipe's steps or notes ("butterm" →
"buttermilk"), propose the completion: a deterministic rename suggestion in
the shopping tidy, and a marked suggestion on the edit page's ingredient
line (accept / dismiss). Two candidate words → no suggestion, with the
reason.

## 53b — Preferred-source imports approved by the curator

Scope: a held `recipe_import` from a site in Settings › Preferred sources
that passed "already have" and was picked as a fit is applied at the end of
the run through the review's own Import path, marked "Imported — preferred
source, approved by the curator" on the run with a way back (the commit).
A switch in Settings › Preferred sources, on by default. Everything else
stays held.

## 53d — A shorter prompt for Claude

Scope: a condensed view of the curator's system prompt for Claude (the
~74k-character skill text is ~25k tokens of every open-loop turn), tokens
measured before and after, and cases e–j plus the five open-loop asks run
once each on Claude (≤ $3) to check nothing regresses.

## Close-out
