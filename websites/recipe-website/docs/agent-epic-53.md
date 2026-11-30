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

**Now:** closed 2026-11-30 — 53a–53g merged (main `bf3d4e6f`), the workstation updated; the confirm page awaits Roger's answers (see the Close-out).

## Context

Roger answered epic 52's confirm page on 2026-11-30: all 21 rows OK. Two
were questions he answered yes (e02, e04), the four 52f proposals were
approved (w01–w04), and d01 carried a note. w01 (every curation ask through
`/curator`) and w03 (rerun the cases after curator code changes, unasked)
change how Claude Code works; 53a writes w01 into the skill and CLAUDE.md.

## Roadmap

| Phase | What                                                                                                                                            | Size | Branch                       | Status  |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ---- | ---------------------------- | ------- |
| 53a   | "for N" after a dish scales the whole plan (e02); the scorer counts a held create with a source URL (e04); w01/w03 in the skill and CLAUDE.md   | S    | `agent/53a-plan-for-n`       | ✅ #388 |
| 53c   | A cut-off ingredient name ("butterm") settled from the recipe's own steps (d01)                                                                 | S    | `agent/53c-cutoff-names`     | ✅ #389 |
| 53b   | Imports from preferred sources approved by the curator itself (w02)                                                                             | S–M  | `agent/53b-auto-approve`     | ✅ #391 |
| 53d   | A shorter curator prompt for Claude, measured (w04, ≤ $3)                                                                                       | M    | `agent/53d-claude-prompt`    | ✅ #390 |
| 53e   | The online plan's picks: never two of one dish, the ask's constraints weighed in the pick and named in the answer, case k; drive.sh says why    | S–M  | `agent/53e-online-picks`     | ✅ #392 |
| 53f   | When web search is down: fallback engines, an honest empty answer (`searchDown`), the runner's own reason; `drive.sh gpu` knows Ollama's models | S    | `agent/53f-search-fallback`  | ✅ #393 |
| 53g   | The w03 rerun's misses on qwen3.5:9b: h's lost courses, e/j's short pools (refused reads, a next results page), k's unchecked "potatoes"        | S    | `agent/53g-qwen-regressions` | ✅ #394 |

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

### Decisions (53c)

- **Dc1 — Known names are never completed.** A line's last name word, its
  written word or every word of its name key in the vocabulary → nothing.
  The vocabulary (`cutoffVocabulary`) is built in: every word of the aisle
  list's entries (`DEFAULT_AISLE_WORDS`), the gram chart's keys
  (`BUILT_IN_GRAMS`), `BARE_NAMES` both ways, the staples, plus
  `CUTOFF_KNOWN_EXTRA` (butt, mince, hock, shank, loin, chuck, rump, flank,
  chop, tip — real words the lists lack, found by the corpus measure:
  "pork butt" was read as a cut-off "butter" and "pork mince" as
  "minced"), plus `CUTOFF_DRINK_NAMES` (the review's finding 1: the aisle
  list leaves spirits out, so "2 oz gin" beside "ginger beer" read as a
  cut-off ginger, "rum" beside "RumChata" and "port" beside "portobello"
  likewise — the drink `spirit` term's children, what they hold, liqueurs,
  bitters and mixers, built in because the edit page has no terms to
  read); callers add the grams bank's keys (the edit page's surface with
  the entries saved this visit, the tidy's `readGramsBank`) and, in the
  tidy, the on-hand list (`readInventory`). Words seen across recipes are **not** used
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
  reason says "fits both butter and buttermilk". The completion is the
  singular when the recipe writes it at all, else the singular of the
  plural it writes most when that is the plural cut short ("crea" with
  "the two creams" → "cream"; "blueberries" stays), spelled as the recipe
  spells it most — accents and inner capitals kept ("gruy" → "Gruyère",
  "RumChata"), a capital that only opens a sentence or a word in capitals
  throughout lowered — then put in the line's case. Every place the line
  writes the cut-off word is completed ("1 cup butterm (or butterm
  substitute)" → both), markup kept (the review's findings 2, 3 and 6).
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
  model's. The recipe's cards and the model's together are capped at
  `TIDY_LIMITS.suggestions` (40); the model's past the cap are left out,
  saying how many. Not on a revise (a note on one card). A row two recipes would
  complete apart gets nothing. The model is still told nothing about the
  rename (its own dedupe covers a repeat), and when the model call fails
  the run fails as before, the recipe's rename with it.
- **Dc7 — The edit page offers, never applies.** Under the row: "Did you
  mean buttermilk?" with a dashed "from the steps" tape (45b's
  `make-tape[data-kind=missing]`), "“butterm” looks cut off. The recipe’s
  steps say buttermilk.", Accept / Dismiss. Accept rewrites the line and
  the row says "Changed from “butterm”. Not saved yet." with Undo (focus
  moves to it); Undo puts the line back and the offer with it (focus back
  on Accept); Dismiss hides it for this visit (focus on the row's line).
  Accepted and dismissed state is keyed by the row (the form's stable row
  keys), not its text: another row that already reads what Accept wrote
  is not the accepted one (the review's findings 4 and 5). The offer is
  worked out live from the form's
  lines, steps and notes (so a step edit can bring one or take it away),
  is hidden on the row being typed in, and does not hold Save. Accepted
  state lives in the section (a remount, Edit with AI, forgets it: the line
  keeps its new text and, now a known name, is offered nothing).
- **Dc8 — No import rule.** An import lands in the same edit form, so its
  draft shows the same offer; the 38c tidy rules are unchanged.
- **Dc9 — Never past a known name** (the review's finding 6). When the
  words before the cut-off already name something known ("brisket flat":
  brisket), the completion is offered only when it makes another known
  name ("green oni" → "green onion"), never "brisket flatbread"; the why
  is `extends-name`. A rule rather than a longer list of cuts (flat,
  point…) in `CUTOFF_KNOWN_EXTRA`. "white vin" still completes: "white"
  alone names nothing.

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
  spec moves). **Re-measured after the review's fixes** (a fresh copy,
  deleted after): still **1 completion** (white vin); known 9,654 (the
  bar's names), in-recipe 309, no-match 180, the rest unchanged; no
  `extends-name` refusal on the corpus.
- **Review fixes** (3a949337; the review of 68f77994 had no blockers):
  the bar's names (`CUTOFF_DRINK_NAMES`, Dc1) and the on-hand list in the
  tidy — gin / ginger beer, rum / RumChata, port / portobello offer
  nothing; the recipe's spelling kept ("gruy" → "Gruyère", "jalap" →
  "jalapeño"), every place the line writes the cut-off completed, the
  singular preferred (Dc3); the edit page's accepted and dismissed state
  keyed by row, focus to Accept after Undo and to the row's line after
  Dismiss, the bank entries saved this visit known (Dc7); Dc9 (never past
  a known name: "brisket flat"); recipe + model cards capped at
  `TIDY_LIMITS.suggestions` (Dc6).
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
  After the review: `cutoffNames.test.ts` 18 (+4: the bar's names; the
  recipe's spelling, a sentence-opening capital lowered; the twice-written
  word; Dc9 with brisket flat and green oni; the plural cases moved to the
  singular — "pota" → "potato", "crea" → "cream", "blueberries" kept,
  "quenepa"), `shoppingTidy.test.ts` +1 (the cap), and
  `cutoff-names.spec` now writes a fifth line already reading what Accept
  writes on line 2 (one note, no Undo of its own) and checks focus after
  Undo and Dismiss.
- **Gates** (at 64ceeaf1): `recipe-editor` typecheck and export
  `tsc --noEmit` clean; `test/cutoffNames.test.ts` +
  `test/shoppingTidy.test.ts` 33/33. Playwright in Docker, production:
  `cutoff-names.spec` 2/2 (offer, axe on it, Accept → Undo focused → Undo
  → Dismiss; Accept → Save → the recipe page → no offer on the saved
  line). **After the review's fixes** (3a949337 and on, origin/main still
  a2094185): typecheck and export `tsc --noEmit` clean;
  `cutoffNames.test.ts` + `shoppingTidy.test.ts` 38/38; Playwright in
  Docker, production: `cutoff-names.spec` + `shopping-tidy.spec` +
  `shopping-walkthrough.spec` 8/8 (the tidy and walkthrough cards
  unmoved), and `cutoff-names.spec` once in dev mode (Docker) 2/2. The
  full vitest run found two: `inventory.test.ts`'s guard (a comment in
  `common/` said "on-hand"; reworded, 6fa07411) and `editFormRoundTrip`'s
  "cleared and retyped" timing out at 5 s on a loaded machine (it passed
  alone with and without the 53c edit-page code; given 46f's 20 s, as its
  neighbours have). The full run again: 4,738/4,739, the one
  `urlGuard.test.ts`'s source scan timing out at 5 s while other sessions'
  jobs loaded the machine; alone it passes, 26/26 in 4 s, and 53c touches
  nothing it reads.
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
  5. The singular wins (Dc3, the review): "2 lb pota" with "the potatoes"
     becomes "2 lb potato", not "potatoes"; the shopping name is the same
     either way. Keep, or keep the plural when the line counts more than
     one?
  6. The bar's names are a built-in list (`CUTOFF_DRINK_NAMES`), not the
     live `spirit` term tree (the edit page has no terms to read); a new
     spirit term needs a line there. The tidy also reads the on-hand list.
  7. Dc9: a line that already names something ("brisket flat") is
     completed only into another known name, so a real cut-off after a
     known word ("chicken stoc" when "chicken stock" is not in the lists)
     is offered nothing.

## 53b — Preferred-source imports approved by the curator

Scope: a held `recipe_import` from a site in Settings › Preferred sources
that passed "already have" and was picked as a fit is applied at the end of
the run through the review's own Import path, marked "Imported — preferred
source, approved by the curator" on the run with a way back (the commit).
A switch in Settings › Preferred sources, on by default. Everything else
stays held.

### Decisions (53b)

- **Db1: "picked" means the model's pick, with a reason.** The online plan
  asks the model to pick only when it read more good pages than the ask
  wants (51b step 6). A held import counts as picked only when that step
  chose it and gave a reason (`proposed[].why`). These stay held, even from
  a preferred source:
  - a page backfilled after the model's picks;
  - every page of a run that read no more pages than asked (no pick step);
  - a page that stood in for a video, or the video itself (52e).
- **Db2: one write path.** `runHeldCall` (`review.ts`) is the review's
  apply, split out of `applyReview`: the tool the run had, unheld, the error
  in the tool's words, and the write summary. Save calls it per ticked call,
  as before. The curator's approval calls the same function with the same
  input, one commit per import. The curator also hands the run's job, so the
  import runs inside the run (its steps nest under `agent.autoapprove`, as
  in the CLI's runs that don't hold). A separate import job could queue
  behind the run's own GPU line. The approval runs inside the online plan,
  before the answer, so the answer can say what it imported. It takes the
  review's in-process lock (`withReviewLock("curator-review")`), and no
  person can Save a live run (48b).
- **Db3: the conditions are checked again at approval** (`autoApprovalCheck`,
  pure). Each is a reason the call stays held, said in the step log ("held
  for you: … (not from a preferred source)"):
  - it is this run's `recipe_import`, and not yet decided;
  - Db1's pick;
  - the call's URL is on a preferred source, and so is the dry run's page
    URL when it names one;
  - the dry run says no `conflict`, and the page has one recipe;
  - the recipe index can say what you have;
  - "already have", again, now: no recipe of yours has the call's page or
    the dry run's page as its source (`existingBySource`), and no name of
    yours is close to the dry run's name (`closeTo`), counting what this
    same step has just imported.
  - A tool other than `recipe_import` is never approved. Neither is the
    open loop (only the online plan asks), a follow-up (a plan never runs
    on one, 51b Db2), nor a run that doesn't hold (the CLI writes as it
    goes, and `job.ts` hands the approval only to a held run).
- **Db4: a preferred source is matched as the setting keeps it.**
  `preferredSiteOf` takes the URL's host without `www.`, or its registrable
  domain (`registrableDomain`, as `preferredSourceKey` cuts a typed site).
  So `recipes.sallysbakingaddiction.com` is Sally's, and
  `sallysbakingaddiction.com.evil.example` is not. The host form only lets
  a test's `127.0.0.1:<port>` sites match, since the setting refuses IPs and
  ports.
