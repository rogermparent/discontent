# Epic 56 — Roger's answers on the epic 54 and 55 confirm pages

> **This is the durable source of truth for epic 56.** Read it before
> touching the plan intent's removal path (`intents/planRemove.ts`), how an
> ask with several parts is handled, a plan being replaced, the curator's
> result cards (`editor/src/curator/ResultCards.tsx`), "I bought …" on a
> saved list, or the homepage screenshots. The orchestrator updates the
> roadmap **Status** column and the **Now** line. Workers add their phase's
> **Results** and **Traps** under their own headings, with decision
> amendments numbered by phase letter (`Da1`, `Db1`…). Background:
> `agent-epic-55.md` (55c, taking a dish off a plan: Dc1's readings, Dc2-2's
> "an ask that goes on holds nothing", which 56b replaces),
> `agent-epic-54.md` (54b, which never lets the open loop replace a plan's
> list; 54c, which brings the homepage, pantry and shopping into
> `/curator`) and `agent-epic-51.md` (intents run as plans, held writes,
> the case runner).

Status vocabulary: ✅ done · 🟡 next / in progress · ⏸️ deferred · ⤴️ superseded · 📝 proposed.

**Now:** 56a and 56d in progress (2026-12-01). The owed w03 qwen rerun
(cases e–q2) runs at the same time.

## Context

On 2026-12-01 Roger answered epic 54's confirm page (24 rows: all OK, three
with notes) and epic 55's (11 rows: 9 OK, 2 changed). The same day he
turned on SearXNG's bing and brave engines (a test search returned 54
results, with no engine unresponsive), pre-approved the curator-drive
skill's `drive.sh`, and paused the transcriptions so the GPU was
free for the qwen rerun that 55c's merge had left owed.

His words, and what each asks for:

| Row    | Answer        | Roger's words                                                                                                                                                     | Phase                  |
| ------ | ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| 55 c04 | change        | "Open up a UI showing all removals for the user to either accept individual or accept all"                                                                        | 56a                    |
| 55 c06 | change        | His pick was "Split and hold both": a compound ask is split into its parts, and each part is held as its own change to accept or skip                             | 56b                    |
| 54 b01 | OK, with note | "declare the intent to replace a group or list and then have UI show before and after to compare, with tools to either accept replacement or accept as new group" | 56c                    |
| 54 c08 | OK, with note | "Make sure to note what was done to the user so there's no surprises!"                                                                                            | 56d                    |
| 54 b03 | OK (yes)      | Add 54b's plan rule to the recipe-curator skill                                                                                                                   | 56d                    |
| 55 b02 | OK (yes)      | Homepage snapshots wait for the date line's text first                                                                                                            | 56d                    |
| 54 c10 | OK, with note | "we may need to add extra support to really plan a week with curator"                                                                                             | 56d (backlog row only) |

Every other row stays as built.

## Roadmap

| Phase | What                                                                                                     | Size | Branch                   | Status |
| ----- | -------------------------------------------------------------------------------------------------------- | ---- | ------------------------ | ------ |
| 56a   | Several removals in one ask: one held `group_remove_item` per dish, Accept per row or Accept all; case r | S–M  | `agent/56a-multi-remove` | 🟡     |
| 56b   | A compound ask split into parts, each part held on its own card; case s (after 56a)                      | M    | `agent/56b-compound`     | 📝     |
| 56c   | "Replace my X plan with …": before/after, then Replace X or Save as a new plan; case t                   | M    | `agent/56c-replace-plan` | 📝     |
| 56d   | c08's wording, the skill's plan rule, homepage snapshots wait for the date line, c10 backlog row         | S    | `agent/56d-small`        | 🟡     |

## Decisions

- **D1 — Autonomy**, as in epics 52–55: take the conservative, reversible
  choice and record it under **Roger to confirm**.
- **D2 — Nothing changes until it's accepted.** Every write the curator
  makes in this epic is held until accepted: each removal, each part of a
  compound ask, and a replacement. A held change can always be skipped.
- **D3 — Read in code where a rule will do** (55c's Dc1): the dishes, the
  parts of an ask and "replace" are read without a model call where the
  phrasing allows, so qwen can't misread them and Claude costs nothing.
  Whatever the rules can't resolve is named in the answer and never
  guessed.
- **D4 — `group_set_items` stays out of the model's loop** (54b,
  `AGENT_LOOP_HELD_BACK`). 56c's "Replace X" is a held write that code
  builds and only a person's click runs, never a call the model makes.
