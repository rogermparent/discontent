# Epic 62 — Linked recipes as a batch, a VRAM check before a local load, Ask keeps its words

> **This is the durable source of truth for epic 62.** Read it, and the
> docs its phases name, before touching linked-recipe imports
> (`controller/curation/linkedImport.ts`, the `import-list` job), a local
> model's load (`controller/llm/client.ts`'s GPU line, `aiModels.ts`'s
> `gpuBusy`) or Ask (`controller/ask/`). The orchestrator updates the
> roadmap **Status** column and the **Now** line. Workers add their
> phase's **Results** and **Traps** under their own headings, with
> decision amendments numbered by phase letter (`Da1`, `Db1`).

Status vocabulary: ✅ done · 🟡 next / in progress · ⏸️ deferred · ⤴️ superseded · 📝 proposed.

**Now:** 2026-12-06, skeleton. 62b and 62c start first; 62a follows; 62d
waits for Roger's answers on the epic 60 and 61 confirm pages.

## Context

Roger, 2026-12-06, picked all four proposals for the next epic:

| Pick                       | Where it comes from                                                                                                                                                                                                                     |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Linked recipes as a batch  | Epic 50's confirm page, f02: a recipe that links its components (a sauce, a dough) should offer them as a pick list and import the ticked ones as one job, as a roundup does, instead of up to five one by one inside the parent's job. |
| A VRAM check before a load | Backlog row "A local model load checks free VRAM first" (58h, Dh2): a load while another program holds the card lands on the CPU at ~1 tok/s and is only caught after the call or its 180 s timeout.                                    |
| Ask keeps its words        | Backlog row "Ask: a loose answer drops words": "christmas cookies with molasses" answered `/tags/christmas`, grounded, with the cookies and the molasses gone.                                                                          |
| The confirm-page answers   | Epic 60's page (https://claude.ai/artifact/R1UyYU6bjWNiAgwi8cxhpu) and epic 61's (https://claude.ai/artifact/9M5P9PYCuaq3zD6GrmitDo), unanswered on 2026-12-06. Each change becomes a phase; an all-OK means nothing to build.          |

## Roadmap

| Phase     | Branch                   | Size | Status | What                                                                                                                                                                                           |
| --------- | ------------------------ | ---- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 62a       | `agent/62a-linked-batch` | M    | 📝     | A pick list of a parent's linked recipes, "already here" marked; the ticked ones import as one job (an `import-list` source checked against the parent's fetched links), with Stop and Resume. |
| 62b       | `agent/62b-vram-check`   | S–M  | 🟡     | Before a local load, compare free VRAM with the model's expected size; refuse with a typed error so Auto re-decides to Claude and Local says why.                                              |
| 62c       | `agent/62c-ask-words`    | S–M  | 🟡     | Ask's prompt keeps words no tag places as free text, and a code backstop turns a tag page that dropped them into a `search` with `tag:<slug> <words>`.                                         |
| 62d       | —                        | ?    | 📝     | Roger's answers on the epic 60 and 61 confirm pages, sized when he says he's done.                                                                                                             |
| 62e       | `agent/62e-online-reads` | S–M  | 📝     | The online search from the 61 rerun: reads that find a close-to-yours or empty page don't use up the cap, a must's ingredient is checked in code, occasion words aren't food; three new cases. |
| close-out | —                        | —    | 📝     | Workstation update, the w03 rerun if 62b touched the curator's model path, the manual checks, doc, CLAUDE.md, memory, a confirm page for real choices only.                                    |

Order: **62b** and **62c** in parallel → **62a** and **62e** → **62d** when answered → the close-out (with the w03 rerun, since 62e changes the curator).

## Decisions

- **D1 — autonomy.** Workers don't wait on Roger. A real choice takes the
  conservative, reversible option, recorded under **Roger to confirm**.
- **D2 — GitHub CI is the gate.** Local heavy commands only at
  MemAvailable ≥ 6 GB and through the heavy slot.
- **D3 — never a real model in tests.** Model steps take a stand-in.
- **D4 — no new MCP tool** (59 / 45 stay). 62a extends
  `recipe_import_list`'s input instead.
- **D5 — never pause the transcription lane.** 62b reads the card and
  routes around a full one; it starts, stops and signals nothing. With no
  VRAM reading (no amdgpu sysfs, as on the Pi) there is no check, as in
  `gpuBusy`.
- **D6 — a linked pick is one of the parent's fetched links.** The batch
  takes no arbitrary URL: each pick is checked against the links the
  parent's own page yielded (`findLinkedRecipes` / `withLinkedLinks`), as
  `resolvePicks` checks a roundup's picks against its list page.
- **D7 — every model-made or held write stays held until a click** (Roger,
  2026-10-22). Nothing in 62 writes the real content repository on its own.
- **D8 — never name the transcription project, its session or its repo
  path** in anything committed.

## 62a — Linked recipes as a batch

**Today:** `followLinked` (`editor/controller/curation/linkedImport.ts`)
imports up to five links one by one inside the parent's job. A roundup has
a pick list (`RoundupImport.tsx`, `PickList.tsx`, `importList.ts`), but
`resolvePicks` only takes items from a list page.

**Build:**

- After the parent is read, the form lists its linked recipes with
  "already here" marked, each ticked by default.
- The ticked ones run as one job: the `import-list` spec gains a
  `{parent, linked: [urls]}` source (D6), reusing `followLinked`'s
  per-link body (`recipeBySource`, `placeLinkedSlug`, the line rewrite),
  chunked as the roundup is, with Stop and Resume.
- The five-link cap is lifted for the picker; the new cap is a decision
  (`Da1`).
- Surfaces: the form; the CLI (`import --linked pick` or `recipes linked
--pick`); `recipe_import_list` and HTTP with the new source.
- From the 61 real check (2026-12-06): the linked follow-through sent two
  non-recipe technique pages (room-temperature butter, …) to the model —
  about half of that import's Claude cost. A page with no recipe data and
  nothing that reads as ingredients should be dropped (or left unticked)
  before a model reads it.