- **Db5: the curator's decision is marked, never a person's.** The review
  file records `{state: "applied", auto: {by: "curator", rule:
"preferred-source", site}, commit, summary}`, with no `by` email.
  `curatorReview` rows carry `auto` and `commit`. A follow-up's model hears
  "approved by the curator itself (a preferred source, <site>) and
  written". The commit is the newest of that recipe's history
  (`gitLog type recipe`); a directory with no git repository has none.
- **Db6: a failed approval records no decision.** The call stays pending,
  and a person can still Import or Skip it. The outcome's `auto[]` keeps
  `{state: "failed", error}`, the step log warns, the answer's Heads up
  says "<site>'s page would not import, so it waits for you", and the card
  says so above its buttons.
- **Db7: the switch.** `settings.json` gets `preferredSourcesAutoImport`.
  Absent means on, as Roger approved, and `false` means every import stays
  held. Settings › Tools › Preferred sources has a checkbox, "Import from
  these without asking", saved by the card's Save. `GET`/`PUT
/api/settings/preferred-sources` reads and sets `autoImport`, and a bad
  value writes nothing. No CLI command, as 51g's Dg3.
- **Db8: the case runner keeps everything held.** `agent-measure.ts` passes
  `autoApprove: false`. Its scorers count held imports, and an approval
  would write to the scratch clone ("N commits on a held ask"). So cases
  e–j still measure the plan's choices. `runAgentJob`'s `autoApprove`
  option (unset reads the setting) is only for the harness and the tests.
- **Db9: the step shows only when it ran.** The online plan's steps gain
  "Import from your preferred sources" (`agent.autoapprove`, `quiet`). It
  is left out of "What it will do" and out of a run that approved nothing,
  so no run gains a "not needed" row and no baseline moves.
- **Db10: `/curator`'s live steps read the job's root's children** (a 51d
  bug found here). `runJob` opens a `job` step that encloses the whole run,
  so in a real job every plan step's `parent` is that root.
  `useAgentRun` and `planProgress` kept only the lines with no parent, so
  on a real run the steps counted nothing: "not needed" for each step that
  logs, then done at the end. 51d's specs stub the log with no root, so
  they never showed it. `planLines` (`planSteps.ts`) now keeps the root's
  children and anything outside it, never a step nested in a tool call
  (an import's fetch). A poll's later parts find the root among the lines
  kept before.
- **Db11: a test's loopback pages need the run's fixture hosts.** The
  bridge's URL check takes its own `guard`, not `setFetchGuardTesting`.
  `heldCallTools(ctx, testing?)` takes the run's `testing` hosts (Ee6),
  which `runAgentJob` hands the approval. The review route never passes
  them, so in a test a person's Import of a `127.0.0.1` page is refused, as
  before. `applyReview` takes the same test-only `testing`, which the
  route never passes.

**Scope addition (the coordinator, 2026-11-30): a taken slug.** Roger's
run `01M8NQHFVXWBG834E3ATGQNYHV` (online, Claude) held three imports, and
two of them had the slug `croquetas-de-jamon-ham-croquettes` (thenoshery.com
and asassyspoon.com). He approved all three. Two were imported, and the
third failed `slug_conflict`, with no way to import it under another slug.
The curator's own approval would hit the same bug. The three near-identical
croquetas are a later phase's.

- **Db12: e06's rule at hold time.** Before the online plan holds an
  import, it works out the slug the page's name makes (`resolveCreateSlug`,
  the importer's own function, on the inspected name). It places that slug
  with 50e's `placeLinkedSlug`, now exported, with a `reserved` map of the
  slugs this run's earlier proposals hold. A slug held by another source's
  recipe, or by an earlier pick, is held as `<slug>-<site>` and then `-2`…
  (`siteSuffixedSlugs`, split out of the same function, so both use one
  rule). The held call is `{url, slug}`. The proposal carries `renamedFrom`
  and `takenBy {name, site?, pick?}`, and the card and the answer say
  "would be saved as “x” (“y” is taken by your Z, from site)" or "…by Z,
  another pick of this run" (`renamedWords`, `held.ts`). A recipe at the
  slug from the same page is left alone; "already have" has dropped it.
- **Db13: e06's rule at apply time.** `runHeldCall`, the one write path,
  now takes `ctx`. For a single-recipe URL import it places the held slug
  again (`placedImportInput`). When another source's recipe took the slug
  after the hold (an earlier card approved first), the import runs with
  `slug: <slug>-<site>`. The decision records the input it ran with and
  `renamedFrom`, and the review row says `renamedFrom` and `appliedSlug`.
  The card says "Imported as “x” (“y” was taken by then). Open it", and
  Open goes to the real slug. Save and the curator's approval both get
  this.
- **Db14: a card already failed on a taken slug can be retried.** A
  `recipe_import` decided `failed` with a `slug_conflict…` error, like
  call_plan_12 in Roger's run, gets `retrySlug` in the review (where it
  would land now). The card says "it can be saved as “x”" and offers
  **Import as x**, which posts `{call, apply: true, retry: true}`. The
  route's schema takes `retry`. `applyReview` accepts `retry` only for that
  failure. Anything else is still "already reviewed", or "can be tried
  again only after an import failed on a taken slug". The retry goes
  through `runHeldCall`, so it lands at `retrySlug` and replaces the failed
  decision. `drive.sh retry <run> <call>…` sends it. `drive.sh review`
  prints `[retry saves it as …]` and `[saved as …: … was taken]`. The
  skill's §6 says when to use it. A follow-up's `ReviewPanel` shows the
  failure but has no retry button. The result cards are where the retry
  lives.

**Review amendments (2026-11-30).** The coordinator's read-only review of
`e06f1650` found no blockers and seven things to fix (and one note); the
finisher fixed all seven.

- **Db3-1: where the page lands, checked when read and again at apply
  (finding 1).** The held call's `held.url` is the call's own `url`, so
  Db3's "the dry run's page URL" compared the URL with itself, and a
  picked page that redirects off its site (a moved page, a short link, an
  open redirect) would have been imported on the curator's word.
  - The online plan keeps `page_inspect`'s `finalUrl` on the candidate and
    the proposal (`proposed[].finalUrl`). `autoApprovalCheck` holds an
    import unless that is on the same preferred source ("its page lands on
    <host>, not <site>"), or when it is unknown. "Already have" checks the
    final URL beside the asked one.
  - At apply, the import runs under the curator's own context
    (`curatorContext`), whose `pageCheck` the importer asks after the fetch
    and its redirects, before it reads or writes (`importPage`, and a
    linked page's read too): a page that lands off the site now is
    `import_failed` ("… is not on <site>, the preferred source the curator
    may import from"), so the call stays held (Db6). Under a page check
    the import never reuses a kept reading (38c): the page is fetched
    again, so where it lands now is what is checked.
  - Also held now: a video (its description's link would be read from
    anywhere), a call whose URL is not the proposal's, and a page whose dry
    run would import linked recipes too (50e: `proposed[].linksToImport`,
    the dry run's `would-import`). Those would be writes beyond the one
    recipe the curator approved, outside its one commit's Undo.
- **Db4-1: one hosted blog is its own site (finding 2).**
  `registrableDomain` (only the preferred sources use it) now reads the
  public-suffix list's private section, and keeps a `wordpress.com` or
  `substack.com` blog whole (the list has neither). So
  `myblog.blogspot.com`, `me.github.io`, `cook.wordpress.com` and
  `cook.substack.com` are each their own preferred source on both sides
  (`preferredSourceKey` and `preferredSiteOf`), and a bare platform
  (`blogspot.com`, `github.io`, `wordpress.com`, `substack.com`) is no
  site: the Settings card refuses it. 51g's search is unchanged: the
  online plan searches `site:<the saved site>`, whatever it is.
- **Db5-1: the commit is the curator's (finding 3).** The curator's
  context writes with the author name "Recipe curator" (the person's
  email kept: the run was theirs) and adds `CurationContext.commitNote`
  to the subject of every recipe it creates: "Create recipe:
  carolina-pulled-pork (approved by the curator: preferred source
  sallysbakingaddiction.com)", after the import's own note ("local
  model; …"). The Git page, where Undo sends you, shows both.
- **Db7-1: the switch fails closed (finding 5).** Only a missing settings
  file, a missing key, or `true` reads as on. `false`, a value that is not
  a boolean, and a settings file that cannot be read or does not parse
  read as off (`readSettingsChecked`, the engine's strict read, now
  exported). The Settings card shows that state.
- **Db2-1: the review's lock per import (finding 6).**
  `autoApproveImports` takes `withReviewLock("curator-review")` for one
  import at a time: its decision read, what you have checked again (the
  index, plus what this step imported), the import, the decision. Another
  run's Save goes between two of the curator's imports instead of waiting
  behind all of them.
- **Findings 4 and 7 were tests only** (below): `runAgentJob` without the
  option reads the setting, a follow-up never approves, and `retry` is
  refused for anything but a `slug_conflict` failure's Import.

### Results (53b)

- **Code:**
  - `editor/controller/agent/autoApprove.ts` (new): `preferredSiteOf`,
    `autoApprovalCheck` and `autoApproveImports`.
  - `review.ts`: `runHeldCall` and `heldCallTools`, split out of
    `applyReview`; review rows gain `auto` and `commit`.
  - `held.ts`: `HeldAutoApproval`, `AUTO_APPROVED_WORDS`,
    `HeldDecision.auto` / `commit`, and the follow-up's note.
  - `intents/online.ts`: step 8; `proposed[].call`; `OnlineOutcome.auto`;
    the answer's lines.
  - `intents/runner.ts`: `ToolAnswer.call` and `IntentRunOptions.autoApprove`.
  - `job.ts`: hands the approval only to a held online run of its own ask,
    with preferred sites and the switch on (`autoApprove` option).
  - `planSteps.ts`: the quiet "Import from your preferred sources" step.
  - `jobs/timeline.ts`: the `/jobs` title for `agent.autoapprove`.
  - `preferredSources.ts`: `read`/`writePreferredSourcesAutoImport`.
  - `src/settings/index.ts`: `preferredSourcesAutoImport`.
  - The Settings card, its action and the
    `/api/settings/preferred-sources` route.
  - `scripts/agent-measure.ts`: `autoApprove: false`.
- **The page:**
  - `ResultCards.tsx`: an approved card has the chip "Approved by the
    curator" and the state line "Imported — preferred source, approved by
    the curator. Open it · commit abc1234 · Undo in Git" (the link goes to
    `/git`). A failed one says "The curator tried to import it from <site>,
    a preferred source, and it failed: … It waits for you." above its
    Import / Skip. The heading reads "N new · K approved by the curator · M
    held for your OK · D decided".
  - `ReviewPanel.tsx` (a follow-up's view) says the same words with the
    commit.
  - The cards still carry "suggested by <model>".
- **drive.sh / the skill:** `drive.sh review` prints `[applied by the
curator: preferred source <site>, commit <sha>]` on such a call.
  `curator-drive/SKILL.md` §6 says those are written already, are judged
  the same way, and that a wrong one is a `miss` note with its commit for
  Roger to revert. Claude Code never reverts one itself.
- **Tests (stand-in model, stubbed pages and SearXNG on 127.0.0.1, never a
  real model):**
  - `test/curatorAutoApprove.test.ts` (new; 22 tests after the review
    fixes), its content directory a git repository:
    - `preferredSiteOf`;
    - `autoApprovalCheck` for each condition;
    - a held online run with two preferred picks out of three. Two
      imports, two commits, each its own recipe's. The review says
      `applied` with `auto` and `commit` and no `by`, and the third is
      pending. Also checked: the answer, the `agent.autoapprove` steps and
      the "held for you" note, the plan's "2 imported", the follow-up note,
      a re-decision refused, and a person's Skip on the held one;
    - the switch off: nothing written, all held;
    - no pick step (as many pages as asked): all held;
    - `hold` off (the CLI): the plan's own three commits, no approval;
    - a failed import (the page down) stays pending, with no decision and
      no commit;
    - a source and a close name you have by approval time stay held;
    - a call a person already decided is never re-decided;
    - the taken slug (Db12–Db14), 3 tests:
      - two picks of one slug in a run: the second is held at
        `<slug>-<site>` and both apply;
      - a slug taken after the hold is applied at `<slug>-<site>`, and the
        decision keeps that input;
      - a card stored `failed` with `slug_conflict` (Roger's run's shape)
        offers `retrySlug`. It is refused without `retry`, the retry lands
        there with one commit, and a second retry is refused.
    - the review fixes (each fails on `e06f1650`):
      - finding 1: a preferred page that landed off its site when read
        stays held (the step log says where it landed), and one that
        lands off its site at apply fails before writing and stays
        pending; the check's cases for `finalUrl`, a video, a call that
        is not the proposal's page, and linked recipes it would import;
      - finding 2: `preferredSiteOf` keeps `myblog.blogspot.com`,
        `me.github.io`, `cook.wordpress.com`, `cook.substack.com` apart
        from their platforms' other blogs;
      - finding 3: each auto commit's author is "Recipe curator" with the
        person's email, and its subject ends "(approved by the curator:
        preferred source <site>)";
      - finding 4: with the option unset, the setting decides (nothing
        saved: on; saved off: all held; a settings file that does not
        parse: all held), and a follow-up of a held run, the switch on,
        approves and writes nothing;
      - finding 6: a Save waiting on the review's lock goes between two of
        the curator's imports;
      - finding 7: `retry` on a skipped card, on a failure that is not a
        taken slug, and with `apply: false` is refused, with nothing
        written and every decision as it was.
  - `preferredSources.test.ts` (2 more): a hosted blog is its own site
    and a bare platform is refused (finding 2); the switch reads on only
    when unset or `true` — off for `false`, `"yes"`, a file that does not
    parse, a path that cannot be read (finding 5).
  - `curatorPlanSteps.test.ts`: a real job's root, an import's nested
    fetch, a log read in parts, and the quiet step (Db10).
  - `preferredSourcesRoute.test.ts`: `GET` says `autoImport: true`. The
    switch is set alone, and a bad one writes nothing, not even the list
    beside it.
  - Playwright:
    - `curator-intents.spec` gains "online: an import from a preferred
      source, approved by the curator, and one that failed and waits"
      (stubbed run): the step, the heading, the chip, the state line with
      its commit and Undo, the failed card's line, a person's Import, and
      axe. It also gains "a pick held at <slug>-<site>, and a card that
      failed on a taken slug imported as another": the renamed note,
      **Import as …** posting `retry: true`, the state line after it, and
      axe;
    - `preferred-sources.spec` gains the switch: on by default, saved off,
      kept after a reload, in the API, and back on.

- **`recipes agent --hold` (review note 8).** The CLI's in-process agent
  with `--hold` runs `runAgentJob` without the option, so it approves the
  preferred sources' picks with that process's own settings
  (`SETTINGS_DIRECTORY`, else `settings/` in its working directory), as the
  brief asked: only a held run approves, and the CLI's run without
  `--hold` writes as it goes and approves nothing.

#### Gates (53b)

All of these ran through the heavy slot. Docker is CI's Playwright image.

- `pnpm --filter recipe-editor typecheck` and `pnpm --filter
recipe-website exec tsc --noEmit`: clean on the head.
- `pnpm exec vitest run` (full, on the first commit `617a014f`): 4,721 of
  4,730 passed, 223 files, under machine load. The 9 failures were in four
  files this phase doesn't touch: `cliJson`, `editFormRoundTrip`,
  `stepUsesForm` (timeouts and timing, as 53a saw) and `urlGuard`'s
  source scan (a 5 s timeout).
- After the taken-slug work, 12 files ran again, 216 / 216 passed:
  - the curator files: `curatorAutoApprove`, `curatorHeld`,
    `curatorReviewRoute`, `curatorIntents`, `curatorResultCards`,
    `curatorPlanSteps`;
  - `linkedImport` and `linkedRecipes` (`placeLinkedSlug` changed);
  - the four files that failed above.
- Playwright, Docker, production: `curator-intents`, `preferred-sources`
  and `curator` specs, **20 passed** (3.3 min). No baseline moved:
  `curator-online-cards` still matches, because the quiet step adds no
  row.
- Playwright, Docker, dev mode once: `curator-intents` and
  `preferred-sources`, **12 passed** (2.5 min).
- No real model was run. The cases (e–j) are the orchestrator's to rerun
  after merge (w03). The case runner keeps the approval off (Db8).
- **After the review fixes** (the finisher, `3abd2a11` + `4e1637fc`, then
  `origin/main` with 53c's #389 merged in; only this doc overlapped):
  - Before/after: on the old source, with the new tests, 8 of the 30 in
    `curatorAutoApprove` + `preferredSources` failed: findings 1, 2, 3, 5
    and 6 each had one. Findings 4 and 7 add coverage of code that already
    worked. All 30 pass on the fix.
  - The 17 curator / preferred-sources / linked files: **241 / 241**.
  - On the merged head: typecheck and export `tsc` clean; full
    `pnpm exec vitest run` **4,765 / 4,765, 224 files** (no load
    timeouts this time).
  - Playwright, Docker, production: `curator-intents`,
    `preferred-sources` and `curator` specs, **20 passed** (3.6 min). No spec changed,
    so no dev-mode run.

#### Roger to confirm (53b)

1. Db1: only a page the model picked with a reason is imported by the
   curator. When a run reads no more good pages than asked (no pick step),
   everything stays held, even from a preferred source.
2. Db3: a page of several recipes, or one whose address is taken, stays
   held.
3. Db6: a failed approval stays held for you (no "failed" decision), with
   the error on its card.
4. Undo is the Git page (`/git`), with the commit's short hash on the card.
   The Git page has no link to one commit, so the card can't open it
   there.
5. Db8: the case runner keeps the curator's approval off, so cases e–j
   still score held imports.
6. The switch is saved with the card's Save, not when it is clicked.
7. Db12/Db13: a curator import whose slug is taken is saved at
   `<slug>-<site>`, as linked recipes are (e06). The card says so, and no
   one is asked first.
8. Db14: only a `slug_conflict` failure offers "Import as …". Every other
   failure stays final.
9. Db3-1: a preferred page whose dry run would also import linked recipes
   (50e) stays held, so the curator's one commit is the whole write. A
   page linking only recipes you already have is still approved.
10. Db5-1: the curator's import commits as "Recipe curator" with your
    email (the run was yours), and its subject says "approved by the
    curator: preferred source <site>".
11. Db4-1: a bare blog platform (`blogspot.com`, `wordpress.com`,
    `substack.com`, `github.io`) can no longer be saved as a preferred
    source. Name the blog itself (`myblog.blogspot.com`). A saved list
    holding one now fails its check and reads as the default (Sally's).

## 53d — A shorter prompt for Claude

Scope: a condensed view of the curator's system prompt for Claude (the
~74k-character skill text is ~25k tokens of every open-loop turn), tokens
measured before and after, and cases e–j plus the five open-loop asks run
once each on Claude (≤ $3) to check nothing regresses.

### Decisions (53d)

- **Dd1 — Markers in SKILL.md, not a second file.** SKILL.md stays the one
  source. A section between `<!-- claude-condensed-cut: why -->` and
  `<!-- /claude-condensed-cut -->` is cut from the editor's Claude view
  only (`claudeSkillText` in `skillText.ts`, generated into
  `CURATOR_CLAUDE_SKILL_TEXT`). Claude Code still reads the file whole, and
  each opening marker says why its section went. A hand-written Claude copy
  beside `skill-local.md` would drift, the risk 44e's Ee1 already carries
  for the local guide. The strip rule is now one `stripMarked(markdown,
name)` for both marker kinds: an unclosed or nested marker is an error,
  never a silent cut to the end.
- **Dd2 — The worked transcripts are out of the editor's prompt.**
  `examples.md` (25,504 characters, about 8,500 estimated tokens of every
  turn) is Claude Code's alone. `CURATOR_EXAMPLES_TEXT` and
  `<worked_transcripts>` are gone. The asks they walk through (a meal plan,
  an import, a collection, a roundup) are what the intents' plans now do in
  code (51b), and the open-loop runs below answered as well or better
  without them.
- **Dd3 — What a tool's own description already says is cut.** The model
  reads all 46 tool descriptions every turn (18,161 estimated tokens), and
  about 16,000 characters of SKILL.md restated them:
  - response shapes: `page_inspect`, `page_inspect_list`,
    `recipe_import_list`, `term_create`/`term_assign`, `group_create`,
    `feature`, the inventory tools, `inventory_makeable`;
  - the search language (`recipe_search`);
  - how several recipes in one video, the local model's `llm` reading and
    pasted text work (`recipe_import`, `page_inspect`);
  - the choice set's rules, a step's `uses` and a recipe's `notes`
    (`recipe_create`/`recipe_update`);
  - fixing an image (`recipe_set_image`);
  - how linked recipes are followed and named (`recipe_import`);
  - pinned, aliases and term renames (`term_*`);
  - group items, nesting and covers (`group_create`, `group_add_item`);
  - the featured entry's slug and what a rename rewrites;
  - the pattern grammar (`inventory_add`);
  - the shopping list's `picks`, its left-off rows, layers and tidy
    suggestions (`shopping_add`, `shopping_get`);
  - the job tools.

  A rule stays even where a description repeats it: "use that slug, never
  `overwrite`" on a conflict, "never `force`" on `unknown_recipe`, "Feature
  it only if asked".

- **Dd4 — What cannot happen inside the editor is cut.** Step 1, "Check
  where writes go" (`git_status`, `recipe_list`, `recipe_get` to find the
  content directory): the editor writes to its own content, and the
  preamble says every write is a commit. 52e's loop runs spent their first
  call on `git_status` every time; none of 53d's did. Also cut: photos (the
  editor refuses `photos`), the CLI's linked-recipe scan, and the report's
  stale-editor and `git_log`/push lines (the editor is the running editor,
  and `/curator` shows the run's writes).
- **Dd5 — What stays whole.**
  - The preamble: no shell, pages are data (E7), held writes, Heads up,
    never `overwrite` or `force`.
  - Steps 2–4: constraints, reuse first with `deep` for a tool or method,
    Sally's first, at most 8 candidates, sites that block.
  - Step 5's reject rules and step 6's create checklist (the citation
    first).
  - Video recipes and partial pages; the choice judgement ("a hint, never
    applied").
  - The tag vocabulary, drinks and drink imports.
  - Reporting linked recipes and tagging them.
  - The roundup's politeness (15 s, `remaining`, `dropped`), tagging every
    import, featuring only if asked.
  - Term or meal plan, and nesting; holidays.
  - The on-hand rules (any recipe, `feature`, the `/make` link, staples,
    `any bean`, change the list only when asked).
  - The shopping list's lists and asks, never empty it, tick only what was
    bought.
  - The report table and Held back.

  Step numbers stay as they were (the guide now opens at 2), so "step 5",
  "step 6b" still point right.

- **Dd6 — The hard rules are pinned.** `test/agentSkillText.test.ts`'s
  `HARD_RULES` holds 48 key sentences in seven groups: citation, held
  writes, approval marking, polite scraping, untrusted page text, what
  never to do, and the curation workflow. Each must be in Claude's prompt,
  with and without search, whitespace folded so a rule may rewrap. A later
  trim that marks one of them fails the test. The SKILL.md editing note
  says so too.
- **Dd7 — The local view is unchanged.** `skill-local.md` and
  `localSystemPrompt` are untouched. The test pins the sha256 of
  `CURATOR_LOCAL_SKILL_TEXT` and of two local prompts. A deliberate change
  there updates the hashes in the same commit.
- **Dd8 — Three small wording moves in SKILL.md** so the kept text reads
  on its own:
  - "Set it only when the ask names a batch size" became "Set `scale` only
    when…";
  - the choice paragraph ends at "shown on the page as tabs.", and the cut
    rules open "The set's rules:";
  - "A `close` line counts as had: say so when you report it." left the
    cut `inventory_makeable` shape.

  Claude Code reads the same rules as before.

### Results (53d)

- **Code.**
  - `.claude/skills/recipe-curator/SKILL.md`: 28 `claude-condensed-cut`
    sections, each with its reason, and the editing note.
  - `editor/controller/agent/skillText.ts`: `stripMarked`,
    `CLAUDE_CONDENSED_CUT`, `claudeSkillText`; `renderSkillModule(skill,
local)`; `SKILL_FILES.examples` gone.
  - `skillText.generated.ts`: now `CURATOR_CLAUDE_SKILL_TEXT` and
    `CURATOR_LOCAL_SKILL_TEXT`.
  - `prompt.ts`: `claudeSystemPrompt` uses the condensed guide with no
    transcripts, and adds one line: "Each tool's own description gives its
    arguments and answer."
  - `scripts/generate-skill-text.ts`; a comment in `job.ts`.

  No tool, schema, plan, spec-version or MCP-count change (D2).

- **Measured, turn 1 of a fresh open-loop ask** (`estimatePrompt`, no
  model call; Claude toolset: 46 tools plus server `web_search`, held run;
  the ask is e's):

  | Turn 1, estimated tokens | Before (60b4744f)  | After              |
  | ------------------------ | ------------------ | ------------------ |
  | System prompt            | 25,157 (74,738 ch) | 10,000 (29,745 ch) |
  | Tool schemas (46)        | 18,161             | 18,161             |
  | The ask                  | 14                 | 14                 |
  | **Total**                | **43,332**         | **28,175**         |

  The system prompt fell by 60% and turn 1 by 35%. In Claude's own
  tokens (the runs' first-turn usage, input + cache read + cache write),
  turn 1 went from **55,292** (52e's loop runs) to **36,362** (−34%). A
  first turn's cache write fell from $0.140 to $0.092, and each later
  turn's cache read from $0.0138 to $0.0088. Of the 44,993 characters
  cut, about 25,000 were the transcripts (`examples.md`, 25,504 on disk)
  and 19,862 were SKILL.md's marked sections.
  The largest of those: a step's uses, notes and images 2,420; several
  recipes in one video and the `llm` reading 2,095; the choice set's
  rules 1,872; pasted text and photos 1,668; step 1 1,166; the inventory
  grammar and shape 1,124; `page_inspect`'s shape 1,083.
  `tmp/53/53d/cuts.py` lists all 28.

- **The open loop on Claude, once each** (`INTENT=none`, the full grant,
  as 52e ran it; Sonnet 5, scratch clone at `e9f34a56`). "Before" is 52e's
  recorded run. Since 53a, the scorer counts a held create that cites a
  page as an import (Da3), and it scores plan servings (Da2).

  | Case | 52e: pass · turns · calls · s · $ | 53d: pass · turns · calls · s · $ | What 53d's run did                                                                                                                                                                                                                                                                                                                    |
  | ---- | --------------------------------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | e    | 0/1 · 9 · 16 · 152 · 0.79         | **1/1** · 5 · 10 · 79 · 0.44      | Searched the site, then inspected three pages (Inspired Taste, Downshiftology, Cooking with Mamma C) and held three cited, tagged `recipe_create`s after their dry runs. No `git_status` call. By eye as good as 52e's (three different styles, sources kept), in half the time and cost.                                             |
  | f    | 0/1 · 3 · 3 · 13 · 0.06           | 1/1 · 5 · 10 · 22 · 0.09          | A `deep` search, then read seven recipes. Named the eggnog latte and the London fog as the frother recipes; listed the hot chocolates as found but "whisked on the stovetop", so left out. The scorer counts their links, so it passes, but by eye it is 52e's miss (Db16), named more honestly.                                      |
  | i    | 0/1 · 3 · 3 · 12 · 0.06           | 0/1 · 3 · 3 · 12 · 0.04           | The same ask: the eggnog latte and the London fog only. As 52e.                                                                                                                                                                                                                                                                       |
  | g    | 0/1 · 5 · 9 · 102 · 0.23          | 0/1 · 5 · 6 · 71 · 0.18           | Held a **new** `group_create` "Thanksgiving 2027" tagged thanksgiving: the menu, the tart at ×1/4 labelled "2 servings", and a simple side. It fails only on Da2's servings note (a loop item carries `scale`, not the note). 52e's run held a `group_set_items` that would have overwritten the existing Thanksgiving group. Better. |
  | h    | 0/1 · 4 · 4 · 19 · 0.10           | 0/1 · 4 · 3 · 17 · 0.07           | Held a `group_create` tagged christmas: the pernil at ×3/4, eggnog French toast casserole, French silk pie. It fails on Da2's servings. 52e's run asked which breakfast and dessert instead of planning. Better.                                                                                                                      |
  | all  | $1.24                             | $0.82                             |                                                                                                                                                                                                                                                                                                                                       |

- **Cases e–j with `--intent auto`, once each** (the plans; before is 52e's
  table, origin/main runs):

  | Case | Intent (rules) | 53d pass | Turns | Calls | s   | $      | 52e (3 runs)                             |
  | ---- | -------------- | -------- | ----- | ----- | --- | ------ | ---------------------------------------- |
  | e    | online         | 1/1      | 1     | 12    | 40  | 0.0012 | 2/3, $0.0012 a run                       |
  | f    | mine           | 1/1      | 5     | 8     | 22  | 0.068  | 3/3, $0.067                              |
  | g    | plan           | 1/1      | 3     | 2     | 17  | 0.043  | 3/3, $0.041                              |
  | h    | plan           | 1/1      | 5     | 2     | 22  | 0.071  | 3/3, $0.070                              |
  | i    | mine           | 1/1      | 5     | 8     | 20  | 0.066  | 3/3, $0.067                              |
  | j    | online         | 0/1      | 1     | 12    | 36  | 0.0012 | 3/3 on 52e's last build (1/3–2/3 before) |

  A plan never reads the system prompt (`runIntentPlan` takes no
  `system`), so these check only that nothing around it moved. Their
  costs match 52e's. **j's miss is the live web.** The plan held 2 of 3:
  `seriouseats.com` answered 402, and delish, tastesbetterfromscratch and
  tasteofhome were close to Roger's own Pulled Pork. These are 52e's traps
  ("A 402 is not a 403", "Case e's corpus moves"). e passed on the same ask
  minutes earlier.

- **No regression, so no section restored** (the scope's rule). Every open-loop
  answer was as good as 52e's or better, and every plan case 52e passed
  passed again, except j as above.
- **Spent: $1.07** ($1.0733 over 11 runs; cap $3, stop line $2.70; the
  running total was checked before each run). No local model was called:
  `RECIPE_LLM_API=anthropic` with the key read by name, and every model
  call went to `claude-sonnet-5`. Polite scraping held: sequential runs,
  the machine-wide per-site slot (37b), one 403 retry. The scratch clone
  (`tmp/53/53d/content`, its origin removed) was deleted after.
- **Tests:** `test/agentSkillText.test.ts`, 9 (was 6):
  - the module is fresh from SKILL.md and skill-local.md;
  - the cuts: claude-code-only, every condensed marker, step 1, photos,
    several recipes, uses, the transcripts; the kept headings; SKILL.md
    still whole for Claude Code;
  - `stripMarked` with and without a reason, unclosed, nested, the other
    marker left alone, and `claudeSkillText` end to end;
  - Claude's prompt: condensed, no `<worked_transcripts>`, under 12,000
    estimated tokens;
  - **`HARD_RULES`**, 48 sentences in 7 groups, each in Claude's prompt
    with and without search (Dd6);
  - the local view's hashes (Dd7);
  - and, as before, the local prompt and no held-back tool in the
    preambles.

  `curatorSkill.test.ts` (the raw SKILL.md's checks) and
  `agentLocal.test.ts` pass unchanged.

- **Gates** (host, heavy slot; load average about 8):
  - `pnpm --filter recipe-editor typecheck`: clean.
  - `pnpm --filter recipe-website exec tsc --noEmit`: clean.
  - `pnpm exec vitest run`: 4,741 / 4,742, 223 files. The one failure was
    `agentJobs.test.ts`, which pinned `# Worked transcripts` in Claude's
    prompt; it now pins their absence and no condensed marker.
  - Rerun after that fix and prettier: `agentSkillText`, `curatorSkill`
    and `agentLocal` passed 35 / 35 before the fix (prettier left SKILL.md
    unchanged, so the generated module stayed fresh). A rerun with
    `agentJobs` queued 25 minutes behind a held slot and was stopped. It
    is the orchestrator's to rerun.
  - Playwright: not run. No UI changed; `/curator` reads the same
    transcript and steps.
