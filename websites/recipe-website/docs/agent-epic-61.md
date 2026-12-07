# Epic 61 — Pick the model for imports and other AI tasks; Claude when the machine is busy

> **This is the durable source of truth for epic 61.** Read it, and
> `agent-epic-36.md` (local-model imports), `agent-epic-37.md` (jobs, the
> GPU queue and the placement check), `agent-epic-38.md` (38g, the Claude
> API) and `agent-epic-58.md` (58h, a Claude run never loads a local
> model), before touching which model an AI task reads with
> (`controller/llm/aiModels.ts`, `modelChoice.ts`, `importModelSetting.ts`),
> the import jobs' `model.choose` step (`controller/jobs/kinds.ts`) or a
> Claude call's cost on its job (`controller/jobs/claudeUsage.ts`). The
> orchestrator updates the roadmap **Status** column and the **Now** line.
> Workers add their phase's **Results** and **Traps** under their own
> headings, with decision amendments numbered by phase letter (`Da1`,
> `Db1`).

Status vocabulary: ✅ done · 🟡 next / in progress · ⏸️ deferred · ⤴️ superseded · 📝 proposed.

**Now:** code closed 2026-12-05 (main `b6d32f96`; 61a #1, 61b #2); the real check ran 2026-12-06 (Claude import, Ask on Claude, cases e/j/k 6/9 → 62c, 62e); Auto under a running transcription is owed.

## Context

Roger, 2026-12-04: "Seems like I can't pick a model / ai to use for recipe
import when I could benefit from outsourcing to claude when the system is
overloaded."

His answers:

| Question   | Answer                                                                                                                                              |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| When       | "Pick + auto when busy": a picker per import (Local / Claude), and a default **Auto** that goes to Claude when the GPU is busy rather than waiting. |
| Where      | The import form; CLI and MCP; a Settings default; other AI tasks too (fill gaps, Add nutrition, step uses, Edit with AI, Tidy and the like — 61b).  |
| Busy means | The transcription session holding the GPU, the model landing on the CPU, or the GPU queue's wait passing about 30 s → Claude. Otherwise local.      |

Before 61a every import read with one model, the environment's
(`RECIPE_LLM_*`, epic 36's D1); imports never read
`RECIPE_LLM_CLAUDE_API_KEY`, the key Edit with AI, the curator and Tidy
use for Claude beside a local model. Each of those kept its own list of
models.

## Roadmap

| Phase      | Branch                   | Size | Status                                                       | What                                                                                                                                       |
| ---------- | ------------------------ | ---- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| 61a        | `agent/61a-import-model` | M–L  | ✅                                                           | One model registry (`aiModels`, `modelFor`), Auto's busy look in code, Settings' default, and every import (form, CLI, HTTP, MCP) on it.   |
| 61b        | `agent/61b-task-models`  | M    | ✅                                                           | The other AI tasks on the same registry and one "other AI tasks" default; the pickers that exist move onto the shared list.                |
| real check | —                        | ✅   | 📝 Auto with transcription running is owed (62's Close-out). | After the merges: one import on Claude and one on Auto with the GPU held (never paused), Claude ≤ $0.20; the import cases (e, j, k) rerun. |
| close-out  | —                        | —    | 📝                                                           | Doc, CLAUDE.md, memory, the confirm page.                                                                                                  |

Order: **61a** → **61b** → the workstation update and the real check →
the close-out.

## Decisions

- **D1 — every model-made change stays marked and approved before Save**
  (Roger, 2026-10-22). Which model read it changes nothing about that.
- **D2 — Auto never pauses or waits on the transcription lane.** It routes
  around it: a busy GPU sends the reading to Claude, or — with no Claude
  key — to the local model as before, saying so. Nothing in 61 starts,
  stops or signals another process.
- **D3 — no new MCP tool** (59 / 45 stay): `model` is an optional argument
  on the tools that import.

## 61a — One model registry, Auto, and imports

### Results

Branch `agent/61a-import-model`. No new MCP tool (59 / 45), no new job
kind, no `indexVersion` change, no content-repo write.

**What landed** (paths under `websites/recipe-website/editor/`):

- **The names** — `controller/llm/modelChoice.ts`, import-free as
  `mode.ts` is: `MODEL_CHOICES` (`auto | local | claude`),
  `DEFAULT_MODEL_CHOICE` (`auto`), `AUTO_BUSY_WAIT_MS = 30_000`. `llm`
  (`auto | force | off`) still says **whether** a model reads; `model`
  says **which**.
- **The registry** — `controller/llm/aiModels.ts`:
  - `aiModels(env)`: `local` (the environment's model, unless it is the
    Claude API) and `claude` (the editor's own Claude on the Pi, else
    `RECIPE_LLM_CLAUDE_API_KEY`'s beside a local model —
    `claudeApiConfig` in `client.ts`), each with an id, a label, whether it
    is there and why not. `publicAiModels` is the same with no config and
    no key, for a page.
  - `gpuBusy(config)` — Auto's look, in code, with no model call (Da2):
    a transcription process running (`/proc`, stopped ones left out), VRAM
    held besides Ollama's own past 2 GiB (`readVram` and `/api/ps`, as
    `drive.sh gpu` judges it), the model loaded partly on the CPU
    (`/api/ps`, the placement check's reading), or the `gpu` slot's
    estimated wait past 30 s (`queueSnapshot`, `estimatedGpuWaitMs`).
  - `modelFor(task, choice)` and `chooseModel` (one `model.choose` step:
    the choice, where it came from, the model used, `why` and a
    sentence). A curator run on Claude reads with its Claude first (58h);
    the Pi's Auto is Claude; Auto with no Claude key stays local and says
    so.
- **The job** — `controller/jobs/kinds.ts`: `importModelAsk(spec)` names
  the import kinds (`import-url`, `import-text`, `import-photo`, `inspect`,
  `import-list`, the three `form-*`, and `linked-scan` at Settings'
  default) and `withImportModel` decides once at the job's start, then runs
  it inside `withChosenModel` (`agentContext.ts`): `importLlmConfig` and
  `visionConfig` answer the chosen model for the whole job — the reading,
  a split, the reading cache's key, a video's comment fetch, a photo's
  transcription. Both `startSpec` and `runSpecInline` (the curator's
  tools) go through it. `llm: "off"` chooses nothing.
- **Settings › Tools › "AI model for imports"** — `ImportModelSetting.tsx`,
  `importModelActions.ts`, `controller/llm/importModelSetting.ts`: Auto /
  Local / Claude in editor settings (`importModel`, never the content
  repository), validated on the server (one of the three, and Local or
  Claude only when set up here); a model that is not set up shows
  disabled with why. Under it, the Claude spend line (Da6).
- **The form** — `src/ai/AiModelChoice.tsx` (shared with Settings) in
  `new-recipe/form.tsx`: "Read with" — Auto / Local / Claude, native radios
  named `model`, defaulting from Settings — for a link, text and photos,
  beside "Re-read with AI"; its hint says how the two read together ("This
  says which model reads; “Re-read with AI” says whether one reads a page
  that has recipe data"). Hidden when no model is set up at all. The
  form's hints name the model the choice reads with, the receipt the model
  that did.
- **CLI** — `--model auto|local|claude` on `import` (every kind),
  `inspect` and `import-list`; `RECIPE_GPU_BUSY_PROCESSES` read from
  `editor/.env` too, and in `--help`.
- **HTTP / MCP** — an optional, strict `model` on `/api/import` (every
  kind), `/api/inspect`, `/api/import-list`, `recipe_import`,
  `page_inspect` and `recipe_import_list`, with the descriptions saying it.
  The local model's condensed view leaves `model` out and refuses it sent
  anyway (Da4).
- **Photo on Claude** — Claude reads the photos itself, fitted by
  `photoLimits`' Claude rule (1568 px, ~1.15 MP); before a job, photo
  import is on with a local vision model or Claude (`photoReader`).
- **Cost** — each Claude `chatJson` / `chatText` call puts
  `costEstimateUsd` on its step (as a curator turn does) and adds to its
  job's `meta.claude` (calls, tokens in and out, the estimate). The import
  panel says "Claude: N tokens in, M out · about $x"; a job's page shows
  "read with Claude (…)" in its header and the cost in "For the curious";
  `/jobs`' tile counts imports' Claude beside curator runs ("on Claude, N
  jobs").

**Gates.** None run locally: MemAvailable was ~3.4–3.9 GB, under the
contract's 6 GB, so CI is the gate. A `tsx` check of `modelFor` over the
matrix (free, transcription, VRAM, CPU, long and short queue, the Pi, no
key, explicit and Settings choices, a photo with no local vision model)
answered as `aiModels.test.ts` expects.

**Tests** (never a real model; stand-ins as `gramsModel.ts`'s are):

- `test/aiModels.test.ts` — the registry (local, both, the Pi, none, the
  browser's copy carries no key); `gpuBusy` per cause, a stopped
  transcription, a remote model (no GPU read), throwing probes;
  `estimatedGpuWaitMs`; `modelFor` free / held / CPU / long wait / no key /
  the Pi / no local / explicit and Settings choices / a photo / a Claude
  run; the `model.choose` step; `importLlmConfig` and `visionConfig` inside
  a job.
- `test/importModel.test.ts` — `runSpec` of the form's pasted-text import
  with a stand-in Ollama and a stand-in Messages API: `model: claude`
  (the step, the cost on the step and on `meta.claude`, no key anywhere),
  `model: local`, Settings' Auto (GPU free → local), Auto with a
  transcription running (→ Claude), Settings' Local, an explicit Claude
  with no key (usage, no call), no model at all (no step); Settings' read,
  write and Save action; `model` on the import body, `import-list`'s
  options, the CLI, the three MCP tools (59 tools still), the local view,
  and `/api/inspect`.
- `test/aiModelChoice.test.tsx` — the control in jsdom: three radios under
  one name, Claude disabled with its why as the description, Auto's words
  here, a form posting `model`, the Pi.
- `playwright/tests/import-model.spec.ts` — with a loopback stand-in: the
  form's "Read with" (Auto by default, Claude off with why, axe), a text
  import read with Local and its `model.choose` step in the panel;
  Settings › Tools' card (Claude off, Save, the spend line, axe) and the
  form starting from the saved default.

**Review fixes** (after the orchestrator's review, before push):

- **Claude cost counted once.** A curator run's own plan, judge and
  classify calls went through `chatJson` → `callClaude`, so they landed in
  the run's `usage` **and** its `meta.claude`, and `/jobs` (`boardJob`,
  which adds the two) counted them twice. `ChatJsonRequest.countedByRun`
  now marks a call its caller counts itself: `IntentRun` passes it on every
  call (its `json` and the judge), `settleIntent`'s classify call too, and
  `callClaude` leaves such a call out of `meta.claude`. An import inside
  the run passes nothing and counts there as any import does.
  `jobs/claudeUsage.ts`' note now says which calls land where.
- **The notes selector follows the job's model (D2).** `notesModels` —
  reached from `withPageNotes` in every URL import — still asked
  `editModels().local` first, so Auto → Claude with the GPU busy loaded
  qwen on that GPU to learn a site's notes selector. Inside an import job
  it now asks only the chosen Claude, none for `none`, and keeps 47i's
  local-then-Claude order for Local.
- **An unanswered `/api/ps` is not busy (Da2).** With Ollama not
  answering, its own model's VRAM counted as another program's, so a
  loaded model read as "busy". The VRAM rule is now skipped when an
  Ollama `/api/ps` does not answer.
- **Photo mode with no local vision model.** "Read with" took a `vision`
  flag (the page's `localVision`): Local is off in Photo mode, saying why
  ("no local vision model here to read photos"), a Local choice reads and
  posts as Auto, and Auto's line says Claude reads the photos — instead of
  the job failing as `usage`.
- **The Pi's `RECIPE_LLM_VISION_MODEL`.** When the job's chosen Claude is
  the environment's own (`RECIPE_LLM_API=anthropic`), `visionConfig` reads
  on to `RECIPE_LLM_VISION_MODEL` as before 61a; a Claude beside a local
  model reads photos with its own model.
- **Audit: model calls inside an import job.** Every one now reads with
  the job's chosen model: the extraction (`importLlmConfig`), a
  several-recipe split and its one-dish question (handed the reading's
  config), the photo transcription (`visionConfig`), the reading cache's
  key and a video's comment fetch (`importLlmConfig`), and the notes
  selector (fixed above). Linked recipes and a roundup's items are imports
  in the same job. Fill gaps, step uses, grams, Add nutrition, look for
  alternatives, Edit with AI and the shopping tasks are not reached from
  an import (their own jobs, 61b's); the batch picker's commit note only
  names the reader.

New tests: `importModel.test.ts` (a Claude run's classify and plan calls
in its `usage`, its import on `meta.claude`, `/jobs` adding each once),
`aiModels.test.ts` (the notes selector's models per choice; `/api/ps`
unanswered or throwing → the VRAM rule not asked; the Pi's vision model),
`aiModelChoice.test.tsx` (Photo mode with and without a local vision
model). No Playwright line: the suite sets no Claude key, so Photo mode
with Claude and no local vision model can't be shown there (Da8).

### Decisions

- **Da1 — decided once per job, at its start.** One `model.choose` step,
  then the whole job reads with that model: a roundup's items, a
  several-recipe split, the kept reading's key. One model per reading
  keeps the grounding and the cache honest and the cost predictable; a
  GPU that frees or fills mid-job is not looked at again.
- **Da2 — the busy rules, in order**, each from what exists:
  1. a process named in `RECIPE_GPU_BUSY_PROCESSES` (default
     `parakeet-cli`, what `drive.sh gpu` looks for) running — a stopped
     (paused) one does not count;
  2. VRAM besides Ollama's own loaded models ≥ 2 GiB (`drive.sh gpu`'s
     2048 MiB, 53f);
  3. the model loaded with `size_vram < size` (the placement check's
     reading, 37b);
  4. the `gpu` slot's estimated wait > 30 s: what is left of the holder's
     call (reckoned 30 s, at least 5 s) plus 30 s per waiter ahead — not
     asked when this context already holds the slot.

  1–3 only for a model on this machine (a loopback URL), as 40a's VRAM
  reading is; the queue whatever the host. A probe that fails is "not
  busy" — and when Ollama's `/api/ps` does not answer, rule 2 is not
  asked at all (its own model's VRAM is unknown).

- **Da3 — explicit is strict, Settings falls back.** A `model` the request
  names that this editor can't use (Claude with no key, Local on the Pi, a
  photo with no local vision model) fails the job as `usage`, before any
  model call. A Settings choice whose model has gone since it was saved
  falls back to Auto's rule, and the step's reason says so ("Settings say
  Claude, but …"). Settings refuses to save a choice that is not set up.
- **Da4 — the curator.** A Claude run's imports stay on Claude (58h's
  rule, checked first in `modelFor`). A local run's imports follow
  Settings' default — Auto, so a busy GPU sends them to Claude too. qwen's
  tool view leaves `model` out and refuses it, so the model never picks.
  The $1 cap (46d) is the loop's own turns: a local run's Claude imports
  are **not** counted against it — each is on its job step and the run's
  `meta.claude`; a page reading on Sonnet 5 is about $0.005–0.03, so a run
  of six imports stays under ~$0.20.
- **Da5 — nothing set up, nothing chosen.** With no local model and no
  Claude, and no `model` asked, an import runs as before 61a — no step —
  and the form shows no control: CI, the visual baselines and a bare
  checkout see nothing new.
- **Da6 — the spend line is the kept jobs, not a calendar month.** The jobs
  store keeps 14 days and at most 300 jobs (`JOB_RETENTION_*`), so a
  month's spend is not there to add up; Settings says "the jobs kept here
  (the last 14 days)" — every `meta.claude` and every curator run's
  `usage`, the same sum as `/jobs`' tile. A month would need a ledger of
  its own (Roger to confirm).
- **Da7 — one Claude config.** `claudeApiConfig` (`client.ts`) is the Claude
  beside a local model, or the Pi's; `editModels`, `curatorModels` and
  `tidyModels` still build their own (61b moves them).
- **Da8 — the Claude path is tested in vitest, not the browser.** The suite
  sets no Claude key (T18's rule) and 38g's stand-in is the Ollama shape;
  `importModel.test.ts` stands in the Messages API.

### Traps

- **Ta1 — never this machine's processes from a test.** Auto reads
  `/proc`; `RECIPE_PROC_DIR` points it elsewhere, set in
  `test/setupTests.js` and `playwright.config.ts`'s server env, as
  `RECIPE_DRM_DIR` is for the VRAM counters.
- **Ta2 — a step's strings over 200 characters are hashed** (37-D2's
  redaction): `modelFor`'s reasons are capped at 190.
- **Ta3 — the settings file is `resolve("settings")` from the process's
  cwd.** The editor and the CLI (`pnpm recipes` runs from `editor/`) share
  it; a test that names no `SETTINGS_DIRECTORY` reads none and gets Auto.
- **Ta4 — Auto asks the model server first.** Before the `gpu` line, Auto
  reads Ollama's `/api/ps` on a loopback model (`gpuBusy`), so a stand-in
  server that counts every request sees one before the chat call — count
  `/api/chat` only (`queue.test.ts`' Ctrl-C test). That fetch is on the
  editor's own model server, so `aiModels.ts` joins `urlGuard.test.ts`'
  list of files that call `fetch` directly.

### Roger to confirm

- **a01** — Auto is decided once per import job, at its start (Da1), not
  before each model call.
- **a02** — Busy is the four rules of Da2, with 2 GiB of others' VRAM and
  30 s a call for the queue estimate; the transcription process watched is
  `parakeet-cli` (`RECIPE_GPU_BUSY_PROCESSES` adds others).
- **a03** — A local curator run's Claude imports are not counted against
  its $1 cap (Da4).
- **a04** — The spend line covers the kept 14 days, not this month (Da6);
  say if a month's ledger is wanted.
- **a05** — A `model` the request names that can't be used is an error;
  Settings' choice that has gone falls back to Auto and says so (Da3).
- **a06** — `/jobs`' cost tile now reads "on Claude, N jobs" (curator runs
  and Claude imports) instead of "curator, N runs".
- **a07** — "Read with" shows for a link, text and photos, under the mode's
  own fields; hidden when no model is set up.
- **a08** — The "AI model for imports" card sits right after "Local model"
  in Settings › Tools.
- **a09** — Auto with no Claude key stays local, so the existing GPU
  acquire hook (if configured) may still pause the transcription lane, as
  before 61a.

### For 61b

The AI tasks still on their own model choice, to move onto `aiModels` /
`modelFor` and one "other AI tasks" default:

- fill gaps' estimate — `llm/estimateTimes.ts` (45b, via `fillRecipe`);
  `fill` also re-reads the source page with the environment's model, not
  the import default;
- step uses — `llm/suggestUses.ts`, `usesModelFor` (47g);
- Edit with AI — `llm/askEdit.ts`, `editModels` / `editModelFor` (47i: local
  first, Claude the fallback — Auto's meaning when the GPU is free);
- grams — `llm/gramsModel.ts` through `editModelFor` (51f);
- Add nutrition — `llm/nutritionModel.ts` through `editModelFor` (58b);
- shopping Tidy — `llm/shoppingTidy.ts`, `tidyModels` / `tidyConfigFor`
  (50b), and its `ModelPicker`;
- shopping merges — `llm/shoppingAsk.ts` (49b, `backend`);
- look for alternatives — `llm/detectChoices.ts` (46f);
- the notes selector — `llm/notesSelector.ts` (47j, its own Claude pick;
  inside an import job it already follows the job's choice, 61a review);
- Ask — `controller/ask/ask.ts` (43q);
- the curator's own list — `curatorModels` (`agent/job.ts`), and the judge
  (`llm/judge.ts`) on the run's model.

Their Claude configs (`editModels`, `curatorModels`, `tidyModels`,
`notesSelector`) are what `claudeApiConfig` now builds once. The photo
transcription already follows the import's choice (61a).

## 61b — The other AI tasks

### Results

Branch `agent/61b-task-models`. No new MCP tool (59 / 45), no new job
kind, no `indexVersion` change, no content-repo write.

**What landed** (paths under `websites/recipe-website/editor/`):

- **The tasks on the registry** — `AiTask` (`aiModels.ts`) is now
  `import`, `fill`, `uses`, `edit`, `grams`, `nutrition`,
  `alternatives`, `tidy`, `shopping` and `ask`. `modelsForTask(task)`
  is the registry with the task's own local model (Db3);
  `controller/llm/taskModel.ts` is the rest: `decideTaskModel` (the
  request's `model`, else Settings' default, through `modelFor` — one
  `model.choose` step in a job), `taskModelProblem` and `taskModelLabel`
  (the checks and the "asking …" words before a job starts) and
  `modelUsedOf`.
- **Once per job** (Db2) — `kinds.ts`' `taskModelAsk(spec)` names each
  task kind's task and choice, and `withTaskModel` (beside 61a's
  `withImportModel`, both behind `withSpecModel`) decides at the job's
  start and runs it inside `withChosenModel`. The task code reads the
  choice: `chosenEditModel()` (Edit with AI, step uses, grams, nutrition,
  the shopping asks), `taskLlmConfig()` (`client.ts`: fill's estimate and
  uses, alternatives) and Tidy's own reading in `runShoppingTidy`; fill's
  page re-read goes through `importLlmConfig`, which 61a already pointed
  at the chosen model. The job's result carries `modelUsed` (use, model,
  choice, from, why, reason; never a config or key).
- **Every `chatJson` / `chatText` caller, audited:**

  | Caller                                          | Task               | How it reads the model now                                |
  | ----------------------------------------------- | ------------------ | --------------------------------------------------------- |
  | `estimateTimes.ts` (fill's estimate)            | `fill`             | `taskLlmConfig()` in the fill job                         |
  | `fillRecipe` → `importFromUrl` (re-read)        | `fill`             | `importLlmConfig()` → the job's choice                    |
  | `suggestUses.ts` (fill's uses)                  | `fill`             | `taskLlmConfig()`; a local model still only when opted in |
  | `suggestUses.ts` via `runUses`                  | `uses`             | `chosenEditModel()`, Claude first (Db4)                   |
  | `askEdit.ts` `runEdit`                          | `edit`             | `chosenEditModel()`                                       |
  | `gramsModel.ts`                                 | `grams`            | the handler's `chosenEditModel()`                         |
  | `nutritionModel.ts`                             | `nutrition`        | the handler's `chosenEditModel()`                         |
  | `detectChoices.ts`                              | `alternatives`     | `taskLlmConfig()`                                         |
  | `shoppingTidy.ts`                               | `tidy`             | the job's choice (`tidyModelAsk` for its ids)             |
  | `shoppingAsk.ts`                                | `shopping`         | `chosenEditModel()`                                       |
  | `controller/ask/ask.ts`                         | `ask`              | the route's `decideTaskModel` (no job, Db6)               |
  | `notesSelector.ts`                              | (inside an import) | the job's choice (61a review); inside a fill, the fill's  |
  | `extractRecipe.ts`, `splitRecipes.ts`           | `import` (61a)     | `importLlmConfig()`                                       |
  | `vision.ts` (`chatText`)                        | `import` (61a)     | `visionConfig()`                                          |
  | `judge.ts`, intents `runner.ts`, `agent/job.ts` | the curator        | the run's own model (`curatorModelFor`) — unchanged (Db7) |

  The measuring scripts (`scripts/measure-*.ts`, `agent-measure.ts`)
  keep naming their model, as a measurement must.

- **One Claude config** (Da7 done) — `editModels`, `curatorModels`,
  `tidyModels` and so `notesSelector` take Claude from `claudeApiConfig`.
  The curator's picker (local / import / claude) is unchanged and reads
  it.
- **Settings › Tools › "AI model for other tasks"** — `taskModel` in
  editor settings beside `importModel`, read and written by
  `importModelSetting.ts` (`readTaskModelSetting`,
  `writeTaskModelSetting`, `taskModelProblem` — validated as imports'
  is), saved by `saveTaskModelAction`; the card is `ImportModelSetting`
  with `kind="task"` (test ids `task-model-*`), after "AI model for
  imports". No per-task settings (Db1).
- **The surfaces:**

  | Surface                   | Control                                                                                                                     | Says who answered                                       |
  | ------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
  | Edit with AI              | **Yes** — "Ask with" (`AiModelChoice`, from Settings) in place of "Use Claude", shown when both are here                    | the result line's "Read with … — why"; the job panel    |
  | Shopping Tidy             | **Yes** — `TidyModelChoice` (Auto / Local / Claude, a "Local model" select when Tidy has several) in place of `ModelPicker` | the run's model, its `model.choose` step on `/jobs`     |
  | Suggest step uses         | No (one button) — Settings, Claude first                                                                                    | the job panel's "Model: …" step                         |
  | Fill gaps from the source | No (one button beside the fill strip)                                                                                       | the job panel's "Model: …" step and reason              |
  | Add grams, Add nutrition  | No (one button in a crowded panel)                                                                                          | the status line: "… estimated by X. Read with … — why." |
  | Look for alternatives     | No (one button above the steps)                                                                                             | the status line, the same words                         |
  | Shopping merges' asks     | No (its "Use Claude" stays, an explicit Claude)                                                                             | the job                                                 |
  | Ask (⌘K, `/search`)       | No (a question box)                                                                                                         | `modelUsed` on `/api/ask`'s answer                      |

- **CLI** — `--model auto|local|claude` on `fill` and `revise` (`--claude`
  stays, as `--model claude`); `--with auto|local|claude` on `grams` and
  `nutrition`, whose `--model` already means "ask the model" (Db8);
  `shopping tidy` and `shopping ask` take `auto|local|claude` beside
  Tidy's named models. Each prints the "Read with … — why" line.
- **HTTP** — an optional, strict `model` on `/api/recipe/<slug>/fill`,
  `/edit` and `/api/ask`; `/grams` and `/nutrition`'s `model` takes `true`
  (Settings' default, as before) or `auto|local|claude`;
  `/api/shopping/tidy`'s `model` takes the three too, and the edit page's
  and shopping page's actions take `model`. MCP: none of these tasks has a
  tool, so nothing is new (59 / 45).
- **Cost** — every Claude call in these jobs lands on its step and the
  job's `meta.claude` (61a's `callClaude`), so Settings' spend line and
  `/jobs`' tile count them; Edit with AI and the shopping asks also keep
  their tokens and cost on the result. Ask (no job) keeps
  `promptTokens` on its answer, as before.

**Gates.** None run locally: MemAvailable was ~4.1–4.2 GB, under the
contract's 6 GB, so CI is the gate.

**Tests** (never a real model; stand-ins as 61a's are):

- `test/taskModel.test.ts` — `modelsForTask` per task; `decideTaskModel`
  for every task (Auto free / transcription running / no key), step uses
  Claude first and the local model only opted in or chosen, a named model
  strict with the task's words, Settings' Claude gone → fallback, nothing
  set up → no decision; `taskModelLabel`; `modelUsedOf` and
  `modelUsedWords`; Settings' field (read, write, refusals, the Save
  action); `runSpec` of grams, nutrition, Edit with AI (the edit model;
  a stored `backend: claude`), step uses, alternatives and a refused
  Claude, each with its `model.choose` step or `modelUsed`; and the seams
  (`taskModelAsk`, `tidyModelAsk`, `taskLlmConfig`, `chosenEditModel`).
- `test/taskModelChoice.test.tsx` — jsdom: Edit with AI's "Ask with"
  (from Settings, sends `model`, gone with one model), Tidy's control
  (Auto / Local / Claude, the "Local model" select, disabled while a run
  goes), `AiModelChoice`'s `disabled`.
- `gramsRoute.test.ts`, `nutritionRoute.test.ts` — the model check stands
  in (`taskModelProblem`); a named `model` reaches the job; `true` names
  none.
- Playwright — `shopping-tidy.spec.ts` reads the new control (Auto
  checked, Local on qwen3:8b, Claude off with why; the walkthrough's axe
  pass covers it); `import-model.spec.ts` adds Settings › Tools' "AI
  model for other tasks" (Auto, Claude off with why, Save, a reload,
  axe). Edit with AI's control needs both models, and the suite sets no
  Claude key (Da8), so it is jsdom's.

### Decisions

- **Db1 — one default for the other tasks, no per-task settings.** One
  card beside imports'. The pickers that existed moved onto
  `AiModelChoice` and start from it: Edit with AI's "Use Claude" and
  Tidy's model list. The shopping merges' "Use Claude" stays a plain
  explicit Claude (no room for three choices in its note box).
- **Db2 — once per job, as Da1.** Fill, step uses, Edit with AI, grams,
  nutrition, alternatives, Tidy and the shopping asks decide at the
  job's start, one `model.choose` step; a fill's re-read, estimate and
  uses all read with it.
- **Db3 — each task keeps its own local model.** Edit with AI, step uses,
  grams, nutrition and the shopping asks: `RECIPE_LLM_EDIT_MODEL` (else
  `RECIPE_LLM_MODEL`, 47i); fill, alternatives, Ask: `RECIPE_LLM_MODEL`;
  Tidy: `RECIPE_LLM_TIDY_MODEL`'s local model, or the one its "Local
  model" select names.
- **Db4 — step uses stay Claude first (47g Dg2).** Auto reads them with
  Claude wherever it is set up, with no look at the GPU, and with a local
  model only when `RECIPE_LLM_USES` opts it in. Local — named, or
  Settings' default — asks the local model, opted in or not; only Auto
  keeps the gate. The check before the job reads Settings' default the
  same way (`taskModelProblem`'s `settings`, from `editStartAction`), so
  the two never disagree (review fix). Inside a fill, uses read with the
  fill's choice, a local model still only when opted in (`--uses`).
- **Db5 — `backend` stays readable.** A stored or posted
  `backend: "claude"` is an explicit Claude; `backend: "local"` (47i's
  "the default") is Settings' default; `model` wins over both.
- **Db6 — Ask decides per request, with no job and no step.** It is no
  job (43q); `/api/ask` calls `decideTaskModel` and answers `modelUsed`.
  Auto's look is ~a `/api/ps` read on a loopback model. It comes before
  Ask's own timeout starts, so it is bounded on its own:
  `PLACEMENT_TIMEOUT_MS` (2 s) for `/api/ps`, and the request's `signal`
  (`decideTaskModel`'s `signal` → `modelFor` → `gpuBusy` →
  `probes.loaded`) — a dropped request stops waiting at once (review
  fix).
- **Db7 — the curator keeps its own model.** Its picker (local / import /
  claude) and its loop, plan, judge and classify calls stay on the run's
  model (58h); only its Claude config moved onto `claudeApiConfig`. A
  local run's imports follow 61a's Da4.
- **Db8 — `--with` on `grams` and `nutrition`.** Their `--model` is a
  flag that already means "ask the model" (51f, 58b) and the skills
  document it; `--with auto|local|claude` names the model and asks it.
  Their HTTP `model` takes `true` or a choice, so one field serves both.
- **Db10 — spending the Claude API needs a write token (review fix).**
  As `/grams` and `/nutrition` already have it: on `/api/ask`,
  `/api/recipe/<slug>/fill` and `/edit` (`claudeScopeRule`), a read
  token's `model: "claude"` (or `/edit`'s `claude: true`) is 403
  `forbidden`, and its Auto or Settings' default runs with Claude barred
  (`noClaude` on the ask and on the fill and edit specs; `withoutClaude`,
  `READ_ONLY_CLAUDE_WHY`) — the local model, busy GPU or not, or no model
  where there is none (a Claude-only editor: Ask falls back to its
  search, a fill reads the page only). A session and a write token are
  unchanged. Step uses' Claude first is barred too: a read token's fill
  reads uses only with an opted-in local model.
- **Db9 — Tidy's ids still work.** A run's `model` may be `auto`, `local`
  or `claude`, or one of Tidy's local models by name (a CLI run, a kept
  run's `choice`, a card's ask); a name is Local on that model. A run
  Settings started is marked `modelFrom: "settings"`, so its job reads
  Settings as a default (Da3), not strictly. A caller that hands its own
  list (`storedTidySpec`'s `configs`, the tests, a measurement) keeps
  50b's rule.

**Review fixes** (one commit after the review):

- **CI blocker** — `alternatives-model.spec.ts` asserted the look's status
  line exactly; the line now carries "Read with the local model
  (qwen3:8b) — …". Both assertions match the whole line with the reason
  as a wildcard (CI's "the GPU is free", a transcribing machine's busy
  words), plus a `toContainText` of the "Read with" part. Every other
  spec's status checks on these surfaces (grams, nutrition, fill, uses,
  Edit with AI, Tidy, Ask) were read: they use `toContainText`, or a line
  the "Read with" text is not in.
- **Scopes** — Db10: a read token can no longer reach Claude through
  `/fill`, `/edit` or `/api/ask` (tests in `taskModel.test.ts` and
  `ask.test.ts`).
- **Ask's probe** — Db6 corrected: the probe takes the request's signal
  (`ask.test.ts`' dropped-request test now also asserts it ends in under
  1.5 s, below `/api/ps`'s own 2 s bound; `taskModel.test.ts` pins the
  probe stopping with its caller).
- **Tidy's start** — `/shopping` resolves Settings' default on the server
  (`startingChoice` in `modelChoice.ts`) before handing it to the
  Walkthrough: a Settings Claude whose key has gone starts at Auto, as the
  control shows, instead of posting `model: "claude"` and failing.
- **Step uses** — Db4: the pre-job check and the job agree under a
  Settings Local.
- **Tests** — `taskModel.test.ts` points `RECIPE_DRM_DIR` at an empty dir
  as it does `RECIPE_PROC_DIR`.
- **CI** — three more, found by CI:
  - Step uses under Auto with their local model gated off now say
    `claude-first`, not `no-local`.
  - `taskModel.test.ts`' recipe is in its stored shape.
  - `edit-with-ai`'s second axe pass now scrolls the job panel into view
    first. The result's new "Read with …" line moves the box down, and the
    Accept click's scroll left the panel's "Job details" link half under
    the sticky header, which axe reads as a small target (WCAG 2.5.8). The
    first pass checks the same panel in full view and passes.

### Traps

- **Tb1 — the task jobs ask `/api/ps` too (Ta4).** Auto reads the model
  server before the first `/api/chat` in every task job now (and in
  `/api/ask`); a stand-in that counts requests counts `/api/chat` only. A
  stand-in that never answers `/api/ps` costs `PLACEMENT_TIMEOUT_MS`
  (2 s) before the call.
- **Tb2 — the routes' tests stand in `taskModelProblem`.** The suite has
  no model, so the pre-job check refuses; `gramsRoute.test.ts` and
  `nutritionRoute.test.ts` mock it as they mocked `editModelFor`.
- **Tb3 — `storedTidySpec` with no `configs` reads the environment.** It
  checks the choice on the registry (`process.env`), so a test that
  passes its own `env` to `tidyModels` must pass `configs` too, as the
  existing ones do.

### Roger to confirm

- **b01** — No per-task settings: one "AI model for other tasks" card;
  Edit with AI and Tidy pick per run (Db1).
- **b02** — Edit with AI's "Ask with" shows only where both the local
  model and Claude are set up; "Try with Claude" after a refusal stays.
- **b03** — Tidy's control is Auto / Local / Claude with a "Local model"
  select where `RECIPE_LLM_TIDY_MODELS` offers more than one;
  `RECIPE_LLM_TIDY_MODEL` now picks only which local model Local is —
  the default choice is Settings' (Db9).
- **b04** — Fill gaps, step uses, grams, nutrition, alternatives and Ask
  have no control of their own; they follow Settings and say who read
  ("Read with Claude (…) — GPU busy: …") in their status line or job
  panel.
- **b05** — Step uses stay Claude first under Auto (Db4), whatever the
  GPU.
- **b06** — `grams` and `nutrition` take `--with auto|local|claude`
  rather than changing what their `--model` means (Db8).
- **b07** — Ask looks at the GPU per question (Db6); with the GPU busy
  and a key, a question goes to Claude (slower than warm qwen, ~1–3 s).
- **b08** — The shopping merges' "Use Claude" stays a checkbox (an
  explicit Claude), not three choices.
- **b09** — A read-scoped API token never spends the Claude API on Ask,
  fill or Edit with AI (Db10). Before 61b a read token's fill asked Claude
  what each step uses, and on the Pi (Claude only) a read token's Ask was
  answered by Claude; both now read locally or not at all. A write token
  or a signed-in browser is unchanged.

## Close-out

Code closed 2026-12-05 (main `b6d32f96`). The repo was recreated on
2026-12-04 with its history rewritten, so these are its first PRs.

| PR  | What                                                                         |
| --- | ---------------------------------------------------------------------------- |
| #1  | 61a: pick the model for imports; Auto reads with Claude when the GPU is busy |
| #2  | 61b: the other AI tasks pick their model too                                 |

- **Reviews.** Each phase had a read-only review before it was pushed. A
  fresh finisher made the fixes:
  - **61a:**
    - Claude calls in a curator run were counted twice.
    - The notes selector inside an import loaded the local model while Auto
      had chosen Claude. That broke D2, and it was the only such leak in the
      import path.
    - An unanswered `/api/ps` read as busy.
    - Photo mode offered Local with no local vision model.
    - On the Pi, the vision model setting was ignored.
  - **61b:**
    - A Playwright spec matched the exact status text.
    - A read token could spend on Claude through Ask, fill and Edit with AI
      (Db10).
    - Ask's GPU probe ignored the request's signal.
    - Tidy's starting choice wasn't checked.
    - The pre-job check and the job disagreed on step uses.

### The real check (2026-12-06)

The workstation update ran on 2026-12-06 (`BUILT_FROM` `1b4fdf90`, `/api/health` 200), so the workstation runs 61a and 61b.

- **An import on Claude.** `recipes import https://sallysbakingaddiction.com/cranberry-spice-cookies/ --llm force --model claude --dry-run` against the workstation editor (a dry run: nothing written). Job `01M96XQ4NHZQ6AJ2HXRQ1TA6EP`: `model.choose` "choice claude · from request · use claude · model claude-sonnet-5 · reason Claude was chosen"; the reading 15/15 lines grounded in 11.3 s; 12,114 tokens in, 1,317 out, **$0.037** on the job. Half of that went to the linked follow-through, which sent two technique pages with no recipe data (room-temperature butter, …) to the model — picked up by 62a.
- **Auto with the GPU held by transcription: not run yet.** The transcription lane was held (paused) all day, so no transcription process ran to make the GPU busy. A read-only probe of `gpuBusy` while qwen3.5:9b (5.9 GB, 100% GPU) served the cases below said _not busy_ — Ollama's own models don't count as others' VRAM and the queue wait stayed under 30 s — so an Auto import then would have read locally beside it (picked up by 62b's fit check). The Auto check runs when transcription next runs and is recorded in epic 62's Close-out.
- **Ask on Claude** (backlog "Ask over the Claude API is untried"): three questions, `model: "claude"`, about 2,000 prompt tokens each, no write:

  | Question                                              | Answer                                      | Time  |
  | ----------------------------------------------------- | ------------------------------------------- | ----- |
  | christmas cookies with molasses                       | `tag:christmas-cookies ingredient:molasses` | 6.0 s |
  | something quick with chickpeas for a weeknight dinner | `ingredient:chickpeas tag:quick -tag:drink` | 4.3 s |
  | a smoky mezcal cocktail                               | `mezcal-margarita OR ingredient:mezcal`     | 3.2 s |

  The first two keep every word. The third is a miss: the search language's OR combines filters only, so the bare slug became required free text (slugs aren't indexed) and "smoky" was dropped; Ask's prompt says "OR and ( ) group alternatives" with no warning. Picked up by 62c.

- **The import cases on qwen3.5:9b** (a GPU window, scratch clone at content `f4f80a83`, `--intent auto --repeat 3`): **e 2/3 · 75 s, j 3/3 · 46 s, k 1/3 · 30 s (6/9)**. SearXNG ran degraded in every run (brave suspended, duckduckgo on a CAPTCHA; 8 results a search). The three misses are code misses that a weak search exposes, picked up by 62e:
  - e #3 (`01M96XZFXNDZ1AMFCAM4ZG1X2K`): 1 of 3 held — four of the six reads went to pages whose read name was close to Roger's own pulled pork (their search titles hid the dish: "Ree's Pulled Pork Recipe", "Best Pulled Pork {Oven or Slow Cooker}"), and the read cap ran out;
  - k #2 (`01M96Y6YEHZEB0WWCM0B0G7EDM`): held a croquette with no potato because the model's "meets potatoes" (from "serve with mashed potatoes") stood unchecked;
  - k #3 (`01M96Y81GXFMNRT5KF5WVW0CHA`): nothing held — "thanksgiving" counts as a food word, so history and calendar pages passed the junk filter and took four of the six reads.

Claude spend for the whole check: about $0.04 for the import plus three Ask calls (well under the $0.20 budget).

**Confirm page:** https://claude.ai/artifact/9M5P9PYCuaq3zD6GrmitDo (10
rows). Three of them ask a question:

- a month's Claude ledger instead of the 14 days kept;
- whether Auto with no key should never pause transcription;
- read tokens on the Pi's Ask.

**Roger's steps:** none required. The Pi deploy is his whenever he likes.