**Tests:** unit — picks validated against the parent's links,
already-here linking, Stop/Resume; Playwright — `import-linked.spec.ts`
extended for the pick list.

### Results

Branch `agent/62a-linked-batch`. The roundup's seats carry the new source
as a flag, `linked: true`, on both: `inspect-list` lists a recipe page's
linked recipes, `import-list` imports the picks. The batch lives in
`controller/curation/linkedImport.ts` (`inspectLinked`, `importLinked`,
`linkedPickItems`); `followLinked` is now `followOne` (one link: here
already → linked, else read and imported, its own `linked` step and
commit) plus `linkParentLines` (the line matching and rewrite, "Uses:"
notes), shared by 50e's follow, `linked --scan` and the batch.

**The form.** "Follow linked recipes" is now **List linked recipes** (on by
default): the form's import (`form-url`, `linked: "pick"`, a mode only the
form sends) fills the form and lists the page's linked recipes in the
import panel (`LinkedPicker.tsx`) — each ticked, "already here as <slug>"
marked, with the line it sits on — and imports nothing (`specWrites`
false). **Import N selected** runs the ticked ones as `import-list` jobs
with `linked`, three a job (`ROUNDUP_CHUNK`), with the roundup picker's
progress line, Stop and Resume (`importLinkedAction` /
`importLinkedResult` in `roundupActions.ts`, carrying the form's `model`
and `llm`, and its reading's lines as `parentLines`). Each answer's
rewrites come back to the form (`applyLinkedMarks` in `linkedLines.ts`: a
line is rewritten only while it still holds what the batch read), marked
in Ingredients to keep or undo before Save (D7); the import panel's
`LinkedSummary` shows the batch's report, its e06 Rename included. Create
waits while a batch runs.

**The CLI.** `recipes linked <url>` lists; `recipes linked <url> --pick
1,3|<url>,… | --all [--limit 1-6] [--dry-run] [--llm] [--model]` imports;
`--scan` is as it was. `--help` says both. **HTTP and MCP:**
`/api/inspect-list` and `page_inspect_list` take `linked`;
`/api/import-list` and `recipe_import_list` take `linked` (and HTTP also
`parentLines`). No new tool (D4: 59 / 45). The recipe-curator skill says
it in its linked-recipes section and the CLI fallback, both cut from the
editor's prompts, so `skillText.generated.ts` is unchanged.

**Decisions**

- **Da1 — the pick list's cap is 25** (`LINKED_PICK_MAX`), the 50e follow
  keeps its 5. A recipe page links a handful; one that links more is a
  roundup, which has its own import. The batch is paced as a roundup's:
  one site at a time, ≥ 15 s apart, a site dropped after a second 403 and
  its picks left in `remaining` (30-D5); at most `limit` pages a job
  (default 3, max 6).
- **Da2 — the not-a-recipe look happens on the page the import already
  fetched, before any model, and errs toward reading** (a wasted model read
  is cheap; a lost recipe is not). `recipePageCheck.ts`: a page is read
  when any of these holds — its own data has a recipe body; its text
  (`pageText`, what a model would read) has an ingredients label line, the
  word first and a short tail ("Ingredients for the crust", "INGREDIENTS
  (serves 4)", "You'll need") or a common non-English one (Zutaten,
  ingrédients, ingredientes, ingredienti, ingrediënten, składniki,
  ingredienser, 材料, 재료, 配料); three lines that read as amounts —
  amount first (`looksLikeIngredient`, after the "1. " an `<ol>` item
  gets) or in words ("one cup flour", "a pinch of salt"); or a directions
  label (Directions, Instructions, Method, Steps, Zubereitung, 作り方, …)
  with a list under it. None → `not-a-recipe`, "its page has no recipe
  data and nothing that reads as ingredients or directions — not sent to a
  model". _Amended after review (finding 1):_ the first rule wanted an
  exact English label or amount-first lines, and turned away a German
  "Zutaten" page, a Japanese 材料 page, a labelled list with no amounts and
  an `<ol>` list — through 50e's own follow too. `importPage`'s `skipNonRecipe`,
  set for every linked page — the batch's and 50e's own follow (where the
  61 real check spent its Claude on two technique pages). Not at listing
  time: that would be a page fetch per link, 15 s apart, before the list
  shows; and never a model read to list. So a technique page is listed,
  ticked, and comes back "not a recipe" for the cost of one fetch.
- **Da3 — the source is a flag on the roundup's options**, not a new
  shape: `{url: <the recipe page>, linked: true, pick: [positions | URLs |
remaining]}` — the brief's `{parent, linked: [urls]}` with the parent as
  `url` and the links as picks — so `resolvePicks` checks each pick
  against the links the page yields now (D6: a URL it does not link is
  `skipped`, "not a recipe this page links to — skipped, never fetched"),
  and `remaining`, Stop and Resume, the pacer and the picker's
  bookkeeping are the roundup's. `term` is refused with `linked`.
- **Da4 — whose lines are written: none, unless asked.** `parentLines`
  (the form's unsaved reading) are answered, never written. Without them,
  when the page's recipe is here already (by source, `recipeBySource`), its
  stored lines are the ones matched, and answered; with **`writeParent:
true`** they are, after the picks, rewritten in one commit as `linked
--scan` does (not in a dry run, nor when it was edited while the pages
  were read; `parent.relinked` says so) — so the MCP and CLI flow is
  "import it with `linked: "off"`, list, pick with `writeParent`"
  (`--write-parent`). `writeParent` with `parentLines` is refused.
  Otherwise (the recipe not here) the page's own lines are matched and the
  rewrites only answered. _Amended after review (finding 2):_ the write was
  on whenever the parent was stored, and the form sent `parentLines` only
  when its reading had ingredients — so a reading with steps but no lines
  could rewrite a stored recipe with no Save (D7). Now it is opt-in, and
  the form's server action passes `writeParent: false`. A curator's held
  call says it ("Import linked recipes from “Trio Pie”, and link its
  stored recipe's lines") and "What changed" counts the relink as the
  parent's update, one commit (finding 3).
  Across chunks (finding 5): a URL pick the page's links no longer name is
  matched to a stored line that links a recipe imported from that URL —
  its line linked by an earlier chunk, or by hand — and taken as that
  recipe, here already and never fetched (D6 holds), not "no longer
  linked". (A line linked by an earlier chunk still names its link: the
  finder reads a link's words, not its markup — a test pins it.)
- **Da5 — an "already here" pick costs nothing and counts for nothing:**
  it is linked from its stored recipe (no request, no second import) and
  does not count against `limit`; ticked by default, since ticking it is
  how its lines get linked.

**Tests.** `test/linkedBatch.test.ts` (new; a loopback site, a fake clock,
a git content dir, a stand-in model): the pick list with lines and
"already here", a pick imported with its lines answered and the page's
recipe untouched, a stray URL refused unfetched and a position past the
end, an already-here pick linked without a fetch, Stop/Resume through
`remaining` with every request 15 s apart, the technique page never
reaching the model (and the old-post page that does), the stored recipe's
lines relinked in one commit, `parentLines` never written, a dry run,
`term` / `parentLines` refused before any fetch, 50e's own follow taking
the same look, and the pure parts (`textReadsAsRecipe`,
`notARecipeReason`, `applyLinkedMarks`). After review: each page the first
look lost (German, Japanese, a tailed label, amounts in words, an `<ol>`
list, a directions list) read and the technique page still turned away;
a stored parent answered but not written without `writeParent` (and
`writeParent` with `parentLines` refused); the "edited while the pages were
read" skip (an edit made during the pacer's wait); a line-named link kept
across two chunks; a pick only a stored line still links taken unfetched;
the held card's words and "What changed" count (`curatorHeld.test.ts`);
`/jobs`' "linked-recipe import" (`jobStory.test.ts`, `jobsBoard.test.ts`).
`import-linked.spec.ts` now
drives the pick list: listed not imported, **Import 2 selected**, the
technique page (`uploads/linked-butter.html`, new, linked from the cake's
new butter line) "not a recipe", the marks, an already-here pears linked
without a second import, e06's suffix and Rename after a batch, and the
switch off, and (after review) an unticked row neither read nor linked.

**Gates:** none run locally (MemAvailable 2.1–4.6 GB, under D2's 6 GB);
GitHub CI is the gate. The pure parts were checked with a throwaway `tsx`
script (the trio page's three candidates and their lines, the technique
and old-post pages' looks, `linkLine`, `matchLinkedLines`,
`applyLinkedMarks`): all as the tests expect. The review fixes, likewise
(MemAvailable 4.9–6.0 GB): `tsx` runs of the new look over the review's
pages and the technique page, the held card's words, the write summary,
`displayKind` and the schema's `writeParent` refusals — all as the tests
expect; then, with 7.3 GB free, through the heavy slot: `pnpm --filter
recipe-editor typecheck` clean and `vitest run` of `linkedBatch`,
`curatorHeld`, `jobStory`, `jobsBoard` and `linkedRecipes` (89 passed). CI
runs the rest, Playwright included.

**Roger to confirm:** Da2's place for the look (at import, so a technique
page is listed and ticked; unticking it would need a fetch per link before
the list shows); Da4's write of a stored parent's lines from the CLI/MCP
batch, now opt-in (`writeParent` / `--write-parent`); the form's switch now lists rather than follows (50e's automatic
follow stays for `recipes import`, MCP `recipe_import` and the curator).
/jobs calls a linked batch a "linked-recipe import" (`displayKind`, the
board's and the job page's words; the stored kind stays `import-list`).

## 62b — A local load checks free VRAM first

**Build:** in `onGpuLine` (`editor/controller/llm/client.ts`), after the
`withResource("gpu")` grant and before the first call: skip the check if
the model is already loaded (`/api/ps`); otherwise compare free VRAM
(`readVram`, less what Ollama itself holds — `gpuBusy`'s reading) with the
model's expected size (`/api/show`, or the last loaded size recorded per
model) plus `RELOAD_HEADROOM_BYTES`. If it won't fit, refuse with a typed
error in the manner of `localModelBarred`: under Auto the caller re-decides
to Claude; under Local the error says why ("GPU has X GB free, qwen needs
~Y GB"). D5 holds.

**Tests:** `aiModels.test.ts` / `queue.test.ts`-style, with injected
probes and `RECIPE_DRM_DIR`.

### Results

**What changed**

- **The check** (`checkGpuFit` in `controller/llm/client.ts`). In
  `onGpuLine`, after the `withResource("gpu")` grant and before the first
  call, the card's VRAM (`readVram`) and Ollama's `/api/ps` are read. Free
  is the card's total less what everything but Ollama's own loaded models
  holds. Needed is the model's expected size plus `RELOAD_HEADROOM_BYTES`.
  The verdicts are `fits`, `desktop` (Db2: it loads), `full`, or `skip`
  (no check). `full` throws a `GpuFullError` (an `LlmError` of the new
  kind `gpu_full`) whose message is "GPU has 2.8 GB free (another program
  holds ~5.8 GB), qwen3:8b needs ~6.2 GB". Nothing has loaded, so nothing
  is unloaded. Each comparison is an `llm.gpu-check` line on the job's
  log, and so is an unread `/api/ps` or an unknown size.
- **Auto re-decides** (`chat()` and `switchToClaude`). A job's
  `ChosenModel` now carries Auto's Claude (`gpuFull`: from
  `ModelDecision.gpuFull`, through `chosenOf`). On a `GpuFullError` the
  job switches to Claude, once:
  - this call and every later one read with Claude, with no second look;
  - a second `model.choose` step records `why: "gpu-full"` with the free,
    needed and others numbers;
  - one result warning is surfaced (kind `llm.gpu-full`);
  - a 61b task's `modelUsed` says so (`decisionAfter`).

  With no Claude, the error is rethrown as "…, and there is no Claude API
  key here to read with instead" (or a read token's words). It never waits
  on or pauses anything (D5).

- **`chatJson` / `chatText`'s `api`** is now the config that answered
  (`chat()`'s `used`), so a reading's label says Claude after a switch.
  `readOllamaLoaded` moved from `aiModels.ts` into the client, where
  `gpuBusy` and the check share it. `ollamaModelKey` is split out of
  `sameOllamaModel`.

**Every caller that runs a local model on the gpu line, and what it does
with a refusal**

| Caller                                                                                                                                  | Auto                                                                                                      | Local                                                                                                           |
| --------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Imports, every kind (page, pasted text, video, a roundup's items, linked recipes, notes learning inside one), through `withImportModel` | Claude, for the rest of the job                                                                           | `llm: auto` imports without the model, the message as its warning; `force` is an `ImportError` with the message |
| A photo import's vision call (`vision.ts`)                                                                                              | Claude transcribes, as a Claude photo import does                                                         | `ImportError` "the vision model … failed: GPU has …"                                                            |
| The 61b tasks: fill gaps, step uses, Edit with AI, grams, Add nutrition, alternatives, Tidy, the shopping asks (`withTaskModel`)        | Claude; `modelUsed` `gpu-full`                                                                            | The task's own handling of an `LlmError`, with the message                                                      |
| Ask (`/api/ask`, no job)                                                                                                                | The route runs `ask()` inside `chosenOf`; Claude answers, and the answer's `model` and `modelUsed` say so | The plain-search fallback, `code: "model"`, with the message                                                    |
| The curator's agent loop (`chatTools`) and its plans' calls (`intents/runner.ts`) on qwen                                               | —                                                                                                         | The run ends `error` with the message (Db6). An import the run starts decides on its own                        |

**Decisions**

- **Db1 — the expected size is the last loaded size recorded per model.**
  It is `/api/ps`'s `size` (weights, KV cache and graph) at the context it
  loaded at, recorded by the placement check after each call and by the
  fit check's own `/api/ps` read. An exact `num_ctx` match comes first,
  then the nearest context below it — never a larger context's size
  (review: a 12 288 load's 7.2 GB would refuse a 4 096 load of ~5.6 GB
  that fits; too small only lets a load through, as before 62b). It lives
  in memory on `globalThis`, per process. With nothing at or below the
  context (a fresh process, the CLI, only larger loads seen), the size is
  `/api/tags`' on-disk weights. `/api/show` carries no byte size, so it
  was not used. Not persisted to disk: kept small; reopen if the CLI's
  first loads matter.
- **Db2 — only another program refuses.** When everything but Ollama
  holds no more than `DESKTOP_VRAM_BYTES` (1.2 GB), a model that "does
  not fit" still loads, as it did before 62b. This is 40a's `desktop`
  case: qwen3:8b at num_ctx 12 288 is 7.2 GB, and 7.2 + 1 GB is more than
  the card less the idle desktop, yet today it runs 89% on the GPU.
  Refusing it would end Local on a card where it works. The placement
  warning after the call still says so.
- **Db3 — Ollama's own loaded models count as room**, as `gpuBusy` reads
  it. This follows the orchestrator's probe: qwen3.5:9b resident at
  5.9 GB, `gpuBusy(qwen3:8b)` not busy. Ollama evicts an idle model to
  load another, and the gpu line keeps its calls one at a time.
- **Db4 — no check, so the call goes ahead, when:**
  - the server is OpenAI-style, or the model is on another host;
  - there are no VRAM counters (the Pi, CI);
  - the model is already in `/api/ps` (no load; D6's reload covers one
    that sits partly on the CPU);
  - `/api/ps` doesn't answer (61a's Da2 spirit: a failed probe refuses
    nothing);
  - no size is known.

  The last two are logged.

- **Db5 — Auto switches once per job, inside `chat()`, rather than
  rerunning the job.** A rerun would redo what is already done: a
  roundup's saved items, a reading's earlier calls. The switch is made on
  the GPU line before the refused call lets the slot go, and ends the
  waits of the job's other calls there. After a switch, the job's later
  calls and `importLlmConfig` answer Claude.
- **Db6 — the curator's loop and plans fail the run with the message.**
  They have no Auto mid-run (the conservative choice the brief named).

**Tests** — `test/gpuFit.test.ts` (new, 22 tests):

- `checkGpuFit` with injected probes:
  - fits, already loaded (no size asked), full with its numbers and
    message;
  - the desktop alone (Db2), Ollama's resident model as room (Db3);
  - the recorded size by context against the weights, and a larger
    context's size never judging a smaller load (the weights instead);
  - no counters (Ollama not asked), `/api/ps` unread or throwing, no size
    known;
  - OpenAI-style and remote servers.
- The GPU line, with `fetch` stubbed and the card as files under
  `RECIPE_DRM_DIR`:
  - Local is refused before any load: only `/api/ps` and `/api/tags` are
    asked;
  - the `llm.gpu-check` line;
  - fits and already loaded go ahead; no counters, no check;
  - an unanswered `/api/ps` refuses nothing;
  - Auto switches to Claude: the second step, the surfaced warning, and
    later calls straight to Claude;
  - the job's calls waiting behind another job's hold stop at the switch
    with no look of their own, and a later call never joins the line;
  - Auto with no key fails, saying so; a read token's Auto (Db10) says
    the read-only words and makes no Claude call;
  - Local chosen never reaches Claude; Claude itself is never checked.
- A grams job (`runSpec`): Auto chooses local (others at 2.1 GB, under
  the 2 GiB rule), then the load is refused (5.6 GB last seen at 4 096).
  Claude answers, and `modelUsed` is `gpu-full` with two `model.choose`
  steps.

**Review fixes** (as a second commit):

- Db1 amended: never a larger context's size (below).
- The switch happens on the GPU line, while the refused call still holds
  the slot (`switchToClaude` answers the error to throw; `chat()` reads
  with `gpuFullClaude()`). It aborts the job's `onSwitch` signal, which
  every call of the job waiting on the line also waits on, so they stop
  waiting and read with Claude with no look of their own. A call that
  reaches `onGpuLine` after the switch never joins the line, and one
  granted after it does not look either.
- Labels after a switch name who answered: `vision.transcribe`'s
  `model` and `api`, the transcription's `model` and its log line, and
  Ask's `model` (also when Claude then fails), its `promptTokens` from
  Claude, and no `numCtx`.

Existing suites are unaffected: `setupTests.js` points `RECIPE_DRM_DIR`
at a missing directory, so no other test takes a reading. The 40a
placement tests that make counters list the model in `/api/ps`, so they
skip as loaded.

**Gates.** None was run locally: MemAvailable stayed under 6,000,000 kB
(4.97–5.80 GB). ESLint and Prettier ran on the changed files. GitHub CI
is the gate.

**Roger to confirm**

- Db2: the idle desktop never causes a refusal. A 12 288-context load
  beside more than the desktop is refused under Local where it used to
  run partly on the CPU.
- Db5: once Auto switches, the rest of the job reads with Claude, a
  roundup's remaining items included.
- The manual check: a refusal while the transcription holds the card
  (Auto goes to Claude, Local shows the message).

**Traps**

- Docker's `/sys` shows the host's `/sys/class/drm`, so a local Docker
  Playwright run on the workstation reads the real card. The specs' model
  stand-ins list the model in `/api/ps` (or answer no size in
  `/api/tags`), so the check skips; a stand-in that lists sizes would
  need `RECIPE_DRM_DIR` set.
- In a test's probe helper, a key given as `undefined` must mean "no
  answer". Destructuring defaults would replace it.

## 62c — Ask keeps its words

**Build:**

- **Prompt rule** (`editor/controller/ask/prompt.ts`): words no tag
  places stay as free text in a `search` `q`, with the example
  "christmas cookies with molasses" → `tag:christmas-cookies molasses`.
- **Code backstop** in `groundAnswer` (`answer.ts`, near `askWords`): if
  the answer drops the question's content words (beyond the tag's slug,
  label and aliases, and stopwords), a `tag` page becomes a `search` with
  `tag:<slug> <leftover>`.

**Tests:** `test/ask.test.ts` with a stand-in model.

### Results

Branch `agent/62c-ask-words`. A new pure module,
`editor/controller/ask/keepWords.ts`, called from `groundAnswer`'s `tag`
and `search` branches (`answer.ts`); the prompt gains two rules and one
example. `make`, `holiday` and `plan` answers are as before.

**The prompt** (`prompt.ts`): "Keep every word of the question: a word no
tag places stays as a free word in a "search" q, never dropped. Use the
narrowest tag the words name."; the `tag` page is for a question that names
a tag "and nothing else"; the example `christmas cookies with molasses` →
`{"page":"search","q":"tag:christmas-cookies molasses"}` (a term the real
vocabulary carries, 24f); and the query language's OR line now says OR
groups field terms only, a free word always must match, so never a free
word or a recipe's slug in an OR (from the 62 real check on Claude:
"a smoky mezcal cocktail" → `mezcal-margarita OR ingredient:mezcal`, which
the search reads as free text "mezcal-margarita" AND `ingredient:mezcal`).
About 120 tokens more; the 4,096 context still holds it.

