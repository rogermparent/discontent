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
- **A title's dish without its dressing (De2).** `bareTitleDish` (text.ts)
  drops asides in braces, brackets and parentheses (one the title cuts off
  too), a cook's possessive at the start ("Ree's", "Ree Drummond's",
  "Grandma's"; never a dish's own: "Shepherd's", "General Tso's",
  "Devil's"), a leading "This"/"My"/"Our"/"Your", praise ("Damn",
  "Amazing", "Outstanding"…), and what the title says after "Recipe" or a
  verb ("… Recipe is Outstanding", "… Recipe : 8 Steps", "… That Are
  Perfect") when two words of a dish stay. The close-to-yours check before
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
  `JUNK_HOSTS`. Every query leads with the dish (`searchSubject`:
  "croquettes Thanksgiving recipe", "best croquettes Thanksgiving recipe",
  the per-constraint and preferred-site queries too), and the preferred-site
  filter needs the dish's words, not the day's.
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
- **De4** — the query leads with the dish and keeps the occasion after it
  (not a second search without it): on a degraded engine that matches the
  first word, the dish leads; the occasion stays for engines that read the
  whole query. A subject that is only an occasion ("Thanksgiving",
  "Christmas recipes") is unchanged.
- **De5** — cases: the brief's first two (e under a degraded search, and
  the croquette whose only fit has no potato) are the existing e and k —
  e's bar is three held with none close to yours, and k's `mustUse:
["potato"]` already fails a potato-less hold — with unit tests on a
  stand-in search as their cases (`curatorOnlineReads.test.ts`). The third
  is the new k2; its ask adds "that I don't already have", as x's does,
  since without it `--intent auto` guesses mine.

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
`curatorOnlinePicks.test.ts` (dish first), the 53g rerun shape (Ree's and
Belly Full's pages no longer read), 56e's shop page (gives its read back:
one more read, five held) and `checkedConstraints`' unit test.

**Gates** — none run locally (MemAvailable stayed near 4 GB, under the
6 GB floor; D7): typecheck, vitest and Playwright are CI's. Pure readings
checked with `tsx` on scratch scripts (`bareTitleDish`, `occasionWords`,
`searchSubject`, `foodWords`, `junkResult`, `guessIntent` on k2's ask).

**Roger to confirm**

- e01: a read that comes back close to yours or with no recipe no longer
  uses up one of the six reads (up to four such a run).
- e02: a search title is checked against your recipes without "Ree's",
  "{Oven or Slow Cooker}" or "… is Outstanding", so those pages are listed
  "Close to yours" unread.
- e03: an ingredient you ask for ("with potatoes") is read from each page's
  ingredient lines, never the model's word, even when no page lists it.
- e04: a holiday in the ask is no food word, and the searches say the dish
  first ("croquettes Thanksgiving recipe").

## 62d — The confirm-page answers

Built when Roger answers pages 60 and 61; the orchestrator reads their
`answers` collections once he says he's done, and each change becomes a
phase here.

## Close-out

_(orchestrator)_
