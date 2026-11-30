# Epic 53 — Roger's epic 52 answers built: plans for N, preferred-source imports, cut-off names, a shorter Claude prompt

> **This is the durable source of truth for epic 53.** Read it before
> touching the curator's plan intent or case runner
> (`editor/controller/agent/intents/*`, `editor/scripts/agentMeasure.ts`),
> held writes and their review (`held.ts`, `review.ts`), the curator's
> prompt (`skillText*.ts`), the shopping tidy, or ingredient-name
> suggestions on the edit page. The orchestrator updates the roadmap
> **Status** column and the **Now** line; workers add their phase's
> **Results** and **Traps** under their own headings, with decision
> amendments numbered by phase letter (`Da1`, `Db1`…). Background:
> `agent-epic-52.md` (its Close-out and Roger's answers), `agent-epic-51.md`
> (intents as plans, the case runner, curator-drive, preferred sources in
> 51g), `agent-epic-50.md` (the shopping tidy), `agent-epic-45.md` (marked
> suggestions on the edit page).

Status vocabulary: ✅ done · 🟡 next / in progress · ⏸️ deferred · ⤴️ superseded · 📝 proposed.

**Now:** 53a and 53c in progress (2026-11-30).

## Context

Roger answered epic 52's confirm page on 2026-11-30: all 21 rows OK. Two
were questions he answered yes (e02, e04), the four 52f proposals were
approved (w01–w04), and d01 carried a note. w01 (every curation ask through
`/curator`) and w03 (rerun the cases after curator code changes, unasked)
change how Claude Code works; 53a writes w01 into the skill and CLAUDE.md.

## Roadmap

| Phase | What                                                                                                                                          | Size | Branch                    | Status |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------- | ---- | ------------------------- | ------ |
| 53a   | "for N" after a dish scales the whole plan (e02); the scorer counts a held create with a source URL (e04); w01/w03 in the skill and CLAUDE.md | S    | `agent/53a-plan-for-n`    | 🟡     |
| 53c   | A cut-off ingredient name ("butterm") settled from the recipe's own steps (d01)                                                               | S    | `agent/53c-cutoff-names`  | 🟡     |
| 53b   | Imports from preferred sources approved by the curator itself (w02)                                                                           | S–M  | `agent/53b-auto-approve`  | 📝     |
| 53d   | A shorter curator prompt for Claude, measured (w04, ≤ $3)                                                                                     | M    | `agent/53d-claude-prompt` | 📝     |

## Decisions

- **D1 — Autonomy** as in epic 52: the conservative, reversible option at a
  real choice, recorded under **Roger to confirm**.
- **D2 — No new MCP tool**; the 59 / 45 counts stay.
- **D3 — Never a real model in tests or CI.**
- **D4 — Marked, not silent** (`ai-changes-need-approval`): 53c's
  suggestions are marked and accepted by a person. 53b is the one exception
  Roger approved (w02), and its imports are still marked as approved by the
  curator on the run.

## 53a — Plans for N, the scorer, the skill

Scope: in the plan intent, a count after a named dish ("the pernil for 6")
sets the whole plan's servings, so the other courses scale too; "2
servings of the tart" plus "a simple side" (case g) still scales only the
tart. The case runner's new-imports check also counts a held
`recipe_create` with a `source.url` not already in the bank. The
`curator-drive` skill and CLAUDE.md say every curation ask goes through it
(w01) and that the cases are rerun after curator code changes (w03).

### Decisions (53a)

- **Da1: the plan's servings come from the ask's words before the model's
  read** (`planServings` in `intents/plan.ts`; Roger's e02). Until now the
  plan took the read's `servings`, and each named dish took its own
  `servings` or else the plan's (51b Db13). Two reads broke that.
  Claude (52e, h run 3) gave "the pernil for 6" to the pernil only, so the
  breakfast and the dessert were not scaled. qwen3.5:9b (51b's real g runs)
  gave "2 servings of the tart" to the whole plan, so the side came out
  ×1/3. Now, in code:
  - a **"for N"** anywhere in the ask (`servingsFor`: "the pernil for 6",
    "dinner for six people", "for two of us") sets the whole plan's
    servings, and every course scales to it. A "for N" that counts meals
    or time is not a count of people ("for 5 dinners", "for 2 days", "for
    6pm", "for 6:30"), and neither is "for 2 servings of the tart". When
    several "for N"s disagree ("the pernil for 6 and the tart for 2"), the
    plan gets no count from the words.
  - **"N servings of <dish>"** (`servingsOfDishes`) belongs to that dish
    alone. A dish whose words match it takes that count. The read's plan
    count is dropped when it is only that number and the ask has no "for
    N". So g's side gets no servings, as Db13 meant.
  - Otherwise the read's counts stand, as before.
  - The read's system prompt also says that a count after a named dish is
    the whole plan's.
- **Da2: plan cases can score servings.** `PlanCase` gains `servings` (the
  whole plan: every item's note says "N servings") and `dishServings`
  (slug → a dish's own count, which wins over `servings`). With either one
  set, every item must say exactly what they give it, and an item they give
  nothing must say no servings. Case h has `servings: 6`. Case g has
  `dishServings: {"cranberry-curd-tart": 2}`, so a side that says "2
  servings" fails. Before this, h's scorer checked only the tag, the pernil
  and the item count, so it passed Claude's run 3 (where the 6 went to the
  pernil alone). Now that run fails. `dishServings` slugs count as case
  slugs (`caseFileFaults`). A loop run that writes `slug:Label@2` items
  carries no note, so it now fails g and h on servings.
- **Da3: a held `recipe_create` that cites a page counts as an import**
  (Roger's e04). `proposedImports` now returns each `recipe_import` and
  each `recipe_create` whose `recipe.source.url` is an http(s) URL, in call
  order. Each entry carries a `tool` field. One source counts once across
  both tools (the same `sourceUrlKey`). The checks are the same as for an
  import: held, not a source already in the bank (`callUrls` now passes a
  create's `source.url` to `existingBySource`), and not a name close to one
  in the bank. A create that cites no page (no source, a name only, a
  non-http URL) is not an import, so the count stays short.

### Results (53a)

- **Code:** `editor/controller/agent/intents/plan.ts` (`servingsFor`,
  `servingsOfDishes`, `planServings`, the read's prompt line),
  `editor/scripts/agentMeasure.ts` (`PlanCase.servings` / `dishServings`
  and their parsing, `groupItemServings`, `createdSourceUrl`, `callUrls`,
  `proposedImports` with creates), `editor/scripts/agent-measure.ts` (passes
  the new facts through), `editor/scripts/curator-cases.json` (g and h, as
  Da2 says).
- **Skills (w01/w03):** `curator-drive/SKILL.md` has a new description
  (every curation ask: import, find, plan, organize) and a new "When to use
  it" section. Direct tool calls stay for editing a recipe's text, a
  one-field fix, and git, or when Roger says so. When the editor is down or
  the GPU is busy, it tells Roger and waits rather than falling back to the
  tools. Step 9 is now "After curator code changes, rerun the cases",
  unasked: qwen3.5:9b when the GPU is free (never pausing the transcription
  lane), Claude only up to $1 a run, and each miss becomes a case and a
  fix. `recipe-curator/SKILL.md` has a new description and a
  claude-code-only note that names it the direct route, not the default
  for curation asks. CLAUDE.md's curator-drive paragraph says the same.
  `generate-skill-text` was rerun and left `skillText.generated.ts`
  unchanged, because the frontmatter and claude-code-only sections are
  cut from it. No specVersions pin touches these files.
- **Tests:** `test/curatorIntents.test.ts` has 4 new tests:
  - the readings: "for N", what is not "for N", "N servings of";
  - `planServings` on both models' reads of g and h;
  - h end to end with Claude's read: every item "6 servings", the pernil
    ×3/4, the gingerbread ×1/8, h's scorer passing;
  - g end to end with qwen's read: the side unscaled and g's scorer
    passing.

  `test/curatorCases.test.ts` has 5 new tests and grows 3:
  - new: a create that cites a page counts; one with no page does not; a
    create whose source you have, whose name is close to yours, or that
    was written fails; an import and a create of one page count once;
    servings scoring (h's 52e run 3 fails, g's side "2 servings" fails);
  - grown: the case file pins g's and h's new fields; parsing refuses bad
    `servings` / `dishServings`; `caseFileFaults` covers `dishServings`.

- **Gates** (heavy slot, load average about 20):
  - `pnpm --filter recipe-editor typecheck`: clean.
  - `pnpm --filter recipe-website exec tsc --noEmit`: clean.
  - `pnpm exec vitest run`: 4,709 / 4,718 passed, 222 files. The 9
    failures were in four files this phase doesn't touch (`cliJson`,
    `editFormRoundTrip`, `editorAuthNext`, `stepUsesForm`): 7 timeouts and
    2 timing assertions in the auth limit windows. Run again alone, those
    four files passed 85 / 85.
  - The two curator files: 77 / 77.
  - Playwright: not run, since nothing in the UI changed.
  - No real model was run. The orchestrator reruns the cases after merge.

#### Roger to confirm (53a)

1. Da1: any "for N" counts of people sets the whole plan's servings, not
   only one after a dish's name ("Christmas dinner for 6" does too). When
   two "for N"s disagree, neither is used.
2. Da1: when the read's plan count is the same number as an "N servings of
   <dish>" and the ask has no "for N", the count is that dish's only, so
   the other courses are left unscaled.
3. w01: the homepage strip, the pantry ("I bought Gnista") and the shopping
   list stay with the recipe-curator description's direct asks. w01 named
   import, find, plan and organize. Should those go through `/curator`
   too?

## 53c — Cut-off names from the steps

Scope: when an ingredient line's name is not a known ingredient and is a
prefix of exactly one word in that recipe's steps or notes ("butterm" →
"buttermilk"), propose the completion: a deterministic rename suggestion in
the shopping tidy, and a marked suggestion on the edit page's ingredient
line (accept / dismiss). Two candidate words → no suggestion, with the
reason.

## 53b — Preferred-source imports approved by the curator

Scope: a held `recipe_import` from a site in Settings › Preferred sources
that passed "already have" and was picked as a fit is applied at the end of
the run through the review's own Import path, marked "Imported — preferred
source, approved by the curator" on the run with a way back (the commit).
A switch in Settings › Preferred sources, on by default. Everything else
stays held.

### Decisions (53b)

- **Db1: "picked" means the model's pick, with a reason.** The online plan
  asks the model to pick only when it read more good pages than the ask
  wants (51b step 6). A held import counts as picked only when that step
  chose it and gave a reason (`proposed[].why`). These stay held, even from
  a preferred source:
  - a page backfilled after the model's picks;
  - every page of a run that read no more pages than asked (no pick step);
  - a page that stood in for a video, or the video itself (52e).
- **Db2: one write path.** `runHeldCall` (`review.ts`) is the review's
  apply, split out of `applyReview`: the tool the run had, unheld, the error
  in the tool's words, and the write summary. Save calls it per ticked call,
  as before. The curator's approval calls the same function with the same
  input, one commit per import. The curator also hands the run's job, so the
  import runs inside the run (its steps nest under `agent.autoapprove`, as
  in the CLI's runs that don't hold). A separate import job could queue
  behind the run's own GPU line. The approval runs inside the online plan,
  before the answer, so the answer can say what it imported. It takes the
  review's in-process lock (`withReviewLock("curator-review")`), and no
  person can Save a live run (48b).
- **Db3: the conditions are checked again at approval** (`autoApprovalCheck`,
  pure). Each is a reason the call stays held, said in the step log ("held
  for you: … (not from a preferred source)"):
  - it is this run's `recipe_import`, and not yet decided;
  - Db1's pick;
  - the call's URL is on a preferred source, and so is the dry run's page
    URL when it names one;
  - the dry run says no `conflict`, and the page has one recipe;
  - the recipe index can say what you have;
  - "already have", again, now: no recipe of yours has the call's page or
    the dry run's page as its source (`existingBySource`), and no name of
    yours is close to the dry run's name (`closeTo`), counting what this
    same step has just imported.
  - A tool other than `recipe_import` is never approved. Neither is the
    open loop (only the online plan asks), a follow-up (a plan never runs
    on one, 51b Db2), nor a run that doesn't hold (the CLI writes as it
    goes, and `job.ts` hands the approval only to a held run).
- **Db4: a preferred source is matched as the setting keeps it.**
  `preferredSiteOf` takes the URL's host without `www.`, or its registrable
  domain (`registrableDomain`, as `preferredSourceKey` cuts a typed site).
  So `recipes.sallysbakingaddiction.com` is Sally's, and
  `sallysbakingaddiction.com.evil.example` is not. The host form only lets
  a test's `127.0.0.1:<port>` sites match, since the setting refuses IPs and
  ports.
- **Db5: the curator's decision is marked, never a person's.** The review
  file records `{state: "applied", auto: {by: "curator", rule:
"preferred-source", site}, commit, summary}`, with no `by` email.
  `curatorReview` rows carry `auto` and `commit`. A follow-up's model hears
  "approved by the curator itself (a preferred source, <site>) and
  written". The commit is the newest of that recipe's history
  (`gitLog type recipe`); a directory with no git repository has none.
- **Db6: a failed approval records no decision.** The call stays pending,
  and a person can still Import or Skip it. The outcome's `auto[]` keeps
  `{state: "failed", error}`, the step log warns, the answer's Heads up
  says "<site>'s page would not import, so it waits for you", and the card
  says so above its buttons.
- **Db7: the switch.** `settings.json` gets `preferredSourcesAutoImport`.
  Absent means on, as Roger approved, and `false` means every import stays
  held. Settings › Tools › Preferred sources has a checkbox, "Import from
  these without asking", saved by the card's Save. `GET`/`PUT
/api/settings/preferred-sources` reads and sets `autoImport`, and a bad
  value writes nothing. No CLI command, as 51g's Dg3.
- **Db8: the case runner keeps everything held.** `agent-measure.ts` passes
  `autoApprove: false`. Its scorers count held imports, and an approval
  would write to the scratch clone ("N commits on a held ask"). So cases
  e–j still measure the plan's choices. `runAgentJob`'s `autoApprove`
  option (unset reads the setting) is only for the harness and the tests.
- **Db9: the step shows only when it ran.** The online plan's steps gain
  "Import from your preferred sources" (`agent.autoapprove`, `quiet`). It
  is left out of "What it will do" and out of a run that approved nothing,
  so no run gains a "not needed" row and no baseline moves.
- **Db10: `/curator`'s live steps read the job's root's children** (a 51d
  bug found here). `runJob` opens a `job` step that encloses the whole run,
  so in a real job every plan step's `parent` is that root.
  `useAgentRun` and `planProgress` kept only the lines with no parent, so
  on a real run the steps counted nothing: "not needed" for each step that
  logs, then done at the end. 51d's specs stub the log with no root, so
  they never showed it. `planLines` (`planSteps.ts`) now keeps the root's
  children and anything outside it, never a step nested in a tool call
  (an import's fetch). A poll's later parts find the root among the lines
  kept before.
- **Db11: a test's loopback pages need the run's fixture hosts.** The
  bridge's URL check takes its own `guard`, not `setFetchGuardTesting`.
  `heldCallTools(ctx, testing?)` takes the run's `testing` hosts (Ee6),
  which `runAgentJob` hands the approval. The review route never passes
  them, so in a test a person's Import of a `127.0.0.1` page is refused, as
  before. `applyReview` takes the same test-only `testing`, which the
  route never passes.

**Scope addition (the coordinator, 2026-11-30): a taken slug.** Roger's
run `01M8NQHFVXWBG834E3ATGQNYHV` (online, Claude) held three imports, and
two of them had the slug `croquetas-de-jamon-ham-croquettes` (thenoshery.com
and asassyspoon.com). He approved all three. Two were imported, and the
third failed `slug_conflict`, with no way to import it under another slug.
The curator's own approval would hit the same bug. The three near-identical
croquetas are a later phase's.

- **Db12: e06's rule at hold time.** Before the online plan holds an
  import, it works out the slug the page's name makes (`resolveCreateSlug`,
  the importer's own function, on the inspected name). It places that slug
  with 50e's `placeLinkedSlug`, now exported, with a `reserved` map of the
  slugs this run's earlier proposals hold. A slug held by another source's
  recipe, or by an earlier pick, is held as `<slug>-<site>` and then `-2`…
  (`siteSuffixedSlugs`, split out of the same function, so both use one
  rule). The held call is `{url, slug}`. The proposal carries `renamedFrom`
  and `takenBy {name, site?, pick?}`, and the card and the answer say
  "would be saved as “x” (“y” is taken by your Z, from site)" or "…by Z,
  another pick of this run" (`renamedWords`, `held.ts`). A recipe at the
  slug from the same page is left alone; "already have" has dropped it.
- **Db13: e06's rule at apply time.** `runHeldCall`, the one write path,
  now takes `ctx`. For a single-recipe URL import it places the held slug
  again (`placedImportInput`). When another source's recipe took the slug
  after the hold (an earlier card approved first), the import runs with
  `slug: <slug>-<site>`. The decision records the input it ran with and
  `renamedFrom`, and the review row says `renamedFrom` and `appliedSlug`.
  The card says "Imported as “x” (“y” was taken by then). Open it", and
  Open goes to the real slug. Save and the curator's approval both get
  this.
- **Db14: a card already failed on a taken slug can be retried.** A
  `recipe_import` decided `failed` with a `slug_conflict…` error, like
  call_plan_12 in Roger's run, gets `retrySlug` in the review (where it
  would land now). The card says "it can be saved as “x”" and offers
  **Import as x**, which posts `{call, apply: true, retry: true}`. The
  route's schema takes `retry`. `applyReview` accepts `retry` only for that
  failure. Anything else is still "already reviewed", or "can be tried
  again only after an import failed on a taken slug". The retry goes
  through `runHeldCall`, so it lands at `retrySlug` and replaces the failed
  decision. `drive.sh retry <run> <call>…` sends it. `drive.sh review`
  prints `[retry saves it as …]` and `[saved as …: … was taken]`. The
  skill's §6 says when to use it. A follow-up's `ReviewPanel` shows the
  failure but has no retry button. The result cards are where the retry
  lives.

**Review amendments (2026-11-30).** The coordinator's read-only review of
`e06f1650` found no blockers and seven things to fix (and one note); the
finisher fixed all seven.

- **Db3-1: where the page lands, checked when read and again at apply
  (finding 1).** The held call's `held.url` is the call's own `url`, so
  Db3's "the dry run's page URL" compared the URL with itself, and a
  picked page that redirects off its site (a moved page, a short link, an
  open redirect) would have been imported on the curator's word.
  - The online plan keeps `page_inspect`'s `finalUrl` on the candidate and
    the proposal (`proposed[].finalUrl`). `autoApprovalCheck` holds an
    import unless that is on the same preferred source ("its page lands on
    <host>, not <site>"), or when it is unknown. "Already have" checks the
    final URL beside the asked one.
  - At apply, the import runs under the curator's own context
    (`curatorContext`), whose `pageCheck` the importer asks after the fetch
    and its redirects, before it reads or writes (`importPage`, and a
    linked page's read too): a page that lands off the site now is
    `import_failed` ("… is not on <site>, the preferred source the curator
    may import from"), so the call stays held (Db6). Under a page check
    the import never reuses a kept reading (38c): the page is fetched
    again, so where it lands now is what is checked.
  - Also held now: a video (its description's link would be read from
    anywhere), a call whose URL is not the proposal's, and a page whose dry
    run would import linked recipes too (50e: `proposed[].linksToImport`,
    the dry run's `would-import`). Those would be writes beyond the one
    recipe the curator approved, outside its one commit's Undo.
- **Db4-1: one hosted blog is its own site (finding 2).**
  `registrableDomain` (only the preferred sources use it) now reads the
  public-suffix list's private section, and keeps a `wordpress.com` or
  `substack.com` blog whole (the list has neither). So
  `myblog.blogspot.com`, `me.github.io`, `cook.wordpress.com` and
  `cook.substack.com` are each their own preferred source on both sides
  (`preferredSourceKey` and `preferredSiteOf`), and a bare platform
  (`blogspot.com`, `github.io`, `wordpress.com`, `substack.com`) is no
  site: the Settings card refuses it. 51g's search is unchanged: the
  online plan searches `site:<the saved site>`, whatever it is.
- **Db5-1: the commit is the curator's (finding 3).** The curator's
  context writes with the author name "Recipe curator" (the person's
  email kept: the run was theirs) and adds `CurationContext.commitNote`
  to the subject of every recipe it creates: "Create recipe:
  carolina-pulled-pork (approved by the curator: preferred source
  sallysbakingaddiction.com)", after the import's own note ("local
  model; …"). The Git page, where Undo sends you, shows both.
- **Db7-1: the switch fails closed (finding 5).** Only a missing settings
  file, a missing key, or `true` reads as on. `false`, a value that is not
  a boolean, and a settings file that cannot be read or does not parse
  read as off (`readSettingsChecked`, the engine's strict read, now
  exported). The Settings card shows that state.
- **Db2-1: the review's lock per import (finding 6).**
  `autoApproveImports` takes `withReviewLock("curator-review")` for one
  import at a time: its decision read, what you have checked again (the
  index, plus what this step imported), the import, the decision. Another
  run's Save goes between two of the curator's imports instead of waiting
  behind all of them.
- **Findings 4 and 7 were tests only** (below): `runAgentJob` without the
  option reads the setting, a follow-up never approves, and `retry` is
  refused for anything but a `slug_conflict` failure's Import.

### Results (53b)

- **Code:**
  - `editor/controller/agent/autoApprove.ts` (new): `preferredSiteOf`,
    `autoApprovalCheck` and `autoApproveImports`.
  - `review.ts`: `runHeldCall` and `heldCallTools`, split out of
    `applyReview`; review rows gain `auto` and `commit`.
  - `held.ts`: `HeldAutoApproval`, `AUTO_APPROVED_WORDS`,
    `HeldDecision.auto` / `commit`, and the follow-up's note.
  - `intents/online.ts`: step 8; `proposed[].call`; `OnlineOutcome.auto`;
    the answer's lines.
  - `intents/runner.ts`: `ToolAnswer.call` and `IntentRunOptions.autoApprove`.
  - `job.ts`: hands the approval only to a held online run of its own ask,
    with preferred sites and the switch on (`autoApprove` option).
  - `planSteps.ts`: the quiet "Import from your preferred sources" step.
  - `jobs/timeline.ts`: the `/jobs` title for `agent.autoapprove`.
  - `preferredSources.ts`: `read`/`writePreferredSourcesAutoImport`.
  - `src/settings/index.ts`: `preferredSourcesAutoImport`.
  - The Settings card, its action and the
    `/api/settings/preferred-sources` route.
  - `scripts/agent-measure.ts`: `autoApprove: false`.
- **The page:**
  - `ResultCards.tsx`: an approved card has the chip "Approved by the
    curator" and the state line "Imported — preferred source, approved by
    the curator. Open it · commit abc1234 · Undo in Git" (the link goes to
    `/git`). A failed one says "The curator tried to import it from <site>,
    a preferred source, and it failed: … It waits for you." above its
    Import / Skip. The heading reads "N new · K approved by the curator · M
    held for your OK · D decided".
  - `ReviewPanel.tsx` (a follow-up's view) says the same words with the
    commit.
  - The cards still carry "suggested by <model>".
- **drive.sh / the skill:** `drive.sh review` prints `[applied by the
curator: preferred source <site>, commit <sha>]` on such a call.
  `curator-drive/SKILL.md` §6 says those are written already, are judged
  the same way, and that a wrong one is a `miss` note with its commit for
  Roger to revert. Claude Code never reverts one itself.
- **Tests (stand-in model, stubbed pages and SearXNG on 127.0.0.1, never a
  real model):**
  - `test/curatorAutoApprove.test.ts` (new; 22 tests after the review
    fixes), its content directory a git repository:
    - `preferredSiteOf`;
    - `autoApprovalCheck` for each condition;
    - a held online run with two preferred picks out of three. Two
      imports, two commits, each its own recipe's. The review says
      `applied` with `auto` and `commit` and no `by`, and the third is
      pending. Also checked: the answer, the `agent.autoapprove` steps and
      the "held for you" note, the plan's "2 imported", the follow-up note,
      a re-decision refused, and a person's Skip on the held one;
    - the switch off: nothing written, all held;
    - no pick step (as many pages as asked): all held;
    - `hold` off (the CLI): the plan's own three commits, no approval;
    - a failed import (the page down) stays pending, with no decision and
      no commit;
    - a source and a close name you have by approval time stay held;
    - a call a person already decided is never re-decided;
    - the taken slug (Db12–Db14), 3 tests:
      - two picks of one slug in a run: the second is held at
        `<slug>-<site>` and both apply;
      - a slug taken after the hold is applied at `<slug>-<site>`, and the
        decision keeps that input;
      - a card stored `failed` with `slug_conflict` (Roger's run's shape)
        offers `retrySlug`. It is refused without `retry`, the retry lands
        there with one commit, and a second retry is refused.
    - the review fixes (each fails on `e06f1650`):
      - finding 1: a preferred page that landed off its site when read
        stays held (the step log says where it landed), and one that
        lands off its site at apply fails before writing and stays
        pending; the check's cases for `finalUrl`, a video, a call that
        is not the proposal's page, and linked recipes it would import;
      - finding 2: `preferredSiteOf` keeps `myblog.blogspot.com`,
        `me.github.io`, `cook.wordpress.com`, `cook.substack.com` apart
        from their platforms' other blogs;
      - finding 3: each auto commit's author is "Recipe curator" with the
        person's email, and its subject ends "(approved by the curator:
        preferred source <site>)";
      - finding 4: with the option unset, the setting decides (nothing
        saved: on; saved off: all held; a settings file that does not
        parse: all held), and a follow-up of a held run, the switch on,
        approves and writes nothing;
      - finding 6: a Save waiting on the review's lock goes between two of
        the curator's imports;
      - finding 7: `retry` on a skipped card, on a failure that is not a
        taken slug, and with `apply: false` is refused, with nothing
        written and every decision as it was.
  - `preferredSources.test.ts` (2 more): a hosted blog is its own site
    and a bare platform is refused (finding 2); the switch reads on only
    when unset or `true` — off for `false`, `"yes"`, a file that does not
    parse, a path that cannot be read (finding 5).
  - `curatorPlanSteps.test.ts`: a real job's root, an import's nested
    fetch, a log read in parts, and the quiet step (Db10).
  - `preferredSourcesRoute.test.ts`: `GET` says `autoImport: true`. The
    switch is set alone, and a bad one writes nothing, not even the list
    beside it.
  - Playwright:
    - `curator-intents.spec` gains "online: an import from a preferred
      source, approved by the curator, and one that failed and waits"
      (stubbed run): the step, the heading, the chip, the state line with
      its commit and Undo, the failed card's line, a person's Import, and
      axe. It also gains "a pick held at <slug>-<site>, and a card that
      failed on a taken slug imported as another": the renamed note,
      **Import as …** posting `retry: true`, the state line after it, and
      axe;
    - `preferred-sources.spec` gains the switch: on by default, saved off,
      kept after a reload, in the API, and back on.

- **`recipes agent --hold` (review note 8).** The CLI's in-process agent
  with `--hold` runs `runAgentJob` without the option, so it approves the
  preferred sources' picks with that process's own settings
  (`SETTINGS_DIRECTORY`, else `settings/` in its working directory), as the
  brief asked: only a held run approves, and the CLI's run without
  `--hold` writes as it goes and approves nothing.

#### Gates (53b)

All of these ran through the heavy slot. Docker is CI's Playwright image.

- `pnpm --filter recipe-editor typecheck` and `pnpm --filter
recipe-website exec tsc --noEmit`: clean on the head.
- `pnpm exec vitest run` (full, on the first commit `617a014f`): 4,721 of
  4,730 passed, 223 files, under machine load. The 9 failures were in four
  files this phase doesn't touch: `cliJson`, `editFormRoundTrip`,
  `stepUsesForm` (timeouts and timing, as 53a saw) and `urlGuard`'s
  source scan (a 5 s timeout).
- After the taken-slug work, 12 files ran again, 216 / 216 passed:
  - the curator files: `curatorAutoApprove`, `curatorHeld`,
    `curatorReviewRoute`, `curatorIntents`, `curatorResultCards`,
    `curatorPlanSteps`;
  - `linkedImport` and `linkedRecipes` (`placeLinkedSlug` changed);
  - the four files that failed above.
- Playwright, Docker, production: `curator-intents`, `preferred-sources`
  and `curator` specs, **20 passed** (3.3 min). No baseline moved:
  `curator-online-cards` still matches, because the quiet step adds no
  row.
- Playwright, Docker, dev mode once: `curator-intents` and
  `preferred-sources`, **12 passed** (2.5 min).
- No real model was run. The cases (e–j) are the orchestrator's to rerun
  after merge (w03). The case runner keeps the approval off (Db8).

#### Roger to confirm (53b)

1. Db1: only a page the model picked with a reason is imported by the
   curator. When a run reads no more good pages than asked (no pick step),
   everything stays held, even from a preferred source.
2. Db3: a page of several recipes, or one whose address is taken, stays
   held.
3. Db6: a failed approval stays held for you (no "failed" decision), with
   the error on its card.
4. Undo is the Git page (`/git`), with the commit's short hash on the card.
   The Git page has no link to one commit, so the card can't open it
   there.
5. Db8: the case runner keeps the curator's approval off, so cases e–j
   still score held imports.
6. The switch is saved with the card's Save, not when it is clicked.
7. Db12/Db13: a curator import whose slug is taken is saved at
   `<slug>-<site>`, as linked recipes are (e06). The card says so, and no
   one is asked first.
8. Db14: only a `slug_conflict` failure offers "Import as …". Every other
   failure stays final.

## 53d — A shorter prompt for Claude

Scope: a condensed view of the curator's system prompt for Claude (the
~74k-character skill text is ~25k tokens of every open-loop turn), tokens
measured before and after, and cases e–j plus the five open-loop asks run
once each on Claude (≤ $3) to check nothing regresses.

## Close-out
