# Epic 54 — Roger's epic 53 answers: taken slugs offered, plans not overwritten, more of the curator

> **This is the durable source of truth for epic 54.** Read it before
> touching curator imports' slug placement (`placeLinkedSlug` in the online
> plan and `runHeldCall`), the in-editor agent's tool grant
> (`editor/controller/agent/tools/names.ts`, the open loop's preamble), or
> the curator's intents for the homepage strip, the pantry and the shopping
> list. The orchestrator updates the roadmap **Status** column and the
> **Now** line; workers add their phase's **Results** and **Traps** under
> their own headings, with decision amendments numbered by phase letter
> (`Da1`, `Db1`…). Background: `agent-epic-53.md` (53b's taken slugs and
> auto-approve, 53d's condensed prompt, Roger's answers), `agent-epic-51.md`
> (intents as plans), `agent-epic-50.md` (50e's linked-recipe suffix, e06).

Status vocabulary: ✅ done · 🟡 next / in progress · ⏸️ deferred · ⤴️ superseded · 📝 proposed.

**Now:** closed 2026-12-01 (see Close-out).

## Context

Roger answered epic 53's confirm page on 2026-11-30: all 41 rows OK. Done
the same day, outside this epic: c01, Shawarma Tahini Salad's "1 Tbsp white
vin" became "white vinegar" (one `recipe_update`, the editor revalidated).
f04: Roger enables bing and brave in SearXNG himself, since its config
folder belongs to the container's user. The rest is built here:

- **b08's note:** "Yes for the explicit offer, but doing so proactively
  should be an advanced option" (54a).
- **d04, yes:** the open loop can't overwrite a meal plan's items (54b).
- **a03, yes:** the homepage strip, the pantry and the shopping list go
  through `/curator` too (54c).

## Roadmap

| Phase | What                                                                                              | Size | Branch                   | Status  |
| ----- | ------------------------------------------------------------------------------------------------- | ---- | ------------------------ | ------- |
| 54a   | Taken slugs: an explicit "Import as …" offer by default; the proactive suffix an advanced setting | S    | `agent/54a-slug-offer`   | ✅ #398 |
| 54b   | The open loop can't replace an existing meal plan's items                                         | S    | `agent/54b-no-overwrite` | ✅ #397 |
| 54c   | The homepage strip, the pantry and the shopping list through `/curator`                           | M    | `agent/54c-curator-more` | ✅ #399 |
| 54d   | Tests that broke at the month's turn: dates pinned, masks a fixed width, an axe race              | S    | `agent/54d-date-proof`   | ✅ #400 |

## Decisions

- **D1 — Autonomy** as in epics 52–53.
- **D2 — No new MCP tool**; the MCP server's 59 / 45 counts stay. 54b
  changes only the in-editor agent's grant.
- **D3 — Never a real model in tests or CI**; w03 reruns follow merges.

## 54a — Taken slugs offered

Roger, on 53b's b08 ("a taken slug is saved at `<slug>-<site>`, no one
asked first"): "Yes for the explicit offer, but doing so proactively should
be an advanced option."

### Decisions (54a)

- **Da1: by default a taken slug is offered, never renamed.** When a
  curator import's slug is taken, the online plan holds it under its own
  slug (`{url}`). "Taken" means a recipe of yours from another source holds
  it, or an earlier pick of the same run does. The proposal carries
  `takenBy` and `offerSlug`, e06's `<slug>-<site>` from `placeLinkedSlug`,
  with no `renamedFrom`. The answer says "(“x” is taken by your Y, from
  site: it can be imported as “x-site”, or skipped)" (`takenWords`,
  `held.ts`). 53b's Db12 rename at hold time happens only with the setting
  on (Da4).
