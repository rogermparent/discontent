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

_(62b's worker)_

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
