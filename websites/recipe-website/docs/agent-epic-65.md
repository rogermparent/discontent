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

**Now:** code closed 2026-12-17: 65a–65k2 and 65i2 all merged (PRs #37–#41 from Roger's answers on the 63, 60 and 61 confirm pages, then #43–#52 from his later asks, the w03 rerun's misses and the phone app; main `b12e4bac` after #52). Owed: a qwen w03 run in a GPU window. The workstation and the Pi run `f8ffb02d` (deployed 2026-12-17, health 200), and Roger answered the confirm page the same day: all 94 rows OK, no notes, nothing to change.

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
| 65f       | #43 | `agent/65f-curator-reach`         | ✅     | The curator within reach: a masthead link, app shortcuts, a home "Ask the curator" field.                                       |
| 65g       | #44 | `agent/65g-w03-fixes`             | ✅     | w03 misses: a non-standard pan use names the pan; a vegetarian must read in code.                                               |
| 65g2      | #45 | `agent/65g2-buttermilk`           | ✅     | Case y's scorer: buttermilk counts as classic, not a version.                                                                   |
| 65h       | #46 | `agent/65h-pwa`                   | ✅     | The installed app on a phone: share target, Keep screen on, an icon badge for what's waiting.                                   |
| 65i       | #49 | `agent/65i-ready-to-cook`         | ✅     | Get ready to cook: groups from the steps, step uses and times in one marked proposal.                                           |
| 65j       | #48 | `agent/65j-select-to-group`       | ✅     | Select on `/search`: Make a group, Add to a group.                                                                              |
| 65k       | #50 | `agent/65k-item-variations`       | ✅     | The same recipe twice in a plan under different picks (almond and pistachio).                                                   |
| 65k2      | #51 | `agent/65k2-item-fills`           | ✅     | A recipe's fill-ins (a jam) filled per plan batch.                                                                              |
| 65i2      | #52 | `agent/65i2-curator-ready`        | ✅     | The curator's `ready` intent: a held `recipe_update` per recipe, cases rc, rc2, rc3.                                            |
| close-out | —   | `agent/65-close`                  | ✅     | This doc, CLAUDE.md, 62d's pointer.                                                                                             |

Merged in the order 65a, 65b, 65c, 65d, 65e, each when CI cleared; 65f–65h followed the same day.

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

- **Dc1** The cap is on meals by servings per eater: `max(1, floor(2 × servings ÷ people))`. **Dc2** A page serving under 150 kcal is a piece. **Dc3** "Far below" is under half the page's calories, on a plain servings count and a page serving of one; the nutrients the page doesn't state are uncounted. **Dc4** A light main's extra is one starch, not any second side. **Dc5** The recipe page's own panel is unchanged (58c; changed since, see "Roger to confirm" 2).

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
2. A recipe with no yield takes its servings from its page's label (150 kcal or more a serving). Only the plan reads it so; should the recipe page's panel and scaling too? **Yes, and built since:** the rule is in `servingsOf` (`common/util/servings.ts`), so the recipe page's Nutrition panel, the edit page's Servings step (whose Keep as the yield writes it down), a plan's day totals and `recipes nutrition` count as the plan does, and the panel says the count is the page's. With alternatives every pick keeps the count of the recipe as written.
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
- A pick's photo is a letter tile. Should the run keep the page's image URL so the list can show it? (Left out of 71h: the run itself has to keep it, so it goes with the next change to `controller/agent/`.)
- "Later" isn't remembered between visits. Should it be? **Done in 71h:** kept in the browser (`src/curator/laterStore.ts`), by the run that held the change and its call; the next walk keeps those for last, the list says "for later", and a mark goes once its change is decided. The walk now tells two runs' calls of one id apart.
- Replace a plan is decided in its run (Before/After); the list offers "Compare in its run" and Skip. OK?
- Close calls a search set aside are listed under their line, not held, so not in the walk. OK?
- 24 h default ticks: Done is the last day. Right window?
- A tagging is decided only in its run.
- Plan versions show once, as the newest.
- The examples sit under an empty ask.

## 65f — The curator within reach

Merged as PR #43 (merge `e7fb60c1`) on 2026-12-16, from Roger's "Make curator easier to get to since I use it a lot as an entry point", mostly from the installed app on his phone.

### Results

- **A masthead link, every width.** A "Curator" icon link (`Bot`, ⌘K's glyph for it) for a signed-in owner with a model set up: on a phone between the live-jobs chip and search, so one tap opens it; on the desktop row after the search field. `aria-current="page"` on `/curator`. Built as an editor-only `ownerAction` slot in `common/components/AppLayout` (AppLayout → SiteHeader → HeaderNav), so the export never changes; `editor/src/curator/CuratorNavLink.tsx` fills it.
- **App shortcuts.** `manifest.ts` gains `shortcuts`: "Curator" → `/curator`, then "Import a recipe" → `/new-recipe` (opens on "A link"). 96 px icons, "any" and "maskable", the app icon's tile with the destination's glyph, made by `scripts/generate-pwa-icons.ts` (`SHORTCUT_GLYPHS`; the existing icons regenerate byte-identical). `id`, `start_url` and `scope` unchanged.
- **A home field.** A one-line "Ask the curator" GET form to `/curator?prompt=…` (the parameter ⌘K's hand-off uses) above "What are you making?", with a "Waiting on you" link beside it (`HomeCuratorAsk.tsx`, a `curatorAsk` slot on `homepageRoute`). It fills the ask in and does not start it, and works before hydration.
- Not built: a Settings switch to open the app on the curator (f01).

### Decisions

- **Df1** The link, the home field, the feasts' "Ask the curator" and the footer link show only for a signed-in owner with `curatorSetup()`, the rule `/curator` itself uses (the first cut used `askAvailable()`, true with only a Claude key, where `/curator` 404s). The manifest shortcut is static. **Df2** No count on "Waiting on you" (the count was not cheap enough then; 65h added a cheap one). **Df3** An icon on the desktop row, since six controls already fill 768 px. **Df4** The hand-off stays "fill, don't start" (44d Ed6). **Df5** Below `md` the site title truncates with an ellipsis so the row doesn't overflow at 360 px (in `common/`, so the export's masthead gets it). **Df6** From `md` the link is 36 px like the search field and Appearance button: at 44 px its bottom edge came within 6 px of the page below, and the edit form's 57×20 px "Source" toggle, scrolled under the masthead, then failed axe `target-size` in `fill-uses.spec`. `curator-reach.spec` pins the link's height, top and 10 px gap.

### Traps

- A slot `HeaderNav` renders appears twice in the DOM (desktop row and phone row, one `display:none`): locate it by role or `.filter({ visible: true })`.
- The "Source" toggle is under 24 px and relies on its spacing; shared with portfolio, not hardened.
- ⌘K's Curator destination still follows Ask's rule, not the page's (pre-existing).

### Roger to confirm

- f01: open the app on the curator? Not built (`start_url` is fixed for installed copies; a redirect from `/` would catch the wordmark's Home). A long press on the icon offers "Curator", which Android can drag out as its own icon. A Settings switch anyway?
- f02: the word "Curator" beside the icon at `xl` on the desktop row?
- f03: should Enter on the home field start the run, skipping the second press?
- f04: the second shortcut is "Import a recipe"; Shopping list or "What can I make?" instead?
- f05: a count on "Waiting on you" (answered by 65h).

## 65g — w03 fixes: a non-standard pan use names the pan; vegetarian read in code

Merged as PR #44 (merge `7b5e2299`) on 2026-12-16, after one review round; from pass 1 of the w03 rerun below.

### Results

- **Case y (0/2): pages that never name the pan were held as non-standard.** Both Claude runs held "Stovetop Waffles in a Cast Iron Waffle Maker" and a pancake mix from a followed roundup's links, because `groupOf` returned the settled group without the `namesEquipment` check. A read page now keeps its steps (`draftStepTexts`, equipment asks only) and `namesPan` reads the name, description, lines and steps. A page settled into the other ("non-standard") group that does not name the pan is in no group, is never held (`slotFor` gives it no place, so it cannot take a free place past the quotas), and is said ("nothing on it names the takoyaki pan or aebleskiver pan …") and listed under "Left out: not what you asked for". The answer says the group short ("1 of 2 non-standard (the pages I read gave 1)").
- **Case z16 (1/2): a stand-in-first choice line, and the judge's "Meets vegetarian".** "4 cups vegetable broth (or chicken broth + …)" kept a lentil and orzo dish from `vegetarian` while the judge's "Meets vegetarian" held it. `leavesVegetarianChoice` also reads the stand-in-first shape (`standInFirst`: the words before the first meat end in "or", "(or" or "/", the piece before names a meatless stand-in, no meat follows); "vegetable or chicken broth", "vegetable/chicken stock" and "soy sauce or fish sauce" read as a choice, while "chicken or turkey stock", "water or chicken stock" and plain "chicken broth" stay meat. A diet must is now code-read (`dietConstraint`, `vegetarianVerdict`): "lacks" when the name or a choiceless line names meat or fish (code's word wins and the page is left out, or held only as a close pick with the miss said), "uses" when the lines name none (never for vegan), "unsure" (the judge's) otherwise. 65a treats a choice line as a doubt, so such a page gets no `fits` self-approval.
- **Review fixes.** (1) `namesPan` uses `namesEquipmentUse`, which adds 63c's other pans' dishes and aliases, so a takoyaki ask keeps "Danish Aebleskiver" as a non-standard use; the note adds "or another dish made in it". (2) Meatless versions: `meatRead` reads a meat word after a meatless mark (vegetarian, vegan, plant-based, mock, faux, Beyond, Impossible) or, in a name, after a stand-in (chickpea, tofu, jackfruit…) as a version, not meat; the tag stays and the verdict is "unsure", never "lacks". "Imitation crab", "vegan bacon and 4 slices bacon", "Mushroom Chicken" and "Vegetable Beef Soup" stay meat. (3) Unqualified broth: `unsaidBroth` flags a stock, broth, bouillon, drippings, demi-glace, consommé or gravy line with no meatless qualifier as "unsure", so such a page never saves itself. (4) `fitsWishes` passes the page's name, as `meetsOf` does.

### Decisions

- **Dg1** A page the judge puts in an equipment ask's other group must name the pan or its dish somewhere code reads; the ball shape alone is not enough. Case y's scorer is stricter (name and description only), by design (62j). **Dg2** The links-read filter for a pan-uses roundup was not built (the links source is shared by every roundup import; Dg1 already drops what it gives). **Dg3** A vegetarian or vegan must is read in code and code's word wins whenever it is sure. **Dg4** Vegan reads meat as a sure miss and is otherwise the judge's.

### Traps

- `knownTags` keeps held tags to the content's own terms: a whole run expecting `vegetarian` or `beans` needs a bank recipe carrying them.
- No case changed: y and z16 already pin both fixes.

### Roger to confirm

- g01: on an equipment ask a "non-standard" pick must name the pan or its dish on its page; pages that don't are left out and listed, and the run says it found fewer.
- g02: "vegetable broth (or chicken broth …)" and "vegetable or chicken broth" keep a dish vegetarian, as "chicken or vegetable broth" did.
- g03: a "vegetarian" wish is checked on the page's lines and that wins over the model; a "vegan" wish is only ever ruled out by meat.
- g04: "Vegetarian Meatballs", "Beyond Meat crumbles" and "vegetarian oyster sauce" count as no meat, but the model must vouch that the dish is vegetarian.
- g05: a plain "4 cups stock" or "1 bouillon cube" is a doubt on a vegetarian dish: it can be held but never saves itself.

### 65g2 — buttermilk counts as classic

Merged as PR #45 (merge `63edafc1`). Pass 2 of the w03 rerun showed case y 0/3 for a scorer reason only: "Buttermilk Aebleskivers" counted as a version, so it was not a classic. Buttermilk now counts as classic, and the saved pass-2 runs re-score at 3/3.

## 65h — The installed app on a phone: share target, Keep screen on, an icon badge

PR #46 (merge `b60ad667`), branch `agent/65h-pwa`, reviewed once.

### Results

- **A share target.** The manifest gains `share_target: {action: "/share", method: "GET", params: {title, text, url}}`; `GET /share` (`src/app/share/route.ts`) answers a 303 with a path `Location` (so it stays on the host the app was installed from) to `/new-recipe?import=<link>`, the link being the first http(s) URL in `url`, then `text`, then `title` (`src/pwa/shareTarget.ts`: trailing sentence punctuation and an unopened bracket left off). Signed out, the sign-in comes back to the same address, link included. With no link, `/new-recipe?shared=<words>` (capped at 4,000 characters) says "Nothing you shared had a link." and either fills Text (when a model reads text) or shows the words. Nothing is fetched or saved on any GET.
- **Keep screen on.** A 44 px toggle beside Cook view and the bookmark in the recipe page's action row (`common/components/View/index.tsx`): the lock is held while the page is open, asked for again on `visibilitychange`, released on leaving, remembered per device, absent where there is no Wake Lock API. The cook / bar view's own lock (42c2) is unchanged; both share one hook (`common/components/View/WakeLock`, with a guard against a second request while one is held).
- **The icon badge.** `GET /api/agent/waiting/count` is a cheap read of the same rows "Waiting on you" lists (each run's review file kept until its size or mtime moves, a pruned run's calls expired; no recipe reads or outcomes). `src/pwa/AppBadge.tsx`, mounted once in the root layout, sets `navigator.setAppBadge` when signed in: on load, on focus (at most every 30 s), after any `/curator` decision, and every 5 minutes while visible, never while hidden; 0 clears it; a signed-out page and a 401 clear it. The homepage's "Waiting on you" now reads "Waiting on you (3)" from the same count (65f's f05; nothing shown at 0).

### Decisions

- **Dh1** A share lands on the filled-in import, one tap from reading: a GET never starts work (38b D3). **Dh2** Keep screen on lives in the shared recipe view, so the export site gets it too. **Dh3** The count matches the list, not the runs list's `review` (which counts a replace pair as two and an older plan version as one more).

### Traps

- Chromium's `navigator.wakeLock` and `setAppBadge` exist in the test browser: the specs stub both. A new control on the recipe header moves recipe-page baselines (regenerate in Docker if the toggle shows in headless).

### Roger to confirm

- h01: should a share start the import by itself? (A GET starts nothing.)
- h02: Keep screen on also shows on the export site's recipe pages. Editor only?
- h03: the cook view keeps the screen on whenever open; should it follow the toggle?
- h04: the badge counts every still-held change over the last 100 conversations, a live run's included. OK?
- h05: a shared text with no link opens Text filled in for you to press Import. OK, or only show it?

### Review fixes (PR #46)

- A shared emoji cut in half made `/share` a 500 (`encodeURIComponent` URIError): `capShared` cuts whole code points and drops lone surrogates.
- The cap counted characters, not encoded bytes (4,000 non-ASCII characters came to about 36 KB, doubled by the `/login` callback into a 431): it is now 2,000 encoded.
- A second wake-lock request while the first was pending leaked the first lock: the hook keeps its pending request.
- The badge polled for any signed-in owner: now only with the curator set up.
- CI found `bar-tools.spec` clicking Bar view as the new toggle appeared and pushed it aside: the toggle is now first in the row.
- Eight recipe-page baselines moved (the 44 px toggle left of Cook view; +8 px on the wide-columns one) and were regenerated in Docker, each opened.

Merged as PR #46 (merge `b60ad667`).

### Roger to confirm (added)

- h06: the toggle is a small sun icon left of Cook view (named "Keep screen on"). A sun can read as a light/dark switch: keep it, use another icon, or show the words?

## 65i — Get ready to cook

Merged as PR #49 (merge `1c74b630`) on 2026-12-16, after one review round. Roger: "Is there an ability to have AI read the recipe and infer groups from the instructions and put together everything for cook mode?" Then: "Yes, build Get ready to cook".

### Results

One button, **Get ready to cook**, on the edit page and on the create page after a single-recipe import with steps. It runs one `ready` job with three independent parts, each proposing and marked; nothing is stored until Save.

- **Groups.** Lists already grouped are left alone. A source page's recipe card is used as 62n does (by code only). Otherwise groups come from the recipe's own steps: by code where it is sure ("For the X:", "Make the X:", "To make the X," openers, existing step groups), else by the model, which answers headings and line numbers only, never text. The answer is checked (every step once and in order, every ingredient line once, no unknown number, each heading's words in the steps or a role heading such as "Assembly", at least two named groups) and laid through 62n's `applySourceGroups`, then a `linesKept` guard: no line's text may change. A shared ingredient stays one line, in the first group that uses it. Lines are moved under their groups in first-use order when the list isn't in part order, a marked change. A one-part recipe gets "One part, no groups".
- **Step uses.** Steps with no stored list are read by 47g's `suggestUses` over the grouped lists and offered under each step (accept or dismiss). A stored list is kept.
- **Times.** An empty prep or cook time is estimated by 45b's `estimateTimes` and marked "estimated" with its basis.
- **What cook view will show**, before and after: groups, steps that know their ingredients, timers (counted with cook view's own parser, `findStepTimes`).
- **Undo** on the strip takes the groups out, clears estimated times and withdraws offered uses; accepted uses and kept groups stay.
- **The core** (`controller/curation/readyToCook.ts`, `readyToCook(input, options, run)`) writes nothing and returns a `ReadyProposal` (`groups`, `uses`, `times`, `cookView`, `patch`). Callers: the `ready` job kind, `POST /api/recipe/<slug>/ready`, the form's server action, and `pnpm recipes ready <slug> [--model …] [--out patch.json]`, a dry run like `recipes fill` (`recipes update --file` writes it; no `--apply`). No MCP tool. The model is chosen once per job through `modelFor` (the "other AI tasks" setting), with no per-run picker.
- New: `common/util/stepGroups.ts` (openers, parts by code, placement, the answer's checker, `linesKept`, `cookViewSummary`), `controller/llm/inferGroups.ts` (the `recipe_parts` schema), the strip `ReadyToCook.tsx`, `readyMark.tsx`. `lineGroups.ts` gains `how: "steps" | "steps-model"` and `order: "source"`. `ready` is added to the jobs listing, attention and `JobsBoard`.

### Live check: citrus-curd-linzer-cookies (Claude only, $0.03 over two runs)

A CLI dry run on a scratch copy of the one recipe file (`editor/content` was not touched), on claude-sonnet-5. Run 1 ($0.015) gave no groups: the checker refused "Assembly" because the word is in no step, though the prompt offers it. Fixed (below). Run 2 ($0.015): **Dough** (steps 1–2, lines 1–8), **Citrus curd** (step 3, lines 9–18), **Assembly** (steps 4–6, line 19), no line moved; step 3's uses suggested; prep estimated at 40 min with its basis, cook 180 kept. Cook view: now no groups, 4 of 6 steps know their ingredients, 9 timers; with every change kept 3 groups, 6 of 6, 9 timers. Roger expected "the curd and the cookies"; Claude made the dough its own part and called the last "Assembly" (i02).

### Decisions

- **i01** Lines may be moved under their groups (first use); the strip says so and Undo puts them back. **i02** A heading is the opener's words (code) or the model's, checked against the steps; role headings (Assembly, Assemble, Finish, Finishing, Serve, Serving, To serve, To finish, To assemble) need no step word and may name only the last part. **i03** A source card is read by code only, never 62n's page-text model. **i04** A card that groups only one list is used as is. **i05** Step uses are asked of whatever model the job has. **i06** Only prep and cook times, only when empty. **i07** No per-run model picker. **i08** Separate strips: Ready sits after Add groups. **i09** A line no step names goes with its neighbours. **i10** The CLI is dry only. **i11** Undo keeps accepted uses and kept groups. **i12** When a short name would mean a different line without the groups, an accepted use is stored as the whole line.

### Review findings fixed

- Accepted uses keep their lines when the groups are Undone (`stableAnswers`): on the linzer cookies the curd step's "unsalted butter" meant the 2 Tbsp inside "Citrus curd" and would have meant the dough's ¾ cup without it.
- A grouping that would re-point a step's stored uses is refused (`storedUsesKept`).
- Model headings are checked harder (`headingProblem`: plain text, at most 5 words and 60 characters, unique once folded); role headings are held to the last part; heading words match step words by whole-word stem plus inflection ("Butternut squash" no longer matches "butter").
- Times are held to the total at lay (`readyTimeClash`).
- `jobs.test.ts`'s registry list lacked the new `ready` kind (CI's one failure).
- Run 1's miss: heading words match give or take an ending ("assembly" and "assemble"), and the refusal sentence no longer capitalises mid-sentence.

### Baselines

Five moved and were regenerated in Docker, each opened: the edit form (`edit-form-populated-e2e` +114 px, `edit-form-overwrite-e2e` +114, `markdown-source-mode-e2e` +114), `edit-form-mobile-mobile` (+206) and `new-recipe-imported-e2e` (+86).

### Traps

- A right grouping can be refused by a strict heading check: allow stems and role headings.
- Create and edit forms hold both marks through one `FormMarksProvider` in `readyMark.tsx`.

### Roger to confirm

i01–i03 and i10–i12 above are the questions: lines may be moved; "Dough / Citrus curd / Assembly" rather than "the curd and the cookies"; a source card is read by code only; the CLI is dry only; Undo keeps accepted uses; a use is stored as a whole line when a short name would change meaning.

## 65i2 — Get ready to cook from `/curator`

Merged as PR #52 (merge `b12e4bac`) on 2026-12-17. Roger: "Build the curator ask too". "get the fruit pizza ready to cook" runs 65i's `readyToCook` in code and holds one `recipe_update` per recipe.

### Results

- **A new planned intent, `ready`**: a ninth chip, a rule in the auto guess (after the online words, before homepage, lists, plan and organize, so "group the ingredients in X" is this intent's while "group my soups by season" stays with organize) and a classifier line. `CHANGE_WORDS.ready` guards the model's guess.
- **The ask in code** (`intents/readyAsk.ts`): "get X ready to cook / for cook mode / cook-ready", "set up X for cook mode", "group the ingredients in X", "split X into parts", "add groups to X"; leads ("please") and closing reasons are dropped. An ask naming a plan, a menu, a list, a week or "me 3 recipes" is no ready ask.
- **The recipes in code**: names split as 56a splits a removal's dishes; an ambiguous name holds nothing and lists the recipes, an unknown one says so, a loose match says what it took; at most 4 per ask.
- **What's already so is said** (`alreadyReady`): groups settled (grouped both ways, one part, too few steps, or 2 steps or fewer code can't read), every step knows its ingredients, times present: nothing held, no model asked. A proposal that changes nothing is "already ready" only when no part failed.
- **One held `recipe_update` per recipe**, stamped `expectRecipe` (a digest of ingredients, instructions, prep and cook). `applyReview` re-reads the recipe under the content's write lock (`readyChanged`, beside 56c's `replacedPlanChanged`; Replace now runs the same way) and a Save after any edit to those four fields fails with "changed since this run … ask again". Tags and the picture don't block it.
- **The card** (`src/curator/ReadyCard.tsx`): per recipe, Before/After for groups, what each step uses and times (an estimate marked with its basis), "Changes" or "No change" per part, the cook view's numbers, its own Save and Skip.
- **The parts are the run's own model calls** (`IntentRun.taskModel()`, `countedByRun`): a local run stays on its model and the 63e lane guard applies; a Claude run uses Claude; every call counts in the run's usage, turns and its $1 cap; the budgets are checked before each call and recipe; a stop (cost cap, wall time, cancel, a full GPU) ends the run. `suggestUses` and `estimateTimes` gained a `chat` option and `readyToCook` a `model` option; `readyToCook` also gained `usesWhenUnknown` (no uses model call when every step already knows its ingredients, matcher guesses counted).
- **An unheld run** (the CLI without `--hold`) writes nothing and points at `recipes ready … --out` then `recipes update --file`; `recipe_update` joins `INTENT_HELD_ONLY_TOOLS`. The open loop keeps `recipe_update` for "edit this recipe" asks. A multi-line ask is one part per line; "ready", "group", "split" and "get … ready" lead a clause.
- **On `/curator`'s Waiting list** a held ready update is a new kind `ready` ("Ready to cook"), reviewed in its run, not tickable. 65h's badge count includes it with no change.
- **Cases rc, rc2, rc3** (checked read-only against the real content): rc "get the fruit pizza ready to cook" (one `recipe_update` laying 2 or more named groups by code, `patchGroups: 2`); rc2 "get the turkey gravy ready to cook" (already ready: nothing held, says "already ready to cook"); rc3 "get the fruit pizza and the citrus curd linzer cookies ready to cook" (one update each, the linzers grouped by the model). New scorer field `patchGroups`.

### Baselines

The ninth chip moved three `/curator` baselines (`curator-finished-e2e`, `curator-phone-e2e` where the chips wrap to five rows, `curator-online-cards-e2e`), regenerated in Docker and checked.

### Decisions

None numbered beyond the confirm questions; the review fixed: the ask routing only on `readyAsk`, a failed part never "already ready", the write-lock check, the run's own model and cap, and "get" leading a clause only when its own clause says "ready".

### Roger to confirm

- i2-01: a new chip "Get ready to cook" (not folded into Organize).
- i2-02: one card per recipe with its own Save, no Save all. **71h added Save all** for two or more held updates (56a's): each keeps its own check and commit, so a recipe changed since the run fails alone.
- i2-03: Save is all or nothing per recipe (groups, uses and times together).
- i2-04: on the waiting list, "Review in its run", not tickable.
- i2-05: 2 steps or fewer that code can't read are one part with no model; 3 or more ask it.
- i2-06: the parts use the run's own model and count toward its $1 cap, not Settings' "other AI tasks".
- i2-07: at most 4 recipes per ask.
- i2-08: a Save fails when the ingredients, steps or times changed since the run, not for tags, picture or notes.

## 65j — Select on `/search` to make a group

Merged as PR #48 (merge `2f72bf51`) on 2026-12-16, after one review round. Roger: "I think I want the ability to multi-select items in a search to make a quick group, my current use case is making a group of linzers."

### Results

- **Select mode on `/search`** (editor, signed in only): a **Select** toggle beside Sort; each recipe card gets a checkbox ("Select <name>", 24 px drawn in a 44 px target); a click toggles instead of opening; card links leave the tab order and Space toggles. On a phone a long press (500 ms, touch or pen) turns Select on with that card picked.
- **A sticky bar**: "N selected" (a status), **Select all shown** (the cards on the page, read from the DOM), **Clear**, **Add to a group**, **Make a group**.
- **Make a group** opens a dialog with the name pre-filled from the query ("linzer" → "Linzer", or the `tag:` term's label), an editable slug (a taken slug is said before Create), and the picks in shown order. Create posts the group form's own fields to its own action (`createGroup`): no new write path.
- **Add to a group** reuses the recipe page's picker (split into `GroupPickerMenu` and `GroupPicker`) with a new `addRecipesToGroup` action: appends in shown order, skips what the group already names, checks the recipes exist, one commit through `setItems`, with the `unchanged` guard. It says "Added 1 to … · 1 already in it". The selection stays.
- **The selection lives in page state and the URL hash** (`#select`, `#select=a,b`) with `replaceState`; a changed search keeps the picks still shown. The export gets none of it (no `select` prop, so the markup is as before; the bar and dialog are lazy).

### Decisions

- **Dj1** Only `/search` (term pages and `/recipes` use server-rendered grids; a term's "See all N in search" leads to `/search?q=tag:<term>`). **Dj2** ⌘K has no multi-select. **Dj3** "Select all shown" means the cards on the page, not the ticker's count. **Dj4** A new group's order follows the page, then picks past the reveal in result order. **Dj5** Add writes one `setItems` commit, not N `addItem`s. **Dj6** A group row in the results is not selectable.

### Review findings fixed

- `setItems` and `addItem` now run their read, `unchanged` guard and write in one re-entrant `withWriteLock` scope: before, a `group_add_item` or rename landing between the read and the write passed the guard and was overwritten (this also fixes the plan page's Save).
- `parseSelectHash` is bounded (500 parts, slugs of 200 characters, a `Set`).
- The card checkbox is the component library's `Checkbox` (no undeclared dependency), lazy-loaded, so the export's bundle gains only the small context module.
- CI: the spec waited for "3 recipes" but a query reads "3 results · “linzer”"; and the hash kept a pruned pick because the hook passed `history.state` with Next's `__NA` keys to `replaceState`, so Next skipped syncing its router: the hook now passes the page's own state without them.
- New `searchSelectActions.test.ts` (9, in a scratch git repo: outside a repository `withWriteLock` takes no lock).

### Traps

- No `/search` baseline moves: they are all signed out and signed out renders the old markup.
- `curation/groups.ts` `setItems` and `addItem` run 65k's `checkVariations` inside 65j's lock (a merge conflict resolved both ways).

### Roger to confirm

- j01: a new search drops the picks it no longer shows; should picks accumulate across searches?
- j02: a "Select" link on a term page (`/search?q=tag:<term>#select`)?
- j03: "Select all shown" is the cards on the page.
- j04: the selection stays after Add to a group.
- j05: a taken slug disables Create; offer `linzer-2` instead?
- j06: while Select is on a click toggles instead of opening.

## 65k — One recipe twice in a plan, as different variations

Merged as PR #50 (merge `a7a02e59`) on 2026-12-16, after one review round. Roger: "add the ability to make a plan that has two instances of the same recipe under different variations, like splitting classic-linzer-cookies into one batch of almond and one batch of pistachio". Picks only; fill-ins are 65k2.

### Results

- **The data: `GroupItem.variation`** `{ picks?: Record<string,string> }`, recipe rows only, off the index (`indexVersion` unchanged, no reindex). Picks are 45e's `Picks`: a `choice` set's key → an option slug, or an "X or Y" ingredient line's key → a side slug. Renames follow `items[].recipe`.
- **"X or Y" lines as variations** (`common/util/orLines.ts`): `readOrLine` reuses `parseIngredientLine`; the stored text is cut at the first top-level " or ", keeping the amount, Multiplyable tags, remark and trailing `*`. A one-word side borrows the other's noun ("lemon or lime juice"). Not a choice: sides that differ only in how one food comes ("light or dark brown sugar", "cooked or canned chickpeas"), "or more", "or to taste", a measure on the other side, a parenthetical "(or X)", an `OR:` line, a unit pair. The key is the choice's own words, slugged (`almonds-or-pistachios`), surviving amount edits, remarks and moves. `readVariations` = `readChoices` plus `lines`.
- **Picks with a line's side** (`alternatives.ts`): `?pick=pistachios` or `?pick=almonds-or-pistachios:pistachios`; an unpicked line reads as written.
- **The write seats** (`curation/groups.ts` `checkVariations`): `group create`, `set-items` and `add` (CLI `--pick`, HTTP, MCP) store `picks` as an object; a pick the recipe lacks is refused (naming what it has), or kept with a warning under `force`; at most 20 a row. `group_remove_item` takes an optional `variation` (MCP; HTTP `?pick=`; CLI `--pick`) and takes off only those rows. No tool was added.
- **The curator's one change** (`planRemove.ts`): "take X off my Y plan" for a recipe on the plan more than once removes only the batch the words name ("the pistachio linzers"); with none or several named, nothing is held and the batches are said.
- **The group form**: a recipe row gets a "Variation" select per pick (from `GET /api/recipe/<slug>/variations`) and **Split by …**, which makes one row per option keeping label, note and scale.
- **Readers**: the plan page, Cook mode and the run sheet name the batch and link with `?pick=`, saying a stale pick; the recipe page and cook view show a link's line pick with "picked · show …" to put it back; ticks key by the pick (`recipe:<slug>~key:slug`); the shopping list from a plan counts each row's pick, and a list item stores `pick` so 52d's refresh keeps its side; times, yield and nutrition follow a set pick.

### Decisions

- **Dk1** Picks only; fills are 65k2. **Dk2** An "or" line's identity is its choice's words; a stale pick reads as written and is said. **Dk3** Rows store the object; the short `?pick=` is made at render time. **Dk4** "all" is never a row's pick. **Dk5** Lines with the same choice are one variation. **Dk6** One select per variation, each with its own Split (linzer has two: the nuts, and jam or preserves). **Dk7** A shopping item remembers the side it was cut to.

### Review findings fixed

- The held removal quoted the dish without its batch's words (CI's one unit miss, fixed in `88a36c4c`).
- "Light or dark brown sugar"-style modifier pairs are not choices; forced `?pick=` text keeps the parts it can't place; a tick follows its batch when batches swap; a refresh no longer puts "almonds or pistachios" back; times, yield and a day plan's nutrition follow the row's set pick.

### Traps

- Items on a list before this PR have no `pick`: a refresh reads them as written.
- Nutrition follows a set pick, not an "or" line's side; "Try to merge" (46h) keeps a row's own variation.
- `mirrors-card.spec.ts` (git sync) also flakes on main.

### Roger to confirm

- k01: every "X or Y" line whose sides are different foods is offered as a variation; modifier pairs are not.
- k02: a line's pick shows on the recipe page only from a link; should the page offer sides on every "or" line?
- k03: the recipe page's group picker opens a group that already has the recipe; offer "Add another batch"?
- k04: "Make" in the ask opens on the row's pick; `/make` still reads the default.
- k05: taking one batch off by asking needs the batch's words ("the pistachio linzers"); "the linzers" holds nothing and names the batches.

## 65k2 — A recipe's fill-ins, filled per plan batch

Merged as PR #51 (merge `7ad84cbf`) on 2026-12-17, after one review round. Roger: "Maybe also a way to define a fill-in plans can use so I can pre-plan a "almond + raspberry" and "pistachio + apricot" batch with a possible fill-in-the-blank jam that would reflect in the recipe pre-filled when entering from the plan." The same item field: `variation: { picks?, fills?, label? }`.

### Results

- **A fill-in** (`common/util/fills.ts`): a line's named blank stored beside its text, `Ingredient.fills: [{name: "jam", words: "raspberry"}]`, found by its words at word boundaries and never inside markup, a `<Multiplyable>` tag or a link. The text never changes, so every reader that doesn't know fill-ins reads the default. Rewriting the words makes it stale (read as written, said in the form, dropped on Save). The edit form's row menu has "Make a fill-in" (from the selected words; a chip "Fill-in jam: raspberry"). The seats take `fills` (at most 8) and drop a stale one with a warning. Fill-ins survive `recipe_update` prose lines, Edit with AI, Add groups, ready-to-cook's patch, `scaling-apply` and "Edit as text" while the words stand. `indexVersion` is unchanged.
- **On the plan row**: `variation.fills` (key → value) and `variation.label` (the batch name; default is the picks and fills joined, "pistachios + apricot"). A key the recipe lacks is refused (kept with `force`); a value is one line, no `<>[]`, 60 characters at most, never a link. The group form has a "Fill in" field per fill-in and a "Batch name" field; Split splits on picks only. CLI `group add … --fill jam=apricot --batch "pistachio + apricot"`; HTTP and MCP take `variation.fills` and `label`.
- **Readers**: links carry `?pick=pistachios&fill=jam%3Aapricot`; the recipe page and cook view, entered from the plan, fill the line and the steps that name its ingredient ("from the plan · show “raspberry”" puts it back). Fills come from the link only and are never remembered on the device. A step is filled only where the default stands before the line's head noun, or where it is the whole name and not part of another ingredient ("almond extract" stays); case, simple plurals and capitals are kept, every place filled in one pass. A value goes into markdown with its characters backslashed.
- **The shopping list from a plan** counts each row's fills (raspberry jam and apricot jam are separate lines); a filled item stores `fills: ["jam:apricot"]` so 52d's refresh keeps it. Ticks key by fills too.

### Decisions

- **Dk2-1** Storage beside the line by its words, not a marker inside the text. **Dk2-2** Steps are filled only where the line's ingredient is named. **Dk2-3** The batch name defaults to the joined picks and fills; a typed one wins. **Dk2-4** Fills come from the link only. **Dk2-5** Split by splits on picks only.

### Review findings fixed

- Markdown escaping and no links in a value; link words count as markup; stale fill-ins dropped with a warning at the seats, with caps in the form's parse; fill-ins carried through six rewrite paths; the step rules above.
- `ingredients[].fills` left out of the local model's `recipe_create` view (CI found 13 tokens over the 3,550 budget; `omitPath` now reaches array items and union branches).
- Edit with AI's `EditValuesSchema` took no `fills`, so a recipe with fill-ins couldn't go through it; it falls back to the stored line at the same place when no line reads likely.

### Traps

- Nutrition reads the stored line, so a filled jam counts as written; list items from before this PR have no `fills`.
- No baseline moved: a row with no fill-ins renders as before.

### Roger to confirm

- k2-01: storage beside the line by its words; rewriting them makes it stale.
- k2-02: steps are filled where they name the line's ingredient; "the jam" stays.
- k2-03: the batch name defaults to the picks and fills joined; "almond + raspberry" is a typed name. Prefill the field instead?
- k2-04: "Make a fill-in" lives in the row's menu and takes the selected words; discoverable enough?

## w03 rerun (Claude)

Run by the orchestrator on Claude only (claude-sonnet-5; the online search on claude-haiku-5-5), each run under the $1 cap. No local model was loaded.

- **Pass 1, all 48 cases** on main `83091051` (after 65e): 64 of 69 runs passed, $2.85 in all, at most $0.096 a run. Misses:
  - **y 0/2** (code): a non-standard pick that never names the pan. Fixed in 65g.
  - **z16 1/2** (code): "vegetable broth (or chicken broth…)" was read as meat, and vegetarian was an unchecked must. Fixed in 65g.
  - **k 0/2** (the search environment, not code).
- **Pass 2,** after 65g (#44, main `7b5e2299`), y, z16 and k2 three times each: z16 3/3 and k2 3/3 ($0.56 in all); **y 0/3, all scorer**: "Buttermilk Aebleskivers" counted as a version. Fixed in 65g2 (#45), which re-scores the saved runs at 3/3.
- Case y was not re-run live after 65g2; the three saved runs score 3/3 with the fixed scorer.
- **Pass 3,** on main `b12e4bac` (after 65k and 65i2), cases rc, rc2, rc3, q, q2, r, s, t and k2, two runs each, on a scratch clone of the content at `064518e7`: **18 of 18 runs passed**, $0.44 in all, at most $0.097 for one run. rc2, q, q2 and r ran with no model call ($0).

| Case | Passed | Median | Cost   |
| ---- | ------ | ------ | ------ |
| rc   | 2/2    | 3.7 s  | $0.017 |
| rc2  | 2/2    | 0.0 s  | $0     |
| rc3  | 2/2    | 12 s   | $0.048 |
| q    | 2/2    | 0.0 s  | $0     |
| q2   | 2/2    | 0.0 s  | $0     |
| r    | 2/2    | 0.0 s  | $0     |
| s    | 2/2    | 25 s   | $0.192 |
| t    | 2/2    | 11 s   | $0.080 |
| k2   | 2/2    | 36 s   | $0.107 |

## What's owed

- **A qwen w03 run in a GPU window** (the lane never paused, and never beside it).
- **Case y live after 65g2** (re-scored, not re-run), and cases z14 and z15 on a real model beyond pass 1.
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
| #43 | 65f: the curator within reach (merged)                                                             |
| #44 | 65g: w03 fixes, a pan use names the pan, vegetarian read in code (merged)                          |
| #45 | 65g2: buttermilk counts as classic (merged)                                                        |
| #46 | 65h: share target, Keep screen on, icon badge (merged)                                             |
| #49 | 65i: Get ready to cook (merged)                                                                    |
| #48 | 65j: select on `/search` to make a group (merged)                                                  |
| #50 | 65k: one recipe twice in a plan, as different variations (merged)                                  |
| #51 | 65k2: a recipe's fill-ins, filled per plan batch (merged)                                          |
| #52 | 65i2: Get ready to cook from `/curator` (merged)                                                   |
| —   | Close-out: this doc, CLAUDE.md, 62d's pointer                                                      |

- **Gates.** CI was the gate for every phase; the heavy slot was held by other sessions, and no phase ran the full suite locally. Prettier and eslint ran on commit. No phase used a real model or the GPU, and nothing from the content repo is committed here.
- **Roger's steps:** done 2026-12-17 — the Pi deployed (`f8ffb02d`) and the confirm page answered (all 94 rows OK).