- **Da2: the review says so, and offers it.** `curatorReview` re-places
  every pending single-URL `recipe_import` against the content as it is
  now. Earlier pending imports of the conversation count as holding their
  slugs (the run's reserved map, rebuilt from the calls in order). A taken
  one gets `taken {slug, name, site?, pick?}` and `offerSlug`. So a slug
  taken _after_ the hold (say, an earlier card approved first) is shown on
  the card before you click. A `slug_conflict` failure keeps 53b's
  `retrySlug` and gains `taken`. With the setting on, nothing is offered:
  the apply renames it.
- **Da3: the choice is `suffix: true`.** `ReviewDecisionInput.suffix`
  (and the route's schema) imports a pending call whose slug is taken at
  its offer. The offer is re-placed inside the review lock, with the same
  reserved map, so "another pick" still counts when that pick is pending.
  The decision records the input it ran with and `renamedFrom`. `suffix`
  on a call whose slug is free, on a Skip (`apply: false`), or on a tool
  other than `recipe_import` is 400 "… can be imported under another slug
  only when its slug is taken". On a decided call it is "already
  reviewed". On a `slug_conflict` failure, `suffix` works as 53b's `retry`.
  A plain Import of a taken slug runs as held and fails as the conflict
  (`slug_conflict`, recorded `failed`), which then offers the same suffix
  (`retrySlug`). Nothing is renamed without the choice: `runHeldCall`
  places a slug only when asked (`place`: the choice, a retry, or the
  setting).
- **Da4: the advanced setting.** `settings.json`
  `curatorRenameTakenSlugs`. It is read strictly, like 53b's switch fails
  closed: only an explicit `true` is on. Missing, `false`, `"true"`, `1`, or
  a file that cannot be read or does not parse are all off
  (`readRenameTakenSlugs`, `controller/agent/takenSlugs.ts`). On, it
  restores 53b's Db12 (held at `<slug>-<site>`) and Db13 (re-placed at
  apply, for Save and the curator's approval). It lives in Settings › Tools
  under a new **Advanced** heading, card "Taken slugs", with the checkbox
  "Rename taken slugs automatically (<slug>-<site>)" saved by the card's
  Save. `GET`/`PUT /api/settings/curator` take `{renameTakenSlugs}`
  (read / write scope), and a bad value writes nothing. No CLI command (as
  51g's Dg3). `runAgentJob`, `curatorReview`, `applyReview` and
  `autoApproveImports` take `renameTaken`; unset, the first three read the
  setting. `autoApproveImports` defaults to off, and `job.ts` hands it the
  run's value.
- **Da5: auto-approve leaves a taken slug held.** `autoApprovalCheck` holds
  a proposal with `takenBy` and no `renamedFrom` ("its slug “x” is taken by
  …"). At approval, under the lock, `autoApproveImports` re-places the
  slug, unless the setting is on. One taken since the hold (for example by
  an import earlier in the same step) stays held with the reason in the
  step log, and its card offers the suffix. With the setting on, 53b's
  behaviour is kept: a pick renamed at hold is approved, and one taken since
  is saved at `<slug>-<site>`.
- **Da6: a run that writes as it goes (the CLI's, `hold` off) leaves the
  page.** It has no card to offer the suffix on. With the setting off, the
  plan does not import a taken slug's page. It notes "<site>'s “name” was
  not imported: “x” is taken by your Y: it can be imported as “x-site”
  (with `--slug x-site`)" and moves on to the next page. With the setting
  on, it writes at `<slug>-<site>` as 53b did.
- **Da7: 50e's linked recipes are unchanged.** Linked recipes an import
  brings in (e06 / D50c1, which Roger OK'd separately) still take
  `<slug>-<site>` without asking. `placeLinkedSlug` and `linkedImport.ts`
  did not change. The setting's hint says so: "Linked recipes an import
  brings in always take the site's name."

Amendments from the 54a review (all six findings fixed before merge):

- **Da2-1: one reservation rule** (finding 5). The review and its Save
  reserve slugs the same way (`pendingPlacements`, `review.ts`): walking
  the calls in order, a pending import is placed against the content and
  the slugs reserved before it, and reserves its own slug unless that slug
  is taken (it is offered another then, and holds none). Before, the Save
  reserved every undecided import's slug, so a later pick of a slug that
  is one of yours read as "another pick of this run". In a Save, a pick
  the same Save skips reserves nothing: choosing "Import as …" on the
  later one then lands it under **its own slug, unrenamed** (no `chosen`),
  since nothing holds that slug any more.
- **Da3-1: a plain Import of a taken slug fails before its page is read**
  (finding 2). `applyReview` places a plain single-URL import first. When
  another recipe holds its slug now, it records `failed` with the tool's
  own words (`slug_conflict: Content with slug "x" already exists`)
  without running the import, so no page is fetched and no model reads
  it. Da3's "runs as held and fails" is now "fails as the conflict, before
  its page is read". With the setting on, it is re-placed as before.
- **Da3-2: the slug written is the slug shown** (finding 3). A choice
  carries the slug the card showed: `ReviewDecisionInput.slug` (and the
  route's schema), from `offerSlug` or `retrySlug`. The choice is placed
  while every decision is checked, before anything runs. If it would land
  elsewhere now (that slug was taken since), the Save is refused with 409
  `slug_conflict` ("… would now be saved as “x-site-2”, not “x-site”:
  another recipe took “x-site”. Nothing was written; review it again."),
  and the page reads the review again for the new offer. If the call's own
  slug is free in that Save (Da2-1), it lands there. `slug` without
  `suffix` or `retry` is 400. 53b's retry is placed the same way, so
  `runHeldCall`'s `place` now means only the setting. `drive.sh suffix` /
  `retry` send no `slug`, so they take the placement as it stands.
- **Da8: the state line says it was your choice** (finding 4). The
  decision records `chosen` and `takenBy`. The review row carries
  `chosen` and `taken`, and `chosenWords` (`held.ts`) says "Imported as
  “x-site”, as you chose: “x” is your Y, from site" on the card, or
  "Saved: imported as …" in the panel. 53b's retry is a choice too. The
  setting's own rename keeps "(“x” was taken by then)".
- **Da9: the review panel offers the other slug** (finding 1; it was a
  53b regression). Open-loop runs and follow-ups hold imports that no
  result card shows, so they appear only in "Review before it saves", and
  that panel ignored `taken`. Its bulk Save posted a plain apply, which
  under Da3 can only fail. Now a taken row shows the `takenWords` line,
  and its checkbox is labelled "Import as <offerSlug>: <phrase>",
  **unticked to start**. Ticked, Save sends `{apply: true, suffix: true,
slug}`. Left unticked, Save skips it (`apply: false`), as it skips any
  unticked row. A `slug_conflict` failure says what holds the slug and
  offers an "Import as <retrySlug>" button, which posts the retry with its
  slug at once. A chosen row, once applied, says so (Da8).

### Results (54a)

- **Code:**
  - `controller/agent/takenSlugs.ts` (new): `readRenameTakenSlugs` (strict)
    and `writeRenameTakenSlugs`. `src/settings/index.ts` adds
    `curatorRenameTakenSlugs`.
  - `review.ts`:
    - review rows gain `taken` / `offerSlug` (`TakenSlug`);
    - `ReviewDecisionInput.suffix`;
    - `placedImportInput` takes a `reserved` map and answers `taken`;
    - `runHeldCall` places a slug only with `place`;
    - `curatorReview` and `applyReview` take `renameTaken`.
  - `intents/online.ts`: Da1's hold under its own slug with
    `takenBy` + `offerSlug`, the answer's words, and Da6's note for a run
    that writes as it goes. `runner.ts` adds `renameTaken`. `job.ts` reads
    the setting (or takes `renameTaken`) and hands it to the plan and to
    the approval.
  - `autoApprove.ts`: Da5's check at hold and again at approval;
    `renameTaken`.
  - `held.ts`: `takenWords`, with `renamedWords` sharing its wording.
  - The route `/api/agent/<id>/review` takes `suffix`. The new
    `/api/settings/curator` (`GET` / `PUT {renameTakenSlugs}`).
  - Settings › Tools gets an **Advanced** heading and the "Taken slugs"
    card (`CuratorAdvanced.tsx`, `curatorAdvancedActions.ts`).
- **The page** (`ResultCards.tsx`):
  - A pending card whose slug is taken shows, above its buttons, "“x” is
    taken by your Y, from site: it can be imported as “x-site”, or
    skipped." (`curator-taken`). It offers **Import as x-site** first
    (posts `{call, apply: true, suffix: true}`), then Import (disabled,
    described by that line) and Skip.
  - Applied, the card says "Imported as “x-site”, as you chose: “x” is
    your Y, from site. Open it" (Da8; 53b's retry says the same).
  - A `slug_conflict` failure's line now names the recipe that holds the
    slug. Before the review is read, the proposal's own `takenBy` says it.
  - `postReview` takes `suffix`.
- **drive.sh / the skill:** `drive.sh review` prints `[taken by your Y:
suffix saves it as x-site]` (or "another pick:"). `drive.sh suffix <run>
<call>…` posts the choice (real writes). The usage text now shows its
  last line, "sourced, never printed.", which the old `2,21p` range cut
  off. `curator-drive/SKILL.md` §6 "A taken slug (54a)": suffix only when
  you would have approved it and it is not the same dish as the recipe
  holding the slug; a plain approve fails as the conflict.
- **Tests** (stand-in model, stubbed pages and SearXNG on 127.0.0.1; never
  a real model):
  - `test/curatorAutoApprove.test.ts`: 29, 7 of them new or changed.
    - Default, two picks of one slug: the second is held `{url}` under its
      own slug, with `takenBy.pick` + `offerSlug`, the answer's words, and
      the review's `taken` / `offerSlug`. `suffix` with the first still
      pending lands at `<slug>-<site>` (one commit, with the input it ran
      with). The first's plain Import lands at its own slug.
    - Default, a recipe of yours at the slug at hold time: held under it
      and offered. A plain Import fails `slug_conflict` (no commit,
      nothing renamed) and offers `retrySlug` with `taken`. `suffix` on
      that failure lands.
    - Default, taken after the hold: the review shows the offer before
      the click, and a plain Import fails as the conflict.
    - `suffix` is refused for a free slug and for `apply: false`, and is
      "already reviewed" on a Skip. Nothing is written in any of the three.
    - A run that writes as it goes leaves the page with Da6's note and no
      commit. With `renameTaken`, it writes at the suffix.
    - Auto-approve: `autoApprovalCheck` holds `takenBy` without
      `renamedFrom` (yours, or a pick) and passes a renamed one. A pick
      taken after the hold stays held with no commit, and the card offers
      the suffix. With `renameTaken` it is applied at `<slug>-<site>`.
    - The setting on: 53b's two tests now run with it on. One reads it
      from `settings.json`: held at `<slug>-<site>`, nothing offered. The
      other has `renameTaken` on `applyReview`, renamed at apply.
  - `test/curatorSettingsRoute.test.ts` (new, 2): guest 401, read token
    `GET` 200 / `PUT` 403, write token sets it on and off, a bad value
    writes nothing. The switch reads on only for `true`, and is off for
    `"true"`, `1`, `null`, `{}` and a file that does not parse.
  - 50e unchanged: `linkedImport` and `linkedRecipes` pass as they were,
    with no test edits.
  - Playwright:
    - `curator-intents.spec` gains "online: a pick whose slug is taken is
      held under it, offering “Import as …”, the plain Import disabled
      (54a)". It checks the taken line, a disabled Import with Skip
      enabled, the other card untouched, the posted `suffix: true`, the
      state line, Open it, and axe before and after. The stub answers
      `suffix` the way it answers 53b's `retry`.
    - `preferred-sources.spec` gains "Advanced: rename taken slugs
      automatically": the heading, off by default, saved on, kept after a
      reload, in the API, and off again, with axe.

#### Gates (54a)

Every gate ran through the heavy slot. Docker is CI's Playwright image.

- `pnpm --filter recipe-editor typecheck` and `pnpm --filter recipe-website
exec tsc --noEmit`: clean.
- The curator, linked-recipe and preferred-sources files (21 files):
  307 tests. The first run had 2 failures, both wrong expectations in the
  new tests: a reserved pick's words carry its site, and a URL import's dry
  run sets no `conflict`. After those fixes, `curatorAutoApprove` passes
  29 / 29.
- Full `pnpm exec vitest run`: **4,833 / 4,834, 228 files**. The one
  failure was `makePatterns`' "under 200 ms" timing test, under machine
  load (918 ms). This phase doesn't touch it, and it passes alone (27 / 27).
- Playwright, Docker, production: the `curator-intents`,
  `preferred-sources` and `curator` specs, **22 passed** (4.6 min). No
  baseline moved.
- Playwright, Docker, dev mode once (both specs changed):
  `curator-intents` and `preferred-sources`, **14 passed** (3.5 min).
- No real model was run. The w03 rerun of cases e–j after merge is the
  orchestrator's. The case runner doesn't pass `renameTaken`, so it reads
  its own settings (off unless saved): a taken slug is held under it and
  still counts as a held import.

#### Review fixes (54a)

The review of `a68372d9` found no blockers and six findings, all fixed in
`7f5f56b4`, then `origin/main` (54b, `5141a1cc`) was merged in. Every new
or changed test fails on `a68372d9` (10 of them, checked by swapping in its
`review.ts`, `ReviewPanel.tsx` and route), and passes now.

- **1 (high): the review panel** (Da9). `ReviewPanel.tsx`: a taken row's
  `curator-review-taken` line and its "Import as …" checkbox, unticked;
  a failure's retry button; `Decided` says what holds the slug and when an
  import was saved under your choice.
  - `test/curatorReviewPanel.test.tsx` (new, 5): the line and the
    unticked box; Save skips it when left; ticked, it sends `suffix` with
    the slug; the failure's retry with its slug; the chosen state line.
  - `curator-intents.spec` gains "open loop: the review panel offers a
    taken slug's “Import as …”, unticked, and Save sends the choice
    (54a)". It runs an `any`-intent run with no cards and two held
    imports, and checks the line, the boxes' states, axe before and after,
    the posted decisions, and the chosen row's words.
- **2: the import is not run** (Da3-1). In the "a slug of yours at hold
  time" test, the plain Import now asks the page server nothing
  (`fetched` 0), and the chosen import does.
- **3: the slug shown** (Da3-2). New test: the offer is taken after the
  card was read. The Save is refused with `slug_conflict`, naming the new
  slug, with no commit and no decision. Read again, it offers the next
  slug, which lands. The cards and the panel send `slug`, and the stub
  and the two e2e assertions now expect it.
- **4: the state line** (Da8). `chosenWords`, the decision's `chosen` and
  `takenBy`, and the two existing e2e state lines (53b's retry, 54a's
  offer) updated.
- **5: one reservation rule** (Da2-1). Two new tests. In one, an earlier
  pick whose slug is yours reserves nothing, so the later one's `taken`
  and recorded `takenBy` name your recipe, not "another pick". In the
  other, skipping the earlier pick in the same Save lands the later
  one's "Import as …" under its own slug, with no `renamedFrom` and no
  `chosen`.
- **6:** `curatorReviewRoute.test.ts` gains "refuses `suffix` (and a
  chosen `slug`) on a tagging change, applying nothing" (both 400).
- `curator-drive/SKILL.md`: a plain `approve` of a taken slug fails before
  its page is read.

#### Gates after the review fixes (54a)

Every gate ran through the heavy slot, after the merge of `origin/main`.

- `pnpm --filter recipe-editor typecheck` and `pnpm --filter recipe-website
exec tsc --noEmit`: clean.
- The curator, linked-recipe, preferred-sources and settings-route files,
  plus 54b's `agentJobs`, `agentTools`, `agentSkillText` and
  `specVersions` (26 files): **371 / 371**. `curatorAutoApprove` alone:
  32 / 32 (29 before, three new).
- Full `pnpm exec vitest run`: **4,846 / 4,846, 229 files**. No load
  timeouts this time.
- Playwright, Docker, production: `curator-intents`, `preferred-sources`
  and `curator`, **22 passed, 1 flaky** (5.4 min). The flaky one was
  `curator.spec`'s "holds a run's writes for review: save one, skip one":
  the status read "Saved 1, skipped 1." but was not focused yet. It is the
  same flake 53e recorded, and it passed on the retry. No baseline moved.
- Playwright, Docker, dev mode once (`curator-intents`, changed):
  **12 passed** (3.5 min).
- No real model was run.

#### Roger to confirm (54a)

1. Da1/Da3: by default a taken slug waits under its own slug. The card
   offers **Import as <slug>-<site>**, and the plain Import is disabled
   with the reason beside it. Skip is still there.
2. Da3 / Da3-1: a plain Import posted anyway (the API, `drive.sh
approve`) fails as `slug_conflict` before its page is read, and is
   recorded failed. Its card or its review-panel row then offers the same
   "Import as …" (53b's retry), rather than the whole Save being refused
   up front. The review panel itself never posts a plain Import of a taken
   slug (Da9).
3. Da2: "another pick of this run" counts only while that pick is pending.
   Skip it and the other card's own slug is free again, with a plain
   Import.
4. Da4: the setting lives under Settings › Tools › Advanced → "Taken slugs"
   → "Rename taken slugs automatically (<slug>-<site>)", saved by the
   card's Save. There is no CLI command, and only an explicit `true` is on.
5. Da5: with the setting off, the curator's own approval of a preferred
   source never imports a taken slug, even under the suffix. With it on,
   53b's behaviour is kept.
6. Da6: a run that writes as it goes (`pnpm recipes agent` without
   `--hold`) skips a taken slug's page, and its Heads up says how to import
   it with `--slug`. It moves on to the next page.
7. Da7: linked recipes an import brings in (50e, e06) still take
   `<slug>-<site>` without asking, whatever the setting.
8. The state line after "Import as …" (and after 53b's retry) reads
   "Imported as “x-site”, as you chose: “x” is your Y, from site" (Da8).
   An import the setting renamed keeps "(“x” was taken by then)".
9. Da9: in the review panel (open-loop runs and follow-ups), a taken
   slug's row is "Import as <slug>-<site>", unticked. Save without ticking
   it **skips** it, as Save skips any unticked row, and a skip is final.
   The alternative was to leave it pending, which changes what the panel's
   Save means.
10. Da2-1: if you skip the earlier pick and choose "Import as …" on the
    later one in the same Save, the later one lands under its own slug
    (now free), not the suffix the row showed.
11. Da3-2: when the offered slug was taken after you read the card, the
    Save is refused, nothing is written, and the card shows the new offer
    to click again. It does not land at the next free suffix.

## 54b — Plans not overwritten

Scope (d04, Roger 2026-11-30: "Hold that tool back from the loop, so a plan
is always a new group unless you name one to change"): 52e's open-loop g run
on Claude held a `group_set_items` that replaced the existing Thanksgiving
group's items, and 53d's preamble said whole-list replacements "do not exist
here" while that tool was in the grant (53d, Roger to confirm 4).

### Decisions (54b)

- **Db1 — Held back from the loop's grant, not refused by a check.**
  `names.ts` gains `AGENT_LOOP_HELD_BACK = ["group_set_items"]` and
  `AGENT_LOOP_TOOL_NAMES`, the 45 less it (44). The bridge's default
  (`recipeAgentTools`) is the 44, and `agentTools`, what a model is
  offered, drops a loop-held name even when a caller names it in `only`.
  The other choice, keeping the tool and refusing it unless the ask names
  the group, needs code to read "names that group" out of an ask (and out
  of a follow-up's history), which a model can talk around. With the tool
  absent, a call to it answers the loop's `unknown tool` error and nothing
  is written, in a held run or not. The open loop (no intent, `any`,
  `organize`, an `online` fallback without SearXNG) and every follow-up
  build their tools through `agentToolset`, so all of them lose it; the
  plans (51b) never had it (`INTENT_PLAN_TOOLS`: `group_create` only).
- **Db2 — One preamble line, Claude's only.** `PLAN_RULE`, under
  "Writing:": "A plan is a new `group_create`, even when one for the same
  holiday or week exists. Change an existing plan's items
  (`group_add_item`, `group_remove_item`) only when the ask names that
  plan; no tool here replaces a plan's whole item list." A named plan
  still changes a row at a time, and `group_update` (name, description,
  never the items) stays. The local preamble is unchanged: qwen's eight
  tools have no group tool, and its hashes (Dd7) stay as they were.
  SKILL.md is unchanged too, so `skillText.generated.ts` is not
  regenerated: Claude Code keeps `group_set_items` (D2) and its guide never
  named it outside the frontmatter.
- **Db3 — The 53d line is now true as it stands.** "Deletes, merges,
  whole-list replacements, … are not yours: those tools do not exist
  here" was false only for `group_set_items` (`inventory_set` and
  `shopping_clear` were already held back). Its wording, pinned in
  `HARD_RULES`, is kept.
- **Db4 — A held `group_set_items` from before 54b still saves.**
  Applying a person's approved held call (`heldCallTools`, the review's
  and auto-approve's write path) names all 45, so a card from an older run
  is not stranded. Saving it is Roger's own click, and Git can undo it.
  `HELD_WRITE_TOOLS`, the card labels and the change summaries keep the
  name for the same reason.
- **Db5 — What is unchanged (D2).** The MCP server's 59 tools and the 45
  that `.claude/settings.json` and the curator skill's frontmatter
  pre-approve. `AGENT_TOOL_NAMES` is still that 45, and
  `agentTools.test.ts` still holds it equal to both lists. `group_update`'s
  MCP description still says "Use group_set_items for the items
  themselves". The bridge passes descriptions through unchanged (a test
  pins that), so the loop's copy says it too, and `PLAN_RULE` says what to
  use instead.

### Results (54b)

- **Code.**
  - `editor/controller/agent/tools/names.ts`: `AGENT_LOOP_HELD_BACK` and
    `AGENT_LOOP_TOOL_NAMES`, both exported from `tools/index.ts`.
  - `tools/bridge.ts`: `recipeAgentTools` defaults to the 44, and
    `agentTools` drops a loop-held name from any `only`.
  - `review.ts`: `heldCallTools` names all 45 (Db4).
  - `prompt.ts`: `PLAN_RULE` in Claude's preamble (Db2).
  - `job.ts` comment; `CLAUDE.md` now says the editor runs 44 of the 45.
  - No change to the MCP registry, `.claude/settings.json`, either SKILL.md,
    `skillText.generated.ts`, the local view, a spec version, or `/curator`'s
    UI text.
- **Tests** (stand-in models only, D3):
  - `agentTools.test.ts`:
    - the loop's list is the 45 less `group_set_items` and keeps
      `group_create` / `group_update` / `group_add_item` /
      `group_remove_item`;
    - `INTENT_PLAN_TOOLS` keeps `group_create` and never had the held tool;
    - the bridge offers the 44 plus `web_fetch`, even when `only` names
      `group_set_items`;
    - `heldCallTools` still has all 45 and saves a held `group_set_items`.
  - `agentJobs.test.ts`:
    - Claude is offered 46 tools (the 44, `web_fetch`, server
      `web_search`), and the prompt carries `PLAN_RULE`;
    - **a new end-to-end test**: an unheld Claude run (the CLI's way, where
      a replacement would write at once) whose stand-in model calls
      `group_set_items` on an existing Thanksgiving plan gets
      `unknown tool "group_set_items"` (`is_error`), and the plan's items
      are unchanged;
    - a follow-up asking "just replace its items with the pie" goes the
      same way.
  - `agentSkillText.test.ts`: `HARD_RULES` gains the plan rule's two
    sentences (now 50). Neither Claude's nor the local prompt names a
    loop-held tool anywhere, guide included. The local hashes pass
    unchanged.
  - The plan intents' tests (`curatorIntents.test.ts`: plan resolves
    dishes, scales and holds a tagged `group_create`) run as before.
- **Gates** (host, heavy slot; load average about 40 with a transcription
  render running):
  - `pnpm --filter recipe-editor typecheck`: clean.
  - `pnpm --filter recipe-website exec tsc --noEmit`: clean.
  - `pnpm exec vitest run`: 4,828 / 4,829 passed, 227 files. The one failure
    was `siteWrites.test.ts` › "names them, does not count them dirty, and
    a restore flushes them", which hit its 5 s timeout under that load. It
    touches no agent code. A rerun of `siteWrites` with `agentJobs` passed
    37 / 37.
  - Before that, the targeted run (`agentTools`, `agentJobs`,
    `agentSkillText`, `agentLocal`, `curatorHeld`, `curatorSkill`) passed
    87 / 88. The miss was the new test's own assertion: it matched a
    JSON-escaped string at the wrong depth. It was fixed and passes in the
    full run.
- **Playwright:** not run. No UI text changed, and `/curator` shows a
  call's tool error as before.
- **Real model:** none. The case runner's g/h reruns on Claude (52e/53d's
  open-loop asks) are the orchestrator's. Expect g's loop to hold a new
  `group_create`, as 53d's run already did.

#### Roger to confirm (54b)

1. Db1: `group_set_items` is gone from the editor's curator (Claude's and
   the local view; the local one never had it). A plan is always a new
   group. To change a plan you name, the curator adds or removes one row
   at a time. Claude Code's own grant keeps the tool.
2. Db4: a `group_set_items` card held before today still saves when you
   approve it. The other choice is to refuse it at Save.
3. Db2: the rule is in the editor's preamble only, not in SKILL.md. Claude
   Code, which still has `group_set_items`, reads no such rule. Say if you
   want the same line in the skill for Claude Code too.

## 54c — More of the curator

Scope (a03, Roger 2026-11-30): the homepage strip, the pantry ("I bought
Gnista") and the shopping list go through `/curator` too, like import,
find, plan and organize — well on qwen3.5:9b (the workstation's model) and
on Claude, writes held. `unfeature`, `inventory_set`, `shopping_clear` and
`shopping_settings_set` stay held back (epic 23).

### Decisions (54c)

- **Dc1 — Three new intents, run as plans in code (51b's shape), not the
  open loop.** `homepage` ("Feature on the homepage"), `pantry` ("What's on
  hand") and `shopping` ("Shopping list") join `AGENT_INTENTS` and
  `PLANNED_INTENTS`, between `organize` and `any`. Each plan is one small
  schema-bound read of the ask (`intent_homepage_ask`,
  `intent_pantry_ask`, `intent_shopping_ask`: the kind of change and the
  names in it), then code: every name the model gives must be words the
  ask says (`inAsk` / `guardNames`, so a hallucinated item is dropped),
  else the ask's own words are read by rule (`homepageTarget`,
  `pantryItems`, `shoppingNames`); the ask's verbs decide the kind of
  change when they say it ("bought", "out of", "take … off", "what can I
  make"), the model's only when they don't; the thing named is found in
  code; what is already so is said; each change is one held write. A
  failed model call still runs the plan on the rules. The other choice,
  routing these asks to the open loop and adding their tools to qwen's
  condensed 8-tool view, was rejected: qwen's open loop is weak (44e, 51),
  its prompt budget is spent (53d), and these asks have a few common
  shapes code does surely. The local view (`LOCAL_AGENT_TOOLS`), its
  prompt and hashes, and the loop's grant (54b's 44) are unchanged.
- **Dc2 — The guess places them before online and plan.** New rules, in
  order after "names a page": the homepage (`homepage`, `front page`,
  `unfeature`), the shopping list (`shopping`, `grocery`, "on/to/off the
  … list", "take … off"), the pantry (`bought`, `picked up`, `on hand`,
  `pantry`, "out of", `used up`, "what can I/we make"), and `feature` as
  the ask's first word. So "put this week's plan on the shopping list" is
  the list's (it said `plan` before), "I'm out of eggs" the pantry's (not
  online's "don't have"), and "recipes that feature lime" stays mine's.
  Two old guesses changed: "I bought eggs" was `any` and "what can I make
  with leeks" was `mine`; both are `pantry` now (the site's "What can I
  make?" page judges what's on hand). The old last rule (lists and
  homepage → `any`) is gone. The classify call's system prompt names the
  eight.
- **Dc3 — Found by name in code; already so is said, not held.**
  `resolveThing` tries the name itself, then every word of it, then a
  close name, at each stage the kinds in order — a collection (a term with
  a record, by its label, slug or alias), a meal plan, a recipe — the kind
  the ask's words (or the model) say first; a recipe tie goes to
  `resolveDish`'s pick, the others said. "Christmas cookies" is the
  `christmas` term's alias, and Christmas is on the homepage already
  (since 2026-10-13 at e9f34a56), so case o holds nothing and says so: a
  second entry would show it twice on the strip. "Feature it again" (or
  "to the front") holds `feature {…, again: true}`. Likewise an item
  already on hand, a recipe or plan already on the list (adding it again is
  two lots of cooking; "again", "another" or "more" adds it), a tick
  already ticked.
- **Dc4 — "I bought X" ticks X on the shopping list when it is there, else
  adds it to what's on hand — not both.** One handler (`boughtChanges`)
  for the pantry and the shopping list alike, so the guess (which sends
  "bought" to the pantry) doesn't decide what happens: unticked lines
  named X (`shoppingNameOf`'s key, as `shopping_check`'s `names` matches)
  → a held `shopping_check {names}`; X not on the list → a held
  `inventory_add` (unless on hand already). Eggs bought from the list are
  not also put on hand (the pantry staples count eggs anyway).
- **Dc5 — What is held back stays held back, and is said.** "Take X off
  the homepage" answers that unfeaturing isn't the curator's (Featured
  page, `/featured-recipes`), with no model call and nothing held. The
  plans' tools (`INTENT_PLAN_TOOLS`) gain `featured_list`, `feature`, the
  four inventory tools and the four shopping tools — never `unfeature`,
  `inventory_set`, `shopping_clear` or `shopping_settings_set` (a test
  holds it to `AGENT_HELD_BACK`). The MCP server's 59 / 45 and the 44 the
  loop gets are unchanged (D2).
- **Dc6 — Held, like every curator write, each change a card with Save /
  Skip.** Inventory and shopping writes are low-stakes and undoable in
  Git, but held is the conservative choice (memory "AI changes need
  approval"); applying them directly is under Roger to confirm. The
  review applies them through 48b's path unchanged (`heldCallTools` has
  all 45).
- **Dc7 — The shopping list's names.** A thing the model calls a recipe is
  found by its words ("the pernil" → Pernil (Puerto Rican Roast Pork)); a
  plain thing only by its whole name, or by its words when the ask says
  "the …" ("add the pernil"), so "add eggs" is a line, never Classic Eggs
  Benedict. A recipe the model named that matches nothing is said, not
  typed in as a line. "Take off the simple syrup lines" finds what put
  them there — the recipe itself, a meal plan, or a linked sub-recipe
  (`for`, 38d) — and holds one `shopping_remove` per source of that name;
  a plain line by name goes by its `ids`. A list the ask names must be one
  of `shopping_get`'s `lists`, else nothing is written and the answer says
  so; a plan with a list of its own (50d) is added to that list. "This
  week's plan" is the newest meal plan named for a week ("Week of …"),
  else the answer asks for its name.
- **Dc8 — Cases l–p, a new `change` kind.** `checkHeldChange`: a held
  `tool` whose input holds `input` (compared as JSON) and names every
  `names` (in `items` or `names`, folded) — or with `none`, no `tool` at
  all — no `forbid` tool held, `answerIncludes` in the answer, no commit.
  l is "I bought a bottle of Campari" rather than Roger's "I bought
  Gnista": Gnista is on hand at e9f34a56, so its right answer holds
  nothing (the unit tests cover that path). o keeps Roger's "feature the
  Christmas cookies" and expects nothing held (Dc3); n is the write
  ("put the pernil on the homepage").

Amendments from the review (`dd75ed81`, findings 1–6; the finisher):

- **Dc2-1 — A misroute to a write intent is worse than a miss.** The
  homepage, the pantry and the shopping list each hold a write, so when in
  doubt the guess picks none of them. Online's words (`online`, `import`,
  "don't have", "new recipes") now come before all three, so "I picked up a
  new air fryer, find recipes for it online" and "I bought a new cookbook,
  find me new recipes online" are online's again (they held
  `inventory_add ["new cookbook"]`). "Take … off" is the list's only as
  "take off …" or with "off" last, and never when a plan, a menu, a time or
  the homepage is what it comes off ("take the pernil off my Christmas
  plan" is plan's; "take 10 minutes off the pernil's cook time" no rule's).
  "On/to my … list" is not "my list of favorites". "What can/could/should
  we make/cook for <a holiday>" is a plan (a new first rule after the
  link's). "Bought", "picked up", "out of" and "what can I make" are not
  the pantry's when the ask is finding recipes (`find`, `search`,
  `recipes`, `ideas`, `new`, `cookbook`). A first-word "feature" is not the
  homepage's for "feature recipes/dishes/drinks with|that …" ("feature
  recipes with lime" is mine's). And the classifier's guess of one of the
  three is taken only when the ask says one of that intent's words
  (`modelMayGuess`: the homepage, featuring, the strip; bought, got, on
  hand, pantry, out of, what can I make; shopping, grocery, a list, tick,
  buy) — else the open loop, its writes held as ever.
- **Dc3-1 — "Again" is "again", tied to the recipe** (amends Dc3 and Dc7).
  "Again", "once more", "another batch/lot/round/one", "a second
  time/batch" add a recipe already on the list a second time; "more" and
  "second" alone do not ("add the pernil and some more limes" added the
  pernil twice), and nor does "twice", which is the ×2 scale
  (`askedScale`). With several recipes in one ask, the words must be in
  that recipe's part of it ("the chili, and the pernil again" adds only
  the pernil again).
- **Dc3-2 — A pattern on hand covers what it stands for** (43m). With
  `bean*` or `any bean` on hand, "I bought black beans" holds nothing and
  says so ("black beans is on hand already: the pattern bean*, which stands
  for every line with a word starting “bean”"); "do I have black beans?"
  says the same. "I'm out of beans" still takes `bean*` off (it is the item
  "beans" names), and its card says what that removes ("Take the pattern
  bean* off what's on hand (bean* stands for every line with a word
  starting “bean”)"); "I'm out of black beans" with only `bean*` on hand
  holds nothing and says the pattern was left. `sameItem` also reads two
  spellings of one matcher as one item ("beans" is `any bean`).
- **Dc4-1 — "I bought" ticks wherever the thing is on a list.** "I got",
  "we got", "just got", "picked up" and "grabbed" are bought, in the pantry
  plan and the list's. With no list named, `boughtChanges` reads the main
  list, then each saved list (50d), and ticks a thing on the first that
  holds it unticked — one `shopping_check` per list, its card naming the
  list ("Tick Campari on the shopping list “Party”") — so eggs on the
  Thanksgiving list are no longer put on hand. A list the ask names is the
  only one read, as before.
- **Dc7-1 — Taking off: the lines before a recipe found by its words.**
  "Take X off" finds, in order: a source on the list (a recipe, a plan, a
  linked sub-recipe) by its **whole** name; then the lines named X (by
  `ids`); then a source by X's words, only when the model called X a recipe
  or the ask says "the X". So "take the eggs off the list" with Classic
  Eggs Benedict on it takes the egg lines, never all of Eggs Benedict's (it
  held `shopping_remove {recipe: classic-eggs-benedict}` and left the
  plain eggs line). "The Christmas plan" finds a plan's lines by the plan's
  name.
- **Dc7-2 — "This week's plan" by its week, any other plan by its name.**
  Only a week's words say it — "this/next/last week's (meal) plan/menu",
  "the week's/weekly plan", "the plan for next week" — not "the meal plan"
  ("add the meal plan for Christmas to the list" held the newest "Week of"
  plan). The week's plan is found by date — the date its name says ("Week
  of 2026-11-30", "Week of Nov 30"), else the plan's own: this week's
  started within the last seven days, next week's starts within a
  fortnight, last week's is the one before this week's. None found is said
  and nothing is held (it was the newest "week" plan, however old). Any
  other plan is found by its own name ("the meal plan for Christmas", "my
  Christmas plan" → Christmas, plans first); "my meal plan" with no name
  asks which.

### Results (54c)

- **Code** (editor):
  - `controller/agent/intents/lists.ts` (new): the outcome the cards read
    (`ChangesOutcome`, `HeldChange`: the call id, tool, words, items,
    where it shows), `readThingBank` / `resolveThing`, `itemName`,
    `inAsk`, `guardNames`, `splitNames`, `boughtChanges`, `changesAnswer`.
  - `intents/homepage.ts`, `intents/pantry.ts`, `intents/shopping.ts`
    (new): the three plans, as Dc1–Dc7. The pantry also answers "what can
    I make (with lime)?" with `inventory_makeable` (drinks or food as the
    ask says, what it names featured, as `/make` does: a read, nothing
    held) and "what's on hand / do I have eggs?"; the list answers
    "what's on the list?".
  - `intents/guess.ts` (Dc2), `intents/classify.ts` (eight kinds),
    `intents/index.ts` (the plans and the outcome union), `job.ts`
    (`INTENT_PLAN_TOOLS`, Dc5), `planSteps.ts` (each plan's steps for the
    preview and the live list; `hasLivePlan` is `PLANNED_INTENTS`),
    `runs.ts`, the CLI's and the route's intent words.
  - `/curator` (`src/curator/ResultCards.tsx`): `ChangesResult` — a
    heading per intent ("The shopping list, held for your OK", "suggested
    by …"), one `ChangeCard` per held change (its words, what it changes,
    a Held chip, Save / Skip through the review, "Saved. Open the shopping
    list" after), the answer's Heads up above, a "What can I make?" panel
    (can make, one item short, buy next, Open What can I make?) and a
    list as read. Built on the existing `card`, `Chip`, `HeldActions`,
    `SuggestedBy`, `GroupHeading` and tokens; the review panel leaves the
    cards' calls to them (`cardCallIds`). The intent row shows eight
    buttons.
  - `scripts/agentMeasure.ts` / `agent-measure.ts`: the `change` case kind
    and its scorer (Dc8); `curator-cases.json`: l–p.
- **Skills and docs:** `curator-drive` routes these asks (its
  description, "When to use it", the intent list in step 3, a judging
  bullet in step 5); `recipe-curator`'s description and its
  Claude-Code-only paragraph send them to curator-drive first, the tools
  kept as the fallback. Both changes are outside what the editor reads
  (frontmatter, `claude-code-only`), so `generate-skill-text` wrote
  `skillText.generated.ts` unchanged and no spec version moved. CLAUDE.md's
  curator paragraphs.
- **Tests** (stand-in models only, D3): `test/curatorLists.test.ts` (new,
  26 tests): the guess for each new shape and the old cases unchanged; the
  three in the row and the classify prompt; the plans' tools never a
  held-back one; the readings (`itemName`, `guardNames`, `pantryAction`,
  `pantryItems`, `shoppingAction`, `shoppingNames`, `askedScale`,
  `homepageTarget`, `asksToUnfeature`, `resolveThing` alias-first); end to
  end through `runAgentJob`: the pernil featured (held, nothing written,
  the card's call id the review's), Christmas cookies already featured
  (nothing held), "again" holds `again: true`, a model target the ask
  doesn't say ignored, "take Christmas off the homepage" with no model
  call; Campari added, "Gnista and eggs" ticks eggs and says Gnista is on
  hand, "out of Vodka and gin" removes `vodka` by the list's spelling and
  says gin isn't there, a model item the ask doesn't say dropped, a
  failed model call still adding "some Aperol", what can I make with lime
  (`feature: ["lime"]`, nothing held); the pernil on the list (and not
  again once it is there), "eggs and paper towels" as lines (not Eggs
  Benedict), the simple syrup lines off by `for`, "I bought eggs" ticked,
  an unknown list writes nothing; the scorer on those transcripts, and
  the case file's l–p. `curatorIntents.test.ts` (Dc2's two changed
  guesses) and `curatorCases.test.ts` (the case list) updated.
  Playwright `curator-intents.spec.ts`: a new test — a pantry run's two
  held changes as cards, the run's intent "What's on hand" pressed, the
  Heads up, axe-clean, Save then Skip through the review (the POSTs
  checked), focus on the state line, and the ask row guessing the three
  new intents from their words.
- **Real model** (qwen3.5:9b, `--intent auto`, held, on a scratch clone of
  the content repo at e9f34a56, deleted after; `drive.sh gpu` free before
  every run, never BUSY; no Claude):

  | Case | Ask                                           | Intent (rules) | Passes | Median |
  | ---- | --------------------------------------------- | -------------- | ------ | ------ |
  | l    | I bought a bottle of Campari                  | pantry         | 3/3    | 5 s    |
  | m    | put the pernil on the shopping list           | shopping       | 3/3    | 7 s    |
  | n    | put the pernil on the homepage                | homepage       | 3/3    | 2 s    |
  | o    | feature the Christmas cookies on the homepage | homepage       | 3/3    | 2 s    |
  | p    | I bought eggs                                 | pantry         | 3/3    | 2 s    |
  | g    | (guard) Thanksgiving plan                     | plan           | 1/1    | 71 s   |
  | e    | (guard) 3 pulled pork recipes                 | online         | 1/1    | 74 s   |

  Each new case is one model call and one or two tool calls: l held
  `inventory_add {items: ["Campari"]}`, m `shopping_add {recipe:
"pernil"}`, n `feature {recipe: "pernil"}`, o nothing ("Christmas is
  already on the homepage (since October 13, 2026)"), p `shopping_check
{names: ["eggs"]}`. g and e pass as in 53g.

- **Gates** (host heavy slot for the first three; Docker for Playwright):
  - `pnpm --filter recipe-editor typecheck`: clean.
  - `pnpm --filter recipe-website exec tsc --noEmit`: clean.
  - `pnpm exec vitest run`: 4,855 / 4,855 passed, 228 files.
  - Playwright `curator-intents.spec` + `curator.spec`, Docker, production
    (`PLAYWRIGHT_BUILD=1`, with `--update-snapshots`): 17 passed, 2 flaky
    (passed on retry), the new 54c test passing first time. The flakes:
    53b's preferred-source test, where axe ran before the page's `<title>`
    was set (`document-title`), and `curator.spec`'s save-one-skip-one,
    where focus had not reached its state line yet; neither touches a
    54c path.
  - Screenshots moved, regenerated in Docker only:
    `curator-idle-e2e.png`, `curator-finished-e2e.png`,
    `curator-phone-e2e.png` (curator.spec) and `curator-online-cards-e2e.png`
    (curator-intents.spec) — each because the intent row now holds eight
    buttons, wrapping to a second line (opened and checked: nothing else
    moved).
  - Dev mode, `curator-intents.spec`, Docker: 11 / 11 passed (the new
    test included, against the new baselines).

- **Review fixes** (the finisher; `d076b6bd`, then origin/main merged at
  `84a57194`): findings 1–6 as Dc2-1, Dc3-1, Dc3-2, Dc4-1, Dc7-1 and Dc7-2
  above. Code: `intents/guess.ts` (the rules' order and vetoes,
  `modelMayGuess`), `classify.ts` (a write intent the ask says no word of
  is the open loop), `lists.ts` (`coveringItem`, `onHandOf`,
  `patternWords`, `sameItem` by matcher, `boughtChanges` over every list,
  a plan's date in the bank), `pantry.ts` and `shopping.ts` (`weekAsked`,
  `weekPlan` by date, `planName`, `asksAgain`, the remove order). Tests,
  each failing at `dd75ed81` (14 checked failing, then passing):
  `curatorLists.test.ts` 26 → 39 — the twelve misroute asks guessed as
  online, plan, mine or no rule and never a write intent, `modelMayGuess`,
  the week words and `weekPlan` by date, the bought words, `asksAgain`,
  `coveringItem`; end to end, Campari ticked on a saved list "Party",
  black beans covered by `bean*` (nothing held), "out of beans" taking
  `bean*` off with its card's words and "out of black beans" holding
  nothing, "take the eggs off the list" removing only egg lines by `ids`
  (both with the model calling eggs a recipe and not), "the meal plan for
  Christmas" adding `christmas-dinner` while "this week's plan" still
  adds this week's, and "the pernil and some more limes" adding only the
  limes. `curatorIntents.test.ts` +1: the classifier's shopping, homepage
  or pantry guess for an ask without their words is the open loop.
- **Real model after the fixes** (qwen3.5:9b, `--intent auto`, held,
  scratch clone at e9f34a56, deleted after; `drive.sh gpu` free before
  every run — one stop was the runner's own too-strict check reading
  "free for a local run" (Ollama holding qwen) as busy, fixed and
  resumed; no Claude):

  | Case | Ask                                                     | Intent (rules) | Passes | Median |
  | ---- | ------------------------------------------------------- | -------------- | ------ | ------ |
  | l    | I bought a bottle of Campari                            | pantry         | 3/3    | 3.1 s  |
  | m    | put the pernil on the shopping list                     | shopping       | 3/3    | 4.8 s  |
  | n    | put the pernil on the homepage                          | homepage       | 3/3    | 2.3 s  |
  | o    | feature the Christmas cookies on the homepage           | homepage       | 3/3    | 2.1 s  |
  | p    | I bought eggs                                           | pantry         | 3/3    | 3.1 s  |
  | e    | (guard) 3 pulled pork recipes                           | online         | 1/1    | 56 s   |
  | g    | (guard) Thanksgiving plan                               | plan           | 1/1    | 76 s   |
  | x1   | I picked up a new air fryer, find recipes for it online | online         | 1/1    | 11 s   |
  | x2   | take the pernil off my Christmas plan                   | plan           | 1/1    | 7 s    |
  | x3   | feature recipes with lime                               | mine           | 1/1    | 102 s  |

  x1–x3 are review 3's misroutes (`change` cases with `none` and every
  inventory, shopping and feature tool forbidden): none held a pantry,
  shopping or homepage write. x1 found no air-fryer page to import and
  listed the ones Roger has; x3 judged 21 of 30 lime recipes fits. x2 is
  a plan miss, not a list one: the plan intent read "take the pernil off
  my Christmas plan" as a new Christmas plan with the pernil (held
  `group_create`, as before 54c) — a follow-up for the plan intent, which
  has no "take off a plan" shape.

- **Gates after the fixes and the merge** (host heavy slot):
  typecheck clean; export `tsc --noEmit` clean; the curator test files
  125 / 125 (`curatorLists`, `curatorIntents`, `curatorCases`); full
  `vitest run` 4,886 / 4,886, 230 files. Playwright `curator-intents.spec`
  and `curator.spec`, Docker production with `--update-snapshots=all`
  (after the merge): 21 / 21 passed in 3.6 min, no flakes, and no
  baseline moved (the merge's cards and the fixes change no screenshot).

#### Roger to confirm (54c)

1. Dc6: the curator holds its homepage, pantry and shopping changes for
   your Save, like every other write. They're low-stakes and Git undoes
   them; say if "I bought …" and the list's changes should save at once
   (the homepage held still).
2. Dc4: "I bought eggs" ticks eggs on the shopping list when they're on
   it, and only adds a thing to what's on hand when it isn't on the list.
   The other choice is both: tick it and put it on hand.
3. Dc3: "feature the Christmas cookies" finds Christmas by its alias and,
   since it's already on the homepage, holds nothing and says so. "Feature
   it again" puts it there a second time, first.
4. Dc2: "what can I make with leeks?" now goes to What's on hand (what you
   can make from the list), not Search my recipes.
5. Dc3-1 (amends Dc7): a recipe already on the shopping list isn't added
   again unless the ask says "again", "once more", "another batch" or "a
   second time" about it; "twice" is ×2, not a second lot.
6. Dc1: the intent row's three new names — "Feature on the homepage",
   "What's on hand", "Shopping list".
7. Dc2-1: when the curator guesses, it never guesses the homepage, what's
   on hand or the shopping list for an ask that is also finding recipes,
   or whose words name none of them; it runs the open loop instead (writes
   held). The other choice is to trust the model's guess.
8. Dc4-1: "I bought eggs" ticks eggs on a saved list (the Thanksgiving
   list) when the main list doesn't have them, rather than putting them
   on hand.
9. Dc3-2: with a pattern like `bean*` on hand, "I bought black beans" adds
   nothing (the pattern counts), and "I'm out of beans" takes the whole
   pattern off, saying so on its card.
10. Dc7-2: "this week's plan" is the "Week of …" plan that started in the
    last seven days; with none, the curator asks for the plan's name
    rather than taking the newest one.

#### After the 54d merge (54c)

Merged origin/main (`e0bd1c00`, 54d) into the branch. Conflicts: this doc
(both phases kept) and the three curator PNGs (taken from main, then redrawn).
The specs merged without conflict: 54c's tests and 54d's `fixWidth` calls
both stay. Baselines redrawn in Docker, production mode,
`--update-snapshots=all`, `curator.spec` + `curator-intents.spec` (21 passed):
`curator-finished`, `curator-phone` (curator.spec) and `curator-online-cards`
(curator-intents.spec) moved, and nothing else. Each was opened: the intent
row has eight buttons and wraps (two rows on desktop, four on the phone,
nothing clipped), and 54d's fixed-width time box is masked. Confirm run in
Docker production: `curator`, `curator-intents`, `plan-page`, `visual`,
`shopping-merge` specs, 81 passed, 1 flaky (the review status's focus check in
"holds a run's writes for review", green on retry; the known split-focus
flake). Typecheck (recipe-editor) clean; full `vitest run` through the heavy
slot: 229 of 230 files passed on the first run (4885 of 4886 tests; the
failing test was not named in the tail kept), and a second full run showed no
failure.

## 54d — Tests that broke at the month's turn

A rerun of main's last green CI (run 46523265273, `43d43018`) at
2026-12-01 02:30 UTC failed nine tests in Recipe shards 1, 3 and 4, and PR
#399's run failed the same ones plus a `shopping-merge` axe check. Nothing
in the app was wrong. Each visual failure was a **mask whose box followed a
date's text**. A mask covers its element's box, and on the 1st the date
was a character narrower: "30 Nov" became "1 Dec". The moved edge was
111 px, over the 100 px allowance. Each date was stamped by the server
while the test ran, so the frozen browser clock (`page.clock`) never
reached it.

| Test (baseline)                                                                    | The date                                                                                                                | Fix                                                                                                                      |
| ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `plan-page` plans list, plan mode, run sheet, cook mode (phone), run sheet (phone) | the plan's `created` date: `/api/groups` used `Date.now()`                                                              | `writeTray` / `writeWeek` pass `date`, pinned to the frozen Sunday (the week a minute later)                             |
| `visual` git page                                                                  | "Latest change": `initializeContentGit`'s commit time                                                                   | `initializeContentGit({ date })` sets `GIT_AUTHOR_DATE` / `GIT_COMMITTER_DATE`; the test pins `BASELINE_DAY`             |
| `curator` finished, phone; `curator-intents` online cards                          | the run line's time (the job's start)                                                                                   | nothing can pin it, so `fixWidth` (new in `support/visual.ts`) gives that `<time>` a fixed 20ch box; 3 baselines redrawn |
| `shopping-merge` "no WCAG 2.2 AA violations" (flaky, not the date)                 | none: axe scanned the Add button while it faded back in after Accept (`disabled:opacity-50` + `transition-all`, 3.29:1) | the test waits for the button to be enabled and fully opaque before the second scan                                      |

### Results (54d)

- **Test-only changes.** The app is unchanged. The one new hook is an
  optional `date` on the `initializeContentGit` fixture. `fixWidth(page,
selector, width = "20ch")` is the same move 48d made inline for the git
  page's `commit-day`. Use it only for a time no fixture can pin; pin the
  date itself wherever you can.
- **Baselines.** Three were redrawn in Docker: `curator-finished`,
  `curator-phone` and `curator-online-cards`. Only the run line's mask
  moved, now a fixed ~140 px box, and it doesn't wrap on the phone. The
  plan and git baselines didn't change: a pinned date with two-digit days
  ("18 Oct", "Nov 18") gives the same mask box as the old ones.
- **The rest of the server's dates are already safe.** The countdowns ("in
  68 days"), Tonight and the homepage's date line follow the frozen
  browser day. The git page's `commit-day` was a fixed width since 48d.
- **The year's turn.** The footer's "© 2026" is the server's year
  (`AppLayout`, `new Date().getFullYear()`) and isn't masked. On
  2027-01-01 every full-page baseline shows "2027". Under the forced 2027
  date, that one digit was about 50 px: within the allowance, and every
  plan and git full page passed. It's left as is. If a page ever sits near
  the allowance, the year is the first thing to look at.

#### Gates (54d)

- `pnpm --filter recipe-editor typecheck` and `pnpm --filter recipe-website
exec tsc --noEmit`: clean. `pnpm exec vitest run`: 229 files, 4,846 tests passed.
- Playwright, Docker, the five specs (`curator`, `curator-intents`,
  `plan-page`, `visual`, `shopping-merge`; 81 tests):
  - production, on 2026-12-01 UTC (CI's failing day), with
    `--update-snapshots`: **81 passed**. Only the three curator baselines
    above were rewritten.
  - production, server clock forced to **2027-02-03** (libfaketime, the
    browser's clock real): **79 passed, 1 flaky, 1 failed**. Every test
    from CI's failure list passed. The flaky one is `curator-intents`
    "guesses the intent…", whose click waited out on retry 1. The failure
    is `shopping-merge` "Merge … Split takes it back": focus didn't reach
    the first split row (`toBeFocused`), on all three tries. Neither is a
    date shown on the page. Both appear only with a server clock two
    months ahead of the browser's, which a real machine doesn't have, and
    both pass on the real date. Left alone; see Traps.
  - production, both clocks forced to 2027-02-03 (the first try): every
    target passed. 7 others failed and 4 were flaky, all from the faked
    Chromium: a blank page, lost focus, the homepage's date line drawn
    before hydration.
  - dev, real date: **80 passed, 1 flaky**. The flaky one is `curator`
    "holds a run's writes…": a 10 s `page.request` timed out while
    `next dev` compiled the recipe page on first visit. It's unchanged
    here and passed on retry.

#### Traps (54d)

- **A server-stamped time under a mask drifts with the calendar.**
  `page.clock` freezes only the browser. For a date the server writes while
  the test runs (a plan's `date`, a commit, a run's start, a job), pin it
  in the fixture call, or `fixWidth` the masked element. Otherwise the
  test passes for the rest of the month and fails on the 1st.
- **Forcing the date for a check:** `libfaketime` in a derived Playwright
  image (`LD_PRELOAD`, `FAKETIME="@2027-02-03 15:00:00"`,
  `FAKETIME_DONT_FAKE_MONOTONIC=1`). Keep it off Chromium
  (`FAKETIME_SKIP_CMDS=chrome,chrome-headless-shell,chrome_crashpad_handler`).
  A faked browser slowed the run 4.7× (33.7 min against 7.2), lost focus
  assertions and raced hydration (the homepage's date line drawn before
  the browser's day arrived). With only the server faked, its clock sits
  two months ahead of the browser's. That skew alone made `shopping-merge`'s
  Split focus check fail and the intent re-ask flaky. Read a failure there
  as skew first, not as a date on the page. The script is
  `docker-pw-faketime.sh` in the 54d scratch.

## Close-out

Closed 2026-12-01. Every phase merged: skeleton #396, 54b #397, 54a #398,
54d #400, 54c #399 (main `2814b30e`).

- **CI is the gate.** Roger briefly asked for local test runs timed with
  the transcription session, then went back to GitHub CI because it leaves the
  machine free. #399's Playwright shards had sat queued for about 10
  minutes; that was the runner queue, not breakage. Local runs are only for
  what CI can't do: Docker baselines and forced-date runs.
- **54d's month rollover** turned main red on 1 December. It was fixed
  test-only, and #399 was rebased onto that fix and redrew its curator
  baselines.
- **Cases:** l–p (54c) pass 3/3 on qwen3.5:9b before the merge. The w03
  rerun of e–p after it wasn't done: parakeet held the GPU all night.
- **Claude spent:** $0.
- **Workstation:** updated 2026-12-01 to `2814b30e`, then again to epic 55's
  `69c69ce4` (see `agent-epic-55.md`).
- **Pi:** not deployed. `pnpm deploy:pi` is Roger's (epics 52–55 wait for
  it). No index version changed.
- **SearXNG:** enabling bing and brave is still Roger's (53 f04).
- **Confirm page:** https://claude.ai/artifact/GkbBTyfv17yC2Q8EYpviq9
  (source `orchestrator/confirm-54.html`, db `answers`: c01–c10, a01–a11,
  b01–b03, 24 rows, six of them questions). Awaiting Roger's answers. Its
  follow-up, taking a dish off a plan, was built as 55c.
- **Housekeeping:** every epic 54 worktree and branch removed.
