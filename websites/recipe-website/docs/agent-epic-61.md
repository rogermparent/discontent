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

**Now:** 61a in review.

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

| Phase      | Branch                   | Size | Status | What                                                                                                                                       |
| ---------- | ------------------------ | ---- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| 61a        | `agent/61a-import-model` | M–L  | 🟡     | One model registry (`aiModels`, `modelFor`), Auto's busy look in code, Settings' default, and every import (form, CLI, HTTP, MCP) on it.   |
| 61b        | `agent/61b-task-models`  | M    | 📝     | The other AI tasks on the same registry and one "other AI tasks" default; the pickers that exist move onto the shared list.                |
| real check | —                        | —    | 📝     | After the merges: one import on Claude and one on Auto with the GPU held (never paused), Claude ≤ $0.20; the import cases (e, j, k) rerun. |
| close-out  | —                        | —    | 📝     | Doc, CLAUDE.md, memory, the confirm page.                                                                                                  |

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

## Close-out