**The backstop** (`keepQuestionWords`): the question's content words
(stopwords and bare numbers out, plural-blind stems: cookies = cookie,
sours = sour, dishes = dish) against what the answer's query already says —
its own words and field values (`ingredient:molasses` keeps "molasses"),
each positive tag's slug, label and aliases and those of its ancestors
(`tag:cookies` keeps "dessert"), and a `group:`'s group name. What's left
goes back in three steps, each checked against the corpus:

1. a narrower tag the words name replaces the answer's tag (Dc1);
2. a left-over word that names a term with a record becomes `tag:<slug>`
   ("drinks", "sours", "quick"; "cocktail"/"beverage" name `drink`);
3. on a `tag` answer, every other word goes back as free text, as typed
   (Dc2); on a `search` answer only a known ingredient goes back, as
   `ingredient:<word>`, and any other word stays out (Dc6).

A `tag` answer whose query is still one tag stays a tag page (the narrower
one, when step 1 moved it); otherwise it becomes a `search`. The search
page handles `tag:<slug> <words>`: `subjectOf` (`searchView.ts`) reads only
the `tag:` terms, so the page opens on the term's card — when the term has
a record and the query's tags lie on one line of the tree — and the free
words narrow its results. `tag:christmas tag:cookies molasses` is two
lines: a filtered search with no card.