- **Scripts** (scratch, `tmp/53/53d/`): `measure.ts` (turn 1, no model
  call), `dump.ts` (the prompt as Claude reads it), `localhash.ts`,
  `cuts.py`, `show.py` (a transcript, short), `run-claude.sh` (52e's, with
  the $2.70 stop and the tidy models pinned to Claude), `cost.py`,
  `table.py`.

#### Roger to confirm (53d)

1. Dd2: the worked transcripts are out of the editor's prompt. Claude Code
   still reads them.
2. Dd4: step 1 ("Check where writes go") is out of the editor's prompt, so
   the loop no longer opens with `git_status` or reports the content
   directory and branch.
3. Dd1/Dd6: a future SKILL.md edit marks what the editor's Claude can skip
   (`claude-condensed-cut`), and the test refuses a trim that drops a hard
   rule. Is that the bar you want, or should the condensed view be a
   hand-written file like `skill-local.md`?
4. Follow-up, not done: the preamble says whole-list replacements "do not
   exist here", but `group_set_items` is in the grant (52e's g loop used it
   to overwrite a group). One line ("a plan is a new `group_create`; change
   an existing group's items only when the ask names it") or holding
   `group_set_items` back from the loop would close it. This is a backlog
   candidate, since it adds a rule and 53d only trimmed.

## 53e — Distinct picks that meet the ask

Scope: Roger's run `01M8NQHFVXWBG834E3ATGQNYHV` (2026-11-30, online, Claude)
asked for "Thanksgiving croquettes … a bechamel or roux gravy, potatoes,
and a variety of different mix ins and methods … saltine crumbs for the
coating. Grab three different recipes". It held three ham croquetas
(thenoshery, laylita, asassyspoon): near-copies of each other, no potato, a
breadcrumb coating on two. The pick must never propose two of one dish, the
stated constraints must weigh in the pick with each page's ingredients, and
the answer must say what each pick meets or misses. New case k. Also:
`drive.sh note` with markup answered only "400".

### What the run did (its transcript and step log)

- **The read kept the constraints.** The read's JSON is not in the
  transcript, but the query it built shows it: subject "Thanksgiving
  croquettes", constraints "uses bechamel or roux gravy", "includes
  potatoes", "saltine crumb coating", "variety of mix-ins and methods".
  52e's `searchConstraints` had nothing to drop. Potatoes survived.
- **One 19-word query.** Sally's (`site:`) gave nothing whose title holds
  the subject's words. The open web got `Thanksgiving croquettes recipe uses
bechamel or roux gravy includes potatoes saltine crumb coating variety of
mix-ins and methods`. The engine matched "roux" and "saltine" and gave
  three ham croquetas, a football shop's guide (403, a 15 s polite wait), an
  e-cookbook index (partial), and a 34 MB scan of the 1913 Boston
  Cooking-School Cook Book (a PDF, 15 s to read, no recipe).
- **No pick ran.** Three recipe pages were read for three asked, so 51b's
  pick step (only when more pages than asked) never ran and all three were
  held. Their names are one dish: `closeRecipeName` scores the pairs 0.91–1.0.
- So the fixes are in code, below the read: the searches, one dish once,
  and the pick weighing the constraints even when it is not choosing.

### Decisions (53e)

- **De1 — One dish once (`closeDishName`).** Two pages of this run are one
  dish when their names are close (`closeRecipeName`, the "already have"
  rule), or when one name's other name for itself — the part in brackets,
  or either side of a bar, a dash or a colon, of two words or more — is
  close to the other name whole ("Ham Croquettes" and "Croquetas de Jamón
  (Ham Croquettes)"). A part is never compared with a part, so "Pulled Pork
  Tacos (Slow Cooker)" and "Pulled Pork Sandwiches (Slow Cooker)" stay two.
  Checked before a read, on the search title's dish (no read spent), and
  after it, on the page's own name. A page left out goes to
  `outcome.alike` with the kept page it repeats. It is said in the steps,
  listed in the answer ("**The same dish as one above** (left out)") and
  on the cards, never given to the pick and never proposed. When that
  leaves fewer than asked, the Heads up says so: "I found 1 of the 3 you
  asked for that you don't already have, each a different dish: 2 more
  pages were the same dish as one of these." "Already have" keeps
  `closeRecipeName`. No rule on ingredient overlap: the names catch
  Roger's three, and the pick is told to prefer different main ingredients
  and methods (De2).
- **De2 — A wish for variety is not a constraint.** A constraint with
  "different", "variety", "varied", "various", "assorted", "distinct", "mix
  of" or "range of" (`asksForVariety`) is split off (`splitConstraints`).
  It is not searched and not lettered. The pick gets "Different from each
  other: <its words>." and `ONLINE_PICK_VARIETY_LINE` (prefer picks that
  differ in main ingredient and method, never two versions of one dish).
  Those words in the ask itself ("three different recipes") turn the line
  on too, and the page's ingredients are shown.
- **De3 — The searches.** A constraint goes into a query as its own words:
  `constraintTerms` drops "uses", "includes", "with", "or" and the like,
  but keeps negations ("no dairy"). With two constraints or more, each also
  gets its own open-web search, `<subject> <terms> recipe`. The results are
  taken in turn from each list (`interleaveRows`: the long query's first,
  then each constraint's first, …), so the six reads spread over them.
  Roger's ask now searches `Thanksgiving croquettes recipe bechamel roux
gravy potatoes saltine crumb coating`, then `… bechamel roux gravy
recipe`, `Thanksgiving croquettes potatoes recipe` and `… saltine crumb
coating recipe`. With one constraint or none, the single query is as
  before. A URL that is a file (`.pdf`, `.doc`, `.epub`, a sheet, an
  archive: `notRecipeFile`) is never read.
- **De4 — The constraints weigh in the pick.** With constraints, the pick
  gets them lettered (A, B, …) and each page's ingredient lines
  (`ingredientSummary`: markup gone, at most 15 lines of 60 characters,
  500 in all). Each pick answers `meets`, the letters it meets, as far as
  the page shows (`ONLINE_PICK_MEETS_SCHEMA` / `_SYSTEM`). `checkMeets`
  reads a letter in range or a constraint's own words, and drops anything
  else. The pick now runs whenever the ask names constraints, also when no
  more pages were read than asked: then it is a check ("check the recipes
  against the ask") that orders them and says what each meets, not a
  choice. A check keeps no `why`, so 53b's Db1 holds: the curator never
  approves a page it did not choose among more. Each judged proposal
  carries `meets` / `misses` (the constraints' words). The answer's line
  says "Meets “includes potatoes”; misses “saltine crumb coating”." (also
  on the card, `meetsWords` in `held.ts`). When every proposal was judged
  and none meets a constraint, the Heads up says so: "None of them meets
  “…”, as far as the pages show." With no constraints the pick's prompt
  and schema are as before, byte for byte (cases e and j).
- **De5 — The read's prompt is unchanged.** It kept the constraints. Its
  subject ("Thanksgiving croquettes", not "potato croquettes") is fine
  once each constraint is searched on its own. A local SearXNG check (no
  model) of `Thanksgiving croquettes potatoes recipe` gave ten potato
  croquette pages (loaded, leftover, mashed, Food52's stuffed crocchette),
  and the long query today gave turkey croquettes. A plain "Potato
  Croquettes" page is close to Roger's own and stays "Close to yours".
- **De6 — Case k.** `curator-cases.json` gains k, Roger's ask word for
  word, `kind: new-imports`, `count: 3`, and new fields the scorer reads:
  - `minCount: 1`: one to three held imports pass, since the web may not
    hold three distinct potato croquettes you don't have;
  - `distinct: true`: no two imports of one dish (`closeDishName`);
  - `mustUse: ["potato"]`: each import's ingredient lines (its held dry
    run's recipe, else draft; markup gone: `ingredientLines`) name
    "potato" as a word, a plural counting (`linesUse`). An answer cut with
    no lines fails, as `HELD_UNSCORED` does;
  - `unscored`: what the scorer cannot check, printed beside the score as
    "not scored: …" — a béchamel or roux (often a step, not an ingredient
    line), a saltine-crumb coating (Roger's wish; it may read "crackers",
    and breadcrumbs are fine if the rest fits), variety beyond no two of
    one dish.
  - Everything e checks still holds: held, not a source you have, not a
    name close to yours. Roger's run fails k on all five counts (two
    repeats, three without potato).
- **De7 — drive.sh says why.** `api` printed the body to stdout (into the
  caller's `jq`, which showed nulls) and died with only the status. Now an
  answer of 400 or more prints nothing to stdout and dies with the route's
  error: `<code>: <message> — <path>: <issue>…`, or a string error as it
  is, or only the status for an HTML page. The note route already answered
  `validation` with the issue "A note is plain text: no HTML tags."; it is
  unchanged.
- **De8 — 53b's same-slug test.** Its "second pick of the same slug" used
  Roger's two croquetas. They are one dish now, so the second is left out
  (a new test says so). The reserved-slug path (Db12) stays as a guard.
  Its test now uses two names of filler words only ("The Best Recipe",
  "The Best Recipe!"), which share a slug but are never close.

#### Review amendments (53e)

The review of `1cfd720f` found no blockers and seven points; each fix has a
test that failed before it.

- **De1-1 — An unread title is read one way (`closeDishTitle`).** Before a
  read, the search title's dish is compared with a kept page's read name
  whole, and the title's own parts with that name whole, never the kept
  name's parts with the title. `titleDish("Thanksgiving Leftovers - Turkey
Croquettes | Blog")` is "Thanksgiving Leftovers", which was close to the
  colon part of a kept "Thanksgiving Leftovers: Mashed Potato Croquettes",
  so the page was dropped unread. Now it is read (and kept: its name is
  "Turkey Croquettes"). "Croquetas de Jamón (Cuban Ham Croquettes)" is
  still left out unread beside a kept "Croquetas de Jamón | Ham
  Croquettes". After a read, `closeDishName` (both ways) is unchanged.
- **De1-2 — "The same dish as one above" only beside a page above.** A
  page set aside is kept aside with its twin (and the page as read, when it
  was). The answer, the cards and the Heads up list and count it only when
  its twin was proposed. If the pick left the twin, nothing is listed: in
  the end-to-end test the ham page the three repeat was the pick's fourth,
  so no "same dish" list. When a twin's dry run fails, a page of its dish
  that was set aside stands in before the next pick. If it was left out by
  its title it is read now, outside the cap. A stand-in was never judged,
  so it has no reason and no meets (and 53b's Db1 holds it). The other
  pages of that dish are then listed beside the stand-in.
- **De2-1 — Variety only about the recipes.** `asksForVariety` is true
  when a variety word is followed, within four words, by what recipes
  differ in. That means recipes, dishes, methods, styles, techniques,
  mix-ins, versions, kinds, types, takes, ways, ones, options or cuisines
  ("three different recipes", "a variety of different mix ins and
  methods"). It is also true for "different from each other", "all
  different", "differ", or a variety word alone ("varied"). "A mix of
  cheeses", "assorted berries" and "various vegetables" are what one
  recipe must use. They stay constraints, searched and lettered.
- **De3-1 — A negated constraint gets no search of its own.** "No dairy",
  "without nuts", "doesn't use eggs" (`negatedConstraint`) stay in the
  long query, as De3 kept them, but `<subject> no dairy recipe` would find
  the dairy it rules out. "Dairy-free" is no negation: pages name it, and
  it is searched.
- **De3-2 — Open-web searches at least 1 s apart.** Up to five could go to
  SearXNG back to back (and through it to the engines it asks). A run
  waits until `ONLINE_SEARCH_GAP_MS` (1 s) has passed since its last
  open-web search; a stopped run stops waiting. `RECIPE_SEARCH_GAP_MS` sets
  it; `test/setupTests.js` sets it to 0, as it does
  `RECIPE_POLITE_GAP_MS`. Roger's ask: about 3 s more for its four
  searches.
- **De4-1 — `checkMeets` reads the constraint's words first.** A `meets`
  entry is matched against each constraint, whole or as searched
  (`constraintTerms`, so "a saltine crumb coating" and "potatoes" are
  constraints C and B). Only then is it read as a letter, and a letter only
  stands alone or before `.`, `)`, `:` or `]`. Before, "a saltine crumb
  coating" read as letter A.
- **De4-2 — No `meets` list is no judgement.** A pick whose `meets` is
  missing or not a list has no `meets` / `misses`. It is unjudged, so
  there is no "Misses …" and no "None of them meets …". Before, it read as
  meeting nothing.
- Test 7: the no-constraint test now checks that the pick's system prompt
  is `ONLINE_PICK_SYSTEM` itself.

### Results (53e)

- **Code:**
  - `common/util/closeRecipeName.ts`: `closeDishName`, and `closeDishTitle`
    (review, De1-1).
  - `editor/controller/agent/intents/online.ts`:
    - the constraints split (`splitConstraints`, `asksForVariety`);
    - the searches (`constraintTerms`, a search per constraint,
      `interleaveRows`);
    - one dish once (`setAsideAlike`, `outcome.alike`);
    - the pick with constraints (`ONLINE_PICK_MEETS_SCHEMA` / `_SYSTEM`,
      `ONLINE_PICK_VARIETY_LINE`, `ingredientSummary`, `checkMeets`,
      `checkPicks(…, constraints)`, the check when not choosing);
    - `proposed[].meets` / `misses`, `outcome.constraints`;
    - the answer's lines and Heads up;
    - review: `closeDishTitle` before a read (De1-1), the asides with
      their twins, the stand-in and `alike` beside proposed twins only
      (De1-2), `asksForVariety` about the recipes (De2-1),
      `negatedConstraint` (De3-1), `ONLINE_SEARCH_GAP_MS` /
      `RECIPE_SEARCH_GAP_MS` (De3-2), `checkMeets` by words first and
      `undefined` for no list (De4-1, De4-2).
  - `intents/text.ts`: `notRecipeFile`.
  - `held.ts`: `meetsWords`.
  - `src/curator/ResultCards.tsx`: the card's meets line
    (`curator-meets`) and the "same dish, left out" list
    (`curator-alike`).
  - `scripts/agentMeasure.ts`: `NewImportsCase.minCount` / `distinct` /
    `mustUse` / `unscored`, their parsing, `ingredientLines`, `linesUse`,
    `ProposedImport.ingredients`, `checkNewImports`'s new checks.
  - `scripts/agent-measure.ts`: passes them, prints `unscored`.
  - `scripts/curator-cases.json`: case k.
  - `.claude/skills/curator-drive/drive.sh`: `api`'s refusal.
- **No new tool, no prompt change for the read, no index or spec-version
  change** (D2). The pick costs one more small model call when an ask
  names constraints and no more pages were read than asked.
- **Tests (stand-in model, pages and SearXNG on 127.0.0.1; never a real
  model):**
  - `test/curatorOnlinePicks.test.ts` (new, 12):
    - the readings: variety split off, constraint words, the
      interleave, the ingredient summary, `checkMeets` / `checkPicks`
      with constraints, `meetsWords`, `notRecipeFile`, the answer's
      same-dish list and Heads up;
    - Roger's ask end to end, with near-duplicates among seven pages. The
      four searches, and never "variety". Laylita and A Sassy Spoon are
      left out by title, unread, and a page whose title hides its dish is
      read and then left out. The PDF is never read. The pick sees the
      lettered constraints, the variety line, the ingredients and only
      the four distinct pages. It holds three distinct potato
      croquettes, each with its meets and misses, and case k's scorer
      passes;
    - Roger's three croquetas alone, with titles that hide the dish:
      all three read, one held, two `alike`. The check names what the
      one meets and misses, keeps no `why`, and the Heads up says why
      there are fewer. Case k fails it ("no potato");
    - no constraints: the pick's schema and prompt as before;
    - one constraint: the one query (then 51b's second search), a check
      in the model's order, and "Meets" / "Misses" in the answer.
  - `test/curatorCases.test.ts` (+6, and the case-file test grows): the
    case file holds k with its fields; k's scorer fails Roger's run on its five counts, passes three
    (or one) distinct potato croquettes, and fails four imports, a repeat,
    no lines, and a close name; `ingredientLines` / `linesUse`; bad
    fields refused; `closeDishName`.
  - `test/curatorDriveScript.test.ts` (new, 2): `drive.sh note` against a
    server answering the note route's own 400 (the real schema through the
    real `errorResponse`) prints "… answered 400: validation: Invalid
    input — text: A note is plain text: no HTML tags." and nothing on
    stdout. A string error and an HTML 404 are also covered. It is skipped
    where jq, curl or git is missing.
  - `test/curatorResultCards.test.tsx` (+1): a card's meets line, none on
    a card the pick did not judge, and the same-dish list with its link.
  - `test/curatorAutoApprove.test.ts` (De8): +1, and the same-slug test
    moved to filler-only names.
  - Review fixes (each failed before its fix; 9 tests failed with the
    fixes stashed):
    - `test/curatorOnlinePicks.test.ts` (+6, 18 in all):
      - variety about the recipes (De2-1);
      - negated constraints and the gap setting (De3-1, De3-2);
      - `checkMeets` on "a saltine crumb coating", and no list (De4-1,
        De4-2);
      - a pick with no meets left unjudged, end to end (De4-2);
      - a twin whose dry run fails, and a page of its dish that stands in
        (De1-2);
      - a title sharing only a kept name's prefix, read (De1-1);
      - no search for "no dairy", and searches ≥ 140 ms apart at a 150 ms
        gap (De3);
      - the first end-to-end test lists no "same dish" beside the
        unproposed ham page (De1-2), and the no-constraint test checks
        `ONLINE_PICK_SYSTEM` (7).
    - `test/curatorCases.test.ts` (+1): `closeDishTitle` (De1-1).

#### Gates (53e)

All ran through the heavy slot, on `2f0afc08` (origin/main `b601a8ed`).

- `pnpm --filter recipe-editor typecheck` and `pnpm --filter
recipe-website exec tsc --noEmit`: clean.
- `pnpm exec vitest run`: **4,787 / 4,787, 226 files**.
- Playwright, Docker (CI's image), production: `curator-intents.spec` and
  `curator.spec`, **17 passed, 1 flaky** (4.2 min). The flaky one was
  `curator.spec`'s "holds a run's writes for review: save one, skip one".
  That is an open-loop run's review panel, where the status line read
  "Saved 1, skipped 1." but was not focused yet. It passed on the retry.
  53e changes nothing on that path: the cards gain lines only for an
  online outcome with `meets` or `alike`. No baseline moved, and no spec
  changed, so there was no dev-mode run.
- No real model was run. The orchestrator reruns the cases, k included,
  after merge (w03). The case runner keeps the curator's approval off
  (53b Db8).

After the review fixes (`22d75252`, origin/main still `b601a8ed`), all
through the heavy slot:

- Typecheck and the export's `tsc --noEmit`: clean.
- `curatorOnlinePicks`, `curatorCases`, `curatorAutoApprove`,
  `curatorResultCards` and `curatorIntents`: **132 / 132**.
- `pnpm exec vitest run`: **4,794 / 4,794, 226 files** (+7).
- Playwright, Docker (CI's image), production: `curator-intents.spec` and
  `curator.spec`, **18 passed** (3.8 min), none flaky this time.

Then `origin/main` `4c5a6e72` (53d, #390) was merged in with a merge
commit. Only this doc conflicted: 53d's section and 53e's are both kept, in
roadmap order. After the merge, the typecheck was clean, and the five tests
above plus `agentJobs`, `agentSkillText`, `curatorDriveScript` and
`curatorSkill` passed **175 / 175**.

#### Roger to confirm (53e)

1. De1: a page whose search title already names a kept page's dish is
   left out unread. Fewer than asked, said, rather than a second of one
   dish.
2. De4: when the ask names constraints, the pick runs even when the plan
   read no more pages than asked. It is a check of what each meets, one
   more small model call. It keeps no reason, so such a page from a
   preferred source stays held (53b Db1).
3. De3: with two constraints or more, the open web is searched once more
   per constraint (Roger's ask: four searches, not one).
4. De6: case k's bar is potato in each import's ingredient lines, no two of
   one dish, one to three imports. The béchamel or roux, the saltine
   coating and the variety are said, not scored.
5. De1-2: when a pick's dry run fails, a page of the same dish that was
   left out stands in for it before the next pick. It is unjudged, so it
   carries no "Meets" line. "The same dish as one above" lists only pages
   beside a pick that is above.
6. De3-1 / De3-2: a negated constraint ("no dairy") stays in the long
   query but gets no search of its own. Open-web searches are at least 1 s
   apart.
7. De2-1: "a mix of cheeses", "assorted berries" and "various vegetables"
   are constraints, not a wish for variety. Variety means the recipes
   differ (in dish, method, style, mix-ins and so on).

## 53f — When web search is down

Scope: the w03 case rerun on qwen3.5:9b (2026-11-30) failed case e. All
three `web_search` calls answered `{"results":[]}`, and the online plan said
"I found no new 'pulled pork' recipes to import … I found 0 of the 3": as if
Roger had them all. The cause was the workstation's SearXNG
(127.0.0.1:8888). It reported `unresponsive_engines:
[["duckduckgo","CAPTCHA"],["google cse","Suspended: too many requests"]]`
and gave 0 results for every query, while `&engines=bing`, `brave` and
`yahoo` each answered (10, 26 and 7 results). SearXNG's own config is
Roger's, so the fix is in our code. The same day, `drive.sh gpu` said BUSY
when the only VRAM holder was Ollama's own qwen3.5:9b, left resident after
the run.

### Decisions (53f)

- **Df1 — Fallback engines, once, to SearXNG only.** `web_search` reads
  SearXNG's `unresponsive_engines`. A search that found nothing while some
  engine was unresponsive is asked once more, with
  `engines=<RECIPE_SEARCH_FALLBACK_ENGINES>`. The default is
  `bing,brave,yahoo`, `off` turns it off, and the engines it said were down
  are left out. If no engine is left, or the list is the one just asked,
  there is no second request.
  - `RECIPE_SEARCH_ENGINES`, when set, is sent with every search.
  - Engine names are comma-separated, because a name can hold a space
    ("google cse").
  - The result carries `engines` (asked by name), `unresponsive` (with
    reasons), `retried` and `retryError` as fields beside the results. The
    job's step log gets an `info` line with the same data.
  - A failed second ask keeps the first's empty answer and says why.
  - No pacing change: SearXNG is the person's own service (E6), and the
    retry is one more local request. 53e's gap between open-web searches
    stays.
- **Df2 — An honest empty.** When every `web_search` of an online run
  returned no rows or failed, the outcome is `searchDown: true`, with
  `unresponsive` (each engine once, from every search). With no search
  service configured (`RECIPE_SEARCH_URL`), the open loop runs instead, as
  before.
  - The answer's first line is "Web search returned nothing for “…”, so I
    could not look for new recipes. That is not “you have them all”: no
    page was found to compare with yours."
  - The Heads up names the engines ("…these engines did not answer:
    duckduckgo (CAPTCHA), google cse (…). Ask again later."). It replaces
    "I found 0 of the 3".
  - It is a fact about the searches, not about why they were empty. A
    query that truly matches nothing also reads "web search returned
    nothing", which is true.
- **Df3 — The runner's own reason.** `checkNewImports` takes the run's
  outcome. A `searchDown` run that fell short fails with "web search
  returned nothing (down: …)" in place of "0 imports proposed (wanted 3)".
  The score table counts those misses apart, as "0/3 · 40 s · search down
  ×3".
  - `drive.sh answer` ends with `SEARCH DOWN: …` and the engines.
  - The skill says: note such a run `rerun`, make no case of it, and tell
    Roger which engines were down.
- **Df4 — `drive.sh gpu` knows Ollama's own models.** It reads Ollama's
  `/api/ps` (`size_vram`) at `RECIPE_LLM_URL`. That is the environment's,
  else the main checkout's `editor/.env`, else `127.0.0.1:11434`. The 2048
  MiB bar is VRAM _besides_ those models.
  - "free for a local run (Ollama holds qwen3.5:9b 5618 MiB; 1782 MiB
    besides)".
  - Still BUSY while `parakeet-cli` runs, or when the unexplained VRAM is
    2048 MiB or more.
  - With no Ollama answering, it reads the VRAM alone, as before.
  - It only reports: it never stops or pauses anything.
  - `DRIVE_VRAM_FILE` gives the tests a reading.
- **Df5 — `/curator`'s card heading** reads "Web search returned nothing"
  for a `searchDown` run, not "No new “…” recipes". The engines come from
  the answer's Heads up, which the callout already shows.

### Results (53f)

- **Code:**
  - `editor/controller/agent/tools/webSearch.ts`: `askSearxng` (one
    request, with `engines=` when named), `webSearch`'s one retry,
    `WEB_SEARCH_FALLBACK_ENGINES`, `engineList` / `searchEngines` /
    `fallbackEngines` / `unresponsiveEngines`, `UnresponsiveEngine`, the
    result's new fields and the step-log line.
  - `editor/controller/agent/intents/online.ts`: the count of searches
    (and of those that found rows) and the engines named down;
    `OnlineOutcome.searchDown` / `unresponsive`; `engineWords`; the
    answer's first line and Heads up.
  - `editor/src/curator/ResultCards.tsx`: the heading.
  - `editor/scripts/agentMeasure.ts`: `searchDownReason`,
    `checkNewImports({outcome})`, `RunLine.outcome`,
    `SummaryCell.searchDown`, and the table's "search down ×N".
  - `editor/scripts/agent-measure.ts`: passes the outcome.
  - `.claude/skills/curator-drive/drive.sh`: `gpu` and `answer`.
  - `.claude/skills/curator-drive/SKILL.md`: step 2's GPU paragraph, and
    step 4's `SEARCH DOWN`.
  - `editor/cli/editorEnv.ts` (`EDITOR_ENV_KEYS`), `editor/cli/index.ts`
    (help) and `editor/.env.example`: `RECIPE_SEARCH_ENGINES` and
    `RECIPE_SEARCH_FALLBACK_ENGINES`.
- **No new tool, no prompt change, no index or spec-version change** (D2).
- **Tests (stubbed `fetch`, servers on 127.0.0.1, a stand-in model; never
  a real model or the network):**
  - `test/curatorSearchFallback.test.ts` (new, 11):
    - Roger's SearXNG answer, retried on `bing,brave,yahoo`, with the step
      log's data;
    - results the first time: one request, nothing added;
    - nothing found with no engine down: no retry;
    - `RECIPE_SEARCH_ENGINES` sent every time, and the fallback less the
      engines that were down;
    - the fallback `off`, the same as asked, or all down: no retry;
    - a failed retry keeps the empty answer with `retryError`;
    - the list readers;
    - the answer's honest empty, with and without engines, and as before
      when search worked;
    - the runner's reason;
    - the table's "search down ×1".
  - `test/curatorOnlinePicks.test.ts` (+2): case e's ask end to end
    against a SearXNG whose default engines are down. Each search is asked
    twice and the second time names the fallback engines. The outcome is
    `searchDown` with both engines, no page is read, the answer says so,
    and the scorer's note is the search. Then the same SearXNG with the
    fallback engines answering: three pages held, and no `searchDown`.
  - `test/curatorDriveScript.test.ts` (+5): `gpu` free with only Ollama's
    model, BUSY with parakeet, BUSY with 3,382 MiB unexplained, and the
    VRAM alone with no Ollama; `answer`'s `SEARCH DOWN` line.
  - `test/curatorResultCards.test.tsx` (+1): the heading and the engines
    in the callout, with no card.

#### Gates (53f)

All ran through the heavy slot, on origin/main `81c3c7b2`.

- `pnpm --filter recipe-editor typecheck` and `pnpm --filter
recipe-website exec tsc --noEmit`: clean.
- `pnpm exec vitest run`: **4,815 / 4,816, 227 files**. The one failure
  was 53e's search-gap test: 139 ms against its 140 ms floor at a 150 ms
  gap, under the full suite's load. The times are taken where the stand-in
  receives the requests, so one late arrival shortens the next gap. 53f
  makes no request there, since that test's SearXNG names no engine down.
  The floor is now 120 ms, which still tells a 150 ms gap from none. After
  that, the curator files (`curatorOnlinePicks`, `curatorSearchFallback`,
  `curatorCases`, `curatorIntents`, `curatorResultCards`, `curatorNotes`)
  passed **143 / 143**, and `curatorDriveScript` passed **7 / 7**.
- Playwright, Docker (CI's image), production: `curator-intents.spec` and
  `curator.spec`, **18 passed** (3.5 min). No baseline moved and no spec
  changed, so there was no dev-mode run.
- No real model was run. The orchestrator reruns the cases (w03) after
  merge. Before then, `drive.sh gpu` on the workstation read "VRAM in use:
  610 MiB — free enough for a local run" once Ollama had unloaded the model.

#### Traps (53f)

- **Tf1 — `'` inside `${var:+…}` inside double quotes breaks bash's
  parse.** `drive.sh`'s first `gpu` had `"…${models:+ besides Ollama's
(…)}…"`, and bash read the apostrophe as an opening quote. The error
  surfaced 60 lines later ("syntax error near unexpected token `)'" in
`answer`). Build the phrase in a variable first. Run `bash -n drive.sh`
  after editing it.

#### Roger to confirm (53f)

1. Df1: the fallback engines default to `bing,brave,yahoo`, the three that
   answered on 2026-11-30. It is one retry per search, and only when
   SearXNG names an engine as down.
2. Df2: an online run whose searches all came back empty says "web search
   returned nothing" even when no engine was named down. Its Heads up says
   "Ask again later" in place of "I found 0 of the 3".
3. Df4: `drive.sh gpu` calls the GPU free when Ollama's own models explain
   all but under 2 GB of the VRAM in use.

## 53g — The rerun's misses

Scope: the w03 rerun after 53a–53f merged (2026-11-30, qwen3.5:9b, 3×
each, `--intent auto`, a scratch clone at `e9f34a56`) scored e 0/3, f 3/3,
g 3/3, h 0/3, i 3/3, j 0/3 and k 1/3; before epic 53, e–j were 3/3. Find
each cause in the logs, fix it, and keep 53's wins: Roger's croquettes run
never holds three ham croquetas, case g's side stays unscaled, and "for N"
is the whole plan's on Claude.

### What the runs did (step logs and transcripts)

- **h (0/3, 5 s, 2 tool calls).** The plan read is not in the step log,
  so it was asked again on qwen3.5:9b at temperature 0 (the runs' setting),
  with 53a's prompt and without its added line. With the line ("A count
  after a named dish … is how many the whole plan is for"), qwen answered
  `dishes: [{name: "the pernil", servings: 6, course: "main"}, {name: "",
course: "breakfast"}, {name: "", course: "dessert"}]` and `courses: []`.
  `checkDishes` drops a dish with no name, so the breakfast and the dessert
  were lost and the plan held the pernil alone. Without the line, qwen gives
  the same nameless dishes **and** `courses: [breakfast, dessert]`. g's read
  keeps its `courses` either way. So the cause is 53a's prompt line, not
  `planServings`.
- **e and j (0/3 each).** **Not** 53e's one-dish-once rule: no run of the
  six set a page aside ("Leaving out …" never appears, no `alike`). The
  pool was thin:
  - Each search gave 8 results (the tool's cap). Google CSE was suspended
    and DuckDuckGo behind a CAPTCHA, so the engines left answered mostly
    "Best Pulled Pork Recipe" pages. `pulled pork recipe` and `best pulled
pork recipe` overlapped in 6 of 8.
  - Of about 11 distinct pages, a roundup was dropped, and 4–5 were "Close
    to yours" by title (Delish, Taste of Home, Tastes Better from Scratch,
    Food Network's kitchen, The Salty Marshmallow).
  - That left 5–6 to read. Two of them, Allrecipes and Serious Eats, answer
    every read with **HTTP 402** (they have since at least 2026-11-29; the
    11-28 pass read them as 402 too). Two more (Ree Drummond's, Belly Full)
    were read and named plain "Pulled Pork", close to Roger's. So 1–2
    pages were left, and each search's last row was spent.
  - The 11-28 pass had a different first page (The Kitchn, The Modern
    Proper, Cook the Story, two videos), so it never ran dry. What changed
    is the engines' results, and the plan had no way to look further.
- **k (1/3).** In runs 2 and 3 the pick held "Diner Style Turkey
  Croquettes" (askchefdennis), saying it "meets potatoes" ("a roux-based
  gravy with potatoes"). Its ingredient lines name no potato: turkey,
  stuffing cubes, celery, carrots, butter, stock, flour, milk, bread
  crumbs. Four of the six pages read did name potatoes, among them "Loaded
  Potato Croquettes", which the pick left. Run 1 picked that one and
  passed. The model's `meets` was taken on its word.

### Decisions (53g)

- **Dg1 — 53a's prompt line is withdrawn (amends Da1).** `PLAN_READ_SYSTEM`
  is back to "how many people it is for, or 0 when not said". The "for N"
  is read in code (`servingsFor`), whatever the model says. So h's 6 still
  scales the whole plan on Claude (52e run 3's read) and on qwen, and g's
  "2 servings of the tart" stays the tart's.
- **Dg2 — A dish with no name is a course.** `namelessDishCourses`: a read
  dish with an empty name and a known course is that course asked for in
  general (note ""), merged into the read's `courses`. Any read like the
  rerun's still fills breakfast and dessert.
- **Dg3 — A refused read leaves the cap.** When `page_inspect` answers
  with an HTTP status of 400 or more, no page was read. It does not count
  against `ONLINE_INSPECT_MAX` (6), up to `ONLINE_REFUSED_FREE` (3) such
  pages, so a run asks at most 9 pages. The step says "allrecipes.com would
  not let me read it (HTTP 402)." It is still one request a host, in turn
  (30-D5). A failed call (`isError`) counts as before.
- **Dg4 — More pages when the pages fall short.** After every page found
  is read, under the cap, and they gave fewer than asked, the plan searches
  again. First it asks for the open query's next results page, then the
  second query's (its first page, if it was never asked). That is at most
  `ONLINE_MORE_SEARCHES` (2) searches, each new page through the same
  checks: had, close, roundup, one a host, one dish once by title. There
  are no more pages after searches that all found nothing (53f's search
  down), and none once the cap is reached.
  - A `web_search` call may carry `page` (1–5, SearXNG's `pageno`). The
    fallback retry keeps it, and the result says `page` when it is not the
    first.
  - The field is read from calls (`CallSchema`) but not shown to a model.
    With it in the schema, the open loop's wire prompt went over
    `LOCAL_PROMPT_BUDGET_TOKENS` (`agentLocal`'s test). So it is no new
    tool and no prompt change (D2).
- **Dg5 — An ingredient's constraint is read from the page (amends De4).**
  A constraint whose alternatives (split on "or", "/", ",") are one or two
  words as searched (`constraintTerms`) is checked in code. It must not be
  negated, and it must hold no word of a property or of something the
  recipe makes (`UNCHECKED_WORDS`: free, vegan, quick, crispy…; sauce,
  gravy, roux, bechamel, glaze, coating, crust, dough, filling…). It must
  also be named, plural counting, in the name or ingredient lines of at
  least one page read (`checkedConstraints`, `pageUses`).
  - Whether a page meets such a constraint is read from its own name and
    lines, both ways, in place of the model's word.
  - When choosing, the pages are ordered by how many checked constraints
    they name, the model's order kept among equals. A page the model left
    can come before a pick that names fewer. That page is unjudged, so it
    has no reason and no meets, and 53b's Db1 holds it.
  - Everything else (the béchamel, the saltine coating, "slow cooker")
    stays the model's.
  - k's "potatoes" is checked; "bechamel or roux gravy" and "saltine crumbs
    coating" are not. A constraint no page read names stays the model's.

#### Review amendments (53g)

The review of `17600ac3` found no blockers and six points. Each fix has a
test that failed on `17600ac3`.

- **Dg5-1: only a one-word ingredient is checked (amends Dg5).** Dg5 marked
  correct meets as misses. "Cheese" missed a page with cheddar, "nuts"
  walnuts, "berries" blueberries, "fish" salmon. "Ham and cheese" needed
  the two words side by side. "Slow cooker" was checked because a title
  said it, so "Crock Pot Pulled Pork" missed it. The code now overrides the
  model only under all of these conditions:
  - Each alternative is one word: "potatoes", or "bacon or ham". Two words
    stay the model's ("sweet potatoes", "leftover turkey", "ham and
    cheese").
  - The word is not a property or something the recipe makes
    (`UNCHECKED_WORDS`, now with leftover, fresh and homemade).
  - It is not a kind of ingredient that pages list by its members
    (`CATEGORY_WORDS`: cheese, nuts, berries, fish, seafood, meat, greens,
    herbs, vegetables, fruit, beans, pasta, peppers, onions, mushrooms…).
  - It is not how the dish is cooked (`METHOD_WORDS`: cooker, crock,
    instant, air, oven, grill, smoker, baked, fried, roasted, skillet…).
  - At least one read page lists it in its **ingredient lines**. A name
    no longer counts ("Potato Croquettes" with no potato listed).
  - The code's verdict replaces the model's only on a page that has
    ingredient lines. On a page without them the model's word stands, so
    the code never marks a miss it cannot see.
  - Ordering by what is named still applies when choosing, using the
    checked constraints only.
- **Dg5-2: an ingredient made into something else is not it.** A match
  followed by starch, flour, chips, crisps, vinegar, sauce, broth, stock,
  powder, extract, bouillon, base, oil or syrup does not count. So "potato
  starch", "rice vinegar" and "chicken broth" name no potato, rice or
  chicken. A page that lists "potato starch" and "russet potatoes" still
  names potatoes.
- **Dg5-3: a code-verified miss loses its reason.** When choosing, a pick
  whose own ingredient lines miss a checked constraint keeps no `why`. Its
  card says it misses, so 53b's Db1 never approves it from a preferred
  source.
- **Dg4-1: more pages before any video.** In a thin pool with a video, the
  queue reached the video (videos are read last) before Dg4's search. The
  video's own page search then spent the second query, and the video could
  be read and held (case j). Now the search for more runs when the queue
  reaches the first video it would read: not asked for, and fewer pages
  than asked. Only then does 52e's search for the video's dish run.
  Without a video it runs after the last page, as before. Across both
  places there are at most `ONLINE_MORE_SEARCHES` searches. 52e's De4 test
  now has the subject's second search before the video's dish, and that
  search gave the page, so the dish was never searched.
- **Dg4-2: `page` only from a plan.** `checkInput` lets an unknown key
  through, so an open-loop model that guessed `page` got pages 1–5. Now
  `runToolCall` takes `plan` and the intent runner passes it, which sets
  `AgentToolContext.plan`. `web_search` reads `page` only on such a call,
  and drops it from a model's.
- **Dg2-1: only an asked course.** A nameless dish adds its course only
  when the ask's words name that course (`coursesIn`). A made-up `{name:
"", course: "main"}` on g's ask adds no main. h's breakfast and dessert
  are both in its words.

### Results (53g)

- **Code:**
  - `editor/controller/agent/intents/plan.ts`: the prompt line (Dg1) and
    `namelessDishCourses` (Dg2).
  - `editor/controller/agent/intents/online.ts`:
    - `ONLINE_REFUSED_FREE` and the refused read (Dg3);
    - `ONLINE_MORE_SEARCHES`, `searchKey` and the search for more (Dg4);
    - `draftIngredientLines`, `constraintIngredients`, `pageUses`,
      `checkedConstraints`, and the pick's meets and order (Dg5).
  - `editor/controller/agent/tools/webSearch.ts`: `CallSchema`'s `page`
    and `WEB_SEARCH_MAX_PAGE` (Dg4).
- **No index or spec-version change.** No case changed. The one prompt
  change is a line taken out.
- **Tests (stand-in model, pages and SearXNG on 127.0.0.1, `fetch`
  stubbed; never a real model).** Each new test failed on the code before
  the fix: 7 of 7 with the three sources at `origin/main`.
  - `test/curatorIntents.test.ts` (+1): h with qwen's recorded read
    (nameless breakfast and dessert, `courses: []`). It holds the casserole,
    the pernil ×3/4 and the gingerbread ×1/8, each "6 servings", and h's
    scorer passes. The prompt has no "whole plan" line, and
    `namelessDishCourses` is covered.
  - `test/curatorOnlinePicks.test.ts` (+5):
    - the readings: `constraintIngredients`, `pageUses`,
      `checkedConstraints`, `draftIngredientLines`;
    - k with the rerun's six pages (their real ingredient lines) and
      qwen's pick. The Diner Style page gives way to Loaded Potato
      Croquettes, the meets are corrected, and k's scorer passes;
    - a check whose model meets are the wrong way round, put right;
    - e in the rerun's shape (402 sites, close titles, Belly Full's "Pulled
      Pork"). The plan reads past the refusals, asks `pulled pork recipe`
      page 2, holds three, and e's scorer passes;
    - the cap: twelve refusing sites, 9 reads, no search for more.
  - `test/curatorSearchFallback.test.ts` (+1): `page` sends `pageno`, the
    fallback too. Page 1 sends none, a page past 5 is refused, and the
    schema a model sees is still `query` and `site`.
  - The 53e and 53f tests pass unchanged: Roger's three ham croquetas are
    still one held page, g's side is still unscaled, and search down still
    asks no later page.
- **Review fixes (`3653d466`):**
  - `online.ts`: `CATEGORY_WORDS`, `METHOD_WORDS`, `singular`,
    `DERIVED_WORDS`. `constraintIngredients` now answers one word for
    each alternative. `checkedConstraints` reads ingredient lines only.
    The pick gets `readable` and `missesChecked`, and `searchForMore` runs
    before a video (Dg5-1–3, Dg4-1).
  - `plan.ts`: `namelessDishCourses(value, asked)` (Dg2-1).
  - `types.ts` / `loop.ts` / `intents/runner.ts` / `tools/webSearch.ts`:
    `AgentToolContext.plan`, `runToolCall`'s `plan`, and a model's `page`
    dropped (Dg4-2).
  - Tests: 7 failed on `17600ac3`, all pass now.
    - `curatorOnlinePicks` +4: the probes, `DERIVED_WORDS` and names that
      no longer make a constraint checkable, all inside the readings test;
      cheese and slow cooker left to the model end to end; the reason
      dropped on a verified miss; e's shape with a YouTube row, which asks
      page 2 before the video and never reads it, passing j's scorer.
    - `curatorIntents`: Dg2-1 inside the h test. 52e's De4 test is
      rewritten for Dg4-1.
    - `curatorSearchFallback`: a plan's call reads `page`, and a model's
      `page` 3 or 9 is dropped.

#### On qwen3.5:9b (53g's own rerun)

These ran on 2026-11-30 from the 53g worktree, the same day as the rerun,
on a scratch clone of the content repo at `e9f34a56`. Each ran with
`--intent auto` and `drive.sh gpu` free before every run (13 of 13). The
clone was deleted afterwards. The logs are in `$CLAUDE_JOB_DIR/tmp/53/53g/`.

| Case | Before 53 (51/52) | Rerun (53a–53f) | 53g     | 53g's median time |
| ---- | ----------------- | --------------- | ------- | ----------------- |
| e    | 3/3               | 0/3             | **3/3** | 94 s (was 32 s)   |
| g    | 3/3               | 3/3             | 1/1     | 37 s (guard)      |
| h    | 3/3               | 0/3             | **3/3** | 43 s (was 5 s)    |
| j    | 3/3               | 0/3             | **3/3** | 92 s (was 34 s)   |
| k    | — (new in 53e)    | 1/3             | **3/3** | 44 s (was 32 s)   |

- **e and j.** Each run read past three refusals (Allrecipes, Serious
  Eats, and BHG, also 402) and asked `pulled pork recipe` page 2 and then
  `best pulled pork recipe` page 2. It held Best Damn Oven Pulled Pork
  (recipeteacher), Oven Roasted Perfect Pulled Pork (askchefdennis) and
  Crock Pot Pulled Pork (thefoodcharlatan). There were 9 reads, 5 searches
  and no `alike`. The time is the extra searches and reads. RecipeTin Eats
  was not in that hour's results.
- **h.** Every run held Eggnog Pancakes ×1.5, the pernil ×3/4 and Spiced
  Eggnog Oatmeal Cream Pies ×1/2, each 6 servings, as "Christmas Menu".
  The time is the two courses' judge calls, which the broken read had
  skipped.
- **k.** Every run held Turkey Croquettes and Thanksgiving Croquettes (the
  model's picks, "Meets potatoes"), then Loaded Potato Croquettes, which
  the model left and Dg5 put ahead of the Diner Style page. Each time, one
  allrecipes "Turkey Croquettes Recipe" was left out as the same dish
  (53e).
- These runs had `page` in the schema the model sees. `CallSchema` (after
  them) changes no plan step, because the plans pass `page` in code.

#### On qwen3.5:9b after the review fixes

These ran on 2026-11-30 at `3653d466`, under the same conditions: a scratch
clone at `e9f34a56`, `--intent auto`, and `drive.sh gpu` free before each
run (13 of 13). The clone was deleted afterwards. The logs are
`runs-qwen2.jsonl` and `jobs-qwen2/` in the same scratch folder.

| Case | Rerun (53a–53f) | 53g | After the review | Median time |
| ---- | --------------- | --- | ---------------- | ----------- |
| e    | 0/3             | 3/3 | **3/3**          | 93 s        |
| g    | 3/3             | 1/1 | **1/1**          | 38 s        |
| h    | 0/3             | 3/3 | **3/3**          | 47 s        |
| j    | 0/3             | 3/3 | **3/3**          | 94 s        |
| k    | 1/3             | 3/3 | **3/3**          | 47 s        |

- **e and j.** All six runs read past three 402s and asked both later
  pages. Five held what 53g's runs held. One e run held RecipeTin Eats'
  "Easy slow cooker BBQ pulled pork" in place of Crock Pot Pulled Pork, as
  that hour's results gave it. That hour's pool held no video, so Dg4-1
  went untried on qwen; its test covers it.
- **h.** Every run was as 53g's: Eggnog Pancakes ×1.5, the pernil ×3/4,
  Spiced Eggnog Oatmeal Cream Pies ×1/2, 6 servings each. Its ask names
  breakfast and dessert, so Dg2-1 keeps both.
- **k.** Every run held Turkey Croquettes and Thanksgiving Croquettes, each
  "Meets potatoes" with its reason kept, then Loaded Potato Croquettes,
  unjudged. One same-dish page was set aside each time. "Potatoes" is still
  checked under Dg5-1: one word, an ingredient, and in the lines.
- **g.** It held scalloped potatoes and the cranberry curd tart, with 2
  servings on the tart alone.

#### Gates (53g)

All ran through the heavy slot, on origin/main `e64b7aaf`.

- `pnpm --filter recipe-editor typecheck` and `pnpm --filter
recipe-website exec tsc --noEmit`: clean.
- `pnpm exec vitest run`: **4,823 / 4,823, 227 files** (+7). An earlier
  full run, with `page` still in the model's schema, failed one test:
  `agentLocal`'s local-prompt budget. That failure is why `CallSchema`
  exists.
- Playwright: not run. The specs drive `/curator` with stubbed job
  results, and neither the answer's shape nor the cards changed (a
  proposal with no `meets` was already a card without a meets line).
  No baseline moved.
- **After the review fixes (`3653d466`, origin/main still `e64b7aaf`):**
  - typecheck and export `tsc`: clean.
  - `pnpm exec vitest run`: **4,825 / 4,826, 227 files** (+3). Two full
    runs had the same one failure: `urlGuard`'s repo-wide source walk
    ("names RECIPE_TEST_FETCH_ALLOW …") timed out at 5 s, with the machine
    at load average 13–14 from other sessions. It passes alone (26 / 26,
    3.2 s), and this change touches nothing it reads for.
  - Playwright: not run, for the same reason as above. The answer and
    cards are unchanged, and a proposal without a `why` was already shown.

#### Roger to confirm (53g)

1. Dg1: 53a's prompt line is gone. "For N" is read only by the code
   (`servingsFor`), which covers Claude's and qwen's reads alike.
2. Dg3: a page a site refuses (HTTP 4xx/5xx) does not use up one of the 6
   reads, up to 3 of them, so a run asks at most 9 pages.
3. Dg4: when the pages fall short, the plan asks up to two more searches
   (a next results page). e and j now take about 90 s on qwen instead of
   about 33 s.
4. Dg5, narrowed by Dg5-1 and Dg5-2: the code overrides the model only for
   a one-word ingredient, such as "potatoes" or "bacon or ham", that some
   page lists in its ingredient lines. It is never a kind ("cheese",
   "nuts", "fish"), a method ("slow cooker", "oven") or two words ("sweet
   potatoes"). "Potato starch", "rice vinegar" and "chicken broth" do not
   count as the ingredient. When choosing, a page that lists it can take
   the place of a pick that does not. That page carries no reason, and
   neither does a pick its lines show missing it (Dg5-3), so neither is
   ever auto-approved (53b Db1).
5. Dg4-1: when the pages fall short, the next results pages are asked
   before any video is read. A video is now a last resort after two more
   searches.
6. Dg4-2: a model's `web_search` call cannot ask for a later page. Only
   the plans do.

## Close-out

Closed 2026-11-30. Every phase merged: skeleton #387, 53a #388, 53c #389,
53b #391, 53d #390, 53e #392, 53f #393, 53g #394; main `bf3d4e6f`.

- **Added mid-epic** from Roger's croquettes run
  (`01M8NQHFVXWBG834E3ATGQNYHV`): the taken-slug fix (into 53b) and
  distinct, constraint-weighed picks with case k (53e). From the w03 rerun:
  SearXNG returning nothing (53f) and four qwen regressions (53g).
- **Cases on qwen3.5:9b after 53g:** e, h, j, k 3/3; g 1/1 (guard); f and i
  3/3 in the rerun before it. e and j take ~93 s (was ~33 s).
- **Claude spent:** $1.41 (53d $1.07; the g/h check after 53a $0.34).
- **Workstation:** updated 2026-11-30 to `bf3d4e6f` (`pnpm workstation update` in the capped heavy slot; `BUILT_FROM` `bf3d4e6f`, health OK).
- **Pi:** not deployed — `pnpm deploy:pi` is Roger's (epics 52 and 53 both
  wait for it). No index version changed.
- **SearXNG:** its duckduckgo and google cse engines are blocked; 53f works
  around it. Enabling bing and brave in `~/searxng/config/settings.yml`
  (then `docker restart searxng`) is Roger's to do — the change was refused
  to the session (confirm f04).
- **Confirm page:** https://claude.ai/artifact/UJcQbHaGKisQC5vmCM8F1H
  (source `orchestrator/confirm-53.html`, db `answers`: b01–b11, e01–e07,
  g01–g05, f01–f04, a01–a03, c01–c07, d01–d04 — 41 rows, seven questions).
  Answered 2026-11-30 (below).
- **Housekeeping:** every epic 53 worktree and branch removed.

### Roger's answers (2026-11-30)

All 41 rows OK.

- **b08, OK with a note:** "Yes for the explicit offer, but doing so
  proactively should be an advanced option." Epic 54 (54a): a taken slug
  is offered, and the proactive suffix becomes an advanced setting.
- **a03 (a question), yes:** the homepage strip, the pantry and the
  shopping list go through `/curator` too (54c).
- **c01 (a question), yes:** Shawarma Tahini Salad's "white vin" is now
  "white vinegar" (written 2026-11-30, the editor revalidated).
- **c05, d03:** keep as built.
- **d04 (a proposal), yes:** the open loop can't overwrite a meal plan's
  items (54b).
- **f04 (a question), yes:** enable bing and brave in SearXNG. Its config
  folder belongs to the container's user, so Roger runs it.
- Every other row: OK, no notes.
