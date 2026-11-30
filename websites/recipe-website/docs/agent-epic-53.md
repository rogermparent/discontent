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