**Decisions**

- **Dc1 — the narrower term, when the corpus has it.** A candidate is a
  term all of one of whose names is in the question, that places a dropped
  word, and that is either below the answered tag or has a name holding the
  answered tag's name (so Christmas Cookies wins over Christmas whether it
  sits under `christmas` or under `cookies`); some recipe must carry it (or
  a term below it). A term with a record wins first (review: only a recorded
  term gets the card on `/search`, `subjectOf`), then most dropped words
  placed, then deepest. Without one, the molasses case reads
  `tag:christmas tag:cookies molasses` (step 2's `tag:cookies`): a filtered
  search, no card.
- **Dc2 — a word that names a term is a tag; any other word stays free
  text, as typed.** Free text can't bridge a plural ("drinks" never matches
  the tag `drink`), so a term's name becomes the term. Only terms with a
  record count: a carried-only tag ("chickpeas" carried by three recipes)
  would narrow below what the free word finds in ingredient lines.
- **Dc3 — nothing put back may empty the page.** Each addition is checked
  with every free word required (stricter than the search, which ranks free
  words with `suggest`), and a word that would leave nothing is left out and
  named in the label: `Tag: Cookies (no match for saffron)`. The check is
  never skipped (review): when the answer's own free words don't all meet
  one recipe, each addition is checked as the search reads them — any one
  free word and every filter term — so `smoky lime` gains `tag:gin` (the Gin
  and Tonic's lime) but not `tag:cookies`; an answer that finds nothing
  either way gains nothing. The label names left-out words only for a `tag`
  answer (Dc6). At most `ASK_KEEP_WORDS` (8) dropped words are tried. The
  corpus is folded once per Ask (each recipe's distinct words, the
  ingredient lines' words, a per-word hit set) and a strict addition is
  checked only against the recipes still answering, after the review
  measured ~46 ms a word when every line was folded per word.
- **Dc4 — a negation leaves the answer alone.** "without", "no", "not",
  "except", "excluding", "minus", "free" ("sugar free", "gluten-free"),
  "don't"…: putting "butter" back into "cookies without butter" would say
  the opposite. A hyphenated compound is a negation only as "<x>-free":
  "no-bake" and "free-range" are not, and their "no"/"free" half is no
  content word ("no-bake cookies" on the Cookies page → `tag:cookies
bake`).
- **Dc5 — a bare word beside an OR** (`repairOr`, before grounding): a
  tag's name or alias becomes `tag:<slug>`; a recipe's slug is dropped
  with its OR (conservative: opening that one recipe would throw the rest of
  the answer away); any other bare word is left as written. Then the words
  backstop runs, so the mezcal answer reads `ingredient:mezcal tag:drink`
  ("smoky" names no term and no ingredient, Dc6).
- **Dc6 — a `search` answer gets only terms and ingredients back**
  (amends Dc2 and Dc3 after review, orchestrator 2026-12-06). There the
  backstop adds a word only as `tag:<slug>` (Dc1, Dc2's term mapping) or as
  `ingredient:<word>` when some recipe's ingredient line has it (as typed,
  else without a plural "s"), never as a bare free word: a context word
  ("weeknight", "dinner") required as text could shrink a good Claude answer
  to a sliver. Words it leaves out are not named in the label. Bare free
  words, and the "(no match for …)" note, are for a `tag` answer only — the
  qwen failure. So Claude's "something quick with chickpeas for a weeknight
  dinner" → `ingredient:chickpeas tag:quick -tag:drink` is unchanged.

**Tests** (`test/ask.test.ts`, stand-in answers, the real engine in a
tmpdir): the molasses case with Christmas Cookies under `christmas` and
under `cookies` (→ `tag:christmas-cookies molasses`; "christmas cookies"
alone → `/tags/christmas-cookies`), without the narrower term (→
`tag:christmas tag:cookies molasses`), a word that would empty the page
named, seven questions that only name a tag staying tag pages (stopwords,
plurals, aliases, a parent's name), "gin sours" on the Sour page, answers
that keep their words untouched (`ingredient:` included, context words
left out unnamed) and `make` untouched, a `search` answer gaining a term
and a known ingredient (a plural finding its singular line) and losing one
that would empty it, unnamed (Dc6), the check when the answer's free words
don't all meet one recipe, a recorded narrower term beating a carried-only
one that places more words, the eight-word cap, "no-bake" and
"free-range" as compounds, three negations, the OR repairs (with
"smoky" left out), the stems, the prompt's rules, and F30: an empty
content directory read without creating anything, a tag refused and a
search grounded as given.

**Gates:** none run locally (MemAvailable 4.0–4.9 GB, under D2's 6 GB);
GitHub CI is the gate. The pure functions were checked with a throwaway
`tsx` script over a hand-built copy of the test's vocabulary: every
expectation above matched.

**Roger to confirm:** Dc3's label note on a `tag` answer ("(no match for
…)") rather than an empty search; Dc5 dropping a recipe slug in an OR
rather than opening the recipe. Settled in review: Dc4 (negations left
alone, no `-word`), Dc6 (search answers), holiday answers left as they are.
The real Ask check over Claude (backlog "Ask over the Claude API is
untried") stays the orchestrator's.

## 62e — The online search's reads, musts and occasion words

From the qwen3.5:9b rerun of cases e, j and k on 2026-12-06 (61's Close-out): e 2/3, j 3/3, k 1/3, with SearXNG degraded. Three code misses:

- **Reads spent on close-to-yours or empty pages** (e): pages whose search titles hid the dish ("Ree's Pulled Pork Recipe") were read, turned out close to Roger's own, and used up `ONLINE_INSPECT_MAX`. Such a read gives its place back (bounded), and `titleDish` strips possessives, braces and filler so the check before reading catches them.
- **The model's word trusted for a must** (k): a croquette with no potato was held as meeting "potatoes" because of "serve with mashed potatoes". `checkedConstraints` checks a must's ingredient in code on every page with ingredient lines.
- **Occasion words counted as food** (k): "thanksgiving" let history and calendar pages through the junk filter. Holiday and occasion words join `NOT_FOOD_WORDS`, and the query leads with the dish.

**Tests:** unit tests with a stand-in search, fetch and model; three new cases in `curator-cases.json`.

### Results

Branch `agent/62e-online-reads`. The three misses of the 2026-12-06 rerun,
each fixed in code (`online.ts`, `onlineSearch.ts`, `text.ts`), with a
new case and a scorer field.

**What changed**

- **Reads that give no recipe give their place back (De1).** In
  `readPage`, a counted read that came back with nothing to propose — a
  page with no recipe on it (`partial`, or no name), a read name close to
  yours, a page already yours or shown before by the address it ended at —
  gives its read back (`giveBack`), up to `ONLINE_UNUSABLE_FREE` (4) a run.
  56e's "a shop page counts" is now "a shop page gives its read back".
- **A title's dish without its dressing (De2, De2-1).** `bareTitleDish`
  (text.ts) drops asides in braces, brackets and parentheses that say
  nothing of the version (one the title cuts off too: "{Oven or Slow
  Cooker}", "(with Video)", "{Tender and Easy, No Smoker …"), a cook's
  possessive at the start ("Ree's", "Ree Drummond's", "Grandma's"; never
  a dish's own: "Shepherd's", "General Tso's", "Devil's", "Sailor's"), a
  leading "This"/"My"/"Our"/"Your", praise ("Damn", "Amazing",
  "Outstanding"…), an idle tail after "Recipe:" ("… Recipe : 8 Steps")
  and a verb's tail with no method or style ("… Recipe is Outstanding",
  "… That Are Perfect"). It keeps the title's dish whole when one word of
  a dish or none would stay. The close-to-yours check before
  a read tries `titleDish` and then `bareTitleDish`. Case e's
  rerun titles — Ree's, Belly Full's, Smoking Meat's, Instructables',
  Recipe Teacher's — are now close to Roger's own before any read.
- **A must's ingredient is read on every page (De3).** `checkedConstraints`
  takes every one-word ingredient constraint, whether or not some page
  read lists it (its `pages` argument is gone); a page with ingredient lines
  meets it only when they list it, a page with none keeps the model's word
  (unchanged). The pick's system prompt adds: an ingredient is met only when
  the page's Ingredients list it, never because the description serves the
  dish with it ("serve with mashed potatoes" is no potato in the recipe).
- **A holiday is no food (De4).** `onlineSearch.ts` reads holidays and
  occasions (`OCCASION`: Thanksgiving, Christmas (Eve), Easter, Halloween,
  Hanukkah, Passover, Diwali, New Year's (Eve), Super Bowl, Fourth of July,
  St. Patrick's Day, game day, holiday, …): `foodWords` leaves them out
  (also as single words in `NOT_FOOD_WORDS`); a search row whose title
  names a holiday is judged on its title and path, not its snippet (a page
  about the day tells of its turkey); history.com, calendardate.com,
  timeanddate.com, officeholidays.com and nationaltoday.com join
  `JUNK_HOSTS`. The subject is searched as said and, with an occasion, its
  dish first too (`subjectQueries`: "croquettes Thanksgiving recipe", the
  first search for more, De4-1); the preferred-site filter needs every
  word of the subject, the day's too (De4-1).
- **Case k2** in `curator-cases.json`: "Find 3 Thanksgiving croquette
  recipes with potatoes that I don't already have" — up to three, distinct,
  potato in each, and a new `noReads` field (agentMeasure: `siteAmong`, a
  note per `page_inspect` of a listed site or its subdomain) naming the
  sites the rerun read about the day.

**Decisions**

- **De1** — the cap counts reads that yield a usable recipe, bounded: at
  most `ONLINE_UNUSABLE_FREE` = 4 reads given back, beside 53g/56e's
  `ONLINE_REFUSED_FREE` = 3 forgiven, so a run's counted reads are at most
  6 + 3 + 4 = 13. A read set aside as the same dish as a page kept (53e)
  still counts: it was a recipe, and the title check before reading
  catches most of them. Stand-in and roundup reads stay outside the cap as
  before.
- **De2** — `bareTitleDish` is a second check beside `titleDish`, not a
  change to it: the twin check (`closeDishTitle` reads a title's brackets:
  "Croquetas de Jamón (Ham Croquettes)"), the preferred-site filter,
  `videoDish` and the names in "Close to yours" keep the title's own
  words. A possessive is stripped only as the first word or two.
- **De3** — every one-word ingredient must is checked in code on every page
  with ingredient lines. The 53g guard ("only where some page lists it")
  protected a word pages may write another way; the brief's call is that
  the model's word is not taken for it. Category words ("cheese", "nuts"),
  methods and multi-word constraints stay the model's, as before.
- **De4** — ~~the query leads with the dish and keeps the occasion after
  it (not a second search without it)~~ amended by De4-1 below: the
  subject's own wording first, the dish first as the first search for
  more. A subject that is only an occasion ("Thanksgiving", "Christmas
  recipes") gets no second wording.
- **De5** — cases: the brief's first two (e under a degraded search, and
  the croquette whose only fit has no potato) are the existing e and k —
  e's bar is three held with none close to yours, and k's `mustUse:
["potato"]` already fails a potato-less hold — with unit tests on a
  stand-in search as their cases (`curatorOnlineReads.test.ts`). The third
  is the new k2; its ask adds "that I don't already have", as x's does,
  since without it `--intent auto` guesses mine.

**Review fixes (the 62e review's six findings)**

- **De4-1 — the occasion stays where it names the dish.** The preferred-site
  filter is `nameWords(subject)` again, occasion included: with the day
  left out, any Sally's cookie passed for "Christmas cookies" and 53b
  approved it without a click. The open, per-constraint, preferred-site
  and "best" queries say the subject as the ask does ("Christmas pudding
  recipe": a dish named for its day stays whole); the dish-first wording
  (`subjectQueries`' `dishFirst`, "pudding Christmas recipe") is the first
  search for more, in place of the open query's next page, so
  `ONLINE_MORE_SEARCHES` (2) still bounds them. On an engine that reads
  the first word, the subject's own searches answer pages about the day,
  which De4's junk check drops unread, and the dish-first search finds the
  dish.
- **De2-1 — a title's version words stay.** An aside is dropped only when
  every word is idle (filler, praise, "Video", "8 Steps", "Tender and
  Easy"), a method in a choice ("Oven or Slow Cooker": either way, one
  dish — the review's question, decided) or a method after "no" ("No
  Smoker"; "No Bake" stays, a version of its own). "(Birria Style)",
  "(Slow Cooker)" and "(Apple Cranberry)" stay, so "Pulled Pork (Slow
  Cooker)" is as far from "Pulled Pork" as "Slow Cooker Pulled Pork". A
  "Recipe:" tail goes only when idle ("Korean Style" stays); a verb's tail
  only when it names no method or style. A possessive goes only when it
  is a person's: a family word or title ("Grandma's", "Aunt Bee's", "Chef
  John's"), a capitalised first and last name ("Ree Drummond's"), or a
  name the title repeats after its dish ("Ree's … | Ree Drummond"). One
  word of a dish left ("Sailor's Soup", "Pie (Apple Cranberry)",
  "Grandma's Meatloaf"): the title's dish whole. `METHOD_WORDS` moved
  from `online.ts` to `text.ts` for it.
- **De3-1 — a must's other names, and when the code can't say.**
  `ingredientVerdict` reads each ingredient line through 43n's `toName`
  (its synonyms: "garbanzo beans" are chickpeas, "prawns" shrimp; plurals;
  compounds joined) plus a small kinds table (`INGREDIENT_KINDS`: Yukon
  Gold, russet, fingerling are potatoes): **uses** when a line names it,
  **lacks** when no line does or only as something made from it (53g's
  `DERIVED_WORDS`: "potato starch", "chicken broth"), **unsure** when a
  line names it only inside a compound ("peanut butter" for butter) or
  before a word that may make it something else (`MADE_FROM_WORDS`:
  "tomato paste", "apple cider vinegar", "apple butter"). Only **lacks**
  fails a must in code (`missesChecked`, `fitsAsked`); **unsure** keeps
  the judge's word (`meetsOf`). `pageUses` is "uses"; an unjudged page
  (`fitsWishes` without meets) still needs "uses". The synonyms count as
  "uses", not "unsure": 43n's rows are names that buy the same thing.
- **Each read given back is said** (`giveBack`): "Not counting the read of
  <site> against the 6: no recipe on the page" / "“Pulled Pork” is close
  to your “Pulled Pork”" / "shown before, at <url>" / "already yours
  (…)", and once, when `ONLINE_UNUSABLE_FREE` runs out, "4 reads gave no
  recipe you don't have; from here each counts against the 6 (…)".
- **A title about the day that names a meal's part is judged with its
  snippet** (`MEAL_WORDS`: sides, appetizers, leftovers, ideas, party,
  table, …): "The Best Thanksgiving Sides" with a croquette snippet is
  kept; "Thanksgiving: History, Firsts, Facts and Trivia" still is not.
- Backlog: "`bestQuery` leads with "best"" (case k #2's Best Buy and
  dictionary pages).

**Tests** — `test/curatorOnlineReads.test.ts` (new): the bare titles and
their close checks; the occasion readings and the junk rows of case k's
third run; `checkedConstraints` on every page and the pick prompt; end to
end on a SearXNG stand-in, pages on 127.0.0.1 and a stand-in model: case
e's shape (three titles close before a read, three close by read name and a
page with no recipe give their reads back, three held, case e's scorer
matched), the bound (twelve close pages: 6 + 4 reads, none held), case k's
Diner Style croquettes left out for "potatoes" though the judge said they
met it, and case k2 (no page about the day read, every query dish first,
the page with no recipe given back, three held, case k2's scorer matched).
Updated: the case list (k2), `foodWords`, the croquette queries in
`curatorOnlinePicks.test.ts` (back to the subject's own wording after
the review, below), the 53g rerun shape (Ree's and
Belly Full's pages no longer read), 56e's shop page (gives its read back:
one more read, five held) and `checkedConstraints`' unit test. Review
fixes: the version-word titles kept whole and the Ree/Grandma/Aunt Bee
possessives, `subjectQueries` for "Christmas pudding", "Easter bread"
and the croquettes, the meal-part snippet rows, `ingredientVerdict` on
each pair the review named (chickpeas/garbanzo, shrimp/prawns,
potatoes/Yukon Gold and russets; peanut butter, apple cider vinegar,
tomato paste unsure; potato starch, chicken broth lacks), the says in
case e's run and the bound's, a preferred site's "Chocolate Chip
Cookies" never read for "Christmas cookies", and case k2 end to end with
the subject's own searches first and the dish first as the search for
more. In `curatorOnlinePicks.test.ts` the croquette queries are the
subject's own again, with "croquettes Thanksgiving recipe" in place of
the open query's page 2 among the searches for more.

**Gates** — none run locally (MemAvailable stayed near 4 GB, under the
6 GB floor, and near 2 GB for the review fixes; D7): typecheck, vitest
and Playwright are CI's. Pure readings
checked with `tsx` on scratch scripts (`bareTitleDish`, `occasionWords`,
`searchSubject`, `foodWords`, `junkResult`, `guessIntent` on k2's ask;
for the review fixes `bareTitleDish`, `ingredientVerdict` on the review's
pairs and the K_PAGES fixtures, `subjectQueries`, `junkResult`), and each
changed file parsed with esbuild.

**Roger to confirm**

- e01: a read that comes back close to yours or with no recipe no longer
  uses up one of the six reads (up to four such a run).
- e02: a search title is checked against your recipes without "Ree's",
  "{Oven or Slow Cooker}" or "… is Outstanding", so those pages are listed
  "Close to yours" unread.
- e03: an ingredient you ask for ("with potatoes") is read from each page's
  ingredient lines, never the model's word, even when no page lists it.
- e04: a holiday in the ask is no food word; the searches say the subject
  as you did, and when the pages fall short the dish first
  ("croquettes Thanksgiving recipe").
- e05: a page title's aside that says either way ("{Oven or Slow
  Cooker}") is no version of its own, so such a page is listed "Close to
  yours" unread; "(Slow Cooker)" alone is a version, and read.
- e06: an ingredient you ask for, named on a page only inside something
  else ("peanut butter" for butter, "tomato paste" for tomatoes), is left
  to the model's judgement rather than marked missing.

## 62d — The confirm-page answers

Built when Roger answers pages 60 and 61; the orchestrator reads their
`answers` collections once he says he's done, and each change becomes a
phase here.

## Close-out

_(orchestrator)_
