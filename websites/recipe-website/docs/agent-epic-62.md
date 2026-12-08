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

**Now:** code closed 2026-12-08 (main `a5c84647`, PRs #4–#21); the workstation runs it. Owed: the Auto import and a VRAM refusal while transcription holds the GPU; j, k and x rerun when search recovers; 62d waits for Roger's answers on pages 60 and 61.

## Context

Roger, 2026-12-06, picked all four proposals for the next epic:

| Pick                       | Where it comes from                                                                                                                                                                                                                     |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Linked recipes as a batch  | Epic 50's confirm page, f02: a recipe that links its components (a sauce, a dough) should offer them as a pick list and import the ticked ones as one job, as a roundup does, instead of up to five one by one inside the parent's job. |
| A VRAM check before a load | Backlog row "A local model load checks free VRAM first" (58h, Dh2): a load while another program holds the card lands on the CPU at ~1 tok/s and is only caught after the call or its 180 s timeout.                                    |
| Ask keeps its words        | Backlog row "Ask: a loose answer drops words": "christmas cookies with molasses" answered `/tags/christmas`, grounded, with the cookies and the molasses gone.                                                                          |
| The confirm-page answers   | Epic 60's page (https://claude.ai/artifact/R1UyYU6bjWNiAgwi8cxhpu) and epic 61's (https://claude.ai/artifact/9M5P9PYCuaq3zD6GrmitDo), unanswered on 2026-12-06. Each change becomes a phase; an all-OK means nothing to build.          |

## Roadmap

| Phase     | Branch                      | Size | Status | What                                                                                                                                                                                           |
| --------- | --------------------------- | ---- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 62a       | `agent/62a-linked-batch`    | M    | ✅     | A pick list of a parent's linked recipes, "already here" marked; the ticked ones import as one job (an `import-list` source checked against the parent's fetched links), with Stop and Resume. |
| 62b       | `agent/62b-vram-check`      | S–M  | ✅     | Before a local load, compare free VRAM with the model's expected size; refuse with a typed error so Auto re-decides to Claude and Local says why.                                              |
| 62c       | `agent/62c-ask-words`       | S–M  | ✅     | Ask's prompt keeps words no tag places as free text, and a code backstop turns a tag page that dropped them into a `search` with `tag:<slug> <words>`.                                         |
| 62d       | —                           | ?    | 📝     | Roger's answers on the epic 60 and 61 confirm pages, sized when he says he's done — waiting for Roger's answers.                                                                               |
| 62e       | `agent/62e-online-reads`    | S–M  | ✅     | The online search from the 61 rerun: reads that find a close-to-yours or empty page don't use up the cap, a must's ingredient is checked in code, occasion words aren't food; three new cases. |
| 62f       | `agent/62f-online-musts`    | S–M  | ✅     | From the second rerun: scratch-dough and subject-bound musts read from the lines, the best row per site.                                                                                       |
| 62g       | `agent/62g-followup-query`  | S    | ✅     | From the third rerun: a follow-up searches the dish, reads the homemade-dough page first, weighs set-aside twins again.                                                                        |
| 62h       | `agent/62h-linked-dough`    | S    | ✅     | Roger's f01: a page that names or links its homemade dough recipe meets a from-scratch must; `page_inspect` returns the page's linked recipes.                                                 |
| 62i       | `agent/62i-curator-claude`  | S–M  | ✅     | Roger's b04 note: "Continue with Claude" when a local curator run stops on a full GPU.                                                                                                         |
| 62j       | `agent/62j-set-quotas`      | M    | ✅     | Roger's takoyaki ask: a split count is quotas over the set; an equipment ask searches the pan's uses; "You have" by whole words; case y.                                                       |
| 62k       | `agent/62k-import-queue`    | S–M  | ✅     | Roger's ask: queue several held imports on /curator and walk away; Import all.                                                                                                                 |
| 62l       | `agent/62l-archive-roundup` | S–M  | ✅     | Roger's Cookie Palooza ask: a list page whose SEO names one recipe is read by its post cards; page by page.                                                                                    |
| 62m       | `agent/62m-multi-import`    | M    | ✅     | Roger's ask: `/import/batch` — paste links, they import in turn on the server, the list flags what needs you; `import-list --links`.                                                           |
| 62n       | `agent/62n-fill-groups`     | M    | ✅     | Roger's ask: Add groups from the source on the create page after an import and on the edit page.                                                                                               |
| close-out | —                           | —    | ✅     | Workstation update, the w03 rerun if 62b touched the curator's model path, the manual checks, doc, CLAUDE.md, memory, a confirm page for real choices only.                                    |

Order: **62b** ∥ **62c** → **62a** ∥ **62e** → **62f** → **62g** (each from a w03 rerun) → the close-out; **62d** when Roger answers.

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

## 62f — Musts the judge vouched for, the best row per site

From the w03 rerun on qwen3.5:9b after 62b and 62e (2026-12-06, SearXNG
badly degraded: Brave, DuckDuckGo and Google CSE down, Bing reading the
first word only): e 3/3, j 3/3, k2 3/3, k 0/3, v 0/3, x 0/3. None was a
62b or 62e regression; v and x were musts the code took on the judge's
word, and one page a site kept the site's first row.

### Results

Branch `agent/62f-online-musts`. Code in `online.ts`, `onlineSearch.ts`
and `wishes.ts`; tests in `test/curatorOnlineMusts.test.ts`. No new case:
v and x are the cases (and k when search is up).

**What changed**

- **A dough made from scratch is read from the lines (Df1).** Case v's
  three runs held carlsbadcravings' Pepperoni Pizza Pinwheels, whose first
  line is "13 oz. pkg. refrigerated pizza dough", as meeting "makes the
  pizza dough from scratch" and "no store-bought dough" — `meetsOf` kept
  the judge's yes for any must that isn't a one-word ingredient, and a
  negated must was never checked. `scratchDoughConstraint` reads such a
  must (a dough, crust or pastry word with "from scratch", "homemade",
  "its own", "make(s) the … dough", or negated with "store-bought",
  "refrigerated", "frozen", "canned", "tube", "premade", "as an
  ingredient"); `scratchDoughVerdict` says **lacks** when a line names a
  bought dough, crust, puff pastry sheet, crescent rolls, pie shell or
  biscuits (refrigerated, store-bought, frozen, canned, a can or tube, a
  package or "pkg", premade, ready-made, Pillsbury) and, for a risen dough
  (the must or the subject names pizza, bread, focaccia, calzone,
  stromboli, flatbread, naan, pita, bagel, pretzel, brioche or yeast),
  when no line names yeast, baking powder, self-rising flour or a
  sourdough starter; **uses** when that leavening is there and no line
  buys the dough; **unsure** otherwise.
- **The subject's own food is a must when the ask binds it (Df2).** "Find
  3 recipes … that use leftover chili as an ingredient, like chili mac,
  chili-stuffed baked potatoes or Frito pie": the read made wishes only of
  the three examples (all nice), so nothing held a pick to the chili.
  `subjectBoundMust` (wishes.ts) adds "uses <it>" as a must, by the ask,
  for each item 60b's `boundLists` reads that is one thing (not a choice),
  not about the set, whose words are all the subject's, and that no wish
  names already ("leftover chili" here; "potatoes" when the read folds
  them into the subject, as k2's did: "Thanksgiving potato croquettes").
  `readAsk` appends it to the constraints, so it is a chip, a lettered
  constraint for the judge, and a wish every proposal meets (57e's
  `fitsWishes`).
- **Chili as an ingredient is read from the lines (Df2).** "chili" is one of
  `CATEGORY_WORDS` (a pepper), so `constraintIngredients` leaves it to the
  judge. `chiliConstraint` reads a must of chili the dish — leftover,
  cooked or canned, or the subject's own chili — and `chiliVerdict` says
  **uses** when a line names chili, chilli or chile as the dish ("3 cups
  leftover chili", "1 can chili with beans", "chili con carne"), never a
  pepper or a seasoning ("chili powder", "chili seasoning mix", "green
  chiles", "chili beans", a plural), **lacks** when none does, and reads
  no name ("The Best Chili Recipe" is a pot of chili). Taste of Home's
  Frito Pie (Ranch Style beans, enchilada sauce) and the Pioneer Woman's
  chili mac (chili powder) are "lacks".
- **One check for every must read in code.** `mustCheck` /
  `mustChecks` give a check per constraint — the one-word ingredient
  (`ingredientVerdict`, 53g/62e), the scratch dough, the chili — and the
  run uses them wherever it used `checkedConstraints`: what counts towards
  enough (`fitsChecks`), "The pages gave 1 of 3 that … meet “uses leftover
  chili”", the pick's `meetsOf` (an "unsure" keeps the judge's word, a
  "uses" adds the letter, a "lacks" drops it), `missesChecked`, the order
  of pages, and an unjudged page's `fitsWishes`.
- **A page that lacks a must is no twin (Df2).** `setAsideAlike` skips a
  kept page whose lines show it missing a must wish, so another page of
  its dish is read rather than set aside: in x's runs every other Frito
  pie was set aside as Taste of Home's twin.
- **One page a site: the row that names the ask's food (Df3).** In k2's
  run Food Network's "Good Eats Roast Turkey" took the site's one read
  and Ree's "Loaded Potato Croquettes", on the same results page, was
  never read. When two rows share a site, the one whose title names a
  food word of the ask (`titleNamesFood`: the subject's and each
  non-negated must's `foodWords`, other forms by `stemKey`) replaces one
  that names none; otherwise the first stays. Only rows not yet queued or
  read are replaced (`settled`).
- **Smalls (Df4).** `ingredientVerdict` (and the two new verdicts) say
  "unsure" when no line holds a letter (realcajunrecipes.com's croquettes
  parsed as eleven `"`); `junkUrl` drops sign-in and account pages — a
  host starting `login.`, `signin.`, `auth.`, `account(s).`,
  `myaccount.`, `sso.` or `secure.`, a path `/login`, `/signin`,
  `/sign-in`, `/signup`, `/register`, `/account(s)`, `/my-account`,
  `/auth`, `/oauth(2)` or `/sso`, and `microsoft.com`, `microsoftonline.com`
  and `live.com` in `JUNK_HOSTS` (k's first run read Microsoft twice).

**Decisions**

- **Df1** — a scratch-dough must is "lacks" on a bought dough's line
  (with its qualifier on that line) and, for a risen dough, on no
  leavening line; carlsbadcravings' next line, "OR 1 Recipe Homemade
  Pizza Dough", is a line of its own and rescues nothing (its dough is
  another recipe, with no yeast on this page). _Amended by Dh1 (62h):
  that line now meets the must._ The leavening rule is
  only for pizza, bread and their kin: a pie crust or pastry from scratch
  has none, so there only a bought line is read and the rest stays
  "unsure". "Sourdough starter" and "levain" count as leavening beside
  the scorer's yeast, baking powder and self-rising flour.
- **Df1-1** — a bought line that offers the page's own dough too ("1 lb
  pizza dough, store-bought or homemade", "… see recipe below") is
  "unsure", the judge's word, not "lacks": the page lets you make it. For
  a risen dough the leavening rule still reads the rest.
- **Df2** — the subject-bound must is added only when every word of the
  bound item is the subject's (after "as an ingredient"), so "croquettes
  with potatoes" read as "croquettes" is 60b's `askBoundMust` (unchanged)
  and "pinwheels with pizza dough" is not this. The chili check applies
  only when the must says leftover, cooked or canned, or the subject is
  chili: "noodles with chili" (a pepper) stays the judge's.
- **Df3** — a title naming a food word beats one naming none; between two
  that both do, or neither, the first stays (the brief's rule). In x's
  runs the Pioneer Woman's "Frito Chili Pie" and "Chili Mac and Cheese"
  both name chili, so the first still stays there; Df2 is what fixes x.

- **Df1-2 (review)** — when unsure, "unsure": never a false "lacks".
  A bought line's qualifier must sit within three words before the dough
  (`BOUGHT_LINE`; or a "bought" word — store-bought, refrigerated,
  frozen, premade — right after it: "1 lb pizza dough, store-bought"),
  what a line is for is struck first ("for (the|a) … crust", up to three
  words between), and a line naming a leavening is never a bought
  dough's: "1 (1/4 oz) package active dry yeast, for the pizza dough",
  "1 can pizza sauce, spread on the crust", "1 package pepperoni, for
  topping the crust" and "1 cup frozen butter, cubed, for a flaky crust"
  buy nothing. Leavening also counts a sourdough discard, RapidRise or
  quick-rise, a poolish, a biga, and "instant" standing alone (never
  "instant coffee"). A scratch must's bought word counts only when a
  negation governs it (within two words before it; six before "as an
  ingredient") and it is about a dough (one follows within three words
  with no "in", "on", "for" or "with" between, or the must says "from
  scratch" or "homemade"); a bought word no negation governs means the
  must is no scratch must at all: "uses store-bought pie crust, not
  homemade", "store-bought dough is fine, no need to make your own" and
  "no canned soup in the crust" leave the judge's word.
- **Df2-1 (review)** — chili: after a can, a cup, a jar or leftovers,
  "hot", "mild", "sweet" or "spicy" chili is the dish ("1 can Hormel hot
  chili"); "chili verde" is the dish unless a sauce or salsa follows; a
  counted chile with a knife's word after it ("1 large chile, seeded",
  "1 chili, chopped") is a pepper. `subjectBoundMust` takes a wish naming
  the food without leftover, cooked or canned as naming it ("uses chili"
  already names "leftover chili"), and binds nothing the ask rules out
  ("recipes with no chicken").
- **Df3-1 (review)** — the ask's food words for one page a site
  (`askFoodWords`) leave out how a dish is made: from, scratch, homemade,
  made, make, no, not, store, shop, bought, own, premade. The rule that a
  queued or read row is never replaced is `replacesSiteRow`, tested on
  its own.

**Tests.** `test/curatorOnlineMusts.test.ts` (13, and 11 more from the
review: each false "lacks" line and constraint it named, the leavening
words, chili's dish and pepper lines, `subjectBoundMust`'s twin and
negation, `askFoodWords`, and `replacesSiteRow`'s settled rule): the scratch-dough
reading on carlsbadcravings' lines and its counter-cases; chili on Taste
of Home's and the Pioneer Woman's lines; `subjectBoundMust` on x's and
k2's asks, a hedge, a choice; `titleNamesFood`; the smalls; and two
whole runs on a stand-in search and model — x (Taste of Home's Frito Pie
not held, the Frito pie it once set aside read and held, scored by case
x's runner) and k2 (Ree's croquettes read in place of the site's turkey,
"uses potatoes" a must, scored by case k2's).

**Gates run locally** (MemAvailable ≥ 6 GB, through `heavy.sh`):
`pnpm --filter recipe-editor typecheck` clean; vitest on the new file
(13/13) and the online, wishes, cases, intents, lines, auto-approve,
plan, result-card, chip, plan-remove/replace, search-fallback and Ask
files (701/701). The full suite and Playwright are CI's.

**Roger to confirm**

- f01: a "from scratch" dough ask leaves out a page whose ingredients buy
  the dough (refrigerated, a tube, a package) or, for pizza and bread,
  name no yeast, baking powder or self-rising flour — even when the page
  links a homemade-dough recipe on another line. **Changed by 62h**
  (Roger, 2026-12-07: "Linked homemade dough should count"): a line
  naming or linking the dough's own recipe meets the must (Dh1).
- f02: when an ask says "recipes that use leftover chili" (or "croquettes
  with potatoes" folded into the dish), that food becomes a must of its
  own, shown as a chip.
- f03: when a site appears twice in the search results, the row that
  names your dish is the one read.

## 62g — A follow-up keeps the dish's query; a twin weighed again

From the qwen3.5:9b rerun after 62f (2026-12-06, search healthy again):
e, j, k, k2, x 3/3; **v 0/3**. Case v's follow-up ("I'd like ones that
have you make the pizza dough, not ones that just have pizza dough as an
ingredient") read its wishes right and 62f's check rightly turned away the
three pages it read (crescent, tube, Pillsbury dough), so it held nothing.
Two causes, the same in all three runs (job `01M97BFFNC37W0FPFPQ4SD8M1D`
read in full):

- **The follow-up folded its wish words into the queries**: "pizza
  pinwheels recipe dough scratch", "pizza pinwheels dough scratch recipe"
  (and the same on Sally's). An engine reading the first word answered
  pizza chains (Marco's, Domino's, Pizza Hut, Jet's); six reads went to
  them, and the only pinwheel pages came from page 2 of that query.
- **A twin set aside before it was read**: in the first ask,
  butterwithasideofbread.com ("Pizza Pinwheels are made with homemade
  dough", its snippet) was set aside unread as Taste of Home's twin, with
  eleven other pinwheels; the follow-up, leaving out Taste of Home, never
  met it again.

### Results

Branch `agent/62g-followup-query`. Code in `online.ts` and
`onlineFollow.ts`; tests in `test/curatorOnlineMusts.test.ts`. No new
case: v is the case.

**What changed**

- **No word of how it is made in a query (Dg1).** `queryTerm` drops every
  `NOT_ASK_FOOD` word ("scratch", "homemade", "store-bought", "home-made":
  `howMadeWord`) and gives a dough made from scratch
  (`scratchDoughConstraint`) no modifier at all, so case v's follow-up
  searches "pizza pinwheels recipe" as the first ask did. A follow-up
  also asks that query's next results page up front (the first page's best
  were shown), its rows read after the first page's; `mustChecks` sorts
  what is read. The words pages say of a scratch must ("homemade dough",
  or crust or pastry as the must names it: `mustPageWords`) are one search
  for more — "pizza pinwheels homemade dough recipe" — after the subject's
  next page and before "best …", inside `ONLINE_MORE_SEARCHES`.
- **A snippet's hint orders the reads (Dg2).** With a scratch-dough must,
  `scratchSnippetVerdict` reads each search row's title and snippet: a row
  whose title names the subject and whose snippet says the dough is made
  ("made with homemade dough", "dough made from scratch", "make your own
  dough") is read first; one whose snippet names a bought one ("crescent
  dough", "crescent rolls", "store-bought", "refrigerated", "puff pastry",
  "Pillsbury", a tube) after the rest; both said, or neither, the search
  order (`readingOrder`'s `rank`, `byRank`; a search for more's rows too).
  Rows carry their snippet (`OnlineCandidate.snippet`, ≤ 300 characters).
- **The twins of a page shown come back (Dg3).** `onlineChain`
  gathers each online run's `alike` rows beside a page it showed
  (`twinsOf`; never one shown or left out) as `OnlineFollowUp.twins`. A
  follow-up that adds a wish of its own adds them as rows after its
  searches' rows (a row its search found again keeps its snippet), each
  through `consider`'s checks and the twin check against this run's kept
  pages.

**Decisions**

- **Dg1** — a scratch-dough must is never a query modifier, and no
  how-it's-made word is one; its page words are an extra search for more,
  never a replacement for the subject's query. "uses store-bought pie
  crust" (a bought crust asked for) searches "pie crust". A follow-up
  that adds a wish asks the subject's page 2 up front (when page 1 found
  anything): its first page's best were shown and may miss it. "2 more"
  spends no extra search.
- **Dg2** — both of the brief's fixes are taken. The snippet is a hint
  for the order, never a verdict: every page read is still judged on its
  lines (62f). A hint to read first needs the title to name every word of
  the subject, so a pizza chain's "dough made from scratch daily" never
  jumps the queue; a bought hint needs no title. Only a scratch-dough must
  orders by snippet; other musts keep the search order.
- **Dg3** — the twins come back only for a follow-up that adds a wish of
  its own (`addsWish`: one of its musts is among the read's `added`) —
  the sign that the page shown may miss it; we can't know without reading
  it. "2 more" adds none, so its twins of a shown page stay out (the
  distinct-dish rule as before). The first turn is unchanged: a twin is
  still set aside there. (`alike` lists pages a run read and set aside too, not only unread ones.) The snippet is not stored in `alike`, so
  a twin its follow-up's search does not find again has no hint (rank 0).

**Tests** (`test/curatorOnlineMusts.test.ts`, stand-in search, pages on
127.0.0.1 and a stand-in model): `queryTerm` on case v's musts and the
how-it's-made words, `mustPageWords`, `scratchSnippetVerdict` on the
rerun's five snippets, `readingOrder` with a rank, `twinsOf`; and three
runs of the ask and its follow-up — the follow-up searches "pizza
pinwheels recipe" and its page 2 (no "scratch", "homemade" only in the
one search for more), reads butterwithasideofbread's row first and holds
it (case v's scorer matched, the ask's pick as `earlier`); on a degraded
search that finds none of them, the first ask's twins are read (the
Recipe Critic's, whose lines buy the dough, left out; Butter with a Side
of Bread's held); a "2 more" follow-up reads no twin.

**Gates run locally** (MemAvailable ≥ 7 GB, through `heavy.sh`):
`pnpm --filter recipe-editor typecheck` clean; vitest on
`curatorOnlineMusts`, `curatorOnlineFollow`, `curatorIntents`,
`curatorOnlineSearch` (144/144) and `curatorOnlinePicks`,
`curatorOnlineReads`, `curatorAutoApprove`, `curatorCases`,
`curatorSearchFallback` (157/157). The full suite, the export `tsc` and
Playwright are CI's. A `tsx` check of `queryTerm`, `mustPageWords`,
`howMadeWord` and `scratchSnippetVerdict` on the rerun's rows gave the
values the tests pin.

**Review fixes**

- The "… homemade dough recipe" search for more runs on a follow-up only;
  a first ask's searches for more are as on main (page 2, then "best …").
- A follow-up asks page 2 up front only when it adds a wish of its own.
- The `twins` wording: `alike` lists pages set aside unread and pages read
  and set aside.
- `QUERY_FILLER` gains "your" and "own": "make your own tortillas"
  searches "tortillas", not "your tortillas".

**Roger to confirm**

- g01: a follow-up never puts "from scratch", "homemade" or
  "store-bought" in a web search; it searches the dish as your first ask
  did (and the next page of results), then "… homemade dough" as one
  search for more.
- g02: a search result whose snippet says it makes its dough is read
  first, and one that names crescent rolls, store-bought dough or puff
  pastry is read last.
- g03: a follow-up that adds a wish (not "2 more") looks again at the
  pages the first search set aside as the same dish as the one it showed.
- g04: If the person approves the first ask's pick before the follow-up,
  every same-named twin is dropped as close to their recipe (57d), so Dg3
  only helps when the pick wasn't saved.
- Open: a follow-up keeps the one-dish-once rule, so case v's follow-up
  holds one pizza pinwheel even when three pages make their own dough.

## 62h — A linked homemade dough counts as making the dough

Roger's answer on the 62 confirm page, f01 (2026-12-07): **Change —
"Linked homemade dough should count."** Under Df1 a "from scratch" dough
must left out carlsbadcravings' Pepperoni Pizza Pinwheels (case v), whose
lines are "13 oz. pkg. refrigerated pizza dough" and "OR 1 Recipe
Homemade Pizza Dough (prepared through step 4\*)" — a line that links
Carlsbad's own dough recipe.

### Results

Branch `agent/62h-linked-dough`. Code in `online.ts` (the check),
`inspect.ts` (the links on a read) and `agentMeasure.ts` (the scorer);
tests in `test/curatorOnlineMusts.test.ts` and `test/curatorCases.test.ts`.
No new case: v is the case, with `orRecipeOf` added.

**What changed**

- **A line naming the dough's own recipe makes the dough (Dh1).**
  `scratchDoughVerdict` says **uses** first when a line names a homemade
  dough, crust or pastry recipe (`doughRecipeLine`), whatever else the
  lines buy and with no leavening on the page (the dough's recipe has it).
  The line's item — up to its first comma, parenthesis, colon, dash or
  "for" / "to", with 62f's "for the … dough" struck — must name a dough,
  crust, pastry or pie shell, and the line must name a recipe for it
  (`DOUGH_RECIPE`: "1 Recipe Homemade Pizza Dough", "1 recipe for pie
  crust", "my pizza dough recipe", "(recipe linked)", "(see recipe
  below)", "or use my homemade pie crust recipe"; never "this recipe" or
  "see recipe notes"), link one (Dh2), or, on a line that buys no dough,
  call it one's own or homemade (`OWN_DOUGH_NAMED`: "1 batch of my pizza
  dough", "Homemade Pie Crust", "from-scratch pizza dough"). So
  carlsbadcravings' lines meet both of case v's musts ("makes the pizza
  dough from scratch", "no store-bought dough"), and "1 Recipe Homemade
  Pizza Dough" meets them with no link. A page that only buys its dough
  still lacks them; "1 lb pizza dough, store-bought or homemade" and "1
  refrigerated pie crust (or homemade)" stay Df1-1's "unsure".
- **A read carries its lines' links (Dh2).** `page_inspect` (`inspectUrl`)
  now returns `linked`: the page's linked recipes as an import finds them
  (50e's `findLinkedRecipes`, through `withLinkedLinks`), each with the
  ingredient line it sits on. The online plan puts them on its reads
  (`draftLineLinks`: `OnlineCandidate.links`, `CheckedPage.links`), and a
  link on a dough line whose words or address name a dough, crust or
  pastry and nothing bought counts as that dough's recipe — Sally's pecan
  pie's "1 unbaked Flaky Pie Crust (what I used) or All Butter Pie Crust\*",
  linked to `/baking-basics-homemade-buttery-flaky-pie-crust/`, meets
  "homemade pie crust" (without the link: "unsure"); a bare "1 lb pizza
  dough" linked to the site's dough recipe meets case v's musts. A link
  written into a line ("[Homemade Pie Crust](…)") counts too. The local
  model's view of `page_inspect` keeps `linked` (the online plan reads
  that view on a qwen run).
- **The scorer agrees (case v).** New-imports cases take `orRecipeOf`
  (only with `mustUse`): an import meets `mustUse` too when a line names a
  recipe of one of those words (`linesNameRecipeOf`: with "recipe", a
  link written into the line whose words or address name it — a dry run's
  followed link, "[Easy Pizza Dough](/recipe/easy-pizza-dough)" — or
  "my", "our" or "homemade" before it on a line that buys nothing). Case
  v has `orRecipeOf: ["dough", "crust"]`; its miss note reads "…, nor a
  recipe of its “dough” or “crust”". Its `good` text and second
  `unscored` line say so. The scorer's rule is its own, not the curator's
  code.

**Decisions**

- **Dh1 (Roger, f01; amends Df1)** — a line that names or links the
  dough's own recipe meets a scratch-dough must, beside a bought
  alternative on another line or the same one, and stands in for the
  leavening rule. A bare "or homemade" with no recipe, link, "my" or
  "our" on a line that buys the dough is still Df1-1's choice ("unsure",
  the judge's word): the page names no dough to make. "Homemade" counts
  only before the dough ("homemade pizza dough"), never after it ("pizza
  dough, homemade or store-bought"), and only on a line that buys none.
- **Dh2** — the links come from `page_inspect` itself (the reading's lines
  are plain text), so every surface's inspect result gains `linked` when
  the page links a recipe; nothing else in the result changes, and it
  costs one more parse of the page's HTML. A link to a page whose words
  or address name something bought ("best-store-bought-pizza-dough") is
  no recipe of the dough.

**Review fixes** (the orchestrator's review of `b876e7fa`):

- **Dh1-1 — a link on a line that buys its dough is not its recipe.**
  On a line that buys it (`BOUGHT_LINE`, which now also reads a "box"
  before the dough and a "mix" after it: "1 package Bob's Red Mill …
  Pizza Crust Mix", "1 box pizza crust mix"), a link alone never counts:
  the line also needs `DOUGH_RECIPE` wording or "see recipe" beside the
  link. A link to a product's page (`/products/`, `/items/`, `/p/<id>`
  (Dh1-5), `/shop/`, a `shop.` or `store.` host) never counts on any line, and a
  link's bought words are whole words now ("youtube" holds no tube). So
  "1 Pillsbury refrigerated pie crust" linked to pillsbury.com's
  `/products/pie-crust`, the crust mix linked to its product page and "1
  lb store-bought pizza dough" linked to a `/pizza-dough/` post all lack;
  carlsbadcravings' "OR 1 Recipe Homemade Pizza Dough" and Sally's linked
  "Flaky Pie Crust" still make it.
- **Dh1-2 — "see recipe" on a bought line.** `DOUGH_RECIPE`'s "see / use
  / try / follow … recipe" now needs "my" or "our" ("see my recipe");
  a bare "see recipe" / "use the recipe" (`DOUGH_RECIPE_WEAK`) counts on
  a line that buys no dough, or on a bought line only beside a dough
  link that passes Dh1-1. "1 deep dish pie shell, frozen (see recipe)" is
  no longer "uses" (it stays 62f's "unsure", the judge's); "(see my
  recipe)" and "(recipe below)" still are.
- **Dh1-3 — the scorer is no looser than the curator.** Case v's
  `linesNameRecipeOf`, still written on its own: "recipe" must sit by the
  dough word ("pizza dough recipe", "dough (recipe linked)", "recipe for
  pie crust", "1 Recipe Homemade Pizza Dough"), never "recipe adapted
  from …", "recipe on box" or "recipe notes"; what a line is for is
  struck first ("plus more for the pizza dough recipe"). On a line with a
  bought word (tube, can, refrigerated, box, mix, package/pkg,
  store-bought, frozen, premade, …) only an "or" alternative that buys
  nothing and names the recipe counts ("… OR 1 Recipe Homemade Pizza
  Dough", "… (or homemade, recipe below)"); a written link counts only on
  a line that buys nothing, and never to a product's page.
- **Dh1-4 — a bought line's "or" alternative of one's own dough counts**
  (the orchestrator, on Roger's f01). "1 refrigerated pie crust or [my
  homemade pie crust](/homemade-pie-crust/)" makes the crust: on a line
  that buys its dough, an "or" clause that buys nothing counts when it
  holds a link to a dough, crust or pastry recipe that passes Dh1-1
  (written into it, or one of the page's links whose words it holds) or
  "my", "our" or "homemade" before the dough word ("… or my homemade pie
  crust", "…, or our homemade dough"). The part before the "or" must name
  the dough itself, so "1 store-bought or homemade pie crust" (one dough
  either way) and "1 lb pizza dough, store-bought or homemade" stay
  Df1-1's "unsure"; an "or" that buys too ("or a frozen … crust") or links
  a product is none. This narrows Dh1's "homemade counts only on a line
  that buys none" to the part before an alternative. The scorer
  (`linesNameRecipeOf`) reads the same alternative by its own rule.
- **Dh1-5 — "/p/" is a product's path only before a product id**: digits
  or a SKU-like token ("/p/12345", "/p/A-123": a digit and no word of four
  letters), never a word slug ("/p/homemade-pizza-dough", as Substack and
  blogs write a post; "/p/pizza-dough-2"). Curator and scorer alike.
- **Dh2-1 — a dough link survives the cap.** `page_inspect` finds the
  page's linked recipes with room to spare (`LINKED_PICK_MAX`), puts an
  ingredient line's link to a dough, crust or pastry first
  (`inspectLinked`, in `pageLinks.ts`) and cuts to `MAX_LINKED_RECIPES`
  (5), so a page linking five sauces before its dough keeps the dough's
  link. An import's own follow order is unchanged. The MCP
  `page_inspect` description now names `linked`.

Tests for each: `test/curatorOnlineMusts.test.ts` (the three false
"uses" links, the product paths and hosts, "youtube", the pie shell, "see
my recipe" / "recipe below" / a linked "or see recipe", `inspectLinked`'s
order and cap) and `test/curatorCases.test.ts` (the scorer's seven new
negatives and four "or" / by-the-word positives).

**Linked follow on import (the nice-to-have).** Nothing to build: when
the page's "OR 1 Recipe Homemade Pizza Dough" line carries its link (the
brief says it does), `findLinkedRecipes` takes it as that line's linked
recipe (same site: always — a `tsx` check on a WPRM-shaped card gave
`line: 1, where: "ingredient"`), so importing the pinwheels offers or
follows Carlsbad's dough recipe as 50e/62a do. `matchLinkedLines` then
links the bought line above it ("1 13 oz. pkg. refrigerated pizza dough")
to the same recipe by name too (see Open).

**Tests.** `test/curatorOnlineMusts.test.ts`, 7 new in "62h": the
carlsbadcravings lines meet both of v's musts; "1 Recipe Homemade Pizza
Dough" with no link or yeast meets them; Sally's linked crust meets
"homemade pie crust" (and "unsure" without the link), "Homemade Pie
Crust" plain or as a written link; a page that only buys still lacks
(and a link to a bought dough is none); `doughRecipeLine` on 21 lines;
`draftLineLinks` by index; and a whole run of case v's ask and
follow-up on a stand-in search and model, where a bare "1 lb pizza
dough" linked in a WPRM card to its dough recipe is read through
`page_inspect` and held, the tube page left out, scored by case v. 62f's
"lacks" test now uses carlsbadcravings' lines without the homemade line,
and 62g's Recipe Critic page too. `test/curatorCases.test.ts`: case v's
`orRecipeOf`, carlsbadcravings and a followed link passing its scorer, a
tube page failing it, `linesNameRecipeOf`, and `orRecipeOf` refused
without `mustUse`.

**Gates run locally** (MemAvailable ≥ 7.8 GB, through `heavy.sh`):
`pnpm --filter recipe-editor typecheck` clean; vitest on
`curatorOnlineMusts`, `curatorCases`, `curatorOnlineFollow`,
`curatorOnlinePicks`, `curatorOnlineReads`, `curatorOnlineSearch`,
`curatorIntents`, `curatorAutoApprove`, `curatorSearchFallback`,
`agentLocal`, `importReading`, `linkedImport`, `linkedRecipes`,
`curation`, `importList`, `pageNutritionWrites`, `multiRecipe` and
`urlGuard` (579/579). The full suite, the export `tsc` and Playwright are
CI's. After the review fixes (MemAvailable ≥ 6.0 GB, `heavy.sh`):
`pnpm --filter recipe-editor typecheck` clean; vitest on
`curatorOnlineMusts`, `curatorCases`, `agentMeasure`, `importReading`,
`linkedBatch`, `curation`, `mcp` and `curatorOnlinePicks` (341/341);
after Dh1-4 and Dh1-5, typecheck clean and `curatorOnlineMusts`,
`curatorCases`, `agentMeasure` 110/110.

**Roger to confirm**

- h01: a "from scratch" dough ask now keeps a page that buys its dough on
  one line and names or links its own dough recipe on another ("OR 1
  Recipe Homemade Pizza Dough"), or links a crust recipe on its crust
  line (Sally's "Flaky Pie Crust").
- h02: a line that offers only "store-bought or homemade" dough, with no
  recipe named or linked, is still left to the judge.

**Open**

- An import of carlsbadcravings' pinwheels links both dough lines to the
  followed dough recipe — the "OR 1 Recipe …" line by its link and the
  bought "13 oz. pkg." line by name (`matchLinkedLines`, 50e). Linking
  the bought alternative too is 50e's rule, unchanged here.

## 62i — Continue with Claude when a local run stops on a full GPU

**Build** (Roger's answer on the 62 confirm page, b04: "Maybe offer a
button to pick the convo up with Claude if desired"): when a curator run
on the local model ends because 62b's fit check refused the load
(`GpuFullError`), the run on `/curator` shows the message and a
**Continue with Claude** button, shown only where this editor has Claude
and the reader may spend on it. The button runs the same ask again on
Claude, with the stopped run as its parent. The same hint shows in the
job log and in `pnpm recipes agent`.

### Results

**What changed**

- **A full GPU is marked on the run.** The loop's `finish` and
  `runIntentPlan` set `gpuFull: true` when the error is a `GpuFullError`.
  `runAgentJob` puts it in the job's result and the transcript's `end`
  record (a local run only). It also writes a warning to the job log:
  `agent.gpu-full` "stopped: GPU full — continue with Claude? (Continue
  with Claude on /curator, or recipes agent --run <id> --claude)", or the
  no-key words. `stopWords` shows such a run as "Stopped: GPU full — GPU
  has 2.8 GB free (…), qwen3:8b needs ~6.2 GB".
- **A plan stops on a full GPU** (Di3). `IntentRun.json` and
  `judgeRecipes` rethrow a `GpuFullError`. Before this, they recorded it
  as a problem and the plan went on without the model.
- **The offer is worked out on each read, not stored** (Di2).
  `getAgentRunView` (and so `GET /api/agent/<id>`, the page's poll and the
  CLI) adds `continueWith: "claude"` through `continueOffer`. That needs
  three things: a stopped full-GPU run on a local model, this editor's
  Claude (`curatorModels().claude`), and a reader who is not a read-only
  token. Otherwise `noContinueWhy` says why there's no button: "There's
  no Claude API key in this editor to go on with (…)", or 61b's Db10
  words for a read token. Once a pick-up of the run exists, the run shows
  "Continued with Claude in run <id>." instead of a second button.
- **The pick-up** (Di1): `POST /api/agent {runId, pickUp: true, prompt:
""}` (or the run's own ask), with `model` unset or `claude`.
  - `startAgentRun` checks the run is continuable and stopped on a full
    GPU, then starts a follow-up of it on Claude.
  - The follow-up runs the stopped run's own ask, intent, wishes, turn
    budget and newer web tools.
  - Its writes are held if the stopped run held them (D7). Nothing is
    written on the click.
  - Its spec carries `pickUp: {follows?}`, the run the stopped one followed
    up. 57d's search-again and 58e2's plan-again read from that run, so a
    pick-up of a first ask runs as a first ask, and one of a follow-up runs
    as that follow-up.
  - The $1 cap applies (46d). A Claude run never loads the local model
    (58h, `withClaudeRun`).
  - The refusals are all `usage`: another model, an ask that isn't the
    run's own, an intent or wishes of its own, no `runId`, or a run that
    didn't stop on a full GPU.
- **The history** (Di5): `withoutUnansweredAsk` drops the stopped run's
  last message when it is the unanswered ask, so Claude gets the ask
  once. The transcript keeps both. The start record's `pickUp` marks the
  second ask, and the page shows "Continued with Claude Sonnet 5: the GPU
  had no room for the local model." above it. The job's label is
  `continue with Claude: "…"`.
- **`/curator`**:
  - `useAgentRun` keeps the read's offer.
  - `RunView` puts the button in the run's footer, under the status line,
    with a line beside it: "Asks the same again on Claude Sonnet 5,
    picking up this conversation · stops at $1.00 · its changes wait for
    you, as this run's would have". When there's no button, it shows
    `noContinueWhy` instead.
  - `CuratorApp.continueWithClaude` posts the pick-up and moves to it as a
    follow-up does (`carryFrom`, focus on the status line).
  - A pick-up of a first ask isn't treated as a follow-up on the page, so
    a plan's steps, chips and cards show. "Run again with these wishes"
    goes after the run the stopped one followed.
- **The CLI**: `recipes agent --run <id> --claude` with no ask is the
  pick-up (no new flag). A plain run's end prints "stopped: GPU full —
  continue with Claude: recipes agent --run <id> --claude" (or why not),
  from `agentPickUpLine`.
- **A follow-up's `model: "claude"`** (Di4): `--run <id> --claude
"<words>"` now moves a conversation on a local model to Claude. Before
  this, the conversation's model always won and the flag did nothing. A
  conversation on Claude stays on Claude (Ea4).

**Decisions**

- **Di1 — the pick-up is a follow-up that asks again.** It reuses the
  follow-up machinery: continue lock, transcript copy, page stubs (52a),
  `continues`, and the stopped run dropping out of the recent runs (Ec3).
  A `pickUp` mark switches the follow-up rules to the stopped run's own
  parent. A rerun with no parent would lose the conversation. A plain
  follow-up would run the loop or a search-again, not the stopped run's
  intent.
- **Di2 — the stored fact is `gpuFull`; the offer depends on the
  reader.** A read token may read runs (E5), so the offer can't be stored
  in the result.
- **Di3 — a plan stops on a full GPU.** Every later call in the run would
  be refused too: the model isn't loaded, so each call checks the card
  and finds it full. Going on without the model gives worse picks with
  no word why. Stopping gives the button, and matches 62b's Db6.
- **Di4 — `--claude` on a follow-up switches a local conversation, and
  only that way round.** A local transcript has no Claude raw blocks and
  replays to Claude as plain text and `tool_use` blocks.
- **Di5 — the ask is sent once.** The unanswered ask is dropped from the
  history only when it is the last message. If the GPU filled
  mid-conversation (rare: a loaded model isn't checked), the history
  stays whole and the ask follows it.
- **Di6 — test seams.**
  - The Playwright server's `RECIPE_DRM_DIR` is `test-jobs/drm`, a missing
    directory. No spec reads a real card, which also fixes 62b's Docker
    trap.
  - `curator-gpu-full.spec` writes a full card there.
  - `/settings/test-llm?url=…&claude=1` (TEST_MODE only) sets up a
    stand-in Claude at the stand-in's loopback URL with a made-up key
    (`setClaudeUrlOverride`, read by `claudeApiConfig`).

**Tests**

- `test/curatorPickUp.test.ts` (new, 10 tests; `fetch` stubbed, the card
  under `RECIPE_DRM_DIR`):
  - A qwen loop run refused at its first load ends `error` with
    `gpuFull`: the end record, `stopWords`, and the `agent.gpu-full`
    warning. Nothing went to `/api/chat` or Claude.
  - The view offers `continueWith: "claude"` to a session and a write
    token. A read token gets the read-only words, and an editor with no
    key gets the key words.
  - `continueOffer` gives nothing for any other ending, a live run, or a
    Claude run.
  - The pick-up's spec (prompt, `continues`, `model: "claude"`, intent,
    `hold`, `pickUp: {}`) and result (anthropic, `maxCostUsd` 1). Ollama
    is not asked again, Claude is sent the ask once, the transcript has
    two starts and two asks (the second `pickUp`), and the stopped run
    then names its pick-up.
  - The refusals.
  - A follow-up's `model: "claude"`.
  - `withoutUnansweredAsk`.
  - A plan's `json` call rethrows `GpuFullError` and still skips any
    other `LlmError`.
  - `agentPickUpLine`.
  - `recipes agent` prints the hint, then `--run <id> --claude --json`
    picks the run up.
- Playwright, `curator-gpu-full.spec.ts` (new, one test): a full card,
  the stand-in Ollama (nothing loaded, qwen3:8b at 5.2 GB, `/api/chat`
  never asked) and the stand-in Claude.
  - Local is picked by default, Claude is offered, and the intent is
    Anything.
  - The status shows "Stopped: GPU full — GPU has 2.8 GB free (another
    program holds ~5.8 GB), qwen3:8b needs ~6.2 GB", with the button and
    its line.
  - After the click: a new run, "Finished", the stand-in's answer, the
    "Continued with Claude Sonnet 5" line, and no second button. Claude
    was sent the ask once.
  - The stopped run, reopened, names the pick-up.
  - It uses `expectHydrated`.

**Gates (local; MemAvailable was 6.7–8.2 GB, through `heavy.sh`)**

- `pnpm --filter recipe-editor typecheck`: clean.
- `pnpm exec vitest run test/curatorPickUp.test.ts`: 10/10.
- The full suite: 5,855/5,856 (268/269 files). The one failure,
  `queue.test.ts`'s "cancels a model call while it runs", timed out at
  5 s under the suite's load and passes alone (39/39). It doesn't touch
  62i's code.

The export `tsc` and Playwright (the new spec, in dev and production)
are CI's.

**Review fixes** (the orchestrator's review of `58c4e893`, no blockers)

- **A local conversation's own web search goes to Claude as text** (Di4
  amended). qwen's `web_search` is a client tool (SearXNG); on Claude
  `web_search` is the server tool of that name, and a client `tool_use`
  named like a declared server tool may be refused (400), so `--run <local
id> --claude "more like that"` after a run that searched could fail on
  its first turn. `claudeMessages` now takes the request's server-tool
  names (`claudeToolsBody` passes them): a non-Claude turn's call to one of
  them, and its result, go as text notes ("Earlier in this conversation,
  on the local model: called its own web_search with {…}", "The local
  model's web_search returned: …"). A call's note goes before the turn's
  other calls, and a result's after the turn's `tool_result` blocks, which
  the API wants first. Only declared server tools are flattened: the
  curator's Claude run declares `web_search` alone, and its `web_fetch` is
  a client tool, so a local `web_fetch` call still replays as a call (as
  44a's test pins). Claude's own turns replay from `raw`, unchanged.
- **One pick-up per stopped run.** `startAgentRun` refuses a second
  pick-up of a run, inside its continue lock: `job_live` (409), naming
  the pick-up ("Run X was already continued with Claude in run Y: follow
  that one up instead."). A live one was already refused (`continuable`).
  The exception is a pick-up that ended in an error (failed, interrupted,
  or `stopReason: "error"`): the stopped run then offers the button again,
  with `continueNote` above it ("The Claude run (Y) stopped: … — try
  again."), and the CLI's hint says it too. A cancelled pick-up counts as
  a pick-up.
- **Focus after a failed click.** The button is its own component
  (`src/curator/ContinueWithClaude.tsx`, with `continueLine`). A click that
  fails gives focus back to the button once React has committed the
  answer (55a's counter and effect), and the button is described by the
  failure's alert (`aria-describedby`).
- **Tests added:**
  - `test/curatorPickUp.test.ts` (10 → 16):
    - a second pick-up refused, 409, nothing more started or sent;
    - a pick-up that failed (the stand-in Claude's 400) re-offers the
      button with the note, a read token still gets neither, the retry
      runs, and then no third;
    - the CLI hint with the note;
    - `POST /api/agent {runId, pickUp: true}` with a read token is 403
      `forbidden` with no job started and nothing sent, a session's is
      202, and a second 409;
    - a local transcript with `web_search`, `recipe_search` and
      `web_fetch`: no client call named as a declared server tool, the
      other two replayed as calls, every `tool_result` first and answering
      a call of the turn before; both server tools declared flattens both,
      none flattens nothing.
  - `test/curatorIntents.test.ts` (+3): a `mine` plan run through
    `runAgentJob` ends `error` with `gpuFull` on its result and end record
    when its reading of the ask finds the GPU full (one call, nothing
    after), and when the judge does (`judgeRecipes` → `IntentRun.judge` →
    `runIntentPlan`), with no outcome; any other failed judge call still
    answers `done`.
  - `test/curatorContinueClaude.test.tsx` (new, 3): focus back on the
    button after a failed click (twice), `aria-describedby` the alert;
    focus left alone on a start; the line and the note.
- **Gates** (local, after merging `origin/main` at `b559fe99`; MemAvailable
  6.4–7.6 GB, through `heavy.sh`): the editor's typecheck clean; vitest on
  the seven related files (`curatorPickUp`, `curatorContinueClaude`,
  `curatorIntents`, `llmTools`, `curatorHeld`, `agentRoute`, `judge`)
  147/147. The plan tests take `GpuFullError` from the module registry as
  it stands: an earlier test in `curatorIntents` resets the modules and
  `runAgentJob` imports the plans afresh, so a statically imported class
  isn't theirs. The export `tsc`, the full suite and Playwright are CI's.

**Roger to confirm**

- i01: the button runs the same ask again on Claude as part of the same
  conversation, with its changes held for you. It shows only on a run the
  GPU had no room for, never on other errors.
- i02: a curator plan (search your recipes, plan meals, …) whose model
  call finds the GPU full now stops with the button. Before this it went
  on without the model, and its picks were worse.
- i03: `recipes agent --run <id> --claude "more like that"` now moves a
  local conversation to Claude. Before this it stayed on the local model.

## 62j — A split count is quotas over the set; an equipment ask searches for uses of the pan

**Build** (Roger, 2026-12-07: "Look at the recent ask for takoyaki
recipes. It seems the request for 'two standard recipes, two
non-standard' was misinterpreted by wishes to be 'Must's that were
applied to three recipes."). Run `01M9742B6FF0CBW2Q9JZHS2N6B` (Claude,
intent online): "Find a few varied recipes that use a takoyaki and/or
aebleskiver pan. Get some traditional recipes as well as non-standard ones
that make the most of the pan. Find at least two standard and two
non-standard recipes." It held two classic takoyaki out of three asked
for:

- **the count was 3**: "a few" won over 2 + 2;
- **the quotas were wishes on each recipe**: "at least two traditional
  recipes" and "at least two non-standard recipes using the pan
  creatively" (nice, about other) were judged on every page. Both held
  takoyaki "missed" the second, and the answer said "None of them meets
  …". The chips showed a Must toggle on each, which is how Roger read them
  as musts;
- **the pan was searched as a dish**: "takoyaki or aebleskiver pan
  recipe", and all six pages read were classic takoyaki;
- **"You have" was prefix noise**: the already-have `recipe_search` for
  "takoyaki or aebleskiver pan" found panna cotta ×6, eggnog pancakes,
  Pancit Canton and Hanky Panky (the prefix "pan").

Reading the run against main also showed a fifth miss: 62f's
`subjectBoundMust` reads "uses takoyaki" from "recipes that use a takoyaki
… pan" as a must. No takoyaki recipe lists "takoyaki" as an ingredient, so
every page would have been left out. The workstation's build predates 62f,
so the run didn't hit it.

### Results

Branch `agent/62j-set-quotas`. Code in the new
`controller/agent/intents/onlineSets.ts` (pure), `online.ts`, `wishes.ts`,
`src/curator/WishChips.tsx` and `ResultCards.tsx`. The case and its scorer
are in `scripts/curator-cases.json`, `agentMeasure.ts` and
`agent-measure.ts`. Tests are in `test/curatorOnlineQuotas.test.ts` (new, 22; 28 after the review) and `curatorCases.test.ts`.

**What changed**

- **A split count is read in code (Dj1).** `splitCount` finds two or more
  parts, each a number and a kind, joined by "and", "plus", "&" or a
  comma: "at least two standard and two non-standard recipes", "2
  vegetarian and 1 with chicken", "one sweet, two savory". A kind is one
  to six words, up to a recipe noun, the next part, a comma or a word that
  ends it ("that", "for", "to"). A unit is no kind ("2 cups", "3 days",
  "2 more"). An "at least" said once holds for the later parts.
  `splitTotal` gives the count: the parts' sum, or a larger total the ask
  states beside them (`askedCount` on the ask without the split). The
  takoyaki ask is 4; "Find 6 recipes: 2 vegetarian and 1 with chicken" is
  6; "3 soups: two vegetarian and two with beans" is 4. The model's count
  is not read when there is a split.
- **Each part is a quota wish, `about: "set"` (Dj2).** `readWish` reads
  "2 × standard" (the plan's own words) and a read's "at least two
  traditional recipes" (a number, one to five words of kind, a recipe
  noun) as `{about: "set", value: {op, amount, item}}`. `quotaOf` gives the
  number and kind. A quota is never a must: `askBoundMust` leaves it, and
  `runOnline` takes quotas out of the constraints before `must` is read,
  so the pick never judges one on a page and no proposal "misses" one.
  `setWishes` puts the code's quotas first, as nice wishes by the ask, and
  leaves out what the read made of the groups. That is a quota in its own
  words, or a wish that restates a group's kind (`restatesGroup`: style
  words count as their style, so "traditional takoyaki" restates
  "standard" and "creative uses of the pan" restates "non-standard"). A
  wish for variety stays. Quotas a read names with no split in the words
  are groups too, and the count is at least their sum. So is a quota
  chip given back by Run again.
- **The judge sorts pages into groups; code reads them where it can
  (Dj3).** With quotas, the pick numbers every page read, best first. Its
  prompt lists "G1. standard (2)", "G2. non-standard (2)", and
  `ONLINE_PICK_GROUPS_LINE` says to judge a page only against the group it
  fits. Each pick has a `group` (`withGroupField`, read by `checkGroup`:
  "G2", "2" or 2). Code's reading wins where it has one:
  - `equipmentGroup`, for an equipment ask whose two groups are the usual
    dish and anything else (`groupStyle`): a page whose name names the
    pan's dish is standard (`namesEquipmentDish`). "Takoyaki Pan Brownie
    Bites" names only the pan, so it is not;
  - a kind that is an ingredient ("1 with chicken"), read on the page's
    lines by 62f's `mustCheck`.
- **Holding fills the quotas (Dj4).** Each group holds up to its number.
  A pick of a full group, or of none, takes only a place no group claims
  (a stated total past the quotas' sum). The proposal carries its `group`.
  The answer says "Fits “standard”." on each pick and "By group: 2 of 2
  standard; 0 of 2 non-standard (none of the pages I read was one)." after
  the list, so a short group is said per group and never as a miss on
  each recipe. The outcome has `groups` (label, amount, held, read). The
  card shows "Fits “…”". The progress line says "Looking for 4 new … (2
  standard, 2 non-standard)".
- **Reading goes on for a short quota (Dj5).** For quotas code reads,
  "enough" also needs each one filled by the pages read. While one is
  short, a page whose title belongs to a full group waits behind the pages
  that may fill the short one (once, so it is still read if the budget
  allows). The searches for more and the roundups then run as 53g and 58g
  have them, inside the same budgets.
- **Equipment (Dj6).** `equipmentOf` reads a subject that ends in a piece
  of equipment ("takoyaki or aebleskiver pan", "waffle iron", "milk
  frother", "sheet pan"). Failing that, it reads the equipment the ask
  says the recipes use ("recipes that use a takoyaki pan") when the
  subject is nothing beside it (qwen's subject "takoyaki"). From that it
  gets the pans, the dishes they are named for, and the dishes' other
  names (aebleskiver: ebelskiver, ebleskiver, pancake puffs; a pie iron's
  pie: mountain, pudgy, hobo or campfire pie). These are never equipment:
  "hot pot", a dish cooked a way ("slow cooker pulled pork", "pulled pork
  slow cooker", "pancakes in a takoyaki pan"), or "2 pulled pork recipes …
  in the slow cooker". The searches (`equipmentQueries`) are:
  - the dish's own ("takoyaki recipe", "aebleskiver recipe": the
    traditional ones), first;
  - the pan's uses ("takoyaki pan recipes", "what to make in an
    aebleskiver pan");
  - its ideas ("aebleskiver pan recipe ideas": the ones that make the
    most of it).

  That is at most five, taken in turn. A title that lists the pan's uses
  ("What to Make in a Takoyaki Pan", `usesListTitle`) is a roundup.
  Roundups whose title names a pan or its dish are followed
  (`equipmentRoundups`; 58g's `roundupsToFollow` wants every word of the
  subject). A wish that only restates the pan ("uses takoyaki", "makes
  the most of the pan": `restatesEquipment`) is dropped. With no
  equipment, each quota whose kind is a query modifier gets its own search
  ("soup vegetarian recipe").

- **"Already have" by whole words (Dj7).** `yoursQuery` searches an
  equipment ask's dish names ("takoyaki aebleskiver ebelskiver ebleskiver
  pancake puffs"), never "pan". Any other ask searches its subject.
  `recipe_search` is asked for 20 rows with their description and
  ingredients. `wholeWordRows` keeps a row only when a term appears as
  whole words (a plural counting, a phrase's words in a row) in its name,
  a tag, the description or an ingredient line. "Pan" no longer finds
  panna cotta, and "pancake puffs" no longer finds Eggnog Pancakes.
- **Chips (Dj8).** A quota chip ("2 × standard") has no Must toggle. It
  has `data-kind="set"` and the words "of the picks", and the legend adds
  "A “2 ×” wish is how many of the picks are that kind, not something each
  pick meets, so it has no Must." only when such a chip is there.
- **Case y.** It has Roger's ask verbatim, with `intent: "online"`, a new
  per-case field (the rules guess this ask as `mine`), and count 4, min
  2, distinct. Its new scorer fields are written without the curator's
  code:
  - `groups`: "traditional" names takoyaki, aebleskiver, ebelskiver,
    ebleskiver or pancake puffs (after dropping "takoyaki pan" and the
    like); "non-standard" names none. A group short of 2 passes only when
    the answer says "<n> of 2 standard" / "<n> of 2 non-standard";
  - `yoursNameHas`: every "You have" recipe names one of the dish names.

**Decisions**

- **Dj1** — the split is read from the person's words in code, never
  from the model's count. A larger stated total wins. A smaller one ("3
  soups: two vegetarian and two with beans") loses to the sum, because
  the parts are more specific. Two parts at least: "Find 3 recipes, 2 of
  them vegetarian" is no split (one part).
- **Dj2** — a quota is a new `about`, not a new kind. Its `kind` is
  stored as nice and never read. Chips, `checkWishes`, Run again and old
  runs keep working, with no migration. The quota's words, "2 × <the
  ask's word>" ("standard", not the read's "traditional"), are Roger's.
- **Dj3** — code over the judge for which group a page fits, as 53g's
  Dg5. The equipment rule reads only names. It is used only when the two
  groups are a usual/other pair and the pan is named for a dish. The judge
  decides the rest.
- **Dj4** — no overflow. A group's number is also its cap while another
  group is short: four traditional takoyaki would hide the shortfall the
  person asked to see. Only places no group claims take any page. A short
  group is said in the answer ("0 of 2 non-standard"), as 57e says "fewer
  or none" for a follow-up's wish.
- **Dj5** — the read budget is unchanged (6 counted, 62e's forgiven
  reads, two searches for more, two roundups of eight links). A short
  quota changes the order of reads and keeps "enough" false, nothing more.
- **Dj6** — an equipment subject's main search is its dish. The subject
  as said ("takoyaki or aebleskiver pan recipe") is no longer searched. A
  "best …" search uses the dish ("best takoyaki recipe"). The answer still
  names the subject as read. The preferred sites search the subject as
  before.
- **Dj7** — whole words apply to every online run's "You have", not only
  an equipment ask's. Results stay OR'd: a row naming any one term stays
  (the search's own rule), so "pork" still finds Carnitas' pork shoulder.

**Tests** (`test/curatorOnlineQuotas.test.ts`, stand-in search, pages on
127.0.0.1 and a stand-in model):

- **Pure readings:**
  - `splitCount` and `splitTotal` on the takoyaki ask, a stated total, a
    comma split, a smaller stated total, and six asks with no split;
  - `readWish` and `quotaOf` on quotas, beside unchanged counts, units
    and ingredients; `checkWishes` and `askBoundMust` keep a quota nice;
  - `setWishes` on Claude's read, with "uses takoyaki" dropped;
    `restatesGroup` on qwen's words;
  - `checkGroup`, `checkPicks` with groups, and `withGroupField`;
  - `onlineAnswer` per group, with no "misses";
  - `equipmentOf` (subject, ask, guards), `equipmentQueries`,
    `usesListTitle`, `equipmentRoundups`, `namesEquipmentDish` /
    `equipmentGroup`, `restatesEquipment`, and `wholeWordRows` on the
    run's "You have" rows.
- **Case y's scorer:** the ask verbatim, the group word tests, and a
  short group not said failing alongside a "You have" panna cotta.
- **Three whole runs:**
  - Claude's read: count 4; the dish and the pan's uses searched, never
    the pan as a dish; "You have" only the ebelskivers; the uses list not
    read; the judge shown G1/G2 and no must. The brownie bites the judge
    called standard are held as non-standard (code). Two of each are
    held, "2 of 2 standard; 2 of 2 non-standard", and the case scores
    matched;
  - qwen's read (subject "takoyaki", the groups in its own words), on a
    web with no non-standard page: the third takoyaki is not held. The
    answer says "0 of 2 non-standard (none of the pages I read was one)"
    and "2 of the 4", with no miss per recipe; the case scores matched;
  - "Find 3 soup recipes: 2 vegetarian and 1 with chicken": a search per
    quota. The chicken soup the judge put with the vegetarian ones is read
    as chicken on its lines.

`curatorCases.test.ts` pins case y.

**Gates run locally** (MemAvailable 7.5–8 GB, through `heavy.sh`): the
editor's typecheck is clean. vitest is 637/637 on the 18 curator online,
intent, case, wish, chip, card, plan and `agentMeasure` files, and the
full suite is 5903/5903 (271 files). The export `tsc` and Playwright are
left to CI.

**Roger to confirm**

- j01: "two standard and two non-standard" asks for 4. Each half is a
  "2 ×" chip with no Must, a quota over the picks. A pick is held for the
  one group it fits, and the answer says per group what it found ("2 of 2
  standard; 0 of 2 non-standard").
- j02: a group's number is also its cap. With no non-standard page found,
  the run holds 2 traditional, not 4, and says the non-standard group came
  up empty.
- j03: an ask about a pan searches its dish ("takoyaki recipe") and its
  uses ("takoyaki pan recipes", "what to make in an aebleskiver pan",
  "aebleskiver pan recipe ideas"). It never searches the pan as a dish.
- j04: "You have" lists only recipes that name the dish as a whole word,
  so a "pan" ask no longer lists panna cotta or pancakes. This holds for
  every online search.
- Open:
  - a follow-up ("2 more") keeps its chips' quotas but reads no new
    split; its quotas are shared over its count (Dj9);
  - the equipment list is a known list (Dj6-1); a pan not on it is read
    as before 62j.

### Review fixes

The review of `36612540` found two blockers and six more. The rule
throughout: when unsure, behave as main did (no split, no group, no
equipment). Each is fixed with tests in `curatorOnlineQuotas.test.ts`
(now 28) and `curatorWishChips.test.tsx` (2 more).

1. **`splitCount` misfired (blocker).**
   - A part before a colon, or before a comma when the parts after it
     add up to no more than it (or it ends in a recipe noun they don't),
     states the total and is no group (`statesTotal`). "Find 3 dessert
     recipes, 2 chocolate and 1 fruit" and "Find 3 soups, 2 vegetarian
     and 1 with chicken" are 3, in two groups.
   - A part right after "for", "feed(s)", "serve(s)", "with", "use(s)",
     "using", "makes", "yield(s)", "have", "per" and the like is never a
     group ("for 2 adults and 2 kids", "with 2 eggs and 1 banana").
   - A unit or an amount noun is never a kind ("eggs", "cans", "cloves",
     "bananas", "adults", "kids"…, and "2 large eggs").
   - A number fused into a dish's name is no part ("three cheese
     lasagna", "five spice chicken", "one pot pasta", "one pan chicken",
     "two bite brownies", "seven layer dip").
   - "a couple of sweet and a couple of savory" is 2 + 2.
   - `restatesGroup` never drops a must. A must is left out only when it
     is a group's own kind (`isGroupKind`: "with chicken" of "1 with
     chicken"), never for a word it shares ("uses banana" stays).
2. **Code's group overrode the judge's "fits none" (blocker).** A page
   the judge sorted is in the group it gave; code (`codeGroup`) may only
   settle it to another group, and a page it gave no group fits none
   (`judgedGroups`). A judge that gave no group at all is no sorting, and
   code reads the groups as before. The name rule
   (`equipmentDishName`) says standard only for a plain classic name:
   the dish's name and at most classic words ("Traditional Osaka
   Takoyaki", "Danish Ebelskiver", "Takoyaki (Octopus Balls)"). A
   version that keeps the dish's name ("Chocolate Aebleskivers",
   "Cheesy Pizza Takoyaki") is the judge's to place. Before the pick
   (the read order and "enough"), a page counts as the other group by
   name only when its name or description names the pan or its dish
   (`namesEquipment`). Case y's scorer is stricter, written apart from
   this code: a group's `classic` words make a version non-standard, its
   `mentions` require the import's name or description to name the pan,
   its dish or the ball shape, and an import in no group is a note.
3. **`wordForms` lost the singular of an "-es" plural.** It now tries
   every stem ("croquettes" → "croquette", "peaches" → "peach",
   "berries" → "berry") and matches each one's plurals. "Turkey
   Croquette" is found for "croquettes" (k/k2); "pan" still never finds
   panna cotta.
4. **`equipmentOf` was too wide.** Equipment is a known list
   (`KNOWN_EQUIPMENT`): the dish pans and irons (takoyaki, aebleskiver
   and its spellings, waffle, pie iron, pizzelle, madeleine, donut,
   popover, panini, tortilla), the milk frother, and everyday appliances
   and pans (slow cooker, crock pot, instant pot, air fryer, dutch oven,
   cast iron skillet, sheet pan, muffin tin, bundt and springform pans…).
   An everyday one is equipment only when the ask is about using one's
   own ("recipes for my air fryer"); otherwise it is how a dish is
   cooked, and 62f's must stays. "one pot", "stock pot", "pie pan" and
   "pie tin" are none.
5. **`readWish` read quotas in every intent.** Only the plan's own words
   ("2 × standard") are `set`. "2 dessert recipes", "two side dishes"
   and "2 breakfast recipes" are courses again; "three easy recipes" and
   "at least two traditional recipes" are other. Online, a read's quota
   words are left out only when the ask split its count and they restate
   a group. The add form offers no Must for a typed "2 × …" and adds it
   nice.
6. **A follow-up's count below its carried quotas** is shared out
   (`scaleQuotas`, Dj9): "2 more" of 2 × standard and 2 × non-standard
   looks for one of each and says "1 of 1 standard; 1 of 1
   non-standard".
7. **Preferred-source self-approval had widened.** With quotas the
   judge numbers every page, so only the picks held first within the
   count and the quotas keep a reason (`heldFirst`, Dj10), and none when
   the pages are no more than the count, as before 62j.
8. **Tests:** the comma, colon and stated totals, every negative above,
   musts kept and a group's own must dropped, `heldFirst`,
   `scaleQuotas`, the known equipment, versions and classic names,
   `namesEquipment`, the "-es" plurals, the stricter scorer, the
   answer's over-count line, a whole run where the judge gives
   okonomiyaki no group (it is never held; before the fix it was) and
   its follow-up "2 more" with the carried quotas, and the quota chips.

**Amendments**

- **Dj1-1** — a total the ask states in numbers wins, larger or
  smaller ("a few" states none). When the groups add up to more, the run
  says so ("they add up to 4, so at most 3, as you asked") and so does
  the answer. "3 soups: two vegetarian and two with beans" is now 3, not 4.
- **Dj2-1** — a read's "at least two traditional recipes" is no quota
  (finding 5); only "N × kind" is.
- **Dj3-1** — the judge's group is the page's; code only settles it
  between groups (finding 2).
- **Dj6-1** — equipment is the known list (finding 4).
- **Dj7-1** — whole words keep a word's singulars and plurals (finding
  3).
- **Dj9** — a follow-up shares its carried quotas over its count: one
  each first, then the rest in turn, none past its own number; fewer
  than the groups gives none (it looks for any, as before 62j).
- **Dj10** — the reason (and 53b's Db1 approval) stays with the picks
  held first within the count and the quotas.

**Roger to confirm (review)**

- j05: "Find 3 dessert recipes, 2 chocolate and 2 fruit" looks for 3, as
  stated, and says the groups add up to 4.
- j06: "2 more" after "two standard and two non-standard" looks for one
  of each.
- j07: "slow cooker", "air fryer" or "sheet pan" recipes are read as
  before 62j unless the ask says "my air fryer" (then its uses are
  searched too).

**Gates run locally** (MemAvailable ~8.1 GB, through `heavy.sh`): the
editor's typecheck is clean; vitest is 696/696 on the 22 curator online,
intent, case, wish, chip, plan, auto-approve and `agentMeasure` files.
The full suite is 5911/5911 (271 files). The export `tsc` and Playwright
are left to CI.

**Second review** (of `358101c0`: one blocker, one major), fixed with
tests in `curatorOnlineQuotas.test.ts` (4 more):

1. **A comma list of different dishes was read as a total (blocker).**
   "Find 3 soups, 1 salad and 1 bread" was 3 in two groups, and "Find 4
   cookie recipes, 2 pies and 2 cakes" gave the cookie pages no group.
   Now (`statesTotal`, `namesDish`) the first part is the total only when
   every later part modifies its kind — none names a dish or a course of
   its own: the course words `wishes.ts` already reads (`courseOf`) and a
   list of dish nouns (bread, pie, tart, cake, cookie, mocktail, punch…),
   singular or plural, and never a part that starts "with", "without",
   "no" or "using". When a later part names one, every part is a group
   and the count is their sum: 5, 4 ("2 cakes, 1 pie and 1 tart"), 6
   ("3 cocktails, 2 mocktails and 1 punch") and 8. "2 chocolate and 1
   fruit", "2 vegetarian and 1 with chicken" and "two standard and two
   non-standard" after a first part still leave it the total. The
   takoyaki ask is still 2 + 2.
2. **A group's qualifier dropped a must (major).** In "3 soups and 2
   salads under 500 calories" the second group was "salads under 500
   calories", so `isGroupKind` dropped the read's "under 500 calories"
   must and the soups were never checked. A group's kind now ends before
   a qualifier (under, over, below, above, at least, at most, less /
   more / fewer than, up to, with no, without, or "with" alone, then a
   number or a nutrient's words: `qualifierAt`), and `isGroupKind` never
   drops a must with a number or a nutrient. The must stays as the read
   made it.

**Amendments (second review)**

- **Dj11** — a first part is the total only when the later parts
  modify its kind (finding 1). After a comma it is the total when it
  names a dish or ends in a recipe noun ("3 soups, 2 vegetarian and 2
  with beans" is 3, and the run says they add up to 4). Unsure is no
  split, as main read it: dishes after a colon ("Find 3 desserts: 2
  cakes and 1 pie"), and a first part that names neither when the rest
  add up to no more than it ("2 sweet, 1 savory and 1 spicy"; "one
  sweet, two savory and one spicy" is 4 in three groups).
- **Dj12** — a qualifier with a number or a nutrient is never a
  group's kind (finding 2). A part that is only one ("1 with no sugar")
  is no part.

**Gates run locally** (second review, after merging 62k; MemAvailable
~8.3 GB, through `heavy.sh`): the editor's typecheck is clean; vitest is
693/693 on 20 files (the curator online, wish chip, case, intent, plan,
auto-approve, `agentMeasure`, import-queue, result-card and wish files).
The export `tsc` and Playwright are left to CI.

## 62k — Queue several held imports and walk away

**Build** (Roger, 2026-12-07: "I'd like to be able to click 'Import' on
multiple recipes, queue them, and be able to walk away while it works.
Currently one 'Import' click grays out all imports and I have to come
back for the other after a bit."): on `/curator`, each held import's
Import queues it and answers at once. The card goes Queued → Importing… →
Imported (or Failed, with Retry), the other cards stay clickable, "Import
all" queues the rest, and the imports go on with the page closed.

### Results

**What changed**

- **A queued Import** (`applyReview`, `queue: true` on a decision):
  - It is checked as any Import is: a slug taken now fails as the
    conflict before anything is fetched, with 54a's offer on the card.
  - It is recorded `queued` (a new `HeldState`), then started as its own
    `import-url` job through the seat (`startQueuedImport`). Nothing waits
    for it, so the Save answers at once.
  - The seat names the job as soon as its record exists (`SeatRun.onJob`
    → `startSpec`). The decision keeps it as `job`.
  - When the job ends, its outcome is recorded as a Save's would be
    (`ranDecision`, shared with the waited path): `applied` with its
    summary, or `failed` with the error.
  - A second decision on a queued call is refused ("… is already
    queued."). `queue` on a skip or on anything but an import is refused
    too.
  - The job waits in the machine-wide queue like any import: the site's
    polite gap and the GPU line order several queued Imports. There is no
    second queue.
- **The card's state comes from the server** (`curatorReview` →
  `readQueued`):
  - A queued row carries its `importJob`, and `importing: true` or
    `waitingFor` ("waiting for the GPU — next in line",
    `describeWaiting`), read from the job's meta.
  - A queued call that is neither running in this process nor has a live
    job is settled from its job and written to the review file: `done`
    becomes `applied` with the summary from the job's result; anything
    else becomes `failed` with the job's error ("interrupted: the editor
    stopped while this import ran …"). With no job named 60 s after the
    click, it fails as "interrupted: the editor stopped before this
    import started".
  - So the same URL, `/curator`'s history or another device shows each
    card as it stands. One that ended is Imported or Failed.
- **Retry** (`retry: true`) now tries a failed import again whatever
  failed it, as held. Only a `slug_conflict` failure's retry lands at its
  `retrySlug` (53b). Any other failure's retry is not renamed: a slug
  taken since fails as the conflict and offers "Import as …".
- **One file, one writer at a time.** `recordDecisions` and the new
  `updateDecisions` run each review file's read-modify-write alone in
  this process (`withReviewLock` on its path). A queued import's outcome
  can land beside a Save that is recording others of the same run.
- **`/curator`** (`ResultCards.tsx`, `ReviewPanel.tsx`, `RunView.tsx`):
  - An import card (`HeldActions` with `queues`) sends `queue: true` and
    waits only for its own answer. Every other card still decides one at
    a time.
  - The card's state line is its own polite live region (`aria-live`),
    not one page-wide region. It reads "Queued. It goes on if you leave
    this page." (or "Queued — waiting for …"), then "Importing…", then
    "Imported. Open it", each with a link to the job.
  - The chip reads Queued or Importing…. A failed import card has Retry
    (or 53b's "Import as …").
  - "Import all" (`ImportAll`, `importAllDecisions`) shows when two or
    more held imports need no slug choice. It is one POST: each card's
    import queued, its pending duplicates skipped (57d). Its status line
    ("Queued 2 imports.") takes focus.
  - The review is read again every 2 s while anything is queued
    (`QUEUED_REVIEW_POLL_MS`). `keepDecided` never moves a call back:
    queued never goes back to pending, and applied never goes back to
    queued.
  - "What changed" re-reads as each import lands. The run's Review stage
    says "· N importing".
  - Focus goes to the card's state line only when it left with the
    clicked button, never away from another card the person has moved
    on to.
- **The follow-up's model** hears a queued call as "approved and queued
  for import: not written yet" (`decisionsNote`).
- **The HTTP route** takes `queue`. Without it, an import is still
  waited for. **`drive.sh approve`** sends no `queue`, so it waits and
  prints the outcome as before. **`drive.sh retry`** now retries any
  failed import. `drive.sh review` shows a page-queued call as `queued`.
  No CLI command applies held writes.

**Decisions**

- **Dk1 — queuing is per decision, opt-in.** The import cards and Import
  all send `queue`.
  - The review panel's Save still applies in the model's order inside
    the request, because a held `term_assign` naming an import's slug
    must find the recipe (48b's Db2).
  - drive.sh's approve waits, so it can print the result.
- **Dk2 — the standard import job, started by the seat.** No new job
  kind and no second queue. `/jobs` shows each one, and Cancel there
  fails its card with Retry.
- **Dk3 — the review file holds the state; the job holds the progress.**
  An in-process registry (`queuedHere`) tells a run still going from an
  orphan. Settling writes the outcome, so Retry works after a restart.
  - Roger to confirm: a settled `done` counts as Imported, read from the
    job's result.
  - Known limit (review item 7): the review-file lock is in-process only.
    One editor writes a review file; the CLI applies no held writes, so a
    second writer would be a second editor on the same jobs directory.
- **Dk4 — Retry is any failed import, tried as held.** It is never
  renamed without asking: D7 and 54a.
- **Dk5 — a queued import's bound is 60 min from the click**
  (`QUEUED_CALL_TIMEOUT_MS`). The waited path keeps 10 min. Queue waits
  count toward the bound, so several imports queued behind the GPU must
  not run out.
- **Dk6 — Import all needs two or more imports, and skips a taken
  slug's card.** "Import as …" or Skip is the person's choice.
- **Dk7 — the Playwright spec stubs the review routes,** as the other
  card tests in `curator-intents.spec` do. The real queue, jobs, imports
  and commits are pinned in vitest on loopback pages. An end-to-end
  online run in Playwright needs a SearXNG stand-in in the server's env,
  which the suite doesn't have.

**Tests**

- `test/curatorImportQueue.test.ts` (new, 5 tests; an online run on the
  stand-in model, pages and SearXNG on loopback):
  - Two Imports queued while the first is still fetching (its page held
    back). Both answer `queued` at once, and a second click is refused.
    A fresh read shows `queued` with each `importJob`, whose meta is a
    running `import-url`, and the follow-up note says queued. Then the
    pages answer: both are `applied` at their slugs, one commit each,
    with the same jobs, and an Import after that is "already reviewed".
  - `queue` on a skip is refused, with nothing recorded.
  - A queued Import with no job, past the grace, is settled `failed`
    "interrupted … before this import started" and written. A plain
    Import is refused, and Retry with `queue` lands it.
  - Inside the grace with no job, it stays queued.
  - A queued Import whose `done` job went unrecorded is settled `applied`
    from the job's result.
- `test/curatorResultCards.test.tsx` (+2, two updated):
  - `importAllDecisions`: duplicates skipped, a queued or taken card
    left out.
  - `keepDecided`: queued is never undone by pending, and applied never
    by queued.
  - Updated: a card's Import no longer disables another card's (the
    panel still waits), and a card's Import sends `queue: true`.
- `test/curatorAutoApprove.test.ts`: the retry refusals now say "can be
  tried again only after its import failed". A non-conflict failure's
  retry is allowed now, so that refusal is pinned on a skip instead.
- `playwright/tests/curator-intents.spec.ts`:
  - The online card posts now carry `queue: true`.
  - The stub (`stubRun`'s `queueImports`, `advance`) answers a queued
    Import and moves it on.
  - New "62k: Import on two cards …": the second card's Import is
    enabled while the first is sent. Both show Queued, each in its own
    polite live region, with no buttons left and a link to its job, and
    the heading reads "2 decided · 2 queued". They show Importing… on
    their own (the poll), and still Importing… after a reload. Then
    Imported with Open it, nothing more posted. axe runs twice, and the
    spec uses `expectHydrated`.
  - New "62k: Import all …": one POST with both imports queued, and
    "Queued 2 imports." focused.

**Gates (local; MemAvailable 6.3–7.5 GB, through `heavy.sh`)**

- `pnpm --filter recipe-editor typecheck`: clean.
- vitest, related files: `curatorImportQueue`, `curatorResultCards`,
  `curatorAutoApprove`, `curatorReviewRoute` and `curatorHeld` 87/87;
  `curatorPlanName`, `curatorCompound`, `curatorPlanRemove`,
  `curatorPlanReplace`, `curatorPlanFollow`, `curatorOnlineSearch`,
  `llmTools` and `curatorDriveScript` 187/187; `curatorResultCards` with
  its two new tests 16/16.
- ESLint on the changed editor files: clean.
- The export `tsc`, the full suite and Playwright are CI's.
- **Baseline:** `curator-online-cards.png` moves, because the two held
  imports now show "Import all" under the cards. It has to be regenerated
  in Docker (not yet).

**Review fixes** (review of `751d8f50`; no blockers):

1. **The poll never gives up.** `useReview` re-arms after every read,
   answered or not (`ended`), and stops only when nothing is queued. A
   failed read (a 5xx, an editor restarting) waits longer each time:
   2 s, doubling to 30 s (`queuedPollDelay`). Before, one failed read
   stopped it until a reload. Test: a queued read, a 502, no answer at
   all, then queued and applied, on fake timers.
2. **The Playwright check can fail now.** The stub holds the first
   Import's POST open (`holdNextPost`). The spec checks the second Import
   is enabled while the first still says "Queuing…", clicks it, then
   releases the first. The stub names a queued Import's job on the next
   read, not in the POST's answer, as the real Save does.
3. **A throw before the job is named** (placement, the model's setup, a
   review-file write) records `failed` with its own error, if the call is
   still queued. Before, the 60 s grace called it a restart. A named job
   is still settled from its meta. Test: the writes naming the job and
   landing it fail; the card says the real error at once.
4. **An older decision never shows over a newer one.** `keepDecided`
   compares each call's `decidedAt` first: a Retry's queued shows over the
   failure it retries, and a read sent before the Retry and answered after
   it can't bring the failure back. Within one decision, only forward
   (queued, then failed or applied). Tests in `curatorResultCards`.
5. **Settling keeps the placement, and Retry checks the page first.**
   - The queued decision keeps the person's "Import as …" (`renamedFrom`,
     `chosen`, `takenBy`). When the setting moves a taken slug, the job's
     start records the input it runs with and `renamedFrom` (`onJob` now
     carries the placement). A job settled `done` after a restart keeps
     them. A settled failure drops them, as a Save's failure does.
   - A Retry (`retry`, or "Import as …" on a failed import) first asks
     `recipeBySource` for the page. If it is a recipe already, the call is
     recorded `applied` with that recipe (`commits: 0`) and nothing is
     imported. This closes the window where the job committed and the
     editor stopped before the outcome was recorded, which with 54a's
     setting would have written a second copy.
6. **The tests the brief asked for:**
   - a fresh load with this process's registry cleared mid-import (read
     back as queued and importing from the job, then landed);
   - an orphaned job (running, its pid gone): interrupted, then failed,
     and Retry lands it;
   - a job that `failed` and one `cancelled`: Failed in the job's words,
     each tried again;
   - a card whose job failed or was cancelled shows Retry, which posts
     `retry` and `queue`.

Gates after the fixes (local, MemAvailable 7.5 GB, through `heavy.sh`):
`pnpm --filter recipe-editor typecheck` clean; vitest `curatorImportQueue`
(10), `curatorResultCards`, `curatorAutoApprove`, `curatorReviewRoute`
and `curatorHeld` 96/96; `curatorPlanName`, `curatorCompound`,
`curatorPlanRemove`, `curatorPlanReplace`, `curatorPlanFollow`,
`curatorOnlineSearch`, `llmTools` and `curatorDriveScript` 187/187.
Playwright and the baseline are CI's and the orchestrator's.

**Roger to confirm**

- k01: Import on `/curator` queues the import and answers at once. The
  card says Queued, then Importing…, then Imported. The import goes on if
  you close the page. Click several, or Import all (two or more).
- k02: any failed import has Retry, which tries it again as it was held.
  Before this, only a taken slug's failure could be tried again.
- k03: `drive.sh approve` (Claude Code's curator driving) still waits for
  each import and prints the outcome.

## 62l — A roundup from a category or archive page

**Build** (Roger, 2026-12-07: "I tried to import
https://sallysbakingaddiction.com/category/sallys-cookie-palooza/ as a
roundup but it failed because the SEO info has only one recipe (a pattern I
see on Sally's) — we should adapt to this and be able to ignore the SEO
info and go straight to reading the page as an article and collecting
links"): when a list page's SEO data names no list, or one recipe, read
its post cards instead. Reproduced as job `01M98RYRGS1RXF6HX84ZZ8CSEF`:
`items: []`, "No schema.org ItemList and only 1 candidate link in the
article body".

### Results

**Why it failed.** The page's JSON-LD is Yoast's: a `CollectionPage`, its
picture, a `BreadcrumbList`; no `ItemList` and no `Recipe`. With no
`.entry-content`, the body reader's root (`articleRoot`) fell to the first
`<article>` — on a category page that is the first post card — so it saw
one link. The page itself is ~138 post cards: a "Start Here" block, one
block per Palooza year (2026 back to 2013), a tips block and the 36 latest
posts, with pagination (4 pages), a site header, an off-canvas menu, a
"Sally's Classics" row above the footer (on every page of the site) and
the footer.

**What changed** (`common/util/roundupPage.ts`)

- **An archive reading** (`source: "archive"`, a third `RoundupSource`):
  - The whole page is read (`gatherEvidence` with `archive`), leaving out
    what the body reader leaves out (nav, aside, forms, comments, share,
    related, menus, widgets, pagination, post meta) and the page's chrome
    (`ARCHIVE_CHROME`, whole class tokens and ids): the site header and
    its banner, an off-canvas menu, every `<footer>`, `footer`,
    `site-footer`, `block-area-before-footer`, `site-header`,
    `masthead`, `drawer-nav`, `menu`, `sidebar`, `widget-area`, … A
    `<header>` is chrome by where it is: one inside a card, an
    `<article>`, a list item or `<main>` (`.entry-header`, a
    `.recipe-card`'s) is kept, a `role="banner"` one never. What holds
    `<main>` is never dropped for its class.
  - A post card is an `<article>` or a theme's card class (`hentry`,
    `type-post`, `post-card`, `entry-card`, `post-summary`,
    `archive-post`, `card`). Its primary URL — its heading's link, else
    its picture's, else its only link — is an entry, with or without a
    heading. Headed containers and picture links count as before.
  - Only same-site entries are kept, in the order the cards first appear,
    each URL once (`sourceUrlKey`). Pretty slugs are fine: nothing needs
    `/recipe/`. Prose links (the category's description naming two
    recipes) are not cards and stay out.
  - Names are the card titles (`linkInHeading`, else the card's heading,
    else the link's own words); pictures are the lazy `data-src`.
- **When it is used** (Dl1, as amended by the review):
  - An `ItemList` of two or more is read as before.
  - Cards are read only when the **body reader found no list**: a
    roundup's own list always wins over the cards around it.
  - A **list page** (`archiveSign`): strongly, a schema.org
    `CollectionPage` or WordPress's `archive` / `category` / `tag` /
    `blog` body class; by its URL alone, a `category`, `tag`, `topic`,
    `collection`, `archive` or `series` path segment (the URL's or the
    canonical's) or a later page (`/page/2/`, `?paged=2`). The URL alone
    counts only when the page has no Recipe of its own and no recipe
    plugin's card (`hasRecipeCard`: WP Recipe Maker, Tasty, Mediavine
    Create, a `.recipe-card` with ingredients). A list page's cards are
    used when there are at least three, and over an `ItemList` of one.
  - A page with **no list sign** (or only its URL's, with a Recipe) is
    read for cards only when it has no Recipe or recipe card of its own,
    and then only with `MIN_ARCHIVE_CARDS` (6) cards or more — more than
    a recipe page's "more from us" row.
  - Otherwise as before: an `ItemList` of one on a page that is no list
    stays a one-item list, the body's links stay first for a roundup
    article, and a page that is neither says why. On a list page with too
    few cards the reason adds ", and only N post cards on this list page".
- **Pagination** (Dl2, the conservative default): only the page given is
  read. `pages: {page, last?, next}` comes back when the list goes on:
  `next` from `<link rel="next">` or `<a rel="next">`, else the
  pagination's link to this page's number + 1; `last` is the highest page
  number the pagination links name. A URL counts only if it is on the
  same site and its page number (`pageNumberOf`: `/page/N/`, `?paged=N`,
  `?page=N`) is past this page's and whose path less its page part is
  this list's (the URL's or the canonical's), so a post's "next post", or
  another category's page 2, is never a next page. Sally's: page 1 of 4, next
  `…/category/sallys-baking-traditions/sallys-cookie-palooza/page/2/`.
- **A list's title** drops the site's name from `og:title` too, as it
  already did from `<title>`: "Sally's Cookie Palooza", not "… - Sally's
  Baking".

**Where `pages` shows**

- `inspectList` returns `pages`. The parse step records `pages` (the last
  page number) next to `items` and `source`.
- `/new-recipe`'s roundup picker shows "Page 1 of 4: pages 2–4 are not
  listed here." and a **List page 2** button, which puts the next URL in
  the field and lists it as a roundup of its own (`pagesLine`,
  `controller/roundupPicker.ts`).
- `recipes inspect-list` prints the same line with "Next: <url>"
  (`pagesNote`).
- `page_inspect_list`'s description names `archive` and `pages`. No new
  tool and no new input (D4).
- `importList` and its picks are unchanged: `resolvePicks` checks picks
  against the list as fetched now, which is the same archive reading, and
  a page 2 run fetches page 2. "Already here" is marked by source as
  before. The online search (58g) follows a category page through
  `page_inspect_list` and now gets its cards; it reads at most
  `ONLINE_ROUNDUP_LINKS_MAX` of them, as before, so the search stays
  bounded. A category page's tips and other non-recipe posts are cards
  too (Dl4): each one the search reads costs a failed read out of that
  budget (62e gives failed reads back).

**The fixture.** One fetch of the category page through the importer's own
path (`fetchRecipePage` with `importerFetch`; curl gets Cloudflare's
challenge): 200, 905 kB. Trimmed to 51 kB as
`test/fixtures/roundups/sally-cookie-palooza-category.html`: the Yoast
graph, the header, the menu (first list), the hero with its two prose
links, Start Here (3 of 12 cards), the gingerbread-house callout, the "Find
the Right Cookie" category buttons, two Amazon products and a "View More
Tools" button, the 2026 (3) and 2013 (2) year blocks, the tips block (1),
five of the 36 latest cards (two repeat the 2026 block), the pagination,
two "Sally's Classics" cards and the footer. Scripts, styles, SVGs and
Pinterest attributes removed. On the full page the reading finds 138
cards, none of them chrome. No second page was fetched.

**Tests**

- `test/roundupPage.test.ts`, "category and archive pages (62l)", 11
  tests:
  - the fixture's 13 cards in page order, named and pictured, title
    "Sally's Cookie Palooza";
  - the header banner and menu, the footer, "Sally's Classics", the
    description's prose links, the tools button, every category, page and
    Amazon link left out;
  - page 1 of 4 with the canonical's next page; read as page 2, page 3
    next;
  - an injected one-entry `ItemList`, and an injected `Recipe`, ignored on
    the list page; a one-entry `ItemList` on the single-recipe fixture
    kept as before;
  - a hand-written WordPress archive (body class `archive`, `.entry-header`
    titles, excerpts linking another site, "Continue reading", entry
    footers, a headingless card, another site's card, a sidebar, a footer
    card, `nav-links` pagination to page 7);
  - six cards with no list sign read as a list, five not (today's reason,
    word for word); a recipe page with eight cards stays one recipe; a
    list page with two cards says why;
  - `pageNumberOf`.
- The roundup tests before 62l pass unchanged: Sally's Thanksgiving pies
  (`ItemList`), the Halloween links roundup, the cross-site roundup, the
  single recipe.
- `test/roundupPicker.test.ts`: `pagesLine` / `pagesNote`.
- Playwright (`import-roundup.spec.ts`, the `importable-uploads` fixture
  seam): `roundup-archive.html`, a category page of three cards with a
  header card, a footer card, a `CollectionPage` and a page 2 (the same
  file at `?paged=2`); the picker lists the three, says "Page 1 of 2: page
  2 is not listed here.", and List page 2 lists page 2 with no pages line.

**Gates** (local, through `heavy.sh`, MemAvailable 8.5 GB):
`pnpm --filter recipe-editor typecheck` clean; vitest `roundupPage` and
`roundupPicker` 35/35; `importList`, `importListFormat`, `linkedBatch`,
`linkedRecipes`, `urlGuard`, `mcp`, `agentTools`, `cliJson`,
`curatorOnlineReads`, `curatorOnlineSearch`, `roundupActions` and
`specVersions` 231/231. The export `tsc`, the full suite and Playwright
(the new `import-roundup.spec.ts` case included) are CI's.

No backlog row names this; nothing struck.

**Review fixes** (review of `0eb3d3ee`; when unsure, main's behaviour)

1. A list page's URL no longer overrides the page's own Recipe: with a
   Recipe (or a recipe plugin's card), only a `CollectionPage` or the
   archive body class makes it a list page. A recipe at `/archives/123`,
   `/series/holiday/cake/` or `/cake/?page=2` with four cards stays one
   recipe. The fixture test that ignored a Recipe now says it is the
   `CollectionPage` and body class that carry it, and the fixture less
   both, with a Recipe, is read as one recipe.
2. The cards are read only when the body reader found no list, so a
   `/collection/10-cookies/` roundup with 12 cards after the post lists
   its 10, and a `/category/` page's 10 cross-site body links beat its 3
   same-site cards (Dl3). An `ItemList` of one no longer hands a page with
   a body list to its cards; it is read as main reads it.
3. Chrome is matched by whole class tokens and exact ids
   (`ARCHIVE_CHROME` is a set): `.off-canvas-content`,
   `.off-canvas-wrapper`, `.mdc-drawer-app-content` and
   `.has-footer-reveal` wrap the page and keep its cards. A `<header>` is
   chrome by position (outside every card, `<article>`, list item and
   `<main>`; `role="banner"` always), so a `.recipe-card`'s, a
   `.post-item`'s or a `.grid-item`'s header keeps its title. Beyond the
   finding: an element holding `<main>` is never dropped for its class,
   since Genesis wraps the posts in `.content-sidebar-wrap` and a theme
   in `.has-sidebar`, both of which the body reader's `sidebar` word
   matches.
4. A recipe plugin's card (`wprm-recipe-container`, `wprm-recipe`,
   `tasty-recipes`, `mv-create-card`, or a `.recipe-card` holding
   ingredients) counts as the page's own recipe for this choice, so a
   recipe page with broken JSON-LD and eight cards is not a list.
   `hasRecipe` itself still means a JSON-LD Recipe, as before.
5. `readPages` takes a next page only on this list's path (the URL's or
   the canonical's, less `/page/N/`), for `rel="next"` and the
   pagination's links alike: `/category/x/` never offers
   `/category/other/page/2/`.
6. No change: the online search stays bounded; the note is under "Where
   `pages` shows".
7. The fixture's prose (the category description, the blurbs, the Yoast
   graph's descriptions and caption) is placeholder text now; its
   structure, types, links and card titles are as fetched.
8. Tests for each, in `test/roundupPage.test.ts`: an `/archives/N`,
   series and `?page=2` recipe; the strong-sign Recipe; broken JSON-LD
   with each recipe plugin's card; a `/collection/` roundup with extra
   cards; a cross-site category body list with and without an `ItemList`
   of one; five wrapper classes and three card classes with headers; a
   wrong `rel="next"`.

An open edge, left as main reads it: a list page with no `<article>`
and no `.entry-content` has `<main>` or `<body>` as the body reader's
root, so the body reader lists its cards itself (with, from `<body>`,
whatever chrome the body reader keeps); the archive reading, which
would leave the chrome out, is not tried there.

Gates for the fixes (local, through `heavy.sh`, MemAvailable 8.6 GB):
`pnpm --filter recipe-editor typecheck` clean; vitest `roundupPage`,
`roundupPicker`, `importList`, `importListFormat`, `linkedBatch`,
`linkedRecipes`, `curatorOnlineReads`, `curatorOnlineSearch`,
`roundupActions` and `mcp` 189/189 (`roundupPage` + `roundupPicker`
42, 7 of them new).

**Decisions**

- **Dl1 — the cards are read when the body has no list, on a list page or
  with many.** A list page is said by its `CollectionPage` or its body
  class, or — when the page has no Recipe or recipe card of its own — by
  its path or page number; never by its SEO list alone. Without such a
  sign it takes six same-site cards and no Recipe of its own. A body list
  always wins over the cards (review fix 2). An `ItemList` of one never
  beats a list page's cards when the body has no list; an `ItemList` of
  two or more is read as before (Sally's roundup posts carry a full one).
- **Dl2 — page 1 only, plus a note** (the brief's conservative default).
  The next page is a list page of its own: List page 2 on the form,
  `pages.next` for the CLI and MCP. No crawl, so the polite gap (30-D5)
  never has to space a page run.
- **Dl3 — same-site cards only on an archive reading.** A category page
  lists its own posts; a true roundup of other sites is read from its
  body's links as before.
- **Dl4 — non-recipe posts stay on the list.** A category page's tips
  posts ("How to Freeze Cookie Dough") are cards like the rest. Importing
  one fails as "no recipe" per item, as it would from any roundup.

**Roger to confirm**

- l01: Sally's Cookie Palooza lists its page-1 cards (~138: Start Here,
  every year block, the tips and the latest posts, each once) and says
  "Page 1 of 4"; pages 2–4 are listed with List page 2 (and so on), not
  read together.
- l02: the "Sally's Classics" row above the footer is left out on every
  page; the gingerbread-house callout and the tips posts are kept.

## 62m — Several links: drop them in, import them in turn, flag what needs you

**Build** (Roger, 2026-12-07: "Maybe we can also have a multi-import page
where I can just drop in a bunch of links to sequentially import and see
the status of, signaling in the list for a user to come in and adjust when
necessary?"): a page to paste links into, a batch that imports them one
after another on the server, and a list that says what each became and
which wait for the person.

### Results

**The seat.** `importList` takes a third source, `links` (no `url`): the
person's own links, each read in turn as a roundup's pick is — one site at
a time, ≥ 15 s apart, every fetch through the fetch guard, at most `limit`
pages a call, the rest in `remaining`. Its body is
`controller/curation/linksImport.ts` (`importLinks`); `importList.ts`
gained only the source plumbing (the schema's `links`, the `needs-you`
status and `needs`, `url` optional on the result, the hand-off), so 62l's
list-page reader is untouched. Each link comes to one of:

| Status         | When                                                                                                                                       | Written |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------- |
| `imported`     | the page's own recipe data, no model in it, nothing partial, its slug free, no close name here                                             | yes     |
| `existing`     | a recipe was imported from this page (by source, before any fetch; or the recipe at its slug is this page's)                               | no      |
| `not-a-recipe` | no recipe data and nothing that reads as ingredients or directions (62a's look, before any model)                                          | no      |
| `needs-you`    | `model` (any model reading), `several` (the page holds several recipes), `partial`, `slug-taken` (with 54a's offer), `close-name`, `video` | no      |
| `failed`       | the fetch failed, the page answered an error, the guard refused it                                                                         | no      |

**The batch** (`controller/linkBatch.ts`, its record in
`controller/curation/linkBatchStore.ts`): `<jobs dir>/batches/<id>.json`
holds each link's state (Waiting → Importing… → Imported / Needs you /
Failed / Already here / Skipped), the chunk jobs and whether the person
asked it to stop; a held link's reading sits beside it
(`<id>.draft-<n>.json`). A driver in the editor's process runs the
waiting links three at a time (`LINK_BATCH_CHUNK`, the roundup picker's
chunk) as `import-list` jobs whose spec names the batch (`spec.batch`):
the job's sink writes each row as the link begins and ends, and is asked
before each link whether to stop. The server action hands the driver to
`after()`, so the writes' revalidation runs when it settles (37-T26) and
the page can be closed. A record that says running with no driver in this
process (the editor restarted) reads back stopped, its half-read link
waiting, for Resume.

**The page.** `/import/batch` (and Start from's sixth way, **Several
links**, in the new-recipe form): a paste box — every http(s) link pulled
out of whatever is pasted, each page once, in order (`extractLinks`,
`common/util/pastedLinks.ts`) — the count and the ones already here
before anything starts, Read with (61a) and when the model reads
(Only pages without recipe data / Every page / Never), then **Import N
links**, which opens the batch's own page, `/import/batch/<id>`:

- one summary line in a polite live region ("1 imported · 2 need you · 1
  skipped"), the batch's state and Stop / Resume;
- the rows, "Needs you" first and then Failed (a warning or destructive
  left rule, chips by token), each with why: "read by qwen3.5:9b — check
  its reading before saving", "“picker-soup” is taken by “Picker Soup” —
  save it as “picker-soup-localhost” or another slug", "looks like “…”,
  which you have";
- **Open in the form** (`/new-recipe?batch=<id>&link=<n>`): the form fills
  itself from the kept reading (the 36e picker for several recipes) under a
  note saying where it came from, why, the offered slug and the way back;
  saved there, the row reads Imported ("Saved from the form", found by its
  source when the batch page loads or is shown again);
- Retry on a failed or skipped link, Skip on a held, failed or waiting one,
  Job links to `/jobs`.

The page reads the batch every 2 s while it runs. Recent batches are
listed on `/import/batch`, newest first, with their counts.

**Attention.** The masthead's live chip has a sibling, "2 links need you"
(`links-need-you-chip`, to `/import/batch`), from `/api/jobs/live`'s new
`needsYou`; `/jobs` shows the same count, linked, beside "Import several
links". `/jobs` calls a chunk a "pasted-links import" (`displayKind`
`import-links`; the stored kind stays `import-list`) and labels it "3 pasted
links: host/path, …".

**Surfaces.** `recipes import-list --links <file|-> [--pick …] [--limit]
[--dry-run] [--llm] [--model]` (every link in the file or stdin, at most
50), which lists `needs-you` links with why and writes none of them; HTTP
`/api/import-list` with `{links: [...]}` and no `url`; MCP
`recipe_import_list` with `links` (no new tool, D4: 59 / 45). The editor's
batch record and drafts are the editor's alone: the CLI, MCP and HTTP
never set `batch`.

**Decisions**

- **Dm1 — what saves without a click, conservative.** Only a page whose
  own recipe data the importer read, with no model in it, nothing partial,
  its slug free and no close name here. Everything else that is a recipe is
  held (D7). Roger to confirm.
- **Dm2 — a close name is "Needs you", not "Already here".** Same source is
  Already here (nothing to decide); a close name from another page
  (`closeRecipeName`, the curator's "already have") may be another
  version, so it is held with a link to the one you have, to save anyway
  or Skip. Roger to confirm.
- **Dm3 — at most 50 links a batch** (`PASTED_LINKS_MAX`); more are counted
  and left out on the page, refused by the CLI and the seat.
- **Dm4 — the batch is driven in the editor's process, not a job kind of
  its own.** Each chunk is an ordinary `import-list` job (the machine
  queue, the site's polite gap, `/jobs`, Cancel); the record holds the
  state, the jobs the steps — as 62k's Dk3. A chunk job cancelled from
  `/jobs` stops the batch (its link failed, the rest waiting for Resume).
- **Dm5 — a site that refuses twice fails its links in a batch** ("left
  alone for an hour … Retry it later"), where the CLI and MCP get them back
  in `remaining`: a batch can't wait an hour between chunks.
- **Dm6 — a linked or pasted page that answers an error has failed, not
  "not a recipe".** `importPage` with `skipNonRecipe` throws `HTTP <n>`
  before the look; this reaches 62a's linked follow too (a 404 linked page
  now reads `failed`).
- **Dm7 — a video is held without a reading** ("open it to import it from
  the form"): its import is yt-dlp, its comments and possibly a picker —
  the form's, with Open in the form filling the URL field.
- **Dm8 — the way in is Start from's sixth way and `/jobs`, not the
  footer.** A footer link would move every signed-in baseline; Start from
  moves the new-recipe form's (its ways are now three a row on a wide
  screen).

**Tests.** `test/pastedLinks.test.ts` (new): links from lines, prose,
markdown and brackets; each page once; the cap; the count line, the rows'
order and the status words. `test/linkBatch.test.ts` (new; a loopback site,
a fake clock for the seat, real unpaced jobs for the batch, a stand-in
model): a clean page saved and the rest held with why (partial, several,
not a recipe) with one commit; a taken slug held with its offer and a
close name with the recipe you have; the model's reading held, never
written; a video held unfetched; already here by source, unfetched; the
cap and `remaining`; a dry run; the source refusals before any fetch; a
sink told each start and end and stopping when asked; a batch in two chunk
jobs read back with its drafts and its needs-you count, and not from
another corpus; a held link saved from the form read back Imported, and
Skip; already here at the start; Stop then Resume; a restart read back
stopped and resumed; Retry; the CLI's `--links`; `/jobs`' kind and label.
`playwright/tests/import-batch.spec.ts` (new): four local links pasted
(with a repeat left out), Import, the counts and each row's state and why,
the live-region rule, axe twice, the chip, Open in the form, Create, the
row Imported from the form, and the batch listed. `edit-form-frame.spec`
counts six ways and opens Several links.

**Gates (local; MemAvailable 6.4–9.1 GB, through `heavy.sh`):** `pnpm
--filter recipe-editor typecheck` clean; vitest `pastedLinks`,
`linkBatch` and `linkedBatch` 52/52; `importList`, `jobsBoard`,
`cliJson`, `urlGuard`, `importListFormat`, `jobStory`, `jobs`, `mcp`,
`importModel`, `curatorHeld` and `agentTools` 240/240 after
`jobsBoard`'s `/api/jobs/live` answer gained `needsYou: 0`; ESLint on the
new and changed editor files clean. The export `tsc`, the full suite and
Playwright (`import-batch.spec`, `edit-form-frame.spec`) are CI's.

**Baselines.** The new-recipe form's Start from has a sixth way, so
`new-recipe-form.png`, `new-recipe-form-overwrite.png` and
`edit-form-mobile.png` (if it shows Start from) move; they have to be
regenerated in Docker.

**Review fixes** (review of `dc553f24`):

1. **Skip while a chunk runs.** The sink's `started` claims a row only
   while it still waits and says whether it did; `importLinks` leaves a
   link it couldn't claim (skipped by the person after its chunk began)
   unread, and `ended` writes only a row this chunk claimed. Test: Skip
   link 2 while link 1 is read — link 2 never fetched, one commit.
2. **A chunk job is not retried from `/jobs` or `recipes jobs retry`.**
   `retrySpecFor` refuses an `import-list` spec with `batch` (`usage`,
   naming `/import/batch/<id>`); the job page shows that link instead of
   Retry (`batchOfSpec`, `listing.ts`). The CLI's own `--links` run (no
   `batch`) is retried as before. Test on a real chunk job's record.
3. **The driver's last write re-checks.** "done" is decided inside the
   write (`doneUnlessWaiting`): a Retry that landed since the driver's read
   is driven, not stranded. Test: a hook after the driver's read lands the
   Retry in that window; the link is imported, two chunk jobs.
4. **`/new-recipe?batch=&link=` reads the batch as this corpus's**
   (`openHeldLink`: rechecked, the content-directory check) and fills the
   form only while the row still needs you; one imported, skipped or
   failed since says so with its recipe and fills nothing, so a reopened
   tab can't Create a second copy. Test, and the spec reopens the link.
5. **Saved from the form, settled by batch and link.** The form carries
   hidden `fromBatch` / `fromBatchLink`; `createRecipe` / `overwriteRecipe`
   settle that row from the slug their redirect lands on
   (`settleLinkFromForm`, `redirectedRecipeSlug`), whatever the source URL
   became. `linksNeedingYou` (the chip, `/jobs`) rechecks held batches by
   source, so a link saved elsewhere clears the chip without the batch
   page. **Several recipes on one page: the limit, recorded** — saving one
   settles the row Imported; it keeps its `several` reason and says "The
   page holds more recipes than this one — import another from it" (the
   form with the link), not "Imported 1 of N". Tests.
6. **The curator bridge.** `FETCHED_URLS.recipe_import_list` includes
   `links` (each refused up front, before any fetch); near-miss checks
   each link (`NEAR_MISS_LIST_TOOLS`); the held card says "Import N
   links". Tests in `agentTools`, `agentNearMiss`, `curatorHeld`.
7. **A11y.** Open in the form, Retry, Skip and Job are named for their
   link ("Skip link 3, Picker Soup", the visible word first, 2.5.3); Job
   is at least 24 × 24 px. The phone chip's name matches the desktop's
   ("2 links need you").
8. **Tests.** The chip is asserted by its exact name on the shown chip;
   the Stop test checks one chunk job, nothing half-read, the imported
   ones first and only they fetched, and each page read once across Stop
   and Resume; Skip-while-running and the refused chunk retry are tests.

Gates after the fixes (MemAvailable 7.2–7.8 GB, through `heavy.sh`):
`pnpm --filter recipe-editor typecheck` clean; vitest `linkBatch`,
`pastedLinks`, `agentNearMiss`, `curatorHeld` 62/62; `linkedBatch`, `importList`, `jobsBoard`, `cliJson`, `urlGuard`,
`importListFormat`, `jobStory`, `jobs`, `mcp`, `importModel` and
`agentTools` 245/245. Playwright and the export `tsc` are CI's; no
baseline moved with these fixes.

**CI fix** (Recipe shard 2/4: `import-batch.spec` timed out on the recipe
page's Multiply after Create from the held link, 3/3). Not the server
settle: the create redirected and the row settled. The spec's held page,
`batch-lentil-stew.html`, was headings and a list, and the stand-in model
reads a recipe as its name, the lines up to a blank line, then the method —
so it found no recipe (the row said "qwen3:8b found no recipe on it", which
the spec's `toContainText("qwen3:8b")` let through), the form got only the
page's title and description, and the saved recipe had no lines, so no
Multiply. The page is now in the stand-in's shape (one paragraph of lines,
then the method); the spec checks the reason says "read by qwen3:8b — check
its reading", the form's first line, and the URL after Create; a unit test
in `linkBatch.test.ts` pins that the page reads as a recipe to the look and
to the stand-in, with grounded lines. The server's `⨯ SyntaxError:
Unexpected end of JSON input` in that shard's log is `/search/terms`, from
another spec.

- **Tm1 — a stand-in model reads a fixture page's text, not its HTML.**
  `pageText` turns headings and lists into markdown with blank lines
  between, which the stand-in reads as a name with no lines. A spec that
  wants a model reading gives the page its lines right after the name.

**Roger to confirm**

- m01: a pasted page with its own recipe data, no model, a free slug and no
  close name saves without a click; everything else that is a recipe waits
  for you (Dm1).
- m02: a recipe of a close name from another page waits for you rather
  than reading "Already here" (Dm2).
- m03: "Several links" in Start from and `/import/batch`, linked from
  `/jobs`; no footer link (Dm8).
- m04: a site that refuses twice fails its links in a batch, with Retry
  (Dm5).

## 62n — Add groups from the source

**Build** (Roger, 2026-12-07: "Is there a way to, after importing a recipe
without AI reading, then tell the AI to read and fill in gaps (e.g.
ingredient groups which tend to be missing in SEO)?" — and, later the same
day, "I'm actually on the create page because I'm importing"): "Add groups
from the source" puts the source's ingredient and step groups ("For the
crust", "For the filling") around a recipe's lines, on the new-recipe form
right after an import and on the edit page. Before this, Fill gaps filled
only empty fields, Re-read with AI was import-time only, and Edit with AI
rewrote from an instruction without reading the source.

### Results

**What changed**

- **The card, read by code** (`common/util/cardGroups.ts`, `cardGroups`).
  schema.org's `recipeIngredient` is a flat list, so a page's JSON-LD
  drops its ingredient groups; its recipe card keeps them. The mapper
  already keeps step groups that ride in the JSON-LD (`HowToSection`), so
  a step list comes in flat only when the page's data has none. Read, in
  order:
  - a known plugin's lists: WP Recipe Maker's
    `.wprm-recipe-ingredients-container` / `-instructions-container`
    (their `.wprm-recipe-group-name` headings), Tasty Recipes'
    `.tasty-recipes-ingredients` (an `<h4>` or an all-bold paragraph),
    Mediavine Create's `.mv-create-ingredients`;
  - a card's own lists (`recipe-card`, `wpzoom-recipe-card`, an element
    typed schema.org/Recipe…): an element whose class says
    "ingredients", else the run after the card's "Ingredients" heading up
    to its "Instructions" — `<h3>`/`<h4>` + `<ul>` inside;
  - the page's microdata: the smallest element holding every
    `itemprop="recipeIngredient"`.

  A heading is an `<h1>`–`<h6>`, a class naming a group's name, an
  all-bold paragraph, or an all-bold `<li>` ending in ":"; the list's own
  title ("Ingredients") is none. A part counts with a named group and two
  groups with lines. `lists` says which lists the card has, grouped or
  not.

- **Laid as structure only** (`common/util/lineGroups.ts`,
  `applySourceGroups`). Headings go in around the lines; each line object
  is kept as it is (a step's `uses` too). A line is placed when it matches
  a source line by its words (`matchScore`: markup undone, folded, units
  spelled one way, plurals off; at least 60% of its words in the source
  line and a third of the source line's in it), each source line placing
  one line. A list already grouped is `already`; too little matched is
  `no-match` (Dn4).
- **The model, only where the card can't say** (`controller/llm/
groupLines.ts`). With no ingredient list code can read (no card, no
  microdata) and flat ingredient lines, the model reads the page's text
  and answers headings and line numbers, never lines. Checked whole:
  every line number once, in order; a heading must be on the page (folded,
  without its colon); the first group alone may be unnamed; two groups at
  least. Anything else refuses the answer with a warning that says why.
  A stand-in model only in tests.
- **The job** (`fill-groups`, `controller/curation/fillGroups.ts`):
  - over a form's draft (the lines as the form holds them, and the
    source link) or a stored recipe (`slug`, with the corpus);
  - nothing to do (both lists grouped or empty) answers without a fetch;
  - else the source page is fetched once on its site's queue, as an
    import's, and read as above;
  - its model is the fill's (61b "other AI tasks", `taskModelAsk`), and a
    read token never spends Claude (`noClaude`);
  - it answers the groups as text (`groups`), what laying them on the
    lines did (`ingredients`, `steps`: status, headings, placed of total,
    the lines that matched nothing, `moved`) and the change as a patch.
- **The import keeps the card's groups** (`withSourceGroups`, in
  `importPage` and the form's `reduceRecipeImport`): when laying them
  would group a list the reading has flat, the reading carries them as
  `sourceGroups`; when the card lists its ingredients flat, a
  `sourceGroups` with none. Never applied there (Dn5).
- **The new-recipe form**: where the import's result shows (after the
  linked recipes' pick list), "Add groups from the source" for a page's
  import (not a video, a paste or a photo):
  - with the card's groups at hand it names them ("The page's recipe card
    (WP Recipe Maker) groups this recipe: For the crust, For the filling,
    Crust, Filling.") and lays them at once, with no second fetch;
  - with no card the import could read, flat lines and a model set up,
    it runs the job (one polite fetch) and lays what the model read;
  - a card that lists its ingredients flat offers nothing.
- **The edit page**: the same strip under Edit with AI, for a recipe
  whose source link is a page and whose lists aren't both grouped. It
  always runs the job, over the form's current lines.
- **Marked until kept or undone** (`common/components/Form/groupsMark.tsx`):
  - the groups are set in the form in place (no remount), so nothing else
    typed is touched;
  - Ingredients and Steps each show a bar while the list holds what the
    grouping left: who read the groups ("Groups from the source: For the
    crust, For the filling. Read from the page's recipe card (WP Recipe
    Maker); no line was changed."), Keep and Undo. A model's says the
    headings are the page's words, placed by the model — check them;
  - the strip's summary names the headings per list, the lines that
    matched nothing (and where they went), and an Undo for the lists
    still marked (none once both are kept or undone: it says which);
  - an edit by hand hides the bar; the summary's Undo then takes out only
    the headings it put in and puts the lines it moved back in their
    order (a line changed since keeps its place, and it says so).
    Nothing is written until Create or Save (Dn6).
- **The CLI**: `recipes fill <slug> --groups [--dry-run] [--yes] [--model]
[--out patch.json]` prints who read the groups, each list's headings or
  why none, the unmatched lines, and writes what the card gave (one
  commit, `recipes update`'s patch). A model's grouping is printed and
  written only with `--yes`; `--dry-run` writes nothing (Dn3). `--groups`
  refuses the gaps fill's own options. Over `--remote` it is `POST
/api/recipe/<slug>/groups` (`{model?}`, a read token's Claude is 403).
  No MCP tool (there is no fill tool there).
- `/jobs` lists `fill-groups` with the curator's kinds ("add groups to
  <slug> from its source", "add groups from <host>…").

**Decisions**

- **Dn1 — its own job kind.** `fill-groups`, not a `fill` option as the
  brief offered: on the new-recipe form there is no slug, the edit page
  groups its current lines, and the answer is another shape. The CLI is
  still `recipes fill <slug> --groups`.
- **Dn2 — the model only where the card can't say.** It groups ingredient
  lines only, and only when the page has no ingredient list code can read.
  A card that lists its ingredients flat is a page that does not group
  them: asking a model there would invent groups. Steps are grouped by
  code alone.
- **Dn3 — the CLI writes the card's reading, a model's with `--yes`.**
  Conservative, as the brief asked.
- **Dn4 — the recipe's order is kept when it can be.** When the placed
  lines already run group by group, a heading goes in before each group's
  first line and a line that matched nothing stays where it is (inside
  the group around it). When the recipe's order differs from the page's,
  the placed lines move under their groups; the unmatched ones before
  the first placed line stay ahead of the first heading and the rest
  follow the last group; both are said. Placed needs half the lines and two
  groups with lines, else `no-match`.
- **Dn5 — kept at import, not applied.** The card's groups ride with the
  reading so the form needs no second fetch, but they go in only on
  "Add groups from the source", marked.
- **Dn6 — marks like Fill gaps'.** They don't hold Save; Save (or Create)
  is the approval, with Keep and Undo before it.
- **Dn7 — headings as the house has them.** An ingredient group is a
  heading row `Name:` (`type: "heading"`, as `descriptionRecipe` and
  `mergeReadings` write them); a step group is a named `InstructionGroup`.
  A page's trailing colon is dropped from the name first.

**Roger to confirm**

- n01: the card's groups go in only when you press "Add groups from the
  source". Since code reads them, the import could put them in by itself,
  marked, instead.
- n02: the edit page offers the strip on every recipe whose source is a
  page and whose lists aren't both grouped. It could instead stay hidden
  until asked, as Fill gaps' compact line does when nothing is empty.
- n03: the model groups only when the page has no card the code can read.
  A card listing its ingredients flat gets no model.

**Gates** (local, through the heavy slot):

- `pnpm --filter recipe-editor typecheck` and `pnpm --filter
recipe-website exec tsc --noEmit`: clean.
- `pnpm exec vitest run`: 5951/5952. The one failure,
  `queue.test.ts`'s "holds a site's gap from the previous holder's
  release", is a timing test under load; it passed 39/39 alone.
- Playwright in Docker, production: `add-groups.spec` 2/2 (after a fix to
  its own assertions: a step has a `name` field too, so a group is told
  by its nested `instructions[i].instructions[j].text`);
  `edit-form-frame.spec` (the `new-recipe-imported.png` baseline
  unmoved) and `fill-gaps.spec` 11/11.
- Playwright in Docker, `next dev`: `add-groups.spec` 2/2, the first
  flaky — the import's first run compiles before it answers, past 5 s;
  that wait is 30 s now.

**Review fixes** (the review of `16c0a5b3`; no blockers):

1. A line the page has twice ("1 egg" in the crust and the filling) pairs
   by occurrence — the k-th in the recipe with the k-th on the page —
   not by distance in the lists, which lines the page lacks shifted (a
   leading "kosher salt" sent the first egg to the filling and moved the
   salt under it). When lines do move, the unmatched ones before the
   first placed line stay ahead of the first heading (`leading`); the
   summary and the CLI say which went where (`unmatchedWords`).
2. The summary's Undo shows only while a list is still marked, names
   those lists, and its message says what it undid ("Undone: the step
   groups are out again. The ingredient groups you kept stay."); with
   both settled it says "Kept: … Undone: … Save writes what you kept."
   The mark remembers how each list was settled (`settled`).
3. Undo after a hand edit puts the lines a grouping moved back in their
   order (`restoreOrder`: by identity, else an equal line; a line edited
   since keeps its place, said).
4. Edit as text keeps its own copy of the list: it is keyed on
   `useGroupsRevision`, which changes whenever a grouping or its Undo
   sets a list, so the next keystroke no longer drops the headings.
5. A card read by code names no model: the job attaches `modelUsed` to a
   `fill-groups` result only when the model was asked (`modelAsked`), and
   the CLI ignores it for a card from any editor.
6. One live region (the strip's message, mounted from the start); the
   summary and the bars are not live (the bars are labelled groups).
   Focus goes to the summary (else the strip) when the button goes on
   start or the summary's Undo, and to the section's heading when a
   bar's Keep or Undo takes the bar away — after React commits (55a's
   counter and effect).
7. Overlap with 62l/62m: only this doc conflicted (62l merged first, its
   section kept before this one). 62m's form draft does not call
   `withSourceGroups`, so a batch's draft opened on the form costs one
   extra fetch on "Add groups from the source" — harmless, no change.

Tests: `test/addGroups.test.ts` (a line twice across groups and within
one, unmatched lines kept ahead when lines move, `modelAsked`, the CLI's
words for a card and a model) and `test/addGroupsForm.test.tsx` (the
real form with the card's groups at hand: the summary's Undo after a
Keep and after both, Undo after a hand edit, Edit as text past a
keystroke and back, one live region and where focus goes,
`restoreOrder`). `add-groups.spec` checks the summary once both bars are
settled.

**Trap** — a step row has an `instructions[i].name` input as a group
does. A spec tells a group by its nested
`instructions[i].instructions[j].text`.

**Tests** — `test/addGroups.test.ts` (made-up fixtures in
`test/fixtures/groups/`: WPRM, Tasty, a plain card, a flat Mediavine card,
a page with no card): the card reader per plugin; line matching through
markup, units and fractions; headings placed, a line left in place,
lines moved, a lead group with no heading, already grouped, no-match,
steps kept whole; the model's answer refused for an invented heading, a
missing, repeated, invented or out-of-order line; a stand-in model; the
job's seat with the page given (card, model, flat card, nothing to do, a
video). `playwright/tests/add-groups.spec.ts` with
`uploads/groups-tart.html` (a WPRM card whose JSON-LD is flat): the
new-recipe form's import → Add groups → both lists marked → Create
stores the headings; the edit page's job → Keep the ingredients, Undo the
steps → Save stores only the kept.

## 62d — The confirm-page answers

Built when Roger answers pages 60 and 61; the orchestrator reads their
`answers` collections once he says he's done, and each change becomes a
phase here.

## Close-out

Code closed 2026-12-08 (main `a5c84647`). The workstation runs it (`BUILT_FROM` `a5c84647`, `/api/health` 200).

| PR  | What                                                                            |
| --- | ------------------------------------------------------------------------------- |
| #4  | Skeleton: roadmap, Roger's picks, decisions                                     |
| #5  | 61's real check results; 62e added from the case rerun                          |
| #6  | 62c: Ask keeps its words                                                        |
| #7  | 62b: a local load checks free VRAM first                                        |
| #8  | 62e: the online search's reads, musts and occasion words                        |
| #9  | 62a: linked recipes as a batch                                                  |
| #10 | 62f: musts read from the lines, the best row per site                           |
| #11 | 62g: a follow-up searches the dish, reads the homemade-dough page first         |
| #12 | Close-out                                                                       |
| #13 | 62h: a linked homemade dough counts as making the dough                         |
| #14 | 62i: Continue with Claude when a local curator run stops on a full GPU          |
| #15 | Close-out 2                                                                     |
| #16 | 62k: queue several held imports on /curator and walk away                       |
| #17 | 62j: a split count is quotas over the set; equipment asks search the pan's uses |
| #18 | Close-out 3: 62j, 62k, the rerun                                                |
| #19 | 62l: a roundup from a category or archive page                                  |
| #20 | 62m: a multi-import page, links imported in turn, what needs you flagged        |
| #21 | 62n: Add groups from the source, on the create and edit pages                   |
| #22 | Close-out 4: 62l, 62m, 62n, the outage                                          |

- **Reviews.** Every phase had a read-only review before it was pushed, and each review found real issues. Three examples: 62e's preferred-site filter dropped the holiday, so a plain Sally's cookie could approve itself for "Christmas cookies"; 62a's form path could rewrite a stored recipe with no Save (D7); 62f read a yeast line that mentions the dough as bought dough. Workers past ~300k tokens handed over to fresh finishers (62a, 62e, 62f, 62g).
- **CI fixes made by the orchestrator:** 62b's `urlGuard` pin (`aiModels.ts` no longer fetches), 62e's `never[]` union in `intents/text.ts`, 62a's two new-recipe form baselines (Docker), and 62f's wish dedupe (a wish names the bound food only when its core is that food).
- **The w03 reruns on qwen3.5:9b** (scratch clone at content `f4f80a83`, GPU windows from the transcription session, nothing paused):

  | Run | After                   | Online cases (×3)                                  | Others (×1) |
  | --- | ----------------------- | -------------------------------------------------- | ----------- |
  | 1   | 61 (2026-12-06 morning) | e 2/3, j 3/3, k 1/3                                | —           |
  | 2   | 62b + 62e               | e 3/3, j 3/3, k2 3/3, k 0/3, v 0/3, x 0/3          | 26/26       |
  | 3   | 62f                     | e, j, k, k2 3/3, v 0/3; x 3/3 after the dedupe fix | —           |
  | 4   | 62g                     | v 3/3                                              | —           |

  Run 2's k misses came from a badly degraded SearXNG (brave, duckduckgo and google cse down; Bing first-word only); run 3 had a healthier search. Each code miss became a phase: 62e (e, k), 62f (v, x), 62g (v).

- **Manual checks on the workstation** (2026-12-07):
  - **Linked pick, real page** (Sally's apple pie, dry run, held): the list showed the pie crust and the measuring guide; the crust came back "existing", and the guide "not-a-recipe" after one short model read, because it lists amounts (Da2 errs toward reading).
  - **Ask on qwen:** "christmas cookies with molasses" → `tag:christmas-cookies molasses` (it was `/tags/christmas`). "a smoky mezcal cocktail" → qwen named three tags that don't exist and fell back to a plain word search (backlog row added). "something quick with chickpeas…" → What can I make with chickpeas.
  - **Owed:** the Auto import while transcription holds the GPU (61's real check) and a VRAM refusal (Auto → Claude, Local → the message). The transcription lane was held (paused) by another hold for the whole of 2026-12-06 and 07, so no transcription ran.
- **Claude spend:** about $0.04 (61's real check) plus the Ask checks; the cases ran on qwen.

**Confirm page:** https://claude.ai/artifact/J2uRCqwbLgRXNRzZLRUv4c (23 rows, 5 questions: a03, b02, c02, f01, g04). Epic 60's and 61's pages are still unanswered; 62d builds from them.

**Roger's steps:** none required. The Pi deploy is his whenever he likes.

### Roger's answers (2026-12-07)

Roger answered the confirm page on 2026-12-07: 21 OK, one Change, one OK with a note.

| Row | Answer                                                                       | Built in |
| --- | ---------------------------------------------------------------------------- | -------- |
| f01 | Change: "Linked homemade dough should count"                                 | 62h, #13 |
| b04 | OK, note: "Maybe offer a button to pick the convo up with Claude if desired" | 62i, #14 |
| g04 | OK: a follow-up keeps one dish once                                          | —        |

Each phase had a review before it was pushed, and fresh finishers made the fixes. For 62h these were a link on a line that buys the dough, case v's scorer being looser than the curator, a "see recipe" on a bought line, and a bought line's own-dough alternative. For 62i: a local `web_search` replayed to Claude, a second pick-up, focus after a failed click, and two missing tests. The review confirmed the TEST_MODE Claude override can't carry the real key or leave loopback. Main is `697e61ba`.

**The w03 rerun after 62h and 62i** (qwen3.5:9b, 2026-12-07, search degraded again: brave, duckduckgo and google cse down):

- v: 3/3.
- One pass each, until the run stopped at t:
  - e, f, i, g, h, j, k2, l, m, n, o, p, q, q2 and r passed;
  - k and x failed. Both held nothing on a degraded pool and are not regressions. In x, the judge took "uses leftover chili" literally against pages that say "chili", so a backlog row was added.
- The machine ran low on memory, and Claude Code stopped the run at t. t, s, s2, u, u2 and w–w9 didn't run on this code; they rerun in the next GPU window.

### Roger's two asks (2026-12-07): 62j and 62k

- **62j (#17):** "the request for 'two standard recipes, two non-standard' was misinterpreted by wishes to be 'Must's that were applied to three recipes". The takoyaki/aebleskiver run `01M9742B6FF0CBW2Q9JZHS2N6B` counted 3 instead of 2 + 2 and judged both quotas on every page. It searched the pan as a dish, and its "You have" list was prefix noise ("pan" → panna cotta). 62j reads a split count as quotas over the set, searches an equipment ask for the pan's uses, matches "You have" on whole words, and adds case y. Three review rounds fixed two blockers and seven other findings. A post-rerun fix made "fried" and "for" classic words and stopped the judge's group names ("for Group G1") reaching the answer.
- **62k (#16):** "click 'Import' on multiple recipes, queue them, and be able to walk away". On `/curator`, Import now queues a server-side import job and returns at once. Other cards stay clickable, "Import all" queues the rest, and the cards read their state back after a reload or from another device. Retry never renames or duplicates. The review's six findings were fixed, including the poll stopping after one failed read.
- **w03 rerun after 62h–62k** (qwen3.5:9b, 2026-12-07; brave, duckduckgo and google cse down, yahoo erroring):
  - y: 2/3. The miss read a fried-takoyaki name as a version, which the post-rerun fix corrects.
  - e, k2, v: pass.
  - t, s, s2, u, u2 and w–w9: all pass. These were the cases owed from the memory-stopped run.
  - j, k, x: 0/1, all on degraded search, with no 62j cause: j's page-2 fallback returned nothing, and k's search returned Wikipedia and Best Buy. x is the known "leftover chili" fragility (backlog row).
  - Main is `cc31a2a4`.

### Roger's three asks (2026-12-07): 62l, 62m, 62n

- **62l (#19):** "ignore the SEO info and go straight to reading the page as an article and collecting links". A category or archive page whose SEO names no list, or one recipe, is read by its post cards, page by page.
- **62m (#20):** "a multi-import page where I can just drop in a bunch of links". `/import/batch` takes pasted links, imports them in turn on the server, and flags in the list what needs the person. The CLI twin is `recipes import-list --links`.
- **62n (#21):** "after importing a recipe without AI reading, then tell the AI to read and fill in gaps". "Add groups from the source" puts the source's ingredient and step groups around a recipe's lines, on the create page after an import and on the edit page.

**Live checks (2026-12-08)**, all read-only on the workstation (content repo HEAD unchanged at `960ff4df`, tree clean):

- `import-list --links <file> --dry-run --json` with two Sally's links, through `RECIPE_API_URL=http://localhost:3000`: `overnight-cinnamon-rolls/` is `existing` (`homemade-overnight-cinnamon-rolls`, not fetched); `lemon-bars/` is `would-import` ("Lemon Bars"). One request; job `01M9BKXV159DFX4A3EZ0QJTH6F`.
- `/import/batch` is in the build's route list. Signed out it redirects to `/login`, like every page.
- `recipes inspect-list https://sallysbakingaddiction.com/category/sallys-cookie-palooza/ --json`: source `archive`, 138 items, pages `{page: 1, last: 4, next: …/page/2/}`; job `01M9BM07R63NEZRA6RJFHW614D`.

**The outage.** A power outage on the evening of 2026-12-07 ended the orchestrating session mid-round. On #20, the fixer's push of `0f253314` started no workflow. An empty commit, `477d7587` ("ci: re-run checks"), started runs, but its push-run Typecheck (editor) and Unit tests were cancelled: two runs in one concurrency group. `gh run rerun <run> --failed` re-ran them green the next morning, and #20 merged on green and CLEAN. **Trap:** a pushed commit may start no workflow, and an empty retrigger commit can cancel jobs in the concurrency group. Prefer `gh run rerun --failed`.

**Confirm page, round 2:** https://claude.ai/artifact/AJLpg8eTGha1uQ3TL81kWM (24 rows over 62h–62n, 5 questions). j02: a group's number is also its cap. j06: "2 more" after a split looks for one of each. l01: page by page or all four pages. m01 (Dm1): what saves without a click. n01: groups only on a click, or automatically on import.

**Still owed:** the Auto import and a VRAM refusal while transcription holds the GPU; j, k and x rerun on qwen when SearXNG's brave, duckduckgo and google cse recover; 62d waits for Roger's answers on pages 60 and 61.
