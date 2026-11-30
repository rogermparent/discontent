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

## Close-out
