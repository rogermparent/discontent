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

## 53c — Cut-off names from the steps

Scope: when an ingredient line's name is not a known ingredient and is a
prefix of exactly one word in that recipe's steps or notes ("butterm" →
"buttermilk"), propose the completion: a deterministic rename suggestion in
the shopping tidy, and a marked suggestion on the edit page's ingredient
line (accept / dismiss). Two candidate words → no suggestion, with the
reason.

### Decisions (53c)

- **Dc1 — Known names are never completed.** A line's last name word, its
  written word or every word of its name key in the vocabulary → nothing.
  The vocabulary (`cutoffVocabulary`) is built in: every word of the aisle
  list's entries (`DEFAULT_AISLE_WORDS`), the gram chart's keys
  (`BUILT_IN_GRAMS`), `BARE_NAMES` both ways, the staples, plus
  `CUTOFF_KNOWN_EXTRA` (butt, mince, hock, shank, loin, chuck, rump, flank,
  chop, tip — real words the lists lack, found by the corpus measure:
  "pork butt" was read as a cut-off "butter" and "pork mince" as
  "minced"); callers add the grams bank's keys (the edit page's surface,
  the tidy's `readGramsBank`). Words seen across recipes are **not** used
  (the corpus held the typo itself, and the edit page would need the
  whole corpus fetched): the measure below shows the built-in set is
  enough.
- **Dc2 — Where words are read:** the steps (and their group names), the
  recipe's notes, and every other ingredient line; not the title or the
  description ("Buttermilk Doughnuts" is no evidence for one line). The
  reason names the first place, in that order.
- **Dc3 — One word, or nothing.** The cut-off is the line's last name word
  as written, 3 letters or more; a candidate starts with it and has at least
  one letter more. Words are folded and compared by their singular, so a
  plural is the same word ("egg" → "eggs" is none). An inflected form
  counts as its base when the base is another candidate or a known word
  ("buttered" is butter, "creamy" cream, "baking" bake), so "butte" with
  "a buttered pan" and "the buttermilk" is two words: nothing, and the
  reason says "fits both butter and buttermilk". The completion is written
  as the recipe writes it most often (the first seen on a tie), in the
  line's case, replacing only that word in the stored line (markup kept).
- **Dc4 — The completion must name an ingredient:** a known name's last
  word (a head; a descriptor such as "minced" in "minced garlic" is no
  head), or another line's name's last word that is not an `-ed/-ing/-ly/-y`
  form; and it must be written in the recipe itself, not only reached
  through an inflection. "crea" with only "beat until creamy" → nothing;
  "bak" with "bake" → nothing.
- **Dc5 — The recipe's own word.** When the steps, notes or other lines
  use the line's own word too, that is what the recipe calls it: nothing.
- **Dc6 — The tidy's rename is the code's, marked.** `storedTidySpec`
  computes the renames into the spec (`found`, the model's answer shape)
  from the full recipes it already reads; `runShoppingTidy` runs them
  through the same structural check first (a skipped one is not offered
  again; one already done on `current` is left out), then the model's,
  deduped (`withRecipeRenames`): a model card that only renames rows to
  the same name (case aside) is left out with "“…” is the rename the
  recipe’s own words give, offered first."; one renaming such a row to
  something else stays, warned "Found in the recipe: buttermilk". A
  recipe card carries `by: "recipe"`, shows "Found in the recipe" where a
  model card says "Suggested by …", and Accept writes the layer as the
  person's (`by: {kind: "you"}`, commit "… (from the recipe)"), not the
  model's. Not on a revise (a note on one card). A row two recipes would
  complete apart gets nothing. The model is still told nothing about the
  rename (its own dedupe covers a repeat), and when the model call fails
  the run fails as before, the recipe's rename with it.
- **Dc7 — The edit page offers, never applies.** Under the row: "Did you
  mean buttermilk?" with a dashed "from the steps" tape (45b's
  `make-tape[data-kind=missing]`), "“butterm” looks cut off. The recipe’s
  steps say buttermilk.", Accept / Dismiss. Accept rewrites the line and
  the row says "Changed from “butterm”. Not saved yet." with Undo (focus
  moves to it); Undo puts the line back and the offer with it; Dismiss
  hides it for this visit. The offer is worked out live from the form's
  lines, steps and notes (so a step edit can bring one or take it away),
  is hidden on the row being typed in, and does not hold Save. Accepted
  state lives in the section (a remount, Edit with AI, forgets it: the line
  keeps its new text and, now a known name, is offered nothing).