- **D5 — Never a real model in tests or CI.** Tests use a stand-in model.
  The w03 reruns follow each curator merge, on qwen3.5:9b only while the
  GPU is free, and on Claude only up to $2 for the whole epic.
- **D6 — No new MCP tool.** The counts stay at 59 tools, 45 pre-approved.
- **D7 — The gate is GitHub CI** (Roger, 2026-12-01). Local heavy runs go
  only through the heavy slot, and the transcription session is told.

## 56a — Several removals in one ask (55 c04)

"Take the turkey and the stuffing off the Thanksgiving plan" holds one
`group_remove_item` for each dish it can resolve (55c refuses several
dishes at `runPlanRemove`, `planRemove.ts:434`). The card lists every
removal with its own Accept and Skip, plus "Accept all", which sends one
review with every call. The review path already takes a subset
(`applyReview`, `review.ts:652`: calls left out stay pending), so the
server needs nothing new. A dish that isn't on the plan, or matches more
than one item, is named in the answer and never guessed. Case r.

### Results

## 56b — A compound ask, split and held (55 c06)

"Take the turkey off the Thanksgiving plan and give me a plan for 8" is
split into its parts in code. The first response lists the parts. Each part
runs through its own intent with its writes held, on its own card, accepted
or skipped by itself. This replaces 55c's Dc2-2 ("an ask that goes on holds
nothing"). The case runner scores every part. Case s. 56b starts after 56a
merges, because it builds on 56a's card for several changes.

### Results

## 56c — Replace a plan, with before and after (54 b01)

"Replace my Christmas plan with …" is recognised in code. The new list is
built the way a new plan is (`runPlan`, `plan.ts:637`), then held with a
before/after comparison (the Before/After `<dl>` of
`common/components/ShoppingPage/MergeProposals.tsx`) and two actions:

- **Replace Christmas**: one held write that sets the plan's items, run
  only on that click;
- **Save as a new plan**: the `group_create` a plan holds today.

Replacing a shopping list the same way is noted as the next step, and
built here only if it turns out small. Case t.

### Results

## 56d — Small items

- **54 c08.** When "I bought eggs" ticks eggs on a saved list
  (`boughtChanges`, `intents/lists.ts`), the answer names the list, links to
  it, and says the eggs were ticked on that list, not added to what's on
  hand. A note that they were already ticked names the list too.
- **54 b03.** 54b's plan rule (never replace a plan's whole list; add or
  remove one item at a time) goes into the meal-plans section of
  `.claude/skills/recipe-curator/SKILL.md`.
- **55 b02.** Homepage screenshots wait for the date line's text before the
  snapshot: give `TodayLine` a test id, and wait on it in `visual.spec.ts`,
  `mobile.spec.ts` and `empty-state.spec.ts`.
- **54 c10.** A backlog row: "planning a week with the curator", in Roger's
  words, with what it would take. It's not built in this epic.

### Results

