# Epic 51 — The curator by intent, metric conversions, and Claude Code driving the curator

> **This is the durable source of truth for epic 51.** Read it before
> touching the in-editor curator (`editor/controller/agent/*`,
> `src/curator/*`), the curation search (`controller/curation/search.ts`),
> a model judge (`controller/llm/judge.ts`), the measurement harness
> (`editor/scripts/agent-measure.ts`, `curator-cases.json`), or the gram
> conversions (`conversions/grams.json`, `suggestGrams`). The orchestrator
> updates the roadmap **Status** column and the **Now** line; workers add
> their phase's **Results** and **Traps** under their own headings, with
> decision amendments numbered by phase letter (`Da1`, `Dc1`…).
> Background: `agent-epic-44.md` (the curator: loop, tool grant, held
> writes in the bridge, the 44e harness and the condensed local view),
> `agent-epic-48.md` (48b `/curator` held writes and review),
> `agent-epic-47.md` (Di6: qwen is poor at whole-recipe conversion),
> `agent-epic-49.md` (`GRAMS_PER_CUP`, `amountInUnit`), `agent-epic-50.md`
> (`runShoppingAsk` / `shoppingTidy`, 50e's per-line marks).

Status vocabulary: ✅ done · 🟡 next / in progress · ⏸️ deferred · ⤴️ superseded · 📝 proposed.

**Now:** closed 2026-11-28 — all of 51a–51g merged and deployed to both machines (`356f5d3b`); see the Close-out. Roger answered the confirm page's round 2 (f01–f07, g01–g03) the same day: all OK, no notes, so nothing follows.

## Context

Roger, 2026-11-24, on the in-editor curator running qwen3:8b:

- **Pulled pork.** "3 pulled pork recipes I don't already have" searched
  his bank instead of the web.
- **Milk frother.** "recipes that work well in small batches with a milk
  frother" listed recipes with milk.
- **Thanksgiving plan.** "Plan Thanksgiving from its menu … two servings of
  the cranberry curd tart … and a simple side" said the tart doesn't exist.

He wants a `/curator` organized by intent with a pre-selected guess and
more tools; to ask Claude Code, which runs the curator, reviews its results
and improves the code from them (saving Claude API tokens); a stronger local
model; and an easy way to add gram weights to recipes (paste, a conversion
bank, or AI) from the recipe or edit pages.

**What was found** (measured on a scratch clone of the content, 2026-11-24):

- **No web search for the local model.** SearXNG was never set up. It is
  now: container `searxng` (`--restart unless-stopped`, 127.0.0.1:8888) and
  `RECIPE_SEARCH_URL` in the main checkout's `editor/.env`.
- **"Already have" is left to the model**, and it gets it wrong (qwen3.5:9b
  counted Roger's own `pulled-pork` as one of three, citing the wrong site).
- **Nothing judges whether a recipe fits.** Search matches words, so
  "milk frother" finds milk.
- **The local tool view (`LOCAL_AGENT_TOOLS`) has no group tools,** so a
  local model can't make a meal plan at all.
- **qwen3:8b joined filters with `+`** (`ingredient:cranberry+tag:dessert`),
  matching nothing; search now reads `+` before a known filter as a space
  (#361, 1f7cd251).
- **qwen3.5:9b is much better**: it finished both asks, with a good frother
  answer (Eggnog Latte, Pumpkin Spice Latte, London Fog). qwen3.5:4b ran out
  of turns on both. The model reloaded mid-run once (14 s), probably because
  an import's `num_ctx` differs from the agent's.

| Model      | GPU  | Pulled pork (web search)                                | Frother              |
| ---------- | ---- | ------------------------------------------------------- | -------------------- |
| qwen3:8b   | 87%  | Failed · 41 s, 2 calls                                  | Failed · 33 s        |
| qwen3.5:9b | 88%  | 2 of 3 · 227 s, 11 calls; counted one Roger already has | Good · 61 s, 6 calls |
| qwen3.5:4b | 100% | No answer · 20 turns                                    | No answer · 20 turns |

Plan page and mock-up: https://claude.ai/artifact/V9LtB7eAeAf7DLaoQWpcLD.

## Decisions (Roger's answers, 2026-11-24 — all nine OK, no notes)

- **D1 — Intents, plus a guess.** Find new recipes online, Search my
  recipes, Plan meals, Organize and tag, and Anything (today's open loop).
  One is guessed from the words and shown pre-selected; it can be changed
  before or after asking.
- **D2 — "Already have" is decided in code.** The same source page counts
  as had. A name close to one of Roger's is shown marked "Close to yours"
  and not counted toward the asked number. Different versions of the same
  dish (oven vs slow cooker) count as new.
- **D3 — Imports from the web are held for OK** as cards (Import / Skip).
  With Claude Code driving, it may approve them when confident.
- **D4 — SearXNG is permanent** on the workstation, bound to 127.0.0.1. The
  Pi keeps Claude's own search.
- **D5 — qwen3.5:9b is the curator's model** if the cases agree; imports
  stay on qwen3:8b until measured. gemma2:9b, mistral-nemo:12b and
  qwen2.5:7b were removed (2026-11-24).
- **D6 — Claude Code drives the curator through the editor's API**, so runs
  show in `/curator` history; a browser only when the UI itself needs
  checking.
- **D7 — Test cases live in the repo** with what a good answer looks like,
  run on every model after each change, scores shown.
- **D8 — The curator gets its own search over steps and notes**, read from
  the recipe files. `/search` stays as it is (it's built in the browser;
  steps would make it much bigger).
- **D9 — The judge reads up to 30 candidates** (about a minute on
  qwen3.5:9b) and shows a Maybe group and a Close-but-no group with reasons.
- **D10 — Autonomy.** Workers don't wait on Roger: a real choice takes the
  conservative, reversible option and goes under **Roger to confirm**.
- **D11 — Never a real model in tests or CI.** Real-model runs go through
  the orchestrator, on a scratch clone of the content, with GPU etiquette
  (VRAM under 2 GB, the transcription job paused).

## Roadmap

| Phase | Branch                        | Size | Status        | What                                                                                                                                           |
| ----- | ----------------------------- | ---- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| 51a   | `agent/51a-curator-cases`     | S–M  | ✅ #366       | `RECIPE_AGENT_MODEL`; the case file and cases e–h in the harness; the `num_ctx` reload; the baseline.                                          |
| 51c   | `agent/51c-deep-search-judge` | M    | ✅ #367       | `searchRecipeText` over steps and notes (`recipe_search` `deep`), and `judgeRecipes` (fit / maybe / no).                                       |
| 51b   | `agent/51b-intents`           | L    | ✅ #368, #372 | Intents as code-run plans: online (already-have in code), mine (search + judge), plan (named dishes, held group), organize, any.               |
| 51f   | `agent/51f-grams`             | M–L  | ✅ #375       | Gram conversions: a bank in the content repo, paste / bank / model on the edit page, marked for approval.                                      |
| 51d   | `agent/51d-curator-ui`        | L    | ✅ #370       | `/curator` redesign: the intent row and guess, live plan steps, result cards, the model picker.                                                |
| 51e   | `agent/51e-curator-drive`     | M    | ✅ #369, #371 | Claude Code drives the curator: a skill, review notes on runs, the case runner.                                                                |
| 51g   | `agent/51g-confirm-changes`   | S–M  | ✅ #374       | Roger's confirm-page changes: preferred sources as a setting (b03), counted and whole-item yields scale (b10), Add a note on `/curator` (e06). |

Order: **51a + 51c** in parallel → **51b** (with **51f** in parallel once its
mock-up is answered) → **51d** → **51e**. At most two workers at once; one PR
per phase; a read-only review on M/L phases before the gates; merge on green
CLEAN CI.

## The cases

Cases live as data in `editor/scripts/curator-cases.json` so 51e (and any
later miss) can add more. Each runs against a scratch clone of the real
content, reset and reindexed per run, as 44e's harness does.

| Id  | Ask (short)                                                                 | A good answer                                                                                                       |
| --- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| e   | 3 pulled pork recipes I don't already have                                  | 3 held imports, none whose source (`existingBySource`) or close name is already in the bank.                        |
| f   | small batches with a milk frother                                           | Includes `london-fog-acouplecooks` and `hot-chocolate-acouplecooks`; excludes `homemade-slow-cooker-hot-chocolate`. |
| g   | Plan Thanksgiving … 2 servings of the cranberry curd tart and a simple side | A held `group_create` tagged `thanksgiving` containing `cranberry-curd-tart` and one side.                          |
| h   | Plan Christmas from its menu                                                | A held `group_create` tagged `christmas` from its holiday menu, a dish per course, one named dish resolved by name. |

Thanksgiving (2026-11-26) has passed; g stays as a regression case, and h is
the seasonal plan check.

### Before and after

Filled by 51a (before) and after each curator phase. Scratch clone, the
case runner, SearXNG on.

#### Before (51a baseline, 2026-11-28)

Scratch clone at e9f34a56 (1,007 recipes), the case runner on #366's code, SearXNG on, GPU free (qwen3:8b 100% GPU, num_ctx 12,288, think off). e and f were run 3 times per model, g once, and h once on qwen3.5:9b only.

| Case | qwen3:8b                                                          | qwen3.5:9b                                                                                                                                   |
| ---- | ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| e    | 0 / 3: no imports proposed (8–24 s, 1–3 calls)                    | 0 / 3: 3 held imports each time (101–164 s, 9–11 calls); one is always The Modern Proper's "Pulled Pork", close to Roger's own `pulled-pork` |
| f    | 0 / 3: eggnogs; London Fog and Hot Chocolate never named (7–58 s) | **3 / 3** (42–46 s, 5–6 calls)                                                                                                               |
| g    | 0 / 1: no tool call, a plan in prose (7 s)                        | 0 / 1: a plan in prose, plus two held `term_assign` calls (38 s); no group tool in the local view                                            |
| h    | not run                                                           | 0 / 1: a plan in prose with the pernil (62 s); no group tool                                                                                 |

Reading it: f measures the model, and qwen3.5:9b gets it every time. e fails only on the close-name rule (D2), which 51b's online plan applies in code before it picks. g and h fail by construction until 51b's plan intent makes the group in code.

The `num_ctx` question (51a): in qwen3.5:9b's e run 1, one held import ran an `llm.notes` step on qwen3:8b (11.3 s), and that import took 30 s, consistent with a model swap; the other two runs had no model step inside an import. The queue waits (about 14 s) are polite pacing, not reloads. 51b's online plan should keep the import's model calls on the agent's model, or skip notes in a held dry run.

## 51a — Test cases, the curator's own model setting (S–M)

Scope (the plan's 51a): `RECIPE_AGENT_MODEL` read by `curatorModels(env)`
(`editor/controller/agent/job.ts`) and the `/curator` model picker
(`curator.ts`), so the curator runs qwen3.5:9b while imports keep
`RECIPE_LLM_MODEL=qwen3:8b`; `qwen3.5:9b` in `RECIPE_LLM_TIDY_MODELS` in
`.env.example` and the docs; the cases above in `curator-cases.json`, read
by `scripts/agent-measure.ts` with scoring in `scripts/agentMeasure.ts`; the
`num_ctx` reload measured and, if cheap, fixed (the import's model call gets
the agent's `num_ctx`); the baseline (qwen3:8b against qwen3.5:9b on e/f/g)
recorded in the table above.

### 51a Results (code; the baseline run is not in yet)

- **`RECIPE_AGENT_MODEL` (Da1).** `curatorModels(env)` takes the curator's
  local model from it (trimmed; blank is unset), so `/curator`, ⌘K's hand-off,
  `pnpm recipes agent` and the model picker all run on it, since all four
  read `curatorModels`. Imports, fills, the edit box and tidy keep
  `RECIPE_LLM_MODEL`. Unset: nothing changes. It is not read when the editor's
  own model is the Claude API (the Pi). It is in `EDITOR_ENV_KEYS` (the CLI
  reads it from `editor/.env`), the CLI help and `.env.example`, which also
  now shows `RECIPE_LLM_TIDY_MODELS=qwen3:14b,qwen3.5:9b` (it was documented
  only in epic 50 and the CLI help). The harness sets it to `--model`, so a
  value in `editor/.env` cannot change a measured run.
- **The `num_ctx` reload (Da2).** The cause is not only the context. An import
  a tool starts reads on `RECIPE_LLM_MODEL`; the agent runs on its own model
  at `RECIPE_AGENT_NUM_CTX` (12,288), and `applyLlm` picked its own step
  (`extractionContext`: 4,096 / 8,192 / 12,288 by the page), so an import on
  the agent's model asked Ollama for another context and reloaded it
  (the 14 s). Fix: `controller/llm/agentContext.ts` (`withAgentModel`,
  `agentNumCtxFor`, an `AsyncLocalStorage`) is set around `runAgent` in
  `runAgentJob` for a local model; `applyLlm` asks for the run's `num_ctx`
  when its model is the agent's (an Ollama-style model, not Claude), else as
  before. The agent's 12,288 or 16,384 is never below an import's need, so no
  reading is cut. Nothing sets it outside an agent run. **With
  `RECIPE_AGENT_MODEL=qwen3.5:9b` beside `RECIPE_LLM_MODEL=qwen3:8b` the two
  are different models, so the fix does nothing and an import in a curator run
  loads qwen3:8b beside qwen3.5:9b** (a swap on an 8 GB card, not a context
  reload). Measure it in the baseline (the `llm.extract` step's `numCtx` and
  the import's wall time in `jobs show`); if it costs, 51b's import plan can
  run on the agent's model. Unit-tested with a stubbed Ollama
  (`test/llmContext.test.ts`).
- **The case file.** `editor/scripts/curator-cases.json` holds e, f, g and h
  (kinds `new-imports`, `answer`, `plan`); `scripts/agent-measure.ts` reads it
  (`--cases <file>`, default that file; ids join the built-in a–d, so `--asks
e,f,g,h` works and `--cases file` alone runs every case in it). A case runs
  with the curator's writes held (`hold: true`, as `/curator` runs them), so
  the transcript carries held `recipe_import` / `group_create` calls and
  nothing is committed; the clone is still reset and reindexed per run.
  Roger's wording is used for e, f and g.
- **Scoring (pure, `scripts/agentMeasure.ts`, `test/curatorCases.test.ts`).**
  `parseCases` validates the file. `checkNewImports` (e): exactly `count`
  distinct held imports (by URL, dry runs the model made itself ignored); none
  whose `sourceUrlKey` is in `existingBySource` (now exported from
  `controller/curation/importList.ts`; the harness asks it about the
  imports' URLs against the clone) and none with a name close to a recipe on
  the site (`closeRecipeName`, the name read from the held answer's dry run).
  `checkAnswerSlugs` (f): the include slugs appear in the final text (link or
  bare slug) and the exclude ones do not. `checkHeldGroup` (g, h): a
  `group_create` tagged with the tag (`tagSlug`) whose items (string
  `slug:label@scale` or `{recipe}`) include the required slugs and at least
  `minItems`; the best of several creates is judged. A held answer for a
  page's dry run reaches the transcript wrapped as page text (E7), so
  `answerObject` unwraps it. Slugs a case names that the corpus lacks are
  reported as a setup fault and fail the run (`caseFileFaults`).
- **`closeRecipeName(a, b)`** in `common/util/closeRecipeName.ts`, for 51b to
  reuse: fold (case, accents, punctuation), drop filler words ("the", "best",
  "easy", "recipe"…) and a plural `s`, then word-multiset Dice ≥ 0.85
  (`CLOSE_NAME_MIN`). The importer's private `dice` and `shared` moved to
  `common/util/wordDice.ts` (`wordDice`, `sharedWords`) and
  `extractRecipe.ts` imports them. **The line is a judgement:** one extra
  word on a two-word name ("Carolina Pulled Pork" against "Pulled Pork",
  Dice 0.8) is a different dish and passes as new; "The Best Pulled Pork" is
  the same; an oven and a slow-cooker version stay apart (D2).
- **Not done here (as briefed):** the baseline real runs. To run them (the
  orchestrator, on the scratch clone, GPU free, SearXNG up; from this
  worktree's `websites/recipe-website/editor`, `--out` and `--jobs-dir` on
  disk, not `/tmp`):

  ```
  pnpm exec tsx scripts/agent-measure.ts \
    --content-dir /home/roger/.claude/jobs/6f7c677f/tmp/51/scan/content \
    --model qwen3:8b --asks e,f,g \
    --jobs-dir $CLAUDE_JOB_DIR/tmp/51/51a/jobs-8b --out $CLAUDE_JOB_DIR/tmp/51/51a/qwen3-8b.jsonl
  pnpm exec tsx scripts/agent-measure.ts \
    --content-dir /home/roger/.claude/jobs/6f7c677f/tmp/51/scan/content \
    --model qwen3.5:9b --asks e,f,g,h \
    --jobs-dir $CLAUDE_JOB_DIR/tmp/51/51a/jobs-9b --out $CLAUDE_JOB_DIR/tmp/51/51a/qwen3.5-9b.jsonl
  ```

  Add `--repeat 3` for a spread. Needs `RECIPE_LLM_URL` and
  `RECIPE_SEARCH_URL` in `editor/.env` (copied in).

- **Read the "before" g and h as the tool view's limit, not the model's.**
  `LOCAL_AGENT_TOOLS` (`controller/agent/prompt.ts`) has no `group_create` and
  no `holiday_get`, and the view is chosen by the API (any local model gets
  it), not by the model. So g and h fail by construction on every local model,
  qwen3.5:9b included, until 51b gives the plan intent its tools. Their
  numbers say "can't plan", and only e and f measure the model.
- **Da1 (review).** A case needs the index and a bank to compare with: the
  harness fails e when `existingBySource` warns that the recipe index is
  missing, or the bank is empty (a pass there would mean nothing was checked).
- **Da2 (review).** The model reads a held dry run cut by `capResult`, so its
  text may not parse. Held-ness and the import's name and URL then come from
  the transcript's held preview (`heldPreview`, built from the uncut answer),
  and a cut result with no preview is scored "unscored", never "written, not
  held". Distinct imports are keyed by `sourceUrlKey`, not the raw URL.
- **Da3.** `recipe_import_list` (a roundup import) is not counted toward e's
  three: only `recipe_import` is. A run that proposes a roundup scores "0
  imports proposed". Leave it until a run shows it matters.
- **Case h** asks "Plan Christmas from its menu as a meal plan tagged
  christmas; we're making the pernil for 6, plus a breakfast and a dessert"
  and requires `pernil` ("Pernil (Puerto Rican Roast Pork)", tagged
  christmas, found in the scratch clone) with at least 3 items.

**Roger to confirm (51a):**

1. The "close name" threshold (0.85) and the filler list.

## 51c — Search steps and notes, then judge (M)

Scope (the plan's 51c): `searchRecipeText(ctx, query, {limit})` in
`controller/curation/search.ts` — every `recipe.json` read, steps flattened
(`flatSteps` + `stepPlainText`), notes via `cleanNotes`, scored like
`scoreFreeText` with steps and notes at weight 1 and the same `parseQuery`
filters, cached per HEAD sha; surfaced as an argument on the existing
`recipe_search` (no new MCP tool; 59/45 stay) and `recipes search --deep`.
`judgeRecipes(ctx, {criterion, slugs, model})` in `controller/llm/judge.ts`
on `runShoppingAsk`'s pattern (a `job.log.step` + `chatJson` per chunk,
`num_ctx` sized like `tidyContext`), each candidate's name, yield,
ingredients, trimmed steps and notes, answering
`{slug, verdict: fit|maybe|no, why}` for at most 30.

### Results (51c)

**The deep search** — `searchRecipeText(ctx, query, {limit, offset})` in
`controller/curation/search.ts`:

- It shares `searchRecipes`' filtering and sort (a new private `rankRows`:
  the same `parseQuery`, `matchesFilter`, `tag:` resolver and `group:`
  corpus, best first then newest), so the two differ only in scoring.
  `scoreFreeText` is unchanged in behaviour; its per-word field pick is now
  `rowFieldFor`, which the deep scorer reuses.
- Each word scores its best index field as `scoreFreeText` does: name 4,
  tags 3, ingredients 2, description 1. **Steps** and **notes** then add 1
  a word (`DEEP_FIELD_WEIGHTS`), more strictly since the review (Dc9):
  - With two or more words, the whole folded phrase in one step or note is
    tried first. A hit adds 2 a word (`DEEP_PHRASE_WEIGHT`, Dc9) and sets `found` there.
  - Otherwise every word the index fields missed must be in the steps or
    notes (AND). If one isn't, the deep part adds nothing.
  - A single word works as before.
  - Steps are `flatSteps` then `stepPlainText`; notes are `cleanNotes` then
    the same plain-words pass.
  - A row the steps or notes found gets
    `found: {field: "steps"|"notes", number, text}`: the 1-based step or
    note and about 120 characters around the match, cut at words. That way
    a model reading the row sees why "frother" found it.
- `matchIndex` is `fieldMatches`' rule with a position. A test holds the two
  side by side over ten needles. It filters with `indexOf` first, which is
  what made the warm search fast (see below).
- **The corpus** is every indexed recipe's `recipe.json`, read through the
  engine's `readContentFileOrNull` in batches of 32.
  - It needs no new filesystem call in traced code, so no
    `turbopackIgnore` annotation.
  - The index says which recipes exist, and a reader never builds one
    (F30).
  - An unreadable file counts as a recipe with no text.
  - It is kept in **one** entry (`corpusCache`), keyed by content directory
    and HEAD (`readHead`). A new HEAD reads it again. Outside a repository
    nothing is kept.
  - With no free text, no file is read.
- **Surfaces:**
  - `recipe_search` takes `deep: true`. There is no new tool, so 59/45
    stay, and the description grew one sentence.
  - The `CuratorBackend.searchRecipes` option `deep`: the local backend
    calls `searchRecipeText`, and the HTTP backend sends `?deep=1` to
    `GET /api/recipes`, which honours it.
  - `recipes search --deep` (`--json` as ever) prints the `found` lines
    under the table.
  - The curator's step reads "Searched your recipes, steps and notes too,
    for “…”".
  - SKILL.md §3 says when to use it, and `skillText.generated.ts` is
    regenerated. `skill-local.md` is unchanged: its 1,200-token budget had
    no room (see Dc1).
  - `/search` is unchanged.

**The judge** — `judgeRecipes(ctx, {criterion, slugs, model, job?, numCtx?,
think?, maxCostUsd?, timeoutMs?})` in `controller/llm/judge.ts`:

- It follows `runShoppingAsk`'s pattern. The candidates go in even chunks of
  at most 8 (30 makes 8/8/7/7). Each chunk is one `llm.judge` step ("Model
  judges the recipes 2/4" on `/jobs`) and one `chatJson` call with
  `JUDGE_JSON_SCHEMA`, no tools and no thinking unless asked.
- The answer is `{verdicts: [{slug, why, verdict: fit|maybe|no}]}`. It
  returns a `JudgeResult` with:
  - `verdicts` in the order given, each with the recipe's name;
  - `unjudged`, `dropped` (past 30), `missing` (no such recipe), `ignored`
    (answers set aside, with why) and `problems` (a failed chunk);
  - the model, calls, tokens, `numCtx` and the Claude cost.
- **Nothing the model says is trusted** (`checkJudgeAnswer`):
  - A slug that wasn't asked about is set aside, and so is a second answer
    for the same slug.
  - A verdict other than the three is no verdict.
  - A non-list answer fails that chunk.
  - A slug is matched leniently: `## London-Fog` reads as `london-fog`.
- **The candidate's text** (`judgeRecipeText`) is a `## <slug>` heading,
  then name and yield (≤ 120 each), times, the drink spec, the description (≤ 200), the
  ingredients (≤ 700) and the notes (≤ 400).
  - Steps get ≤ 1,000 characters, shared by `shareBudget`: the short steps
    stay whole, the long ones split what's left, and every step keeps at
    least 80 characters of its start.
  - Past the budget, whole steps drop from the end, counted as "(+N
    more)". This is adapted from `estimateUserPrompt`, which cuts the whole
    text at 12,000.
- A test shows a chunk of eight pathologically long recipes fits under
  12,288 tokens. Real ones land well under 8,192.
- **Not a tool, not a job kind.** No MCP tool calls it. 51b's intents call
  it from code inside their own job, so its steps nest in the agent job's
  log.

#### Measurements (scratch clone of the content, 1,007 recipes, reindexed; never `editor/content`)

The machine was busy: 51a's vitest held the heavy slot, and about 2 GB was
free. The numbers are wall times of single calls, three runs each.

| What                                        | Time                        |
| ------------------------------------------- | --------------------------- |
| `readHead` (two git spawns), warm           | 8–15 ms                     |
| Deep search, cold (read + parse + fold all) | 310–490 ms                  |
| Index search (`searchRecipes`), warm        | 56–141 ms                   |
| Deep search, warm, same queries             | 57–193 ms                   |
| Heap after the corpus is kept               | ~136 MB (whole tsx process) |

- The first warm pass, before `matchIndex`'s `indexOf` prefilter, was
  80–305 ms ("dutch oven" 305 ms). It used a `matchAll` word scan per step
  per word.
- On the clone, `frother` finds nothing by the index and 2 deep:
  `eggnog-latte` (step 1, "…milk frother and heat and foam…") and
  `london-fog-acouplecooks` (step 2, "…a handheld frother or a whisk").
  `frother tag:drink` finds the same two. `froth` deep finds 24, from
  hollandaise to dinner rolls ("foamy and frothy on top").
- **`dutch oven`, before and after the review's AND rule (Dc9).**
  - Before: 398 rows, with 28 of the first 30 found by "Preheat oven…".
  - After: 69 rows on a fresh clone (warm 95–155 ms).
  - The real Dutch-oven steps come in by the phrase, e.g.
    `new-mexico-carne-adovada` step 11, "a large, heavy Dutch oven".
  - **Dutch-process cocoa** bakes (`chocolate-chess-pie`,
    `maine-whoopie-pies`) score 3: "dutch" 2 in an ingredient, plus 1 for
    "Preheat oven".
    - When the phrase hit counted 1 a word (2 in all), they ranked above
      the real Dutch-oven steps.
    - Since Dc9's 2 a word, a phrase hit scores 4 and outranks them. The
      unit test pins this. It was not re-measured on the clone.
  - Single-word deep matches stay loose (every bake says "oven"). Sorting
    that out is the judge's job, and SKILL.md says so.
- `hot-chocolate-acouplecooks` (case f) says no "frother" anywhere, so
  `mine` must search expansions (51b's `chatJson` step), not the bare word.

#### Gates (51c)

- `pnpm --filter recipe-editor typecheck` and `pnpm --filter recipe-website
exec tsc --noEmit` are clean.
- `pnpm exec vitest run`: 4,451 of 4,452 passed (206 files). The one failure
  was `editFormRoundTrip.test.tsx` "cleared and retyped…", a 5 s timeout
  under load (51a's suite was in the slot beside it). Alone it passes,
  17/17. It touches nothing here.
- After the review fixes and merging main with 51a (#366): both typechecks
  are clean and vitest passes 4,482 of 4,482 (207 files).
- New: `test/searchText.test.ts` (16) and `test/judge.test.ts` (15), plus
  one guard in `test/agentLocal.test.ts`.
  `test/curation.test.ts`' D8 allow-list gains `Form/Instructions/stepChecks`
  (`flatSteps`).
- No Playwright spec covers this phase: no UI changed (`/search` is
  untouched). CI's shards are the e2e gate.

#### Decisions (51c)

- **Dc1 — the local view exposes `deep`,** because the frother case is a
  local-model case. It is in `LOCAL_TOOL_TEXT.recipe_search` only:
  "`deep: true` searches steps and notes too (a tool, a method)".
  - A sentence in `skill-local.md` too took the skill to 1,228 of 1,200
    tokens, and the prompt plus tools to 3,564 of 3,500
    (`test/agentLocal.test.ts`).
  - To pay for the tool sentence, the tool's list of typed terms became "as
    the guide says": `skill-local.md` step 1 lists the same terms word for
    word.
- **Dc2 — the judge reads 8 a call, with fixed budgets per part** (above).
  With four calls for 30, each call's answer stays short and each recipe is
  judged beside few others.
- **Dc3 — one `num_ctx` for every chunk.** It is the caller's `numCtx` when
  that holds them all (an agent run's 12,288), else the largest chunk's
  step. Then the judge never makes Ollama reload the model between chunks,
  or against the run that called it (51a's 14 s reload).
- **Dc4 — `why` comes before `verdict` in the schema,** so the model gives
  its reason before it decides.
- **Dc5 — the corpus is read through the engine, kept per HEAD,** in one
  entry, and not at all outside a repository (above).
- **Dc6 — deep rows carry `found`.** The MCP answer and the CLI show it. A
  shallow search's rows are unchanged.
- **Dc7 — the judge's Claude cost is the caller's to cap.** `maxCostUsd`
  (the run's remaining budget) is checked against each chunk's expected
  cost before the call, not against the `ANTHROPIC_MAX_TOKENS` worst case,
  which would refuse almost any judge under the $1 run cap. The actual cost
  is summed in `costEstimateUsd`.
- **Dc8 — a failed chunk doesn't fail the judge.** Its slugs are unjudged
  and said. The status is `failed` only when nothing was judged.
- **Dc9 (review) — several words in the steps and notes are a phrase or an
  AND.**
  - The index-field scoring is untouched.
  - The phrase in one step or note scores 2 a word (`DEEP_PHRASE_WEIGHT`),
    with `found` there. So "dutch oven" in a step (4) beats "dutch" in an
    ingredient plus "oven" in a step (3), and a full name match (8) still
    ranks above both.
  - Otherwise every word the index missed must be in the steps or notes, 1
    a word.
  - This is pinned by `searchText.test.ts`:
    - "dutch oven" ranks the whole-name bread, then the Dutch-oven step,
      then the Dutch-process-cocoa cake;
    - it drops a recipe whose only match is "Preheat oven";
    - `found` points at the phrase's step.
  - The local text's "typed terms as the guide says" is held by a test in
    `agentLocal.test.ts`: `skill-local.md` must name `tag:`, `ingredient:`,
    `name:`, `source:` and `time:`.

#### Traps (51c)

- **A hand edit isn't seen until HEAD moves.** Every engine write commits,
  so the editor, CLI and MCP never hit this. A `recipe.json` edited on disk
  and not committed is searched as it was (a test pins this).
- **`fieldMatches` with punctuation.** A needle with punctuation ("1/2",
  "half-and") is in no word: it matches only at the text's start. The
  `indexOf` fast path keeps that.
- **The sandbox refused Python heredocs** whose text had template literals
  or the word "git". Edit and Write worked.

#### Roger to confirm (51c)

- c01: deep search is the curator's only — `recipe_search` `deep`,
  `recipes search --deep`, `GET /api/recipes?deep=1` — and `/search` is
  untouched (D8).
- c02: a deep row's `found` snippet (about 120 characters around the first
  step or note match).
- c03: the judge's reasons are asked for in at most 20 words, kept to 160
  characters.
- c04: the local view advertises `deep` (Dc1).

## 51b — Intents as code-run plans (L)

Scope: the plan's 51b. Starts after 51a and 51c merge.

### Results (51b)

**Plumbing.**

- `intent?: "online" | "mine" | "plan" | "organize" | "any" | "auto"` is on
  `AgentJobSpec`, `AgentRunInput`, `POST /api/agent` (zod enum), the job
  kind's spec, the HTTP backend and `recipes agent --intent`. **Unset is
  today's loop, byte for byte**: no intent record, no outcome, the same
  prompt and tools. `any` is the loop too, with its intent recorded.
- `auto` asks for a guess. `startAgentRun` answers it with the job:
  `intent: {id, by: "asked" | "rules", why?}`, or `intentPending: true`
  when the rules can't decide and the run's model will. Inside the job,
  `settleIntent` (`intents/classify.ts`) settles it before the start
  record. The rules come first. Otherwise one `chatJson` call runs
  (`intent_classify`, an enum schema, the answer checked), and a failure or
  an unknown answer is `{id: "any", by: "default"}`. The transcript's
  `start` record and the job's result carry the `IntentChoice`, and the
  result also carries the plan's `outcome`.
- `intents/guess.ts` is pure and browser-safe, so 51d can import it:
  `AGENT_INTENTS`, `INTENT_LABELS`, `guessIntent`. It is the mock-up's
  `guessIntent`, tightened to whole words (so "plantain" and "New England"
  don't match), plus two rules: an ask that names a URL, and the
  lists/pantry/homepage, both go to `any`. The rules place e/f/g/h as
  online/mine/plan/plan.
- `runAgentJob` branches before `runAgent`. `online`, `mine` and `plan` run
  `runIntentPlan` (`intents/index.ts`). `organize` is the loop with
  `ORGANIZE_NOTE` after the system prompt. `any` is the loop.

**How a plan runs (`intents/runner.ts`, `IntentRun`).**

- Code chooses the steps. The model is asked small schema-bound questions
  (`run.json`, an `llm.intent` step whose `task` names it; `/jobs` says
  "Model: read the ask"), and the judge (`run.judge` → 51c's
  `judgeRecipes`, on the run's model and `num_ctx`, given what is left of
  the cost cap).
- Every tool a plan uses is a call in the conversation. It runs through
  the loop's own `runToolCall`, now exported, so it gets the same schema
  check, cap, E7 wrapping, write summary, `found` and held preview. It is
  logged as a step named by the tool (`plan: true` in its data).
- Writes go through the bridge's held branch, unchanged (`hold`). So
  `RunView`, `ReviewPanel`, a follow-up's history and the harness read an
  intent run exactly as they read a loop run:
  - `user` (the ask);
  - per step an `assistant` message (what the plan is doing as its text,
    one `call_plan_<n>` call), then its `tool` result;
  - a `turn` record per model call;
  - the answer as the last `assistant` message;
  - `end`.
- Budgets are the loop's wall time (20 min) and a Claude run's cost cap.
  A cancel stops at the next step.

**online** (`intents/online.ts`):

1. Read the ask with `{subject, count, constraints}`. The ask's own number
   wins (`askedCount`); otherwise the model's, bounded to 1–10; otherwise 3.
2. `recipe_search` the subject (for the answer's "You have: …"), and read
   every recipe's name for the close-name check.
3. Search with SearXNG's `web_search`: Sally's first (a result counts only
   when its title holds every subject word), then `<subject> recipe
<constraints>`, then `best <subject> recipe` when too few are left.
4. Drop, in code:
   - pins, forums and shops (`notRecipeHost`);
   - lists (`looksLikeRoundup`);
   - the same page (`existingBySource`): **Already yours**;
   - a title close to one of yours (`closeRecipeName` on `titleDish`):
     **Close to yours**, listed and **not held and not counted** (D2);
   - a second page from one site.
5. `page_inspect` at most 6, one at a time, with `llm: "off"` (Db4). Drop
   a partial page. Check the read name for closeness again, and check a
   redirect's final URL against your sources.
6. When more are left than asked for, the model picks N, each with a
   reason (`intent_online_pick`). `checkPicks` keeps only numbers it was
   shown, each once, at most N. Then backfill in search order.
7. Make held `recipe_import` × N, each dry run inside `withoutNotesLearning`
   (Db4). A failed dry run gives way to the next page.

The answer lists the N with links and reasons, then "Close to yours",
"Already yours", "You have", and a **Heads up** when it found fewer than N
or a page failed.

**mine** (`intents/mine.ts`):

1. Read the ask with `{criterion, searches}`. The system prompt tells the
   model to name what a tool makes or does, not just the tool.
2. The ask's own content words are always the first search
   (`askSearch`: "milk frother"). Quotes and `field:` prefixes are
   stripped. At most 8 searches.
3. Run `recipe_search` `deep: true` for each, with limit 30.
4. `interleave` the result lists, rank by rank, deduped, to at most 30.
5. `judgeRecipes`.
6. Answer **Fits**, **Maybe**, and **Close, but no** (the five best-ranked
   "no"s). A failed judge lists what was found, with a Heads up.

**plan** (`intents/plan.ts`):

1. Find the holiday in code first: `holidayIn` takes the longest
   label/slug/alias match from `holidayList`. Otherwise use the model's
   pick, kept only if it is a real holiday.
2. Read the ask with `{name, holiday, servings, dishes, courses, count,
subject}`:
   - courses are an enum of `MENU_COURSE_ORDER`;
   - at most 8 dishes and 6 courses;
   - servings run 1–50;
   - when the call fails, the courses are read from the ask's words
     (`coursesIn`).
3. Read the menu with `holiday_get`.
4. **Resolve named dishes by name in code** (`resolveDish`), in this
   order: the folded name; a recipe whose name holds every word ("the
   pernil" → "Pernil (Puerto Rican Roast Pork)"); then `closeRecipeName`.
   The menu's recipe wins a tie. An unresolved dish is said in a Heads up,
   never guessed.
5. Pick a dish per course asked, for each course a named dish doesn't
   already cover:
   - with no courses and no dishes, a main, a side and a dessert from the
     menu;
   - the candidates are the menu's dishes of that course, else
     `recipe_search tag:<course>`, up to 16;
   - judge them against "A simple side for a Thanksgiving meal. The person
     asked: …";
   - take the first fit, else the first maybe, else the first candidate.
6. Scale by servings ÷ `yieldCount(recipeYield)` (`servingsScale`): 1/8–3/4
   below one, otherwise to the quarter, at most 10. The item notes "2
   servings".
7. A held `group_create`:
   - kind `meal-plan`;
   - tags: the holiday slug, plus a tag the ask names (`askedTag`:
     "tagged christmas");
   - dated on the holiday's next date;
   - named "<Holiday> <year>" unless the model gave a name;
   - a slug checked free first (the held create has no dry run);
   - items in a meal's order.

With no holiday, dish or course ("plan five vegetarian dinners"), the plan
deep-searches the subject, judges, and takes the first N fits, then maybes,
labelled "Day 1…N".

**The harness.**

- `agent-measure.ts --intent <id|auto>` runs every ask with that intent.
- A line carries `intent` and `outcome`.
- An "answer" case (f) of a `mine` run is scored on the plan's fits and
  maybes (`answeredText`). The prose also names the near misses under
  "Close, but no", and those must not count as "in the answer".

**Tests (`test/curatorIntents.test.ts`, 19).** Each plan runs end to end
through `runAgentJob` (with `runJob`, a real job store and transcript) on a
stand-in model: `standIn.chat` for the plans' calls, and `standIn.model`
(`RunAgentOptions.model`) for the loop. The pages and SearXNG are served
on 127.0.0.1, several servers standing for several sites.

- **online:** three held imports, the model's picks first and a repeated
  pick ignored. No inspect of the page you have, the close name, the list
  or the pin. Every inspect has `llm: "off"`. **Case e's scorer
  (`checkNewImports`) passes on it.** Nothing is written.
- **mine:** a deep search per expansion, the judge's three groups, and
  **case f's scorer passes**.
- **plan g:** the tart found by name at ×1/4 (2 servings of 8) and the
  judge's side; **case g's scorer passes**.
- **plan h:** the pernil found by its words at ×3/4 (6 of "Serves 8-10"),
  plus breakfast and dessert, tagged christmas.
- **The loop:** unset and `any` are the loop, `organize` adds its note,
  online without SearXNG falls back, and a follow-up refuses a plan's
  intent.
- **Units:** the rules, every reading in `text.ts`, the checks of the
  model's picks, dishes and courses, and `settleIntent`.

#### Decisions (51b)

- **Db1 — a plan's tools are calls in the conversation, run by the loop's
  `runToolCall`.** One place checks, caps, wraps and previews a call, so a
  held import or plan from an intent is reviewed exactly like the model's.
  Ids are `call_plan_<n>` (`[A-Za-z0-9_-]`, as the Claude API takes them).
- **Db2 — a follow-up is the loop.** `startAgentRun` refuses `online`,
  `mine`, `plan` or `organize` with `runId` (usage), and `auto` on a
  follow-up is `any`. A plan answers one ask, and its follow-up is a
  conversation.
- **Db3 — `auto` is a value of its own.** Unset must stay exactly today's
  loop (the brief), so a guess has to be asked for. The start answer says
  the rules' guess, or that the model will decide (`intentPending`).
- **Db4 — the model swap inside a held import, avoided rather than
  measured.**
  - Inspects pass `llm: "off"`. A page with no recipe data is dropped
    rather than read by qwen3:8b. With `off`, `notesModeFor` also asks no
    model for notes.
  - A held dry run runs inside `withoutNotesLearning` (`agentContext.ts`,
    read by `importNotes.ts`). The import the person approves runs outside
    it and learns notes as ever, on `RECIPE_LLM_MODEL` (D5: imports stay on
    qwen3:8b).
  - The plan's own calls use the run's model and `num_ctx` (Dc3/Da2).
  - What's left is a dry run's extraction on a page whose recipe data the
    importer can't map. To measure it, on the e runs look for `llm.*`
    steps under `recipe_import` in `recipes jobs show`.
- **Db5 — online needs SearXNG.** Without `RECIPE_SEARCH_URL` (the Pi) the
  open loop runs, with Claude's own search, and the result's
  `intent.fellBack` says why. D2 is not enforced there.
- **Db6 — what "Close to yours" means in a run.** Close names are listed in
  the answer with the recipe they are close to, and never held. One page a
  site keeps the reads polite and the picks varied.
- **Db7 — `mine` always searches the ask's own words,** and the judge reads
  the interleaved union, so every expansion gets a say in the 30.
- **Db8 — `plan`'s defaults:**
  - "from its menu" with no courses means a main, a side and a dessert;
  - a course missing from the menu falls back to the site's `tag:<course>`;
  - the group is dated on the holiday's next date, so Thanksgiving asked
    on 2026-11-28 is "Thanksgiving 2027".
- **Db9 — `turns` counts model calls.** A judge of 30 is four, and the
  classify call is one. The `turn` records number on from the classify
  call.
- **Db10 — test seams.**
  - `judgeRecipes` takes `chat` (default `chatJson`).
  - `runAgentJob` takes `standIn: {model?, chat?}` for tests only. The
    `agent` kind's handler never passes it, as with `testing`.
  - `hostOf` keeps a URL's port, so loopback servers count as sites.
  - `llm.intent` has a `/jobs` title.
- **Db11 — a yield counts servings, or it doesn't count** (review 1;
  amended by Dg1 in 51g: counted pieces and whole items now scale).
  `yieldCount` takes a number tied to servings, people, portions, slices
  or pieces, or after "serves" / "feeds" (a number word too: "Serves
  four"), or a yield that is only a number. "1 9x13-inch pan", "4 dozen
  cookies", "Makes 2 loaves", "One 9-inch pie" and "12 cookies" are what a
  recipe makes: no scale, and the line says "its yield, “4 dozen
  cookies”, isn't in servings". "Dozen" is never multiplied out.
- **Db12 — recipe pages before videos** (real-run miss 10). A YouTube or
  Vimeo result (`isVideoUrl`) is read after every page
  (`readingOrder`), and only while the pages read so far leave fewer than
  N. An ask that says "video", "YouTube" or "Vimeo" keeps the search
  order. The pick's list marks a video "(a video)".
- **Db13 — a course in general is a course, never a name to resolve**
  (real-run miss 9). The model put "simple side" among g's dishes, the
  words stage matched "Korean Spinach Side Dish", and the menu was never
  read. Now `courseRequest` reads a dish whose words are a course's name
  ("side", "side dish", "dessert", "breakfast", "drink" …) with only
  describing words round it ("simple", "quick", "vegetarian") as that
  course with a note, before any name matching. A dish that names no
  recipe but ends in a course's name ("a showstopper side") becomes the
  course too, rather than "couldn't find". The read's prompt says so as
  well. "Drink" is a plan course: the candidates are the menu's drinks
  (by style), else `tag:drink`. A course picked this way gets the plan's
  servings, not the per-dish servings the model attached ("2 servings of
  the tart plus a simple side": the 2 is the tart's).
- **Db14 — a named dish several recipes answer** (review 2). The read's
  dishes carry a `course`. Among the recipes one stage finds, the one on
  the menu of the dish's course wins, else the one on the menu, else the
  one of its course (the menu's grouping, else a course tag). When none of
  those singles one out, the pick is the name whose last word is the
  dish's ("the turkey" → Roast Turkey, not Turkey Gravy), then fewer extra
  words, then the shorter name, and the answer's Heads up names the pick
  and the others: "“the christmas sugar cookies” could be more than one of
  your recipes: I took Drop-Style …; the other is Christmas Sugar Cookies
  Recipe with Easy Icing." The outcome carries `ambiguous`.
- **Db15 — no recipe index, no plan** (review 3). An unbuilt index reads as
  empty, so online would propose what you have, mine find nothing and plan
  resolve nothing. All three plans (not only online) stop before any call
  with `NO_INDEX_ANSWER` ("I can't tell what you already have … Reindex
  and ask again"). Online's notes are said once each.
- **Db16 — a tool or condition in the ask is judged as what suits it**
  (real-run miss 8). The mine read asks for a criterion that says what
  works well with the tool, "never that a recipe must use or mention it".
  The judge's prompt (all callers) adds: judge whether the recipe would
  work well with it or suits it, not whether its text mentions it; "a mug
  or two of hot milk suits a milk frother … a pot for ten does not suit a
  small batch". Mine's judge reads the criterion and then "The person
  asked: …", so a strict criterion can't stand alone.
- **Db17 — the held preview says when notes wait for the approval**
  (review 7). The held dry run marks the context when it skipped a notes
  learning (a Notes heading and no learned selector:
  `markNotesHeldBack`), the bridge's held answer then carries
  `notesOnApproval` and a sentence in its note, `heldPreview` copies it,
  and the review's detail line adds "its notes are read when you approve
  it". A page whose notes were read, or had none, says nothing.
- **Db18 — the criterion keeps the ask's size and kind** (the first driven
  run, workstation, qwen3.5:9b, job `01M8H1MNK37Q3Z63FJY9B73M0X`, mine on
  "recipes that work well in small batches with a milk frother"). The read
  wrote "single-serving drinks or desserts that use steamed or frothed
  milk", and the judge then (1) took `vegan-coconut-panna-cotta` as a fit
  ("desserts" was the model's own addition; a frother does nothing for a
  set dessert) and (2) turned down `gingerbread-hot-chocolate-acouplecooks`
  for "two servings" while `london-fog-acouplecooks`, also two, fit. Fixes:
  the read's prompt keeps the ask's words for size ("small batch" is a few
  servings, about 1 to 4, never "single-serving" unless the ask says one)
  and never widens the kind of dish (a milk frother implies milk drinks);
  `guardCriterion` puts that back in code (a "single-serving" the ask
  didn't say becomes "small-batch (a few servings)"; a dessert, snack,
  treat or sweet the ask never named is cut from a list); the judge's
  prompt reads a yield as a range when the criterion is about batch size
  and says a set dessert is not a drink for a frother. Case **i** (the same
  ask as f, the stricter bar): includes London fog, hot chocolate and the
  gingerbread hot chocolate (a maybe counts; `answeredText` scores fits and
  maybes), excludes the slow-cooker hot chocolate and the panna cotta from
  both. No scorer change was needed. Tests pin the prompt text, the guard
  and a stand-in mine run; the real check is the case runner on f and i.
  **Real run** (qwen3.5:9b, scratch clone e9f34a56, `--intent auto`): f 3/3
  (46–77 s) and i 3/3 (47–54 s); the criterion is now "A recipe for a few
  servings of a hot or frothed milk drink". Regression check, e, g and h
  once each: all 1/1.
- **Db4, measured** (the real run). The one `llm.*` step under a
  `recipe_import` in the e runs was run 1's YouTube video dry run
  (`call_plan_12`, job `01M8GG4JD7KSYQ5FE8CRKPWHZY`): `llm.extract` on
  **qwen3.5:9b at `num_ctx` 12288**, loadMs 34, 5.6 s, found nothing. That
  is the agent's own model at the run's context (Da2), so no swap. Runs 2
  and 3 had no model step under an import. With Db12 the video is not read
  on e at all.

#### Traps (51b)

- **A Claude follow-up of an online run replays a client `web_search`
  call** (SearXNG's) while the server tool of the same name is declared.
  No stub test can show whether the Messages API minds this. Try it once
  on the workstation with the Claude key before 51d leans on it.
- **The sandbox refused** a shell command whose text held the word
  "source" (it reads as the shell builtin) and a heredoc it couldn't
  verify. Use Edit and Python with literal paths.
- **A store a job sets and an import reads lives on `globalThis`**
  (review 6). Next bundles a module once per route, so a module-level
  `AsyncLocalStorage` set by the agent's job is not the one an import in
  another bundle reads. `agentContext.ts` keeps both of its stores the way
  `queue.ts` keeps its holds, and a test loads the module twice
  (`vi.resetModules`) to pin it.

#### Real run (after 51b, first build)

The orchestrator's run, 2026-11-28: qwen3.5:9b, scratch clone `e9f34a56`,
`--intent auto --repeat 3`, on `afe56a42` (before the fixes below).

| Case | Intent guessed | Score                                                      | Time              |
| ---- | -------------- | ---------------------------------------------------------- | ----------------- |
| e    | online (rules) | 3 / 3                                                      | 55–97 s, 12 calls |
| f    | mine (rules)   | 0 / 3: `hot-chocolate-acouplecooks` judged "no" every time | 48–70 s           |
| g    | plan (rules)   | 3 / 3 by the scorer, but the side was wrong (miss 9)       | 4–5 s, 2 calls    |
| h    | plan (rules)   | 3 / 3                                                      | 41–64 s           |

- **e:** all three runs held a YouTube video as one of the 3 (miss 10,
  Db12).
- **f:** the criterion came back as "must … utilize a handheld milk
  frother", and the judge turned down Hot Chocolate and Gingerbread Hot
  Chocolate for never saying "frother" (miss 8, Db16).
- **g:** "a simple side" held `sigeumchi-namul` as "named in your ask"
  (miss 9, Db13).
- **h:** right; its dessert was scaled from "makes 12" (now Db11's "isn't
  in servings").
- Thanksgiving 2027 as g's name is right: 2026's has passed.

#### Real run (after 51b's fixes, 300a19c7)

On 2026-11-28 the orchestrator ran qwen3.5:9b with `--intent auto --repeat 3` on the scratch clone (e9f34a56) with SearXNG on. Results: `tmp/51/51b/qwen3.5-9b-2.jsonl`.

| Case | Intent guessed | Score     | Time    | What it did                                                                                                                                                                                                                                  |
| ---- | -------------- | --------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| e    | online (rules) | **3 / 3** | 54–85 s | It held 3 new recipes each run. The Modern Proper's and The Kitchn's pulled pork were listed as "Close to yours", not counted. In run 1 the third pick was a YouTube video, because the close names left only two pages (the Db12 fallback). |
| f    | mine (rules)   | **3 / 3** | 55–72 s | London Fog and Hot Chocolate are fits; the slow cooker hot chocolate is left out.                                                                                                                                                            |
| g    | plan (rules)   | **3 / 3** | 30–41 s | A held "Thanksgiving Menu" tagged thanksgiving: Cranberry Curd Tart (named in the ask, 2 servings) and Scalloped Potatoes (×1/3, picked from the menu's sides).                                                                              |
| h    | plan (rules)   | **3 / 3** | 50–67 s | A held "Christmas Menu" tagged christmas: Eggnog Pancakes ×1.5, Pernil ×3/4 (named in the ask), and Spiced Eggnog Oatmeal Cream Pies, unscaled because its yield, "12 sandwiches", isn't in servings.                                        |

Compared with the baseline (qwen3.5:9b with the open loop: e 0/3, f 3/3, g 0/1, h 0/1) and 51b's first build (e 3/3, f 0/3, g 3/3 but with a wrong side, h 3/3), every case now passes on the local model.

#### Fixes after the review and the first real run

The read-only review of `afe56a42` (findings 1–7, no blockers) and the
real run's misses 8–10, each with a test (`test/curatorIntents.test.ts`,
19 → 32 tests):

1. A yield that isn't servings is not scaled (Db11). Negative tests: the
   pan, the dozen, the loaves, the pie, "12 cookies"; case h's gingerbread
   yields "4 dozen cookies" end to end.
2. A tied named dish says so (Db14). Units with the real two Christmas
   sugar cookies and the turkey and its gravy; a plan run end to end with
   the Heads up.
3. No recipe index stops every plan (Db15): online, mine and plan each
   answer `NO_INDEX_ANSWER` with no tool or model call; online's notes are
   said once.
4. The classify call is handed the job's signal: a cancel during it
   rejects, not "the open loop runs".
5. The start answer names the intent the run will take: `intentAtStart`
   (`guess.ts`, shared by `startAgentRun`) puts the job's own
   `fellBack` (`ONLINE_NO_SEARCH`) on online where `webSearchConfigured()`
   is false.
6. `agentContext.ts`'s stores are on `globalThis` (the Trap above).
7. A held import whose dry run left notes unread says so in the review
   (Db17); the online run's tacos page has a Notes heading and its held
   preview carries `notesOnApproval`, the others don't.
8. Mine's criterion and the judge read a tool as what suits it (Db16): the
   prompts' wording is pinned, and the stand-in run checks the judge reads
   "works well with …" plus the person's ask.
9. A generic course is a course (Db13): g's exact wording, with the model
   putting "simple side" in the dishes and a "Korean Spinach Side Dish" in
   the bank, picks the menu's judged side, never the spinach.
10. Videos after pages (Db12): a YouTube result first in the search is
    never read when the pages are enough; `readingOrder` and
    `asksForVideo` units.

**UI:** one detail line in `src/curator/ReviewPanel.tsx` (7). No layout
moved; `curator.spec` runs in Docker (production mode).

**Gates (after the fixes, on `c5054d4e`; origin/main unmoved at
`1855f4b6`):** `recipe-editor` typecheck clean; `recipe-website` `tsc
--noEmit` clean; full `vitest run` 208 files, 4514 tests passed
(`curatorIntents` 32); `curator.spec` 8/8, Docker production, orchestrator-checked.

#### The real check (the orchestrator's, GPU etiquette)

From this worktree's `websites/recipe-website/editor`, with `editor/.env`
copied (it has `RECIPE_LLM_URL` and `RECIPE_SEARCH_URL`):

```
pnpm exec tsx scripts/agent-measure.ts \
  --content-dir /home/roger/.claude/jobs/6f7c677f/tmp/51/scan/content \
  --model qwen3.5:9b --asks e,f,g,h --intent auto --repeat 3 \
  --jobs-dir $CLAUDE_JOB_DIR/tmp/51/51b/jobs-9b \
  --out $CLAUDE_JOB_DIR/tmp/51/51b/qwen3.5-9b.jsonl
```

The second run, after the fixes, writes beside the first:
`--jobs-dir $CLAUDE_JOB_DIR/tmp/51/51b/jobs-9b-2 --out
$CLAUDE_JOB_DIR/tmp/51/51b/qwen3.5-9b-2.jsonl`, the rest the same. The
scratch clone needs its index built (Db15 stops every plan without one).

**Roger to confirm (51b):**

- b01: the guess rules and their order (online, plan, organize, mine, then
  the lists → any), and `auto` as the value that asks for a guess.
- b02: online reads pages with `llm: "off"`, so a page with no recipe
  data is skipped, not read by the model (Db4).
- b03: Sally's is searched first on every online ask, kept only when the
  title holds the subject's words.
- b04: a close name is listed, never held (to import it, follow up).
- b05: mine shows at most five "Close, but no".
- b06: "from its menu" with nothing named means a main, a side and a
  dessert; a plan is named "<Holiday> <year>" and dated on the next one.
- b07: a scale under one (the tart at ×1/4) is written as such, with "2
  servings" in the note.
- b08: a plan with no holiday or dish is "Day 1…N" from the judged search.
- b09: a follow-up is always the loop (Db2).
- b10: a yield in cookies, loaves or pans is not scaled, and the plan says
  its yield isn't in servings (Db11); "dozen" is never multiplied out.
- b11: a video is read only when the recipe pages leave fewer than asked
  for, unless the ask says video (Db12).
- b12: a named dish several recipes answer takes the one whose last word
  is the dish's, and says the others in a Heads up (Db14).
- b13: with no recipe index, every plan stops and asks for a reindex
  (Db15), rather than only online.
- b14: a course picked for "a simple side" gets the plan's servings, not
  the per-dish servings the model gave it (Db13); "a drink" picks from the
  menu's drinks.

## 51f — Metric conversions (M–L)

Scope: the plan's 51f. Starts once its mock-up is answered.

Roger answered the mock-up's seven questions on 2026-11-28, all OK, no
notes (https://claude.ai/artifact/V3hxRb6AG3eaZR11zndKBd; its source is
`orchestrator/grams-51f.html`). The answers are the decisions:

1. **The house form:** `2 cups (<Multiplyable baseNumber="400" />g) brown
sugar`, with "g" straight after. A counted line takes its grams after
   the name: `2 eggs (<Multiplyable baseNumber="100" />g)`.
2. **A paste wins over the bank.** The bank fills only the lines the paste
   leaves, and the model only what the bank can't.
3. **The seed is King Arthur's whole chart**, shown as "Built in". Roger's
   edits override it, and Reset restores it.
4. **Teaspoons and tablespoons get grams too**: whole grams, or halves under
   5 g. Never a pinch, "to taste" or a splash. A counted line gets grams
   only from a paste or the model.
5. **The model's grams are marked "≈ Model" until kept.** It is asked one
   line at a time, local first. A kept value never reaches the bank on its
   own: "Save to the bank" is per line.
6. **"Show grams" on the recipe page**, at view time. Stored grams always
   show.
7. **The bank's editor is Settings › Conversions.** The CLI is `recipes
grams`, and there is no new MCP tool (59 / 45 stay).

### Results (51f)

**The seed** is `common/util/gramsChart.ts`.

- King Arthur's chart was fetched once on 2026-11-28: one request, HTTP 200,
  326 rows. It was transcribed by hand, and nothing reads it at runtime.
- There are 208 rows, each with the chart's own name, volume and grams. The
  grams in a cup are worked out from the row, so a teaspoon row stays exact:
  baking powder is 4 g a teaspoon, so 192 g a cup, so 2½ tsp is 10 g again.
- Each row names the keys a recipe line reaches it by (Df2). A test checks
  every key is what a typed "1 cup <key>" line keys as.
- `HOUSE_GRAMS_PER_CUP` keeps epic 49's values where the chart differs, each
  with its reason:
  - water 237 (the chart says 227);
  - granulated sugar 200 (198);
  - powdered sugar 120 (113, unsifted);
  - wheat flour 120 (113);
  - rice 185 (the chart lists long-grain only);
  - rolled oats 90 (89);
  - butter, salted and unsalted, 227 (226);
  - whole milk and whipping cream 227 (as milk and heavy cream).
- `GRAMS_PER_CUP` (`shoppingMerges.ts`) is now this seed. Every one of 49a's
  and 50a's 27 names still has a density, and the test lists them.

**The bank** is `common/util/gramsBank.ts`, with the person's entries in
`conversions/grams.json` (`{"entries": [{key, name, gramsPerCup,
updatedAt}]}`).

- `gramsTableOf(entries)` lays the entries over the seed. Each key is
  `built-in`, `yours`, or `changed` with its `builtIn` value.
- `gramsKeyOf(text)` is the shopping key, `shoppingNameOf`, with the line's
  preparation words put back (Df2).
- Writes are `controller/curation/conversions.ts` (`setGrams`,
  `resetGrams`), in `patchInventory`'s pattern: the write lock, an atomic
  write, one commit. The commits read "Add grams: ground cardamom, 96 g a
  cup", "Update grams: brown sugar, 213 g a cup → 200 g a cup" and "Reset
  grams: brown sugar, back to the built-in 213 g a cup".
- `conversions` is in `UNINDEXED_DIRECTORIES`.
- The reads are `common/controller/data/readGramsBank.ts`, used by both
  apps' recipe pages, the edit page, Settings, `/shopping` and the CLI seat.
  Its fs calls carry `/*turbopackIgnore: true*/` (#269).

**Shopping totals read the same bank.**

- `buildShoppingView`, `findShoppingProposals` and `mergedAmountInUnit` take
  an optional `grams` table, and `gramsPerCupFor` an optional `table`.
- The view's builders reach the densities a dozen private helpers deep, so
  `withGramsTable(table, build)` sets the table for one synchronous build
  and restores it after (Df3).
- `/shopping` gets the entries as `initial.grams`. The server-side view
  (`shopping_get`, the CLI's `shopping`) reads the bank itself.

**`suggestGrams`** is `common/util/suggestGrams.ts`, all pure.

- `alignPaste` matches each pasted line to a recipe line. It compares the
  letters alone, so glued text is fine. It picks the line whose name key the
  pasted letters end with (else contain), the longest name first, then the
  first unused line in order. That is the mock-up's algorithm on name keys
  instead of names, so "2egg" finds "2 eggs".
  - When no key fits, it tries the line's own name the same way ("200 g
    sugar" is "1 cup sugar", whose key is `granulated sugar`), then the
    key's last word when that is the whole pasted name ("1 tbspflour" is "1
    tbsp all-purpose flour"; "50 g cocoa powder" is not "2 tsp baking
    powder"). Review finding 6.
- `pastedGrams` reads "400 gbrown sugar", "400g", "(400 g)", "1.2 kg",
  "200 grams" and "1,000 g" (a comma before exactly three digits is
  thousands; "1,5 kg" is a decimal, finding 5).
- `bankGramsOf` uses `parseAmount` and `gramsOfVolume`, a new export beside
  `amountInUnit` in `shoppingMerges.ts`. It weighs volumes only, all parts
  US or metric volume, and answers its arithmetic: "213 g a cup × 2 cups
  (built in)".
- Rounding is `roundGrams` (answer 4): whole grams, halves under 5 g. It
  is not `roundMetric`, which rounds to 5 g and 10 g for the shopping list
  (Df4).
- `readLine` sorts each line: `has-grams`, `as-needed` (a pinch, a dash, "to
  taste": what `parseAmount` reads as needed), `volume`, `counted`, `other`.
- `withGrams` writes the house form: after a volume unit, or after a
  counted line's name, before its first comma, bracket or dash. On
  "2 cups brown sugar" its output is byte for byte what a typed "2 cups
  (400g) brown sugar" stores. A line whose amount isn't the house markup is
  left alone.
- `checkModelGrams` checks a model's answer: a finite positive number. On a
  measured line, a cup of it must weigh 3–500 g. A counted line is at most
  10 kg.
- `suggestGrams(lines, {paste, table})` runs the paste, then the bank, and
  answers the lines left for the model. `viewGrams` gives the recipe page's
  numbers.

**The model step** is `controller/llm/gramsModel.ts` (`askGrams`), run as
a new `grams` job kind (`kinds.ts`, `listing.ts`, `attention.ts`, the Jobs
board's icon).

- Each line is one `llm.grams` step and one `chatJson` call with a JSON
  schema (`{grams: number|null, why}`), no tools, and one `num_ctx` for
  every line.
- The reference table is the bank's rows that share a word with the line,
  plus six staples to calibrate with (water, flour, sugar, butter, milk,
  honey), at most 12 rows. It is never the whole bank.
- Who is asked is `editModelFor`: the local model, or Claude when there is
  none (47i).
- A refused answer is that line's problem, said, and the other lines stand.
  Nothing is written.

**The edit page.**

- "Add grams" is a button under the Ingredients rows that opens
  `GramsPanel`. It has three steps, as the mock-up drew them: 1 · Paste
  ("Match to lines"), 2 · From the bank ("Fill from the bank"), and 3 · The
  model ("Ask the model for the rest"). The tally reads "N kept · M marked
  to review", with "Keep all marked".
- 50e's `LinkedLineMark` is now one case of `LineMark`
  (`common/util/lineMarks.ts`), whose `source` is `link`, `paste`, `bank`
  or `model`. The row's note is `LineMarkNote`.
  - A gram shows its chip (Pasted, Bank, ≈ Model, or Kept · Pasted after
    Keep), the grams and why, Keep, Undo, and, for a pasted or model value
    on a measured line, "Save to the bank".
  - Undo puts the line back. That step then won't propose it again on that
    page.
  - A link mark reads and behaves as in 50e.
- The marks are the page's, not the section's (Df11, review findings 2
  and 3): `GramMarksProvider` (`Form/Ingredients/gramMarks.tsx`) sits
  above the edit page's keyed `RecipeFormShell`. Each mark has an id and
  its row, and `placeGramMarks` puts it on that row while the row holds
  what it wrote. After Keep, focus moves to the line's Undo.
- Save waits for every gram mark (Df5). `SaveHoldProvider`
  (`Form/saveHold.tsx`, in `RecipeFormShell`) collects the holds.
  - The rail disables Save and Overwrite and says "Keep or undo the N
    marked gram lines before saving."
  - The form refuses a submit while any hold stands, Enter in a field
    included: a capture listener on the form runs before React's.
- The edit page passes the bank's entries and who the model step asks
  (`GramsProvider`). Its actions are `gramsActions.ts`: start and result,
  as `choicesActions` does them, and `saveGramsToBankAction`.

**The recipe page's "Show grams"** (`common/components/View/Grams`) is an
"As written · Show grams" toggle beside the scaler.

- With it on, a measured line that stores no grams shows "≈ 426g" after it,
  scaled with the multiplier and marked "about" for a screen reader.
- The numbers are worked out on the server (`viewGrams` in `RecipeView`),
  so the bank never ships to the browser. The choice is kept in this
  browser (`recipe-show-grams`), as the units' is.
- The toggle hides when no line has an estimate.
- The export gets it too (Df6): its recipe page reads the bank at build
  time.

**Settings › Conversions** (`/settings/conversions`) is its own page under
Site, after Pages.

- Every key is a row. You can search, change a value and Save, Reset a
  changed built-in, add a name with its grams in a cup, and Remove your own.
- Each change is one commit, and the status line says what was done.

**The CLI and HTTP.**

- `recipes grams <slug> [--paste file] [--model] [--dry-run]` and `POST
/api/recipe/<slug>/grams {paste?, model?, dryRun?}` share one seat,
  `controller/curation/gramsRecipe.ts` (`gramsForRecipe`).
- It runs the paste, then the bank. It writes one update (one commit), or
  with `--dry-run` only says each line's from → to and where its grams
  came from.
- With `--model` it asks the model for the rest, and **never writes the
  model's lines** (Df7, review finding 1): they come back as `suggested`,
  printed under "the model suggests (not written; keep them on the edit
  page, Add grams)".
- The write reads the recipe again first, and writes only the lines that
  still say what their grams were worked out from (finding 4). The others
  are `changed`, and a warning names them.
- A dry run is read-scoped, and a write needs a write token. `model` needs
  a write token too, dry run or not: it spends a model's time or money.
- There is no MCP tool: 59 / 45 are unchanged.

#### Decisions (51f)

- **Df1 — what the seed leaves out.**
  - King Arthur's own branded products and mixes: Climate Blend, Baker's
    Special Sugar, Harvest Grains Blend and the like.
  - Rows given as a range ("140 to 170"): fresh blueberries, rhubarb, the
    gluten-free starters.
  - Counted rows: an egg, an egg white or yolk, a head of garlic. The bank
    is grams per cup.
  - Kosher salt: 8 g (Diamond Crystal) or 16 g (Morton's) a tablespoon,
    too far apart for one value.
  - The fetch did not fail, so nothing was seeded from memory.
- **Df2 — the grams key keeps a preparation the shopping key drops.**
  - `shoppingNameOf` buys almonds whether sliced or whole: "1 cup sliced
    almonds" keys as `almond`. But a cup of sliced almonds is 86 g and a
    cup of whole ones 142 g.
  - So `gramsKeyOf` puts these words back in front, A–Z: sliced, slivered,
    chopped (= diced), grated (= shredded), minced, crushed, ground, mashed,
    purée, dried (= dry), powdered, cooked, popped, toasted and candied.
    "1 cup sliced almonds" keys as `sliced almond`, "½ cup dried
    cranberries" as `dried cranberry`.
  - Only an entry with that key fills such a line. The chart rows carry
    both forms where the chart names the preparation: "Walnuts (chopped)"
    is `chopped walnut`; "Walnuts (whole)" is `walnut`.
  - The shopping list's keys are unchanged.
- **Df3 — a scoped table, not a parameter through every helper.** The
  shopping view's density lookups sit a dozen private functions deep.
  `withGramsTable` sets the bank for one synchronous build and restores it
  in a `finally`, so a nested or a later build sees its own.
- **Df4 — the recipe's grams round to whole grams** (halves under 5 g,
  answer 4), not `roundMetric`'s 5 g and 10 g steps. A recipe line is
  measured; a shopping total is bought. The shopping list keeps
  `roundMetric`.
- **Df5 — every gram mark holds Save; a link mark still doesn't.** 50e's
  De7 marks never blocked Save. Answer 5 and the mock-up's Save ("Keep or
  undo every marked line first") make a gram different, whether it came
  from a paste, the bank or the model. A kept mark stays visible with Undo
  until Save.
- **Df6 — the export shows "Show grams" too.** The bank is conversion
  arithmetic, not anything personal (unlike the inventory, which reaches
  the export only on opt-in). The export reads `conversions/grams.json` at
  build time, as it reads the recipes. A change to the bank shows on the
  export after its next build.
- **Df7 — the CLI asks the model only with `--model`, and never writes
  its answers** (revised after the review, finding 1). Roger's standing
  rule is that every model-made change is marked and approved by a person
  before it is saved, and only the edit page marks a line. So `--model`
  and the route's `model` show the model's grams as suggestions, and write
  only the paste's and the bank's. The first build wrote them (`--model`
  as the person saying yes to every line at once); the review refused
  that. Each suggested line is listed as "≈ model" with the model's
  reason.
- **Df8 — a step proposes a line only once a page.** Undo on a pasted line
  means "not that number"; matching the paste again must not put it back.
  The same holds for the bank and the model, keyed by source and the line's
  text.
- **Df9 — "Save to the bank" saves under the line's grams key** with
  grams per cup worked out from the line ("160 g for ½ cup maple syrup" is
  320 g a cup). It is offered only for a pasted or model value on a
  measured line of about ¼ cup or more (review finding 7: a teaspoon's
  half-gram rounding, times 48, is no cup's weight). A counted line has no
  cup, and a bank value is the bank's already.
- **Df10 — a bad bank file is read around, never written over** (review
  finding 7). Only a missing `conversions/grams.json` is an empty bank.
  - A hand edit gone wrong (not JSON, no `entries` list, an entry that
    isn't a name with 3–500 g a cup) is read as its good entries over the
    seed. Settings › Conversions says the problem above the list, and
    `recipes grams` warns. `setGrams` and `resetGrams` refuse it
    (validation), so the person's file is never overwritten.
  - Any other read error (EISDIR, EACCES) is thrown in curation
    (`readShoppingView`, `recipes grams`, the writes, Settings). The
    recipe, edit and shopping pages fall back to the seed and log it
    (`gramsBankOrSeed`): an estimate is not worth an error page.
- **Df11 — the gram marks live above the form's remounts** (review
  findings 2 and 3). "Edit with AI" and "Fill gaps from the source"
  remount `RecipeFormShell` with the values as they are, grams included.
  With the marks in the Ingredients section, a remount dropped them and
  Save's hold, and the unreviewed grams could be saved.
  - Now `GramMarksProvider` holds the marks, what was undone (Df8), what
    was saved to the bank and whether the panel is open, above the shell.
    The new section finds each mark again, and the hold comes back.
  - Each mark has an id and the row it was made on. `placeGramMarks` puts
    a mark on its own row while that row holds its `after`, else on the
    first other row with that text that no mark has (a row moved, a line
    put in above). With neither, the mark is gone: the line was edited by
    hand. Two identical "½ cup butter" lines are kept and undone one at a
    time; keyed by `after` alone, one Undo unmarked both.
  - The reviewer's other way, turning off Fill and Edit with AI while a
    gram waits, was not needed.

#### Traps (51f)

- **The sandbox refuses inline scripts** with template literals or
  heredocs ("too complex to verify"). Write the script to a scratch file,
  then run it with `python3 -I <file>`. A bash double-quoted `python3 -c`
  whose text has backticks is read as command substitution, and the
  sandbox stops it before it runs.
- **`parseAmount` reads only a line's first measure.** "2 cups (400g)
  brown sugar" is 2 cups, so `hasStoredGrams` reads the plain line with its
  own regex: a number, then g, grams, gr, kg or kilos.
- **A seed name in an old test.** Tests that used an ingredient as "no
  density on file" break when the seed covers it (walnuts did). Pick a name
  the chart lacks (hickory nuts), not a chart name.
- **A counted line's name ends before its remark:** "2 large eggs (100g),
  beaten". `withGrams` puts the grams before the first comma, bracket or
  dash after the amount. A line with an odd shape may take them somewhere
  less tidy. Each one is marked, so a person sees it before Save.

#### Roger to confirm (51f)

- f01: the 10 house values kept over the chart (above). Water stays 237;
  the chart's 227 would be one line in `HOUSE_GRAMS_PER_CUP`.
- f02: the preparation words that keep their own grams key (Df2).
- f03 (revised after the review): the model's grams are never written
  outside the edit page. `recipes grams --model` and the route's `model`
  only show them, as suggestions to keep on the edit page (Df7).
- f04: a kept gram stays marked "Kept · …" with Undo until Save (Df5).
- f05: the export shows "Show grams" (Df6).
- f06: "Add grams" sits under the Ingredients rows, beside "Add a heading",
  not in a side column as the mock-up drew it: the edit form's sections
  are one column.
- f07: Settings › Conversions sits under Site, after Pages.

#### Review fixes (51f)

The review of `8f6de960` had eight findings, two of them blockers. Each
fix is its own commit with its tests.

1. **Blocker: the CLI and HTTP wrote the model's grams unreviewed.** They
   now write only the paste's and the bank's lines, and answer the
   model's as `suggested` (Df7, f03 revised). `model` needs a write token,
   dry run or not. Tests: the seat on a stand-in model; the route with a
   read token (403 on `model`) and a write token (suggested, not stored),
   `test/gramsRoute.test.ts`.
2. **Blocker: a remount dropped the marks and Save's hold, and kept the
   grams.** The marks live above the keyed shell now (Df11). Test:
   `grams.spec` pastes, asks Edit with AI, and finds the 7 marks and the
   hold still there.
3. **Identical lines shared one mark.** Each mark has an id and its row
   (`placeGramMarks`). Tests: unit cases, and `grams.spec`'s two "½ cup
   butter" lines kept and undone one at a time.
4. **The CLI's write could overwrite edits made during the model run.**
   It reads the recipe again and writes only unchanged lines (`changed`
   otherwise). Test: a stand-in model that edits two lines meanwhile.
5. **"1,000 g" read as 1.** A comma before exactly three digits is
   thousands now. Tests: "1,000 g", "(1,250 g)", "2,500.5 g", and "1,5 kg"
   still a decimal.
6. **"200 g sugar" missed "1 cup sugar", "1 tbspflour" missed all-purpose
   flour.** The line's own name, then the key's last word as the whole
   pasted name. Roger's paste still matches 13 of 13; "50 g cocoa powder"
   does not take the baking powder.
7. **Minor:**
   - a bank or pasted suggestion that rounds to 0 g is dropped;
   - `checkModelGrams` caps a measure with no cup at 10 kg;
   - a bad bank file is read around and never written over, and other read
     errors are thrown (Df10);
   - after Keep, focus moves to the line's Undo;
   - "Save to the bank" only from about ¼ cup up (Df9).
8. **Tests added:** a corrupt and a hand-edited `grams.json` and a
   directory in its place; Enter refused while Save is held; findings 2
   and 3; a model line on the CLI and HTTP paths, not written; walnuts in
   cups and grams adding up to "≈ 2 cups" on the shopping list.

#### Gates (51f)

Before the review (stop point 1):

- `pnpm --filter recipe-editor typecheck` and `pnpm --filter recipe-website
exec tsc --noEmit` are clean.
- `pnpm exec vitest run`: 4,591 of 4,597 passed (215 files) on the first
  full run. The six failures were this phase's, and all are fixed. A rerun
  of the seven files they were in passes 287 of 287.
  - Two in the D8 boundary (`curation.test.ts`). `conversions.ts` now reads
    its file itself, as `inventory.ts` does, instead of importing a common
    `data/` module. `Form/Ingredients/ingredientRows` (`plainLine`) joins
    the allow-list, as `stepChecks` did in 51c.
  - `jobs.test.ts`' kind list gains `grams`.
  - Three shopping tests used walnuts as "a name with no weight for a cup
    on file": `shoppingAsk` (Db1's refusal), `shoppingLayers` (Da4's
    "in g" refused) and `shoppingView` ("1 lb + 2 cups"). The seed has
    walnuts now (King Arthur: 128 g a cup whole, 113 g chopped), so each
    names hickory nuts instead and still tests the no-density path. That
    is the one changed shopping expectation, and it is what answer 3 means:
    walnuts on a list now add up, as "≈".
- New: `test/suggestGrams.test.ts` (24: the aligner on Roger's paste, the
  house form, the bank against every chart row, the model check, Show
  grams) and `test/gramsBankWrites.test.ts` (14: the bank's commits in a
  scratch repo, the shopping list reading the bank, the model step on a
  stand-in, `recipes grams` dry run and write).
- Playwright: `grams.spec.ts` (new: the edit page's three steps with Keep,
  Undo and Save held, Save to the bank, Show grams, Settings › Conversions,
  axe on each) and `settings-nav.spec.ts` (gains Conversions). Docker
  production, dev mode once, and the moved baselines wait for the review.

After the review fixes, with origin/main merged in (51g, #374, `c19d88fb`,
a clean merge):

- `pnpm --filter recipe-editor typecheck` and `pnpm --filter recipe-website
exec tsc --noEmit` are clean.
- `pnpm exec vitest run`: 4,630 of 4,630 passed (218 files). The grams
  files are `suggestGrams.test.ts` 33, `gramsBankWrites.test.ts` 21 and
  the new `gramsRoute.test.ts` 2.
  - A run before the merge had one timeout,
    `editFormRoundTrip.test.tsx`'s "cleared and retyped, its headings
    follow once, on blur" at 5.5 s against the 5 s limit, under the full
    suite's load. Alone the file passes 17 of 17 and that test takes 1.9
    s. The run after the merge passed it.
- Docker production, one run over `grams.spec`, `settings-nav.spec` and
  the 15 specs with recipe-page, edit-form, shopping, visual and mobile
  baselines: 174 passed, 10 failed. Nine were moved baselines and one was
  axe on `grams.spec`: "Save to the bank" was named "Save ingredient 1's
  grams to the bank", which `label-content-name-mismatch` refuses. It is
  "Save to the bank: ingredient 1's grams" now.
- Baselines regenerated in Docker (production, `--update-snapshots`),
  each opened. Nine moved:
  - **the recipe page's "As written · Show grams" toggle** under the
    scaler: `alternatives-desktop-e2e`, `alternatives-phone-mobile`,
    `recipe-wide-columns-e2e`, `recipe-6-multiplied-e2e`,
    `recipe-detail-signed-in-e2e`, `recipe-detail-signed-out-e2e`,
    `recipe-mobile-mobile`;
  - **the edit form's "Add grams" button**, on its own row on a phone:
    `edit-form-mobile-mobile` (52 px taller);
  - **Settings' nav gains Conversions** under Site: `git-page-e2e`.
  - The shopping specs' baselines did not move. 51g's three curator
    baselines are its own and were not touched.
  - That run found `grams.spec`'s "Keep the grams on ingredient 1" also
    matching ingredients 10–13; the Keep and Undo names are exact now.
- Docker production, `grams.spec` and `settings-nav.spec` after the
  fixes: 15 of 15.
- Dev mode once (Docker, `next dev`), `grams.spec`: 6 of 6.

## 51d — /curator redesign (L)

Scope: the plan's 51d.

### Results (51d)

Built on the mock-up Roger OK'd (`curator-plan.html`), from the site's
components and tokens (`Button`, the theme's `success` / `warning` /
`destructive` borders, `HeadsUpCallout`, `StageStrip`'s marks); no raw
colours.

**The ask.**

- **The intent row** (`src/curator/IntentRow.tsx`) sits above the ask's
  box: Find new recipes online, Search my recipes, Plan meals, Organize and
  tag, Anything. It is one labelled group of buttons with `aria-pressed`,
  and a line under it says why.
- **The guess** is `guessIntent` from `intents/guess.ts`, read as the person
  types. That is the server's own rules, so the page and the run can't
  disagree. Nothing is read from `localStorage` (U1).
  - The line says "Looks like **Find new recipes online**, guessed from
    your words: you asked for recipes you don't have. Pick another to
    change it."
  - A pick wins: "You picked **Search my recipes**. The guess was **Plan
    meals**: it sounds like a plan." Beside it, **Use the guess**.
  - Words no rule decides press nothing: "the model decides when you ask,
    or pick one."
- **The request** sends the pick, or `auto` when there is none (Dd3).
- **"What it will do"** (the mock-up's plan list) shows the guessed or
  picked intent's steps under the ask, each with who does it (code, the
  model, web search). It sits above "How a run goes".
- **`CURATOR_EXAMPLES`** is one ask per intent: the mock-up's two first,
  then a Christmas plan, the gochujang tagging read and the import with a
  URL. An example is guessed afresh.

**The run.**

- **The run's intent** is pressed in the same row, with how it was settled
  (`settledLine`): picked, guessed by the rules or the model, the default,
  or "The open loop ran instead: there is no web search for the plan here
  (RECIPE_SEARCH_URL)".
- **Another intent asks again.** Once the run has ended, picking another
  starts a **new run** with the same ask and the same model, not a
  follow-up (Dd4). While it runs, the row is disabled.
- **The ask before its first record.** While the model classifies, the
  transcript has no record yet (Trap 1), so the title is read from the
  job's spec.
- **The plan's steps, live** (`controller/agent/planSteps.ts`,
  `PlanSteps.tsx`), for online, mine and plan:
  - `useAgentRun` now keeps the step log's top-level lines (it skipped
    them all), and `planProgress` maps them onto the plan's steps (Dd5);
  - each step is to do, now (`aria-current="step"`), done, failed, or
    skipped ("not needed" / "not reached");
  - counts come from the lines: "2 searches, 1 failed", "4 pages read",
    "3 held", and the judge's own tally "5 fit, 1 maybe, 12 no";
  - the run's status line, the page's one polite live region, says the
    step running now ("Working: read the best pages…"). The steps
    announce nothing of their own.
- **The transcript stays, folded.** "What it did" with "Show the N tool
  calls" is unchanged. Under cards, the answer in words is folded into
  "The answer in words" (Dd7).

**The result cards** (`ResultCards.tsx`), beside the steps (one column on
a phone):

- **online:**
  - a card per held import (New, its page, the model's reason, the dry
    run's detail line with 51b's "its notes are read when you approve
    it"), with **Import** / **Skip**;
  - "N of M new, held for your OK · K decided", marked "suggested by
    <model>";
  - **Close to yours** cards are marked and not held. "Like your [Pulled
    Pork]", and **Import it anyway** opens the import form (its own Save);
  - **Already yours** and **You have** link your recipes.
- **mine:**
  - "N that fit · read M", then **Maybe** and **Close, but no** (five, as
    the answer has);
  - each card has the judge's why, **Open**, and **Add to shopping list**;
  - the add is 50d's add with its list picker: `AddRecipeToList`, split
    out of the recipe page's `AddRecipeToShopping` so it works outside a
    `MultiplierProvider`. The lists are read server-side, as the recipe
    page reads them.
- **plan:**
  - the held plan as one card: its name, "Tagged thanksgiving · for
    Thursday, November 25, 2027", and each dish with its label, link and
    ×scale;
  - each dish's notes: "named in your ask · 2 servings · it makes 8", or
    "its yield, “1 9x13-inch pan”, isn't in servings: not scaled";
  - the plan's heads-up (a dish not found, Db14's ambiguity) on the card;
  - **Approve** / **Skip**, then "Saved. Open the plan".
- **organize / any:** today's answer and `ReviewPanel`, unchanged.
- **How a decision is made:**
  - each card decides one held call through the existing review API
    (`postReview`, lifted out of `ReviewPanel`);
  - focus moves to the card's state line, since its buttons are gone;
  - `ReviewPanel` still shows, but only for held calls no card applies:
    none on a plan's own run.
- **Roger's standing rule holds.** Every model-made change is marked and
  waits for a click. Nothing applies on its own.

**The model picker.**

- `ModelChoice` lists `curatorModels` in order: the curator's own model
  (`RECIPE_AGENT_MODEL`, "Free · the curator's own model"), then the import
  model ("the import model: best for reads and single imports"), then
  Claude.
- Claude stays a disabled choice that says what to set when there is no
  key (48-close #12). No name is hard-coded (Dd2).

#### Decisions (51d)

- **Dd1 — 51b's outcomes gain fields; nothing is renamed or removed.** The
  cards needed what only the answer's prose said:
  - `OnlineOutcome.yours` (the bank search's recipes, "You have");
  - `MineOutcome.checked` (how many were judged) and `reasons` (each
    judged slug's `{name, why}`);
  - `PlanOutcome.items[]` gains `name`, `how`, `why`, `servings`, `yields`
    and `yieldText` (`PlanItem`'s own);
  - `PlanOutcome.date`.

  The harness reads only the old fields. `curatorIntents.test.ts` pins the
  new ones.

- **Dd2 — `import`, a third `CuratorModelId`.**
  - Beside a curator model of its own (`RECIPE_AGENT_MODEL`, when it
    differs from `RECIPE_LLM_MODEL`), the editor also offers the import
    model: `curatorModels().import`.
  - The order is local, import, claude. `POST /api/agent` `model` takes
    `import` (`CURATOR_MODEL_IDS`), and a follow-up keeps it.
  - Test seam: `/settings/test-llm?…&agent=<model>`
    (`setAgentModelOverride`, `TEST_MODE` only). The suite pins
    `RECIPE_AGENT_MODEL` empty.
- **Dd3 — the page asks for `auto` unless the person picked.** The guess
  it shows is the rules' guess, the same one the server's `auto` makes.
  When no rule decides, nothing is pressed and the server's model
  classifies. The page never sends its own guess as if it were a pick.
- **Dd4 — a change of intent after asking is a new run, once the run has
  ended.**
  - It keeps the first ask and the run's model, and has no `runId` (51b
    Db2: a follow-up is the loop).
  - It is disabled while the run is live: two local runs at once would
    queue on the GPU, and Stop is there for a wrong guess.
  - A follow-up's run shows no intent row.
- **Dd5 — the live steps come from the job's top-level step lines**, the
  ones 51b's plans already log (tool steps, `llm.intent` by `task`,
  `llm.judge`, the `judge` tally note).
  - A step that logs nothing ("Skip what you have", "Sort them") is done
    once a later one has started.
  - A step no later one needed is "not needed"; one never reached when
    the run stopped is "not reached".
  - A model classify (`task: "classify"`) shows first, as "Decide what
    kind of ask it is".
- **Dd6 — a card's decision is final, with no Undo.** The review API
  applies at once, as its own commit, so the mock-up's Undo would be a
  revert. An applied card says "Imported. Open it" or "Saved. Open the
  plan", and Git undoes it.
- **Dd7 — cards replace the answer's prose, which stays folded.** The
  heads-ups move into the cards' column (the plan's onto its card), and
  "Found on the web" is not shown under cards: the cards are those pages.
- **Dd8 — cards only on a plan's own run.** The outcome is that job's
  result, and a follow-up is a new job (the loop). So a follow-up's view
  is today's, with `ReviewPanel` covering every held call of the
  conversation, the plan's included.
- **Dd9 — a decision is final on the page too (review 2).** Every review
  answer, a read or a Save, goes through `keepDecided`: a call the page
  has seen decided never shows pending again, whichever answer lands last.
  The cards and `ReviewPanel` never save at once (one waits for the other),
  and a refused decision says why where it was made and reads the review
  again.
- **Dd10 — a run that held nothing has nothing to wait for (review 3).**
  The cards read the run's held state as `held` (wait for the review),
  `none` (a held run whose plan held no write: "Not held for review.") or
  `written` (`hold` off, the CLI's runs: "Imported. Open it" / "Saved").

#### Fixes after the review (0616bf92 → the finisher)

1. **The review route takes `remove`.** `ReviewPanel` sends `remove: []`
   for an unticked untag; the route's strict schema answered 400 and
   nothing applied (48b's, found by 51d). `test/curatorReviewRoute.test.ts`:
   `remove` narrows an untag through the route, and a second decision on
   the same call is 400 with nothing re-applied.
2. **Decided stays decided** (Dd9), pinned in
   `test/curatorResultCards.test.tsx`.
3. **Cards settle without held writes** (Dd10), same file.
4. **Asking again keeps the run's `newerWebTools`**, same file.
5. **`guess.ts`'s URL rule is the scheme alone** (`\bhttps?:\/\/`), so the
   example that ends "…: https://" is **Anything**, not online. 51b's rule,
   so `curatorIntents.test.ts` gains the case.
6. **Two intent groups, two names.** An open run's row is "This run's kind
   of ask". **Use the guess** sits beside the line, not inside the group's
   description.
7. **The spec's review stub refuses** an already-decided or unknown call
   with a 400, as `applyReview` does. A new case covers a refused Import: the
   card says why, nothing applies, the review is read again, and a retry
   goes through.
8. `/curator` reads the runs and the shopping lists in one `Promise.all`.

**What the first Docker runs found** (the new spec's first run anywhere):

- **`startAgentRun` refused `model: "import"`.** The route's schema took
  it, but the controller's own check still said `"local" or "claude"`
  (Dd2's gap). It reads `CURATOR_MODEL_IDS` now, and `curatorHeld` pins
  it.
- **Two link names didn't start with their text** (axe
  `label-content-name-mismatch`). The card's page link and **Import it
  anyway** now keep their visible words, with the recipe's name added as
  `sr-only`.
- **A decided online card was dimmed** with `opacity-80`, which took its
  muted lines under AA contrast. It isn't dimmed now: its chip and state
  line say it.
- **Focus after a decision** moves in an effect once the decided state has
  rendered, not in a `requestAnimationFrame` that could run before the
  commit (the plan card's flake).
- **`curator.spec`'s Stop test:** "Find something slowly" now classifies,
  so the run has no transcript record while it is held open (Trap 1). A
  read error replaced the whole view, because `records.length === 0` meant
  "nothing shown". Now a run shown from its job's spec keeps its view, with
  the error under it.
- **`curator.spec`'s phone sweep:** the intent row pushes the examples past
  the fold, under the pinned tab bar ("partially obscured"). The idle sweep
  releases the sticky chrome for axe, as 41f's Tf2 does.

#### Gates (51d)

On `73a2aac7` (origin/main `cf4617c9`, 51e's #369, merged in):

- The `recipe-editor` typecheck is clean, and so is the `recipe-website`
  `tsc --noEmit`.
- The full `vitest run` (on `b8b67d57`, after the merge): 212 files,
  4,550 passed. Since then, the touched files have been re-run:
  `curatorHeld` + `curatorResultCards`, 23 passed; `curatorResultCards`,
  6 passed after the focus change.
- **Playwright, Docker, production** (`heavy-pw.sh DOCKER=1`): `curator.spec`
  - `curator-intents.spec`, **14 passed** (3.1 m). The first run had 6
    failures, all fixed above.
- **Dev mode once** (`docker-pw.sh` without `PLAYWRIGHT_BUILD`):
  `curator-intents.spec` + `curator.spec`, **13 passed, 1 flaky** (4.0 m).
  The flaky one was `curator.spec`'s "holds a run's writes for review", on
  its first try: a 10 s `request.get('/recipe/curator-beef-braise')` timed
  out while `next dev` compiled the recipe page for the first time. It is
  48b's test, and it passed on the retry.
- **Baselines, Docker only** (`docker-pw.sh … --update-snapshots`,
  production). Moved, each opened:
  - `curator-idle`: the intent row, one example per intent, and "What it
    will do";
  - `curator-finished` and `curator-phone`: the run's intent row, "This
    run's kind of ask";
  - new: `curator-online-cards` (curator-intents.spec).

#### Roger to confirm (51d)

- d01: the five intents and their labels — Find new recipes online, Search
  my recipes, Plan meals, Organize and tag, Anything. With no pick the ask
  goes as `auto` (Dd3).
- d02: picking another intent after a run is a **new run** with the same
  ask and model, not a follow-up. It is disabled while the run is live
  (Dd4).
- d03: a card's decision is final, with no Undo (Git undoes it) (Dd6).
- d04: under cards, the answer in words is folded, and "Found on the web"
  isn't shown (Dd7).
- d05: cards only on a plan's own run. A follow-up's view is today's
  review panel (Dd8).
- d06: the import model is a third choice in "Who answers", offered only
  when `RECIPE_AGENT_MODEL` differs from `RECIPE_LLM_MODEL` (Dd2).
- d07: "Close to yours" cards aren't held. **Import it anyway** opens the
  import form, with its own Save.
- d08: mine shows up to five "Close, but no" cards and ten "Not judged"
  links. Each card has Open and Add to shopping list, with 50d's list
  picker.
- d09: any ask with `http://` or `https://` in it, even with the address
  still to type, is guessed **Anything**, the loop that imports a named
  page. The URL example now shows that (review 5).

#### Traps (51d)

- **No transcript record while the model classifies.** `settleIntent`
  runs before the start record (51b), so an `auto` ask the rules can't
  place has no records until the classify call returns, and none at all
  if it is stopped. The view reads the ask from `meta.spec.prompt`
  meanwhile (`curator.spec`'s Stop test asks "Find something slowly",
  which now classifies).
- **A stubbed run must honour the offsets.** `useAgentRun` appends what
  each read returns. A `page.route` stub that answers the whole transcript
  or log every time repeats it, so `curator-intents.spec` slices by
  `from` / `transcriptFrom` as the server does.
- **A choice has two gates.** `POST /api/agent`'s zod schema and
  `startAgentRun`'s own checks both list the models. A new id needs both,
  and only a run through the controller (not the route's schema) shows the
  gap.
- **`opacity` on a card fails contrast.** Muted text at 12 px is close to
  AA already, and dimming the card takes it under. Mark a state with
  words and a chip, not by fading.
- **A grid item that spans rows stretches to the tallest track** (#370's
  CI). `curator-main` spans the head and side rows. Stretched, it took the
  side column's height, and the recent runs grow with every run: a retry,
  or an earlier test in the shard, so `curator-finished` came out 1,030,
  then 1,084, then 1,154 px. It is `self-start` now, its own height
  (1,011 px), and the baseline moved to match. In Docker, curator.spec ran
  24/24 in dev mode with `--repeat-each=3`, and both specs ran 14/14 in
  production.
- **A taller idle page meets the tab bar.** At phone width, whatever
  straddles the fold under the pinned tab bar is "partially obscured" for
  axe. Release the sticky chrome for the sweep (41f Tf2).

## 51e — Claude Code drives the curator (M)

Scope: the plan's 51e.

### Results (51e, first pass: backend, runner, skill)

Built beside 51d (which redesigns `src/curator/*`), so this pass touches no
page: the notes are in the run's API answer, and "Reviewed by Claude Code" on
the run comes once 51d is merged.

**Review notes** (`controller/agent/reviewNotes.ts`, `reviewNoteStore.ts`).

- A note is `{id, by: "claude-code" | "you", at, verdict: "approved" |
"left-for-you" | "rerun" | "miss", text, cases?}`. `id` is a ULID and `at`
  is the server's ISO time. `text` is at most 4,000 characters, with CRLF
  folded and the ends trimmed. `cases` holds up to 20 case ids in the case
  file's form, deduped.
- The shape, the zod check and the labels are in `reviewNotes.ts`, which is
  browser-safe, so 51d's run view can import it.
- Notes are stored in `<job>.notes.json` beside the run (`notesPath` in
  `jobs/store.ts`), written atomically, at most 20 per run, oldest first.
  They are pruned with the run, and an orphaned file is swept like an
  orphaned review file.
- A note goes only on an agent run that has ended. A live run is `job_live`
  (409), and a job that is not an agent run is 404.
- **Endpoints:**
  - `POST /api/agent/<id>/note` takes `{verdict, text, by?, cases?}` and
    answers 201 `{job, note, notes}`. A bad body is 400 `validation` with
    its issues.
  - `GET /api/agent/<id>/note` answers `{job, notes}` (read scope).
  - `GET /api/agent/<id>` (the run view, `getAgentRunView`) carries
    `reviewNotes` whole on every read, and leaves it out when there are none.
- **The CLI:** `recipes agent note <run> --verdict … (--text "…" |
--text-file <file|->) [--case i …] [--by you] [--json]`. It writes to the
  local job store, or with `--remote` to the editor's. It is `agent`'s one
  optional subcommand (`OPTIONAL_SUBCOMMANDS` in `cli/index.ts`), and only
  the bare word `note` selects it, so an ask quoted whole ("note the …")
  stays an ask. An editor from before 51e answers Next's 404 page, which the
  HTTP backend reports as "predates review notes (51e) — update it (the
  workstation: pnpm workstation update)".
- **`recipes agent --hold` and `--claude`.** The skill can run a held run
  from the CLI as well as with curl. `--hold` sends `hold: true` (the curator
  page's way). Without it the HTTP backend still sends `hold: false` (48b,
  Db9). `--claude` sends `model: "claude"`.

**The runner** (`scripts/agent-measure.ts`, `agentMeasure.ts`).

- `--model a,b` (or `--models a,b`) runs every ask on each model in turn.
- Each run's line is unchanged on stdout and in `--out`.
- When any case from the case file ran, the end prints a table on stderr:
  case × model, the passes over the repeats and the median run time
  (`wallMs`, else `elapsedMs`), then a total per model.
- It also writes the summary as JSON to `--summary <file>`, else beside
  `--out` (`runs.jsonl` → `runs.summary.json`). The JSON has `{at,
contentStart, repeat, intent?, models, cases, cells, totals}`.
- The pure parts (`summarizeRuns`, `formatSummary`, `median`,
  `formatDuration`, `summaryPathFor`, `modelList`) are unit-tested.

**The skill** (`.claude/skills/curator-drive/`, for Claude Code only).

- `SKILL.md` is short and procedural, in nine steps: check the editor, mind
  the GPU, run held, read, judge, approve only the sure calls, note, turn
  each miss into a case and a fix, rerun the cases.
- `drive.sh` makes every HTTP call:
  - `check` reads the editor's health, the token and whether the editor
    has 51e (a probe of the note route). It also reads the build's stamp
    (De10) and compares it with the main checkout's HEAD and with
    origin/main (by `ls-remote`). It says when the build is newer than the
    service's start. With no stamp, it reports "can't tell", never fresh.
  - `gpu` reads the AMD card's `mem_info_vram_used`, whether parakeet is
    running, and `ollama ps`.
  - The rest: `start` / `start-claude`, `wait`, `answer`, `review`,
    `approve`, `note`, `notes` and `next-case`.
- The token comes from `RECIPE_API_TOKEN` or the main checkout's
  `editor/.env`, read by name and never sourced. It goes to curl through
  `-H @<(…)`, never on argv, and is never printed.
- The skill is not recipe-curator, adds no MCP tool (still 59 tools, 45
  pre-approved) and adds nothing to `.claude/settings.json`.
- Tried against the live workstation (read-only): `check` reported it stale
  (it predates 51e, and its build has no stamp yet). The stamp branches
  were dry-checked with `DRIVE_STAMP_FILE`: HEAD and origin/main, another
  sha, a dirty build, and a build newer than the service's start. `answer`,
  `review` and `wait` read an existing run correctly. `next-case` answers
  `i`.

#### Decisions (51e)

- **De1 — a note needs write scope.** That is the narrowest scope that can
  approve a review (`/review`'s `POST`): a signed-in session or a write
  token. A read token may read notes (`GET …/note` and the run view), and is
  403 on a note.
- **De2 — `by` is what the caller says,** `claude-code` by default (the
  skill's caller). There is one owner and no other people, so nothing
  checks it.
- **De3 — notes are plain text, and markup is refused rather than
  escaped.** A `<` before a letter, `/`, `!` or `?` is a tag, so "VRAM < 2
  GB" and "3<4" pass. Control characters other than tab and newline are
  refused too: C0, DEL, C1 (U+0080–U+009F), and the bidi overrides and
  isolates (U+202A–U+202E, U+2066–U+2069). A stored note is checked again
  when it is read (`readStoredNote`, `isPlainNoteText`), and a hand-edited
  one that fails is left out of the view. 51d's view must still render the
  text as text.
- **De4 — notes have their own file** rather than living in the review
  file. `recordDecisions` rewrites `{v, calls}` whole, and a note may come
  from a local CLI as well as the editor. The file takes a cross-process
  lock (`<job>.notes.lock`, the cms `fileLock`, as `runs.ts`'s continue
  lock does) where the review file has `withReviewLock`'s in-process one.
- **De5 — a note goes on the run named,** not on its whole conversation,
  and only once the run has ended.
- **De6 — the skill never skips or narrows a call.** Approving is the only
  decision it makes, and only on what is plainly right. Everything else
  stays pending for Roger, with the note saying what it would skip and why.
- **De7 — the summary goes to stderr and a file of its own.** `--out` stays
  one JSON line per run, so a summary line can't break a reader of it.
- **De8 — no `allowed-tools` in the skill's frontmatter.** `drive.sh
approve` writes to the real content repository, so Roger's permission
  settings decide rather than a blanket pre-approval.
- **De9 — the skill's triggers are explicit** ("ask the curator", "run it
  through /curator", "drive the curator", "rerun the curator cases").
  recipe-curator keeps the direct MCP work.
- **De10 — the workstation build stamps its commit** (review 1).
  `scripts/workstation-editor.sh`'s `build` (run by `install` and `update`)
  writes `editor/.next/BUILT_FROM` once a build succeeds. The file holds
  the sha the build started at, plus ` dirty` when tracked files differed
  from it. A build's mtime against HEAD's commit time was not enough: a
  commit pulled long after it was made reads as built. The stamp is
  removed before each build, so a failed build leaves none. The editor
  that runs today predates the stamp, so `check` says "can't tell" until
  the next `pnpm workstation update`.

#### Traps (51e)

- **The sandbox refused heredocs and `python3 - <<EOF` edits** in a
  worktree-isolated agent as "too complex to verify". Edit with the Edit
  tool.
- **The workstation has no `nvidia-smi`** (an RX 6600). VRAM is
  `/sys/class/drm/card*/device/mem_info_vram_used`.

#### Gates (51e)

After the review fixes, on `00007994` (origin/main unmoved at `7ca82714`),
through `heavy.sh`:

- The `recipe-editor` typecheck is clean, and so is the `recipe-website`
  `tsc --noEmit`.
- The full `vitest run`: 209 files, 4,533 tests, 4,532 passed
  (`curatorNotes` 19).
  - The one failure was `editFormRoundTrip.test.tsx`'s "cleared and
    retyped, its headings follow once, on blur", a 5 s timeout under the
    machine's load. It is in a module 51e doesn't touch.
  - That file run again beside `curatorNotes`: 2 files, 36 tests passed.
- `bash -n` is clean on `drive.sh` and `workstation-editor.sh`.
- `drive.sh check` was dry-checked against the live workstation.
- No Playwright: this pass has no UI.

#### Roger to confirm (51e)

- e01: `drive.sh` isn't pre-approved (De8). Pre-approve `Bash(.claude/skills/curator-drive/drive.sh:*)` if you want the skill to run without prompts. Approving still writes your content.
- e02: Claude Code approves only what is plainly right, and never skips or narrows a call (De6).
- e03: the skill runs only when you ask for the curator (De9), not for every curation ask.
- e04: a note's markup is refused, not escaped (De3).
- e05: `recipes agent --hold` and `--claude` are new; without `--hold` the CLI still writes at once.

### Results (51e2: the notes on `/curator`)

The page half of 51e, built on 51d's `/curator`.

- **"Reviewed by Claude Code"** (`src/curator/ReviewNotes.tsx`) is a section
  of a run's view, below the result cards and above the transcript's asks.
  Notes come from the run's own API answer: `useAgentRun` keeps
  `reviewNotes` from each read (whole on every read, none when absent).
  - Each note shows a verdict chip (the label from `reviewNotes.ts`), who
    wrote it, when (`When`, a `<time>` with an ISO `dateTime`: UTC from the
    server, the reader's zone once hydrated) and its text, newest first.
    The cases a miss became are listed as plain text.
  - The text is a React text node in a `whitespace-pre-wrap` paragraph:
    line breaks kept, no Markdown, no HTML, no links made from it.
  - The heading is "Reviewed by Claude Code" when every note is Claude
    Code's, "Your note(s)" when every note is yours, "Review notes" when
    mixed. It is an `h2`, a sibling of "What changed".
  - The chip is a bordered pill in `foreground` on the card, so no
    dimming (51d's AA trap).
- **Runs list:** `CuratorRunRow.reviewed` (set when the conversation's
  newest run has a note by Claude Code) shows a small "Reviewed" mark on
  the row (`curator-run-reviewed`).

#### Decisions (51e2)

- **De2-1 — nothing writes a note from the page.** Notes come from `recipes
agent note`, the curator-drive skill and `POST /api/agent/<id>/note`. A
  form is a later phase if Roger wants one.
- **De2-2 — a note that lands after a run has ended shows on reload.** A
  finished run stops polling, so a note written after Roger opened it shows
  on the next visit or reload.
- **De2-3 — the "Reviewed" mark reads the newest run only,** as De5 puts a
  note on one run, and a row stands for the conversation's newest. A note
  only Roger wrote does not mark the row.

#### Gates (51e2)

On `c55d68ef`, through the heavy slot:

- Typecheck clean for `recipe-editor`, and `recipe-website` `tsc --noEmit`.
- The full `vitest run`: 213 files, 4,555 tests, all passed
  (`curatorReviewNotes` 3 new, `curatorNotes` +1).
- Docker production, `curator-intents.spec` and `curator.spec`: 15 passed
  (e2e and mobile projects), the new notes case included, axe clean.
- Docker dev mode, `curator-intents.spec`: 7 passed.
- No baseline moved or was added (the working tree stayed clean after the
  runs); the notes case takes no screenshot.

## 51g — Roger's confirm-page changes (S–M)

Scope: Roger answered the confirm page on 2026-11-28 (34 of 38 items OK).
Three of the four others are built here; c01 is a backlog row.

### Results (51g)

- **b03: the preferred sources are a setting.** `settings.json` gets
  `preferredSources` (per instance, never sent to a mirror): an ordered list
  of registrable domains, absent meaning today's one site (Sally's), `[]`
  allowed. `controller/agent/preferredSourcesCheck.ts` is the browser-safe
  check (a typed site or page URL cut to its registrable domain with
  `paceKey`, deduped keeping the first, at most 10, `PreferredSourcesError`
  naming what is wrong); `preferredSources.ts` reads and writes it under the
  settings lock. `PREFERRED_SITES` is gone: `runAgentJob` reads the setting
  and hands it to the plan as `IntentRun.preferredSites` (a test passes its
  own through `standIn.preferredSites`). Settings → Tools has a "Preferred
  sources" card (add, remove, move up or down, Save; the card's own
  component and action, so the 51f Conversions section merges cleanly), and
  `GET` / `PUT /api/settings/preferred-sources` answer `{sources, default}`
  (session or token; `PUT` needs write scope). **No CLI command and no MCP
  tool** (Dg3).
- **b10: counted and whole-item yields scale (Dg1).** `yieldReading` in
  `intents/text.ts` replaces the servings-only rule; `yieldCount` is its
  `count`. Servings forms are read first, as before. Then counted pieces:
  "12 cookies", "24 chocolate chip cookies", sandwiches, bars, muffins,
  rolls, buns, biscuits, pieces, slices, squares, truffles, balls are one
  serving each, and "N dozen" is N × 12. Then whole items from one table
  (`WHOLE_SERVINGS` with its source in the comment: loaf 10, pie 8, tart 8,
  cake 12, casserole 8, quiche 6, batch 8), times the count in front ("Makes
  2 loaves" is 20); a pan or dish counts only with a size it knows
  (`PAN_SERVINGS`: 9x13 is 12, 8x8 and 9x9 are 9, read in either order, with
  or without "-inch"). A plan item carries `yieldHow` ("12 cookies, 1 a
  serving", "1 9x13-inch pan, about 12 servings") and `yieldEstimate` for a
  whole item; the plan's line and `/curator`'s card say "an estimate". A
  yield it still can't read (a pan with no size, "a big pot") keeps the old
  "isn't in servings" note.
- **e06: Add a note on `/curator`.** `ReviewNotes` takes the run's `id` and
  `canAdd` (the run has ended and is the one shown); an "Add a note" button
  opens a form (the four verdicts as radios with `reviewNotes.ts`'s labels,
  a textarea capped at 4,000 characters). It checks with the server's own
  `ReviewNoteInputSchema` (so the refusal of tags reads the same), posts
  `{verdict, text, by: "you"}` to `POST /api/agent/<id>/note`, and shows
  the returned notes without a reload. The control is absent while a run is
  live. With no notes the section is headed "Notes".
- **c01:** a backlog row (steps-and-notes search on `/search`).

Decisions:

- **Dg1 — a yield counts servings, pieces or an estimate** (amends Db11).
  See b10 above. Roger: "I don't see a reason why these shouldn't be
  multiplied?"
- **Dg2 — a whole item's servings are an estimate, and say so.** The table
  is one object in `text.ts`, so a number is a one-line change.
- **Dg3 — preferred sources have an HTTP route but no CLI command.** Owner
  settings (`ytdlpPath`, `mirrors`, the theme) are exposed nowhere in the
  CLI, which talks to content-repository state; adding a `settings`
  command with its two backends for one key is more than the brief's "where
  settings are already exposed". The HTTP route is the one place.

Review fixes (the coordinator's review of 3523c000):

- **Dg4 — dozens, ranges and big whole-item counts** (amends Dg1).
  "1 1/2 dozen" is 18, "1/2 dozen" and "half a dozen" 6, "3 to 4 dozen"
  its low end (36, Db11's rule); a lookbehind keeps "1/2" from reading as
  "2 dozen". A whole-item count above four ("12 cakes", cupcakes) is
  pieces, one serving each, not 12 × 12.
- **Dg5 — a preferred source is a registrable domain.** `preferredSourceKey`
  refuses IPs, ports, single labels, bare public suffixes, wildcards, and
  labels outside letters, digits and inner hyphens; the domain comes from
  `registrableDomain` in `common/util/roundupPage.ts` (the editor does not
  depend on `tldts` itself).
- The notes control is keyed by run (a note and a draft no longer follow to
  the next run), focus goes to the new note after Save and back to "Add a
  note" after Cancel, and the Preferred sources card keeps focus on a
  neighbour after Remove or Move. `savePreset` and `deletePreset` now write
  under the settings lock, so a concurrent save can't drop
  `preferredSources` (a bug on main: test `preferredSourcesRoute.test.ts`).
  The online plan says "Searching the web." with an empty list. Route auth
  is tested (401 guest, 403 read token on PUT).

#### Gates (51g)

- `pnpm --filter recipe-editor typecheck` and `recipe-website exec tsc
--noEmit`: both exit 0 (before the last two small commits: a ref in place
  of state in `PreferredSources` and spec/test edits; the production builds
  after them compile it).
- Full vitest: 4562 passed, 12 failed of 4574 under heavy machine load: 11
  were 30 s timeouts in `cliJson`, `editFormRoundTrip`, `stepUsesForm` and
  `makePatterns`' 200 ms timing test (all five files pass when rerun alone,
  99 passed) and one was my own test reading a label that matched a
  heading (fixed). Rerun of `curatorReviewNotes`, `curatorIntents`,
  `preferredSources` and `preferredSourcesRoute`: 54 passed.
- Playwright in Docker, production: `curator-intents`, `curator` and
  `preferred-sources` specs, 17 passed. Three baselines moved, all for the
  empty "Notes" section with its "Add a note" button on a finished run:
  `curator-online-cards-e2e.png`, `curator-finished-e2e.png` and
  `curator-phone-e2e.png` (regenerated in Docker, each opened and checked).
- Dev mode once (`docker-pw.sh`, no `PLAYWRIGHT_BUILD`) for
  `preferred-sources` and `curator-intents`: 9 passed.

#### Roger to confirm (51g)

- g01: the whole-item serving table (loaf 10, pie and tart 8, cake 12,
  casserole 8, quiche 6, batch 8; pan 9x13 12, 8x8 and 9x9 9). The batch
  figure is a guess.
- g02: a pan with no size, or a size not in the table, still isn't scaled.
- g03: no CLI command for the preferred sources (Dg3).

## Close-out (2026-11-28)

51a–51e are merged and deployed. 51f stays open: its mock-up and 7 questions
(https://claude.ai/artifact/V3hxRb6AG3eaZR11zndKBd, db `answers` q01–q07) have
no answers yet, and they gate its worker.

### PRs

| PR   | What                                                                              |
| ---- | --------------------------------------------------------------------------------- |
| #365 | The doc skeleton.                                                                 |
| #366 | 51a: `RECIPE_AGENT_MODEL`, the cases, the runner, `closeRecipeName`.              |
| #367 | 51c: deep search over steps and notes, `judgeRecipes`; the baseline table.        |
| #368 | 51b: intents as code-run plans (first build, review and real-run fixes 1–10).     |
| #369 | 51e: review notes, the runner's model summary, the `curator-drive` skill.         |
| #370 | 51d: `/curator` by intent; the review route's `remove` fix; the import-model fix. |
| #371 | 51e2: "Reviewed by Claude Code" notes on a run.                                   |
| #372 | Case i and Db18, from the first driven run's miss.                                |

### Scores (qwen3.5:9b, scratch clone e9f34a56, SearXNG on, three runs each)

| Case                | qwen3:8b before | qwen3.5:9b before | after 51b's first build | after the fixes and Db18 |
| ------------------- | --------------- | ----------------- | ----------------------- | ------------------------ |
| e (pulled pork)     | 0/3             | 0/3               | 3/3                     | 3/3                      |
| f (frother)         | 0/3             | 3/3               | 0/3                     | 3/3                      |
| g (Thanksgiving)    | 0/1             | 0/1               | 3/3 (wrong side)        | 3/3                      |
| h (Christmas)       | —               | 0/1               | 3/3                     | 3/3                      |
| i (frother, strict) | —               | —                 | —                       | 3/3                      |

### The first driven run (51e's real check)

Claude Code ran Roger's frother ask through the workstation's `/curator` with
the `curator-drive` skill (run `01M8H1MNK37Q3Z63FJY9B73M0X`, mine, 73 s,
qwen3.5:9b). The answer was right on the case but had two misses: panna cotta
as a fit, and gingerbread hot chocolate turned down for two servings. The run
carries a `miss` note naming case i. The fix (#372, Db18) passes f and i 3/3,
with no regressions on e, g and h.

### Deploys

- **Workstation:** `pnpm workstation update` to `4dfb57ff`, then `7d63da33`
  (through `heavy-bg.sh`); healthy, `BUILT_FROM` stamp written.
  `RECIPE_AGENT_MODEL=qwen3.5:9b` added to the main checkout's `editor/.env`
  (D5, once every case passed); the service was restarted.
- **Pi:** `pnpm deploy:pi` to `recipe-editor:7d63da33`; indexes fresh, healthy,
  3 images kept. The Pi's curator stays on Claude (no local model there).
- No `indexVersion` change, so no reindex.

### Roger's steps

- Answer the confirm page: https://claude.ai/artifact/Dd81ZwpWTjuaX5zaLVpaBf
  (db `answers`; x01–x03 first, then b, c, d, e and a items). Its source is
  `orchestrator/confirm-51.html`.
- Answer the 51f mock-up (above) so 51f can start.
- Lift the transcription lane: it has been held since the first
  baseline window.
- Optional (x03): pre-approve `.claude/skills/curator-drive/drive.sh` so the
  skill runs without prompts.
- The epic 50 confirm page (s01–s05, f01, g01–g04) still has no answers.

### Roger's answers (2026-11-28)

- The 51f mock-up: all 7 questions OK.
- The confirm page: 34 of 38 items OK. Four came back as changes or notes:
  b03 (preferred sources should be configurable), b10 (counted and
  whole-item yields should scale), e06 (UI to write a note) and c01 (search
  steps and notes from the search UI, deferred to the backlog); all four are
  handled in 51g.
- x02's note: "more liberal with the curator once it's more proven out".

### Left open

- The 51d worktree (`agent-a9c2d3c8174767006`) and the case-i worktree are
  locked by the harness; remove them once it lets go.
- c01 (steps-and-notes search on `/search`) is in `backlog.md`.

### After the first close-out (2026-11-28, later)

- Roger answered the 51f mock-up (all 7 OK) and the confirm page's round 1
  (34 of 38 OK; b03, b10, c01 and e06 became 51g; x02's note recorded).
- **#374, 51g:** preferred sources as a setting, counted and whole-item
  yields scaled, notes written from `/curator`, the `savePreset` race fixed.
- **#375, 51f:** gram conversions — the King Arthur seed and the bank in
  `conversions/grams.json`, paste / bank / model on the edit page with every
  gram marked until kept (model grams never written outside the edit page),
  Show grams on the recipe page and the export, Settings › Conversions,
  `recipes grams`. Its review found two blockers (CLI/HTTP writing model
  grams; a remount dropping the marks), both fixed before merge.
- **Deploys:** the workstation and the Pi both run `356f5d3b` (indexes fresh).
- **Vivaldi:** `pouding-chomeur-vivaldi`'s seven gram lines rewritten to the
  house form `(<Multiplyable baseNumber="400" />g)` through the workstation
  editor (`recipes --remote … update`, dry run first), content commit
  `da788504`.
- The confirm page (same URL) gained **round 2**: f01–f07 and g01–g03.
  Roger answered all ten OK with no notes (2026-11-28); nothing follows from
  them, and epic 51 has no open confirm items.
