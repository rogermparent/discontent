# Epic 65 — Roger's answers on the epic 63, 60 and 61 confirm pages

> **This is the durable source of truth for epic 65.** Read it, and the docs
> its phases name, before touching the curator's auto-approval and online
> plan (`controller/agent/autoApprove.ts`, `intents/online*.ts`), the import
> tags (`intents/askTags.ts`, `controller/agent/retag.ts`), the whole-day
> planner (`common/util/planDays.ts`, `planPool.ts`), the other AI tasks'
> model choice (`controller/llm/aiModels.ts`), the Claude ledger
> (`controller/jobs/claudeLedger.ts`) or the `/curator` landing
> (`src/curator/CuratorApp.tsx`, `controller/agent/waiting.ts`). Workers add
> their phase's **Results** and **Traps** under their own headings, with
> decision amendments numbered by phase letter (`Da1`, `Db1`).

Status vocabulary: ✅ done · 🟡 next / in progress · ⏸️ deferred · ⤴️ superseded · 📝 proposed.

**Now:** code closed 2026-12-16: 65a–65e all merged (PRs #37–#41; main `83091051` after #40). Owed: the w03 rerun (below), the Pi deploy and the workstation update (Roger's), the confirm page, and a look at the new `/curator` in a real browser.

## Context

Roger answered the epic 63 confirm page on 2026-12-16: all 40 rows OK, and a handful of notes that became 65a, 65b, 65c and 65e. He also answered the epic 60 and 61 confirm pages the same day; those answers were 62d's, and became **65d**. His x03 ("Fix it", SearXNG) was the orchestrator's: the engines have answered since the 2026-12-16 reboot and the config is unchanged. His held picks in `/curator` are still his.

Each phase had a read-only review before it merged. CI was the gate: the heavy slot was held by other sessions all day, so no phase ran the full suite locally.

## Roadmap

| Phase     | PR  | Branch                            | Status | What                                                                                                                            |
| --------- | --- | --------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------- |
| 65a       | #37 | `agent/65a-autoapprove-pi-search` | ✅     | A judged preferred-source fit saves itself with no choosing needed (x02); the Pi's online plan runs on Claude's search (g03).   |
| 65b       | #39 | `agent/65b-tags`                  | ✅     | Course from the page's category, "quick" and cuisine from the ask, vegetarian alternatives, `recipes retag` (a03, a04, a05).    |
| 65c       | #38 | `agent/65c-planner-sides`         | ✅     | A light main gets a side or a starch, not a 4× scale; page labels for under-weighed dishes (f06, f07).                          |
| 65d       | #41 | `agent/65d-confirm-60-61`         | ✅     | USDA kind weights, a running monthly Claude total, the GPU hook before the lane guard, Auto following your last pick (was 62d). |
| 65e       | #40 | `agent/65e-curator-redesign`      | ✅     | `/curator` as "Waiting on you" (B) and "One at a time" (C), with a cross-run read API (x01, x04).                               |
| close-out | —   | `agent/65-close`                  | ✅     | This doc, CLAUDE.md, 62d's pointer.                                                                                             |

Merged in the order 65a, 65b, 65c, 65d, 65e, each when CI cleared.

## 65a — A judged fit saves itself; the Pi plans on Claude's search

Merged as PR #37 (merge `ff1deaf7`) on 2026-12-16, after one review round.

### Results

- **x02.** On 2026-12-09 every Sally's pick waited, logging "the model did not pick it with a reason": when the search finds no more pages than were asked for, the judge only checks them, so no reason (`why`) is kept (53b's Db1). `online.ts` now marks a proposal **`fits: true`** when no choosing was needed (`good.length <= count`), the ask has constraints the judge checked, the judge's `meets` covers every one (`meetsOf`: code's ingredient, scratch-dough and chili checks, and page labels), and the page shows none missing (`missesChecked`). `autoApprovalCheck` takes `why || fits`. Every other guard stays: already-have, a free slug, one recipe, no linked imports, no video, the preferred site, a page another card offers, the parts rule, the Settings switch. The held reason now reads "the model did not pick it with a reason, nor judge it to meet everything asked".
- **Still held:** a page the judge never saw (the backfill, a twin's stand-in, a video read later), a page it found missing a constraint, and an ask with no constraints (no judge runs).
- **g03.** `job.ts` `intentToolset` gives a Claude run with "Search with Claude on Claude runs" on the plan's `web_search` whether or not `RECIPE_SEARCH_URL` is set, so on the Pi an online ask no longer falls to the open loop. With SearXNG it stays the fallback; without it there is none, and the step log says so. A local run, or the setting off, with no SearXNG still runs the open loop. `runs.ts` decides the start answer the same way (`claudePlanSearch`).
- **Never silent.** Every search failing used to leave `searchDown` unset, so the answer said "I found no new … recipes". A run whose searches all failed now gets `searchDown` and `searchFailed` (the first reason), said in the answer, the heads-up, the card heading and the case runner; a mix of failed and empty searches says "failed or returned nothing".

### Decisions

- **Da1** "The judge confirmed it fits" means it met every constraint, nice wishes included, read after code's own checks, and only when no choosing was needed; with choosing the reasoned-pick rule is unchanged, so a backup page beyond the count never saves itself. **Da2** A separate `fits` flag, not a kept `why`: a kept reason would change the cards' and answers' text everywhere. **Da3** An ask with no constraints still waits. **Dg1** The setting off with no SearXNG keeps the open loop. **Dg2** `searchDown` covers both backends.

### Review findings fixed

- Claude's search with no SearXNG answers no later results page: the tool says so (`AgentTool.pages: false`), a follow-up's page 2 is skipped and no empty answer spends a slot of `ONLINE_MORE_SEARCHES`.
- `fits` is left off any page where code reads a constraint on the lines as "unsure" ("peanut butter" for butter), unless the label or times settle it.
- A mix of failed and empty searches is said as such (`searchEmpty`).
- A 62j quota run's preferred-source fit saves itself in its own group; pinned by a test.
- The heads-up no longer doubles a phrase.

### Traps

- Count failed searches (`searchesFailed`) apart from answered ones.
- No curator case: the case runner runs with auto-approval off and whether a run reads exactly as many fits as asked depends on the day's web. Unit tests pin it on a stand-in model.

### Roger to confirm

1. An ask with no constraints whose search finds exactly the count still waits (no judge). One more small judge call there?
2. Claude run, "Search with Claude" off, no SearXNG: the open loop, as before.
3. "Meets everything asked" counts nice wishes, not only musts.

## 65b — Tags from the page, quick and cuisine from the ask, vegetarian alternatives, retag

Merged as PR #39 (merge `b939299e`) on 2026-12-16, after one review round.

### Results

- **a03: the page's category fills the course.** When the ask's words leave a pick no course, `recipeCategory` fills it where it maps cleanly (`categoryCourses`, `askTags.ts`): main (Main Course, Dinner, Entrée, Supper), side, salad, soup (Stew, Chili), sandwich, breakfast, snack (Appetizer, Starter), dessert, bread, sauce, pizza. Unmapped entries are ignored; "Lunch" and drinks map to none; three or more distinct courses is a tag cloud and writes none. `page_inspect` gains a top-level `categories` (the Recipe node's own entries, so a JSON-LD cut at 20,000 characters doesn't lose them). Marked as the page's: `AgentHeld.tagsFromPage` and `tagNotes`, stamped by intent code only; the card says "main from the page's category “Dinner”".
- **a04: "quick" and cuisine.** `quick` is written when the ask says "quick" (not "quick bread", "quick pickled", "quick oats") and the page's own time is 30 minutes or less (total, else prep + cook with both stated; `quickByTime`). A cuisine the ask names writes its term (american, mexican, caribbean, cuban, jamaican, puerto-rican, british, irish, french, italian, spanish, german, greek, eastern-european, jewish, middle-eastern, indian, chinese, japanese, korean, thai, vietnamese, filipino…); `knownTags` keeps only terms the content has. Exceptions where the word names a dish or ingredient (`CUISINE_IN_A_NAME`): Thai basil, French toast, English muffin, Spanish rice, Italian sausage, Greek yogurt, Chinese five-spice and about sixty more. A cuisine ruled out ("that aren't Italian") or a side's partner ("sides for a Thai curry") is no cuisine.
- **a05 (1): vegetarian alternatives** (`vegetarianReading`). A meat or fish in the name always counts; on a line it does not when the line leaves a vegetarian choice: it is optional, or the stand-in (vegetable, mushroom, soy sauce, tofu, tempeh, beans…) directly follows the meat after an "or", "/", "instead" or "use", or sits in the meat's own aside. A `choice` set (45e) with a meatless option counts when another option has meat. Conservative: "ground beef or turkey", "bacon or pancetta", plain "chicken broth" still count. The card names the lines.
- **a05 (2): `pnpm recipes retag <slug…> | --all [--only t,…] [--apply [--remove]]`** (`controller/agent/retag.ts`, `cli/commands/retag.ts`). It re-reads a stored recipe's code-made tags from its current name, lines and times and prints a diff; nothing is written without `--apply`. Adds `vegetarian` on a savory dish with no meat, alternatives counted, and `quick` on a non-drink of 30 minutes or less. Doubts (`?`) are a `vegetarian` with meat on a choiceless line, a `quick` over 30 minutes, an ingredient tag no line shows; a doubt is removed only with `--remove` as well. One commit per recipe. Course, cuisine and every other tag are never touched. Works locally and through a running editor.
- Cases **z14** (a03), **z15** (a04), **z16** (a05; Roger's 2026-12-09 ask), unscored.

### Decisions

- **Db1** The category is read only when the ask's words leave the pick no course, and never writes a course the ask rules out. **Db2** `categories` is its own field of `page_inspect`. **Db3** Only the word "quick" reads, with the page's own time. **Db4** A cuisine maps to its own term only. **Db5** Vegetarian alternatives are read on lines and choice sets, never on a name ("Chicken or Tofu Stir-Fry" is not vegetarian). **Db6** Retag is CLI only, the smallest surface: the dry run is the diff, `--apply` the approval; no MCP tool (the 59 / 45 counts stay) and no edit-page button. **Db7** A tag keeps no record of who added it, so retag never removes without `--remove`.

### Review findings fixed

- "Optional" is the item's own ("(optional)", ", optional", "if using" right after the item or at the end), not "if desired" or "if you like".
- The vegetarian stand-in must directly follow the meat; "1/2 lb bacon, … reserved for the beans", "ground beef (or turkey), browned with mushrooms" and "water or chicken stock" no longer pass.
- More meat words: lard, suet, schmaltz, guanciale, pepperoni, salami, kielbasa, andouille, pastrami, dashi, bonito, bone broth, liver and others.
- "Mexican-style dinners" writes `mexican`; "no-fuss" and "not overly sweet" negate nothing (pinned).
- A note stays with its tag: `importTagReading` filters by the content's known tags before any note is written.
- Retag adds only known tags (read through `backend.listTerms`).

### Traps

- `askTags` is 63a's contract (course and main ingredient) and its tests pin it; cuisine and quick are `statedTags`.
- 63a's "holds an ask that states no course … with no tags" became the a03 case (stand-in pages say `recipeCategory: "Dinner"`); the no-tags behaviour is pinned by a content with no course terms.
- A test content without a `quick` or `thai` term writes neither.
- The recipe-curator skill keeps CLI lines under "Fallback (CLI)" only; `skillText.generated.ts` is regenerated.

### Roger to confirm

1. A course from the page's category is written and marked, with no switch.
2. "Main Course, Side Dish" writes both; three or more write none.
3. Only "quick" writes `quick`. "Fast", "15-minute", "under 30 minutes" too?
4. The cuisine exceptions list: anything to add or take off? ("French onion soup" is French; "French onion dip" is not.)
5. Retag is a CLI: an edit-page "Re-read tags" button as well?
6. Retag proposes `quick` and `vegetarian` on any recipe, not only the curator's imports.
7. A doubt is removed only with `--remove`: the right guard for "never remove a tag a person added"?

## 65c — A light main gets a side, not a 4× scale

Merged as PR #38 (merge `67ce236c`) on 2026-12-16, after one review round.

### What the real plan did

Roger's 2026-12-10 run (job `01M9G3F2WQYKRYZJAT7N13DHBA`) cooked Sautéed Dandelion Greens with Eggs and Fried Cabbage with Ham at scale 4. Neither recipe gives a yield, so `servingsOf` worked their servings out from calories at about 550 a main: the whole recipe was one serving, and feeding two people two meals meant cooking it four times. Both pages state a label (210 and 241 kcal a serving: three servings each). On the scratch copy 134 of the 231 dinner-pool recipes had no yield.

### Results

- **f06: servings from the page's label** (`planPool.ts`). A counted dish whose servings were guessed from calories, and whose page states at least `PAGE_SERVING_KCAL_MIN` = 150 kcal a serving, makes `round(counted kcal ÷ page kcal)` servings (`PoolDish.pageServings`). Under 150 a page's "serving" is a piece (gyoza 32, kofta 136) and is not used.
- **A light main may take a starch beside its side** (`planDays.ts`). A side is a starch by tag (`potatoes`, `rice`, `pasta`, `noodles`, `bread`, `grains`, `stuffing`) or name (`isStarch`, `PoolDish.starch`; 38 sides on the scratch copy). A dinner whose main is light (`LIGHT_MAIN_KCAL` 450, unchanged) may carry one, kept only when the score drops; never beside a heavier main, nor the same dish as the side. It counts like a side everywhere, renders as a second `part: "side"`, and a follow-up keeps it (`PlanPin.starch`).
- **A cook's scale is capped** (`scaleCap`, `COOK_SCALE_MAX` = 2): a lunch or dinner cook feeds at most `floor(2 × servings ÷ people)` meals, never fewer than one, under the 60a cap (the smaller of the two). A cook budget lifts it; components and batch breakfasts keep their own rules.
- **f07: an under-weighed dish counts by its page label.** On its own yield, a dish whose worked-out kcal a serving is under `UNDER_WEIGHED_SHARE` = half its page label's counts by the page: the nutrients the page states, the worked-out values for the rest. On the scratch copy 27 dishes, 17 of them dinners (mujadara 127 → 386, orzo and beans 92 → 415, pancit canton 87 → 558).
- **Said in the plan's notes** (`pageNotes`): "This recipe gives no servings count, so its servings come from the page's label, not a guess from its calories: … makes 3, not 1 (its page says 210 kcal a serving)." and "Counted by its page's label, since the ingredients weigh far lighter than the page says: …".
- A starch side moves over for a salad (the polish tries the pair), and "Only 0 dinners meet …" is said only when a meal misses.
- Case **z8** gains `maxScale: 2`; `scripts/plan-days-dry.ts` prints each cook's portions, meals and scale and takes `--fixed slug,slug`.

### Dry run (scratch clone of the content, 2026-12-16; no model)

Roger's ask "plan dinners for next week for 2, with fish twice, a bean or lentil dinner, and lots of greens":

- **Before** (`c46adad2`): the dandelion greens ×4 portions, 2 meals (scale 4), alone on a Thursday at 630 kcal; dinners 608–775 kcal; fish 2 of 2, beans 1 of 1, greens 7 of 7.
- **After:** largest scale 1.25 in the later run (2/3 with the light mains placed); dinners 671–773 kcal; fish 2 of 2, beans 1 of 1, greens 7 of 7; mujadara planned by its page label (386 kcal). With the two light mains placed, each is one meal at scale 2/3 with a side (640 and 620 kcal).
- **The skew in plans with no wishes is unchanged** (3 seeds, two weeks: 22 main cooks, 18 meat before; 21, 20 after): the pool, not the share, holds fish and beans back (71% of `main` recipes are pork, beef or chicken). A planner run takes about 10 s on a 14-day plan.

### Decisions

- **Dc1** The cap is on meals by servings per eater: `max(1, floor(2 × servings ÷ people))`. **Dc2** A page serving under 150 kcal is a piece. **Dc3** "Far below" is under half the page's calories, on a plain servings count and a page serving of one; the nutrients the page doesn't state are uncounted. **Dc4** A light main's extra is one starch, not any second side. **Dc5** The recipe page's own panel is unchanged (58c).

### Review findings fixed

- One starch a meal: none while the side is itself a starch; a main that is a starch takes none.
- f07 only on a plain servings count ("Serves 8", never "12 egg rolls") and a page serving of one.
- Unstated nutrients are uncounted: a plan with a protein target takes such a dish as uncounted.
- A guessed servings count is never capped (`servingsEstimate`).
- f06 only when the yield reads as nothing (a pie, a loaf, a 9x13 pan are whole items).
- No starch is added to a kept meal; the pair move tries only the first `GREEDY_CANDIDATES` sides.
- CI's first run: the light-main test failed and was fixed in the pair move.

### Traps

- `servingsOf` guesses a yield-less main at about 550 kcal a serving, so a "light main" test on kcal alone never fires for them: check `pageServings` first.
- Never divide by a page serving under 150 kcal.
- Test pools named `x-0`, `x-1` are one dish to `sameDish`; give stand-ins distinct names.
- The side move draws one more random number only when a starch is possible, so pools without starches plan exactly as before.
- CI's `curatorOnlinePicks` "spaces the open-web searches" is a timing assertion (82 ms ≥ 120) that flaked once.

### Roger to confirm

1. The scale cap: twice the servings per eater in meals, one meal always; a cook budget lifts it.
2. A recipe with no yield takes its servings from its page's label (150 kcal or more a serving). Only the plan reads it so; should the recipe page's panel and scaling too?
3. A light main (under 450 kcal) may take one starch as well as its side.
4. "Far below the page" is under half its calories; 27 dishes today.
5. Plans with no wishes still lean on meat mains; a variety weight by main ingredient is the next lever if wanted.

## 65d — Roger's answers on the epic 60 and 61 confirm pages (was 62d)

Merged as PR #41 (merge `99309962`) on 2026-12-16. e60-a03 (cook once, eat three times stays a limit), e60-b01 (the gravy stays a must) and e61-b04 (plain search for read tokens on the Pi) needed no change.

### Results

- **e60-c01: USDA's weights as built-ins.** `KIND_WEIGHTS_USDA` (`common/util/nutritionBank.ts`) has seven kinds, each a portion the SR Legacy seed states, with the FDC id in its source string: skin-on chicken thigh 193 g (172385), skin-on breast 145 g (171474, "½ breast, bone removed"), large yellow pepper 186 g (169383), and a cup each of skim milk 245 g, half-and-half 242 g, low-fat cream cheese 240 g, fat-free cream cheese 288 g. The person's own weights (60c) still count first; Settings › Conversions marks the row "Built in from USDA … Yours, if set, counts instead." A line that names the kind gets them too. Orange pepper is not covered (169383 weighs a yellow one only; 58a's mapping stands). Counted nutrition changes for lines naming those kinds (the e2e recipe's "2 skin-on chicken breasts" goes 350 → 300 kcal a serving). It is computed at read time: **no `indexVersion` bump** (stays "3").
- **e61-a03: a running monthly Claude total.** `controller/jobs/claudeLedger.ts` writes `RECIPE_JOBS_DIR/claude-ledger.json` when a job ends (`run.ts` `record()`), under its own `fileLock`, atomically, filed by the month the job ended and counted once per job (the last 1,000 ids). Its first write seeds from the jobs still kept. Pruning leaves it alone. Settings › Tools shows "Claude spend in December 2026: about $1.23, over 14 jobs." above the kept-jobs line, and the `/jobs` cost tile shows the same. With no ledger yet it reads "(from the jobs kept)"; one started mid-month says "(counted from 16 December)". It never goes in `editor/content` and never throws.
- **e61-a04: pause transcription as before.** The order was already right: the GPU grant runs a configured acquire hook (`gpuGranted`, at a spell's first grant) before `checkGpuFit`'s lane check. A lane the hook paused reads as stopped and the call goes ahead; one still running is refused; with no hook the guard stands. Only a comment in `client.ts` and three stand-in tests in `test/gpuSpill.test.ts` were added.
- **e61-b02: the other AI tasks' Auto follows your last pick.** Settings has a per-instance `lastTaskModel` `{choice, at}`, written by `decideTaskModel` when a request names Local or Claude and that model was decided (Edit with AI's "Ask with", Tidy's control, `--model`, an HTTP `model`), only when it changes, under the settings lock. Auto then: **Claude picked last** → Claude (the local rule if Claude can't read); **Local picked last** → 61b's rule (local while the GPU is free, Claude when busy); **no pick yet** → Claude where a key is set (`why: claude-default`), else local. The lane guard and the full-GPU switch still move a local read to Claude; a read token never reaches Claude; step uses stay Claude-first unless Local was picked last; imports' Auto is unchanged. Who answered and why reaches the result ("Read with Claude (…) — your last pick was Claude") and the "asking …" line.
- **Not a pick:** Settings' own value, an explicit Auto, a read token's ask, a pick inside a curator run on Claude, a model that was refused, a control left where Settings started it (Edit with AI's "Ask with" and Tidy's control now send a model only once changed; "Try with Claude" is a pick), a Tidy card asked again on its run's model.

### Decisions

- **Dc1** A built-in cup stays below the grams bank; only the person's own cup beats the bank (Dc2, 60c). The skin-on breast is the CSV's 145 g portion, not the seed's 174 g (the "yield from 1 lb" half × 2). Left out: kinds whose weight equals the plain name's, new piece words, kinds whose plain name has no weight, milk chocolate's 168 g cup (a chip size). Look-alikes stay out.
- **Da3** A month is the machine's local calendar month, from the job's `endedAt`; the ledger lives next to the jobs it counts; Ask (`/api/ask`, no job) is not counted, as before.
- **Da4** No settle wait after the hook: a stopped lane still holds its VRAM, so 62b's VRAM fit may still refuse (Auto then reads with Claude).
- **Db2** A pick is remembered only when that model was decided; an untouched control is no pick anywhere.

### Review findings fixed

- An unreadable ledger (bad JSON, another version, any read error but a missing file) is never rebuilt over: the next write renames it to `claude-ledger.corrupt-<ms>.json`, warns and starts anew; if the rename fails the write is skipped. Only a missing ledger is seeded.
- Edit with AI's "Ask with" and Tidy's control sent their value untouched and counted as a pick; fixed (`picked`, `modelPicked`).
- CI's first run had one stale expectation (`nutritionKindWeights.test.ts`, the skin-on breast row), fixed.
- `test/setupTests.js` now gives every test file its own `SETTINGS_DIRECTORY`, so a pick never reaches real settings or steers the next test.

### Traps

- A test meaning 61b's "Auto with a key reads locally" must record Local as the last pick first (`taskModel`, `gpuFit` tests do).
- A new surface with a model control must send a model only after the person changes it.
- Use `taskModelLabelNow` for a page's "asking …" line; `taskModelLabel` alone doesn't know the last pick.

### Roger to confirm

1. Should imports' Auto follow your last pick too? Unchanged for now: local while the GPU is free.
2. With a key and no pick yet, the other AI tasks' Auto is Claude: the first Auto after this deploys spends on Claude until you pick Local once. OK?
3. A skin-on breast counts 145 g, a skinless one keeps 174 g. Right for your cooking?
4. Step uses: Claude-first unless Local was picked last. Or should a Claude pick, or no pick, go local when `RECIPE_LLM_USES` is on?
5. Should a USDA kind cup (skim milk 245 g) beat a bank cup for the plain name?
6. The milk chocolate cup and pepper strips are left out. Right?
7. The monthly total follows the machine's local month; Ask is uncounted. UTC? Count Ask?
8. Should the guard wait after the hook for the lane's VRAM to free, or is falling back to Claude fine?

## 65e — `/curator`: waiting on you, one at a time

Merged as PR #40 (merge `83091051`, head `28f4deb7` plus review fixes and the Docker baselines `7f29e247`) on 2026-12-16, after one review round. The biggest phase; it went in as one PR.

### Results

- **The landing is B, "Waiting on you."** With no run open the main column is one list of every held change still waiting across the recent conversations (up to 100), grouped by the line of the ask that held it, under tabs Waiting N / Working N / Done N (decided in the last day; queued imports in flight whatever their age). A row has a tick, a thumb, the name (opens it), the site, a chip (new, ≈ like your X, slug taken, misses “…”, a new plan, compare first, its run is working), musts met and Skip. Only what is sure is ticked for you (a new pick, nothing taken, no must missed); a taken-slug pick, a plan and a replace cannot be ticked at all (they need "Import as …", a name or the Before/After). One bar: "N ticked · Skip ticked · Import N" (Save N for a change); one POST per run to that run's own review; imports queue (62k). "Set aside, close to your X: Y" rows offer "Import it anyway". Keys: J/K move, X ticks.
- **The picked row in full** beside the list from 1280 px (xl): the pick beside your recipe whose slug it is, the taken-slug words and "Import as <slug>-<site>", the model's reason, musts, quota, tags from your ask's words, a plan's dishes with the 57c name prompt, Skip, "Open its run".
- **C, "One at a time,"** a modal over the list: Import (queued) / Skip / Later (keys I / S / L), focus to the next card's name, a live region, a done state with counts and "Go through the later ones". It walks every held call across runs (x04), Oldest first or By run (`walkOrder`, `waitingWalk.ts`). Below xl, tapping a row opens the walk at that row, full screen, with the actions pinned at the foot, so the grouped list stays behind it (x01's phone mode).
- **The ask moved to the rail** above Recent runs; on a phone the ask comes first, then Waiting on you, then the runs. The examples moved to the empty state.
- **`?run=<id>` is unchanged**: parts, chips with Must and Run again, plan grids, Before/After, removals and Save all, the name prompt, notes, history, Continue with Claude, cost, queued imports with Retry, Import as. Reached by "Open its run" everywhere.
- **`GET /api/agent/waiting`** (read scope; `curatorWaiting`, `controller/agent/waiting.ts`): lines, pending, working, done, scanned. Each conversation is read through its existing review (`curatorReview`), so a call stands as its run's cards say; the run's outcome adds the part, the pick's reason, musts, quota, tags, the plan's dishes; your recipes are read for the side-by-side (at most 48). Decisions still go to `POST /api/agent/<run>/review`. No MCP tool.
- Tests: `test/curatorWaiting.test.ts`, `curator-waiting.spec.ts`; Docker baselines regenerated (`curator-idle` moved, `curator-waiting` and `curator-waiting-phone` new).

### Decisions

- **De1** B's detail pane only at xl; below it a row opens C's walk at that row; one component (`DecisionCard`) draws both. **De2** Ticking: an import with no taken slug, and a plain change; bulk never sends "Import as" or a plan. **De3** No pick photo (runs never stored the page's image URL; hotlinking would be a new fetch): a monogram tile. **De4** Done is decided in the last 24 h plus queued imports in flight. **De5** A live conversation's calls show as "its run is working", untickable, and are out of the walk. **De6** "Later" is per walk, not stored.

### Review findings fixed

Six findings, all fixed with tests on the same branch (the PR body lists them under "Review round 1"). The ones that shaped the build: a tagging is decided only in its run; plan versions show once, as the newest; a cached review can show a taken slug up to 30 s stale after an unrelated content change (a review with a queued import or a live run is never cached); a long site name in the pane wraps.

### Traps

- CI's Playwright shard 1 failed only on baselines (`curator-idle` moved, two new): regenerate in Docker, never locally.
- The cross-run read reuses `curatorReview` on purpose; do not recompute a call's state in the list, or it will disagree with its run's cards.
- A review cache is the only reason the landing is quick; keep the queued-import and live-run exclusions.

### Roger to confirm

- x01: B's pane at 1280 px and up; below that a row opens one-at-a-time. OK?
- The ask lives in the left rail on the landing, the examples only on the empty list. OK?
- A pick's photo is a letter tile. Should the run keep the page's image URL so the list can show it?
- "Later" isn't remembered between visits. Should it be?
- Replace a plan is decided in its run (Before/After); the list offers "Compare in its run" and Skip. OK?
- Close calls a search set aside are listed under their line, not held, so not in the walk. OK?
- 24 h default ticks: Done is the last day. Right window?
- A tagging is decided only in its run.
- Plan versions show once, as the newest.
- The examples sit under an empty ask.

## w03 rerun (Claude)

_Placeholder: the orchestrator is sending the results. Fill with the cases run, the model and cost, and each miss with its fix._

## What's owed

- **The w03 rerun** (above), and the new cases z14–z16 on a real model.
- **The workstation update and the Pi deploy** (Roger's). 65a's Pi search needs the deploy to show; the Pi has no SearXNG and a Claude key.
- **A look at the new `/curator` in a real browser**, desktop and phone, with real held calls (the specs run on stand-ins).
- **The 65c dry run's numbers are on a scratch copy**, not a real plan; the first real plan after deploy is the check.
- **Imports' Auto and the last pick** (65d's first confirm item) is Roger's call.
- **The confirm page** for the Roger-to-confirm lists above.
- Still open from epic 63: case x on a first-word engine, e06 (whether Ollama reuses the runner after a no-prompt load, with the lane idle).

## Close-out

| PR  | What                                                                                               |
| --- | -------------------------------------------------------------------------------------------------- |
| #37 | 65a: judged preferred-source fits save themselves; the Pi plans on Claude's search (merged)        |
| #39 | 65b: course from the page, quick and cuisine from the ask, vegetarian alternatives, retag (merged) |
| #38 | 65c: a light main gets a side, not a 4× scale; page labels for under-weighed dishes (merged)       |
| #41 | 65d: Roger's answers on the 60 and 61 confirm pages (merged)                                       |
| #40 | 65e: `/curator` — waiting on you, one at a time (merged)                                           |
| —   | Close-out: this doc, CLAUDE.md, 62d's pointer                                                      |

- **Gates.** CI was the gate for every phase; the heavy slot was held by other sessions, and no phase ran the full suite locally. Prettier and eslint ran on commit. No phase used a real model or the GPU, and nothing from the content repo is committed here.
- **Roger's steps:** the workstation update, the Pi deploy, a look at `/curator`, answers on the confirm page.
