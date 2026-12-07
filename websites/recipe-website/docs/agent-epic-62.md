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

_(62a's worker)_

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

_(62c's worker)_

## 62e — The online search's reads, musts and occasion words

From the qwen3.5:9b rerun of cases e, j and k on 2026-12-06 (61's Close-out): e 2/3, j 3/3, k 1/3, with SearXNG degraded. Three code misses:

- **Reads spent on close-to-yours or empty pages** (e): pages whose search titles hid the dish ("Ree's Pulled Pork Recipe") were read, turned out close to Roger's own, and used up `ONLINE_INSPECT_MAX`. Such a read gives its place back (bounded), and `titleDish` strips possessives, braces and filler so the check before reading catches them.
- **The model's word trusted for a must** (k): a croquette with no potato was held as meeting "potatoes" because of "serve with mashed potatoes". `checkedConstraints` checks a must's ingredient in code on every page with ingredient lines.
- **Occasion words counted as food** (k): "thanksgiving" let history and calendar pages through the junk filter. Holiday and occasion words join `NOT_FOOD_WORDS`, and the query leads with the dish.

**Tests:** unit tests with a stand-in search, fetch and model; three new cases in `curator-cases.json`.

### Results

_(62e's worker)_

## 62d — The confirm-page answers

Built when Roger answers pages 60 and 61; the orchestrator reads their
`answers` collections once he says he's done, and each change becomes a
phase here.

## Close-out

_(orchestrator)_