- **54 c08.** `boughtChanges` (`intents/lists.ts`): a tick on a saved list
  now reads "Tick eggs on the saved list “Thanksgiving”, not added to what's
  on hand", its card links `/shopping?list=<id>` ("Open the saved list
  “Thanksgiving”", from `shoppingListHref`), the step line says the same,
  and the run's answer adds the link after the line. "Already ticked" names
  its list ("on the saved list “Thanksgiving”"; the main list keeps "the
  shopping list"). The main list's wording is unchanged, so
  `curator-intents.spec.ts` (a stubbed run on the main list) needed no
  edit; no case in `curator-cases.json` pins the text. When `list` is
  given (no scan), its name is looked up so it is never shown as an id.
  Tests (`test/curatorLists.test.ts`): the saved-list case pins the words,
  href and answer; a new case pins the already-ticked note.
- **54 b03.** The recipe-curator skill's meal-plans section says a plan is
  never replaced whole, that a new plan is `group_create`, that a named
  plan changes one item at a time, and that replacing on purpose is 56c's
  "Replace" path with Roger's click. It sits in a `claude-code-only` block:
  the editor's Claude already has `PLAN_RULE`, so the generated skill text
  and the prompt hashes are unchanged (no regeneration).
- **55 b02.** `TodayLine`'s `<p>` has `data-testid="today-line"`. A
  `waitForTodayLine(page)` helper in `playwright/support/visual.ts` waits for
  its `<time>` to be non-blank; it runs before the homepage snapshots in
  `visual.spec.ts` (three-recipes, two-pages, season rail, both footer
  tests), `mobile.spec.ts` (both) and `empty-state.spec.ts`. The export site
  renders the same `HomeIntro`, so the id is there too; no export test needs
  it. The `<time>` stays masked and nothing else changes, so no baseline
  moves (specs only, not run here: CI).
- **54 c10.** A backlog row, "Planning a week with the curator", with
  Roger's words and the open questions. Not built.
- **Gates.** Targeted vitest and `recipe-editor` typecheck, see the PR.
- **Roger to confirm.** A saved list's change now reads "…, not added to
  what's on hand": is that the wording he wants?

## 56e — The w03 misses: the online plan's read budget

The w03 rerun (2026-12-01, qwen3.5:9b, 27/30) missed j and k once each.
Neither case was wrong; the online plan's read budget was. Roger turned on
SearXNG's bing and brave the same day, and searches began returning
`http://go/v1/…` redirect rows (the host "go", no dot: ENOTFOUND) and
off-topic pages (britannica, calendardate). A read that failed still counted
against `ONLINE_INSPECT_MAX` (6), so:

- **j** held 2 of 3. Good pages were still unread when the budget ran out,
  one of them lost to one-page-a-site because every `go/v1` row has the
  host "go".
- **k** (run 2) held two croquettes without potatoes. Fitting pages
  (pioneerwoman, skinnytaste) were found but never read. Three pages read
  as recipes made "enough", so the plan neither read on nor ranked the
  pages that name potatoes first (Dg5's sort ran only when choosing).

The fixes are rules, with no model calls added (D3, D5).

### Results

- **De1 — Rows no page can come from are dropped at the search.**
  `unreachableHost` (`tools/webSearch.ts`) drops a result whose host has no
  dot (`go`, `localhost`, an intranet name), where SearXNG's rows are
  normalised and before `maxResults` is counted. It was chosen over
  `notRecipeHost` (`intents/text.ts`) because the open loop's `web_search`
  gets the same rows, and because a dropped row then leaves its place in the
  8 for a real one. So the online plan and the model loop never see a `go`
  row: no wasted read, and no `go` host taking one-page-a-site's slot. An IP
  literal stays: the fetch guard already refuses a private one (46a), and
  the tests' fixture pages are `127.0.0.1`. Special-use names with a dot
  (`.local`, `.internal`) are left alone: the guard and the resolver deal
  with them, and test fixtures use `.test` and `.example`.
- **De2 — A read that fetched nothing is forgiven.** `fetchedNothing`
  (`online.ts`) covers `inspect`'s "Could not fetch …" (a name that did not
  resolve, a site `SitePacer` dropped for now, a refused or reset
  connection, a timeout), the resolver's and socket's codes, and the fetch
  guard's `url_refused`. It leaves the cap the way an HTTP error does (Dg3),
  through one `forgive` under the same `ONLINE_REFUSED_FREE` (3). So a run
  still reads at most 9 pages. A page that came back without a recipe (a
  shop page, `partial`) still counts. A stopped run, a busy lock or an error
  after the fetch is not forgiven. The match is on words, not a code
  (review): `SiteDroppedError` and `inspect`'s fetch failure are both
  `import_failed`, and a new code would change the tools' documented error
  codes. A test drives the real dropped-site path (`inspectUrl` on a site
  with a machine drop) and checks that its message is the one matched, so a
  reworded message fails there. The risk: a new fetch failure worded
  otherwise would count again, which is the behaviour before 56e.
- **De3 — With an ingredient asked for, only pages that name it count
  towards "enough".** The one-word ingredient constraints
  (`constraintIngredients`, Dg5: "includes potatoes") are what code can
  read. A page fits (`fitsAsked`) when its name or ingredient lines name
  each of them. This holds even when no other page lists the ingredient, so
  three croquettes without potatoes are not enough. A page with no
  ingredient lines fits, because the code never marks a miss it cannot see
  (Dg5's review). `searchForMore` and its loop now count fits, so the
  searches for more and their reads (inside the cap) go on until N pages
  fit or the reads run out. The video gate still counts the pages read
  (review): a video past it searches for its dish and reads up to three
  pages outside the cap, so partial pages making N must not let each video
  spend them. A run still reads at most 9 pages, plus a video's stand-ins
  only when fewer than N pages were read at all, as before. With more than
  N read, the pick chooses. Dg5's "more of them first" sort now runs whenever
  a constraint is checked, on a check as well as a choice. Partial pages
  still fill in when there are too few fits, marked "misses …" as before.
  The step line says why it searches: "The pages gave 0 of 3 that name
  “potatoes”: searching for more …". A constraint the model judges ("a roux
  gravy", "saltine crumbs coating", "dairy-free") does not hold reading
  back. That stays the pick's call.
- **De4 — The case runner keeps the site drops (brief item 6 not
  built).** Back-to-back runs do carry run 1's drops into run 2 (the
  diagnosis stands): a drop lives in the process (`SiteState`) and on the
  machine's queue (`dropped.json`, 38b). A first version cleared both
  between runs. The review turned it down. It would delete drops that other
  processes (the workstation editor, the MCP server, a CLI import) wrote
  during a long rerun, and it would ask every site that refused twice once
  more per run, against 30-D5. After De2 the reset buys nothing: a "dropped
  for now" read is forgiven under the same cap, so run 2 loses no read to
  it. The runner and the queue are unchanged.
- **Optional items, left out.**
  - _Off-topic rows for the per-constraint searches_ (a title sharing no
    word with the subject). The rule would not have caught the examples:
    "Thanksgiving Day" on britannica shares "Thanksgiving" with the subject
    "Thanksgiving croquettes", and a stricter all-words rule would drop real
    dishes ("Leftover Turkey Croquettes"). Britannica is now forgiven by
    De2. Calendardate (a partial page) still costs a read.
  - _"damn" in FILLER._ It would not help. "Best Damn Oven Pulled Pork" and
    cookthestory's "Classic Pulled Pork in the Oven" score 0.857 with
    "damn" and 1.0 without it, so they are one dish either way. De1 of 53e
    setting it aside was right. Against Roger's "Pulled Pork" it scores
    0.67 or 0.8, never close.
- **Cases.** j and k stay as they are. The k shape (three partial pages
  read first, the fits on the next results page) is a unit test instead of
  a new case. The orchestrator reruns j and k on qwen after merge.
- **Tests.**
  - `test/curatorOnlinePicks.test.ts`, "the read budget (56e)":
    - `fetchedNothing` on the w03 transcripts' own error words;
    - `go/v1` rows never read, with the Bayless-shaped page after them read;
    - four reads that fetched nothing (loopback sites that hang up on
      every connection, kept listening so no other fixture gets their
      port), three forgiven, the fourth and a shop page counted, so 9 reads
      and the cap;
    - a dropped site's read through `inspectUrl`, whose real message
      `fetchedNothing` matches;
    - k's shape: three partial pages, then the fits on page 2, picked in
      their place;
    - no more fits: the partial pages offered, the fit first, misses
      marked;
    - partial pages making N with two videos after them: no video read, no
      search for a video's dish, only the two searches for more (the
      review's gate).

    Two existing tests changed with De3, and in both the code is right, not
    the old expectation. "A check" now expects the page whose lines name
    potatoes first. 53e's "lets a page of the same dish stand in" (De1-2)
    now holds the turkey croquettes, which list mashed potatoes, before
    Laylita's ham croquettes, which stand in for The Noshery's. Before 56e
    that check kept the model's order. The stand-in path it pins is
    unchanged. The first CI run of the new tests found nothing searched.
    They ran on an empty content directory, which has no indexes (F30),
    while every other run test in the file seeds a recipe first; now they
    seed one too.

  - `test/agentWebTools.test.ts`: dotless rows dropped before `maxResults`;
    `unreachableHost` keeps IP literals.
- **Gates.** CI. Nothing ran locally: the machine was short on memory (about
  2.4 GB free against the heavy slot's 6 GB floor), so the queued targeted
  vitest was stopped before it started. No Playwright either, since no page
  changed.
- **Roger to confirm.**
  - A read that fetched nothing now shares the 3 forgiven reads with HTTP
    refusals (at most 9 pages a run). Is that cap still right with bing and
    brave on?
  - With "includes potatoes" asked, the plan keeps reading until 3 pages
    name potatoes, or the reads run out. It may now read up to 6 (9) pages
    where it stopped at 3. Is the extra time all right?

## w03 — The curator cases on qwen3.5:9b

The rerun owed since 55c: cases e–q2, twice each, on main `69c69ce4` with
the scratch clone `e9f34a56`, and the GPU checked before every run. After
56a–56c merge: cases r, s and t, plus g and h. Each miss becomes a case and
a fix.

### Results

## Close-out

(Orchestrator: merges, reruns, workstation, Roger to confirm.)