- **Dc8 — No import rule.** An import lands in the same edit form, so its
  draft shows the same offer; the 38c tidy rules are unchanged.

### Results (53c)

- **New:** `common/util/cutoffNames.ts` (`completeCutoffName`,
  `cutoffSuggestions`, `tidyCutoffRenames`, `cutoffVocabulary`,
  `CUTOFF_KNOWN_EXTRA`), the edit page's
  `common/components/Form/Ingredients/CutoffNote.tsx`,
  `editor/scripts/measure-cutoff-names.ts` (read-only, no index),
  `test/cutoffNames.test.ts`, `playwright/tests/cutoff-names.spec.ts`.
- **Changed:** the tidy spec's `found` and `withRecipeRenames`
  (`editor/controller/llm/shoppingTidy.ts`; `readRecipes` now reads each
  recipe once for both the trimmed steps and the renames);
  `TidySuggestion.by?: "recipe"` and `TIDY_BY_RECIPE_LABEL`
  (`common/util/shoppingTidy.ts`, read back by `parseTidyRun`); Accept's
  layer `by` and commit note (`curation/shopping.ts`); the walkthrough
  card's chip; the CLI's suggestion listing ("(Found in the recipe)");
  the Ingredients section (the offer, Accept / Undo / Dismiss state).
  No new tool, no index or spec-version change, no MCP count change (D2).
- **Measured on the corpus** (a file copy of the content repo's 1,014
  `recipe.json`, 10,812 lines, scratch, no git): **1 completion** —
  Shawarma Tahini Salad's "1 Tbsp white vin" → "white vinegar" (from the
  steps; a real cut-off). Refusals: known 9,360, in-recipe 556, heading
  481, no-match 227, unnamed 176, not-an-ingredient 4 ("Star" →
  "starting", "fry" → "frying", "bar" → "barely", "Flavor" →
  "flavorful": all rightly refused), short 7. The first measure (before
  Dc1's extra words and Dc4's heads) gave 3, two of them wrong: "pork
  butt" → "butter" and "pork mince" → "minced". Maine Potato Doughnuts is
  already fixed in the real repo, so the "butterm" case lives in the tests.
  Every Playwright fixture recipe: 0 completions (no existing tidy or edit
  spec moves).
- **Tests:** `test/cutoffNames.test.ts` 14 (butterm; the two-word refusal
  and its reason; an inflection still two; a known name, the bank's names,
  pork butt and pork mince untouched; plurals; title and description not
  counted; notes and other lines; not an ingredient — creamy, bake — and
  another line's name counts; the recipe's own word, too short, a heading;
  case and markup kept; the white vin case; group steps; the vocabulary);
  `test/shoppingTidy.test.ts` +2 (butterm → buttermilk first in the run,
  the model's same rename left out with its sentence, its "butter" kept
  and warned, Accept a layer `by: you`, the commit "(from the recipe)",
  the view, the next run offering nothing; skipped not offered again and
  "butte" with butter and buttermilk offering nothing) and a parse case.
- **Gates** (at 64ceeaf1): `recipe-editor` typecheck and export
  `tsc --noEmit` clean; `test/cutoffNames.test.ts` +
  `test/shoppingTidy.test.ts` 33/33. Playwright in Docker, production:
  `cutoff-names.spec` 2/2 (offer, axe on it, Accept → Undo focused → Undo
  → Dismiss; Accept → Save → the recipe page → no offer on the saved
  line). The dev-mode run (Docker) and the full vitest run were queued
  behind the machine's heavy slot at review time.
- **Roger to confirm:**
  1. The bar for a completion (Dc3–Dc5): one ingredient word in the
     steps, notes or other lines, written there as such; the title and
     description don't count. On the corpus that offers one line (white
     vin → white vinegar). Should Shawarma Tahini Salad's line be fixed in
     the content repo (the orchestrator's write)?
  2. Accepting the tidy's recipe rename records the change as yours
     (`by: you`, "(from the recipe)" in the commit), not the model's,
     while the card itself says "Found in the recipe" (Dc6).
  3. The model's own different rename of the same row ("butter") stays as
     a card, warned "Found in the recipe: buttermilk", rather than being
     dropped (Dc6).
  4. No import rule (Dc8): the import's draft opens in the edit form, so
     the same offer appears there before Save.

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
