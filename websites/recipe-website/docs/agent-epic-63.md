# Epic 63 — A weekly-planning content round, and the curator fixed where it did poorly

> **This is the durable source of truth for epic 63.** Read it, and the docs
> its phases name, before touching the curator's online plan
> (`controller/agent/intents/online*.ts`), the whole-day planner
> (`common/util/planDays.ts`, `planKinds.ts`), the local model's GPU line
> (`controller/llm/client.ts`, `gpuLane.ts`) or a Claude run's web search
> (`controller/agent/tools/claudeSearch.ts`). Workers add their phase's
> **Results** and **Traps** under their own headings, with decision
> amendments numbered by phase letter (`Da1`, `Db1`).

Status vocabulary: ✅ done · 🟡 next / in progress · ⏸️ deferred · ⤴️ superseded · 📝 proposed.

**Now:** code closed 2026-12-11: 63a–63g all merged (PRs #23–#29; main `ba72d931` after #29). The workstation was **not** updated: as of 2026-12-12 it still ran `864ccc1b` (from about 08:30 on 2026-12-10, without 63a and 63c); its update was stopped before it ran. Owed: the workstation update; the qwen w03 rerun of every case in a GPU window; case x waits on SearXNG; e06; Roger's pick on the `/curator` canvas; the confirm page.

## Context

Roger, 2026-12-09 at night, asked for recipes to balance weekly meal planning (fish, beans and lentils, tofu, ground turkey, lunch bowls, greens, and takoyaki- and aebleskiver-pan dishes), with the imports watched and the curator fixed where it did poorly. The work was split by role: **curation ran on Claude** through `/curator` (the `curator-drive` skill), **code ran on Fable workers** in worktrees, with a review before each push.

**The content round.** 50 new recipes: 41 imported across 12 `/curator` runs, plus 9 linked recipes, all renamed cleanly and tagged through `/curator` organize runs. Ten existing meatless dishes were tagged `vegetarian`. Near-twin picks were left pending in `/curator` for Roger. The content lives in the separate content repo; nothing from it is committed here.

| Tag (mains unless noted) | Before | After |
| ------------------------ | ------ | ----- |
| seafood                  | 13     | 21    |
| beans                    | 6      | 14    |
| tofu                     | 2      | 6     |
| vegetarian               | 22     | 36    |
| vegetable sides          | 22     | 28    |

Two real-run findings drove the code. Nineteen of the night's imports landed with no tags at all (so the day planner never saw them, F1), and a plan asked for "fish twice, a bean or lentil dinner, and lots of greens" came back as pernil, beef and broccoli, gyudon and meat loaf (F13). The findings (F1–F15) are in the orchestrator's scratch notes; each phase's section below says which it answers.

## Roadmap

| Phase     | PR  | Branch                       | Size | Status | What                                                                                                                                                            |
| --------- | --- | ---------------------------- | ---- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 63a       | #24 | `agent/63a-import-tags`      | M    | ✅     | A held online import carries the course and main-ingredient tags its ask states; imported names lose "Recipe" and marketing asides (F1, F9).                    |
| 63b       | #23 | `agent/63b-wishes`           | S–M  | ✅     | "Weeknight" is 45 minutes or less; "savory or sweet" is no wish; "You have" matches the food, not a meal word; a side is no whole meal (F2, F3, F4, F9).        |
| 63c       | #29 | `agent/63c-picks`            | M    | ✅     | Alternatives covered, near-twins by dish, a pan's other uses, lists never held as recipes, "savory X" a must (F5, F6, F7, F12, F14).                            |
| 63d       | #27 | `agent/63d-musts-and-reads`  | M    | ✅     | Leafy greens a kind read on the lines, explainer pages dropped unread, more lists followed, a refusing site asked once, a ruled-out kind left unread (F8, F10). |
| 63e       | #25 | `agent/63e-vram-race`        | M    | ✅     | A local model is never run beside the transcription lane; a load that spills re-decides; a stopped answer says why (F11, and the incident).                     |
| 63f       | #26 | `agent/63f-plan-kind-wishes` | M–L  | ✅     | A plan reads "fish twice", "a bean or lentil dinner", "lots of greens" as quotas and weights, reported met or short (F13).                                      |
| 63g       | #28 | `agent/63g-claude-search`    | M    | ✅     | A Claude run's online search uses Anthropic's web search; poor SearXNG answers are said (F15).                                                                  |
| close-out | #30 | `agent/63-close`             | —    | ✅     | This doc, CLAUDE.md, the confirm page.                                                                                                                          |

Order as built: **63f** (top priority: Roger will ask for week plans of exactly these kinds) ∥ **63e** ∥ **63b** → **63d** → **63g** → **63a** ∥ **63c**, merged as each cleared CI, then the close-out.

## Decisions

- **D1 — autonomy.** Workers don't wait on Roger. A real choice takes the conservative, reversible option and is recorded under **Roger to confirm**.
- **D2 — GitHub CI is the gate.** Local heavy commands only through the heavy slot; the slot was held by other sessions most of the night (63c's queued runs waited 10–45 minutes, 63g's never started), so several phases' only full-suite result is CI's.
- **D3 — never a real model in tests.** Model and search steps take a stand-in. Real checks are the orchestrator's (below).
- **D4 — Roger's scope.** Claude for recipe curation and searching where possible; the local model only when the GPU is free and never beside the transcription lane.
- **D5 — nothing from the content repo is committed here**, and the scratch content copy used for 63f's measurements was deleted.

## 63a — Imports carry the ask's tags

Merged as PR #24 (head `0e7ba28a`) on 2026-12-10, after two review rounds.

### Findings

F1: every import of the night had `tags` absent, and the whole-day planner's pool reads only recipes tagged breakfast, eggs, salad, soup, sandwich, main, side or snack, so an ask's imports were invisible to "plan my week". F9: "Mediterranean Orzo and Beans (Healthy One-Pot Dinner)" kept its marketing aside in its name and slug.

### Results

- **`askTags`** (`controller/agent/intents/askTags.ts`) reads the course and main ingredient / diet from the person's words in code, never a model's guess: `main` for dinners, suppers, mains, entrées; `side`, `salad`, `soup` (stews, chowders), `sandwich` (burgers), `breakfast` (brunch), `snack` (appetizers), `dessert`; and `seafood`, `chicken`, `turkey`, `beef`, `pork`, `tofu`, `beans`, `eggs`, `vegetarian` (vegan, meatless), `vegetables`.
- **Lunch** has no tag: the planner makes a lunch of `salad`, `soup`, `sandwich` or `main`, so "lunch bowls" tag `main` unless the ask names another of those.
- **A word the ask rules out is no tag** ("that aren't soup", "no beef", "egg-free", "anything but soup"), nor a word that names something else ("dinner rolls", "green beans", "vanilla bean", "fish sauce", "chicken broth", "sides for pork chops"). A meal word is the occasion when an occasion word leads or the course is never the meal's centre ("Thanksgiving dinner sides", "dinner desserts"); "dinner salads" is a dinner again after review.
- **`pageTags`** keeps an ingredient tag only when the page's name or ingredient lines show it, and drops `vegetarian` when the lines name meat or fish (broth and fish sauce count). **`importTags`** gives a quota's tags only to its own picks (62j) and drops a course or diet tag of a wish the pick missed. **`knownTags`** writes only a tag that is a term record or already carried: nothing is coined.
- The tags go on the held `recipe_import`'s `tags` input, so the review's apply, the queued Import (62k) and the preferred-source auto-approve (53b) all write them. Said in the step line, the answer ("Each will be tagged main and seafood, from your ask's words, so the meal planner can find it."), and on the card's detail line. `AgentHeld.tagsFromAsk` is stamped only by intent code, so an open-loop model's own tags make no such claim.
- **Name tidy** (`common/util/recipeNameTidy.ts`): a pipe-joined title that repeats itself is its first part; what follows "Recipe" and a dash goes (the half that names a dish stays); "Recipe" goes only at the end, before an aside, "with", a comma or a colon; a trailing marketing-only bracket goes ("(Healthy One-Pot Dinner)"), while "(Danish Pancake Balls)", "(Slow Cooker)", "(Vegan)" and the like stay. The rules run to a fixed point. It runs in `toDraft` and `importedToInput`, never on a `--name`, a partial page's SEO title or a second, different name after a pipe ("Croquetas de Jamón | Ham Croquettes").
- **`slugBeforeTidy`**: when the tidy changes a name and a recipe from the same source already sits at the untidied slug, the import uses that slug, so a plain re-import behaves as before and makes no second copy.
- Case **z** ("3 quick shrimp dinners I don't already have"), and a `tags` field on `new-imports` cases in the scorer.

### Decisions

- **Da1** Tags come from the ask's words, checked against the page and the vocabulary; the page's own `recipeCategory` stays a suggestion only (26d).
- **Da2** Lunch is `main`, not a new `lunch` tag.
- **Da3** `quick` / `easy` are not written from an ask: the term promises a page's time. Cuisine is not read from the ask either ("Thai" vs "Thai basil", "French toast").
- **Da4** "Leafy greens" alone is not `vegetables`; "vegetable(s)" and "veggie(s)" are.
- **Da5** The open loop, `recipe_import_list` batches and linked recipes are unchanged.

### Traps

- Tidying every Recipe-node name moved earlier expectations: the pipe rule as first written ("always the first part") broke 53e's croquetas twins and 54a's slug tests, which is why rule 1 needs a repeat.
- A test's content has no tags unless it makes them, so `knownTags` writes none and existing online tests' inputs are unchanged.
- Other 63 phases add cases at the end of `curator-cases.json` and of the pinned list in `curatorCases.test.ts`; merges there are simple conflicts keeping both sides (63a merged `origin/main` three times).

### Roger to confirm

1. Imports from an online ask are tagged from your words, shown on each card before you save. OK as the default, with no switch?
2. "Lunches" and "lunch bowls" tag `main`. Or a `lunch` term the planner reads?
3. An ask that states no course ("3 things to make in a takoyaki pan") still imports untagged. Should the page's own category ("Main Course", "Side Dish") fill in when it maps cleanly? Not built.
4. `quick` is not written from "quick" in an ask. Should it be, when the page's total is 30 minutes or less?
5. Cuisine from the ask ("Thai dinners" → `thai`) is not written. Want it, with a list of exceptions?
6. "Packed with leafy greens" does not tag `vegetables`; "vegetable sides" does. Right line?
7. `vegetarian` is dropped when the lines name any meat or fish, including broth and fish sauce, and "vegan sausage" (it errs toward no tag).
8. "Recipe" leaves imported names ("Danish Aebleskiver Recipe" imports as "Danish Aebleskiver"); existing recipes are not renamed. A second name after a pipe stays in the name and slug, or should it become "(Khanom Krok)" or go?
9. The 19 untagged imports of 2026-12-09 are not backfilled by this change. (The content round's own organize runs tagged them.)
10. An ask that states two courses ("soup and salad lunches") tags a pick only when its name shows which it is.

## 63b — Weeknight is a time; either-or is no wish; "You have" matches the food

### Findings

F2: every pick "Misses “weeknight”" for 15-minute and 20-minute dishes. F3: "savory or sweet" became a wish and a dessert "missed" it. F4: "white fish" listed a White Russian and "bean dinners" listed vanilla bean panna cotta. F9: "Green vegan salad" passed "works as a whole meal" though it serves 4 as a side.

### Results

- **A weeknight is a time** (`controller/agent/intents/onlineFacts.ts`): "weeknight", "week night", "busy night", "school night", "work night" read as **45 minutes or less, start to finish** (`WEEKNIGHT_MINUTES`, inclusive). The ask's own numbers read the same way ("under 30 minutes", "30-minute meals", "within an hour", "an hour and a half or less"); with a number and a weeknight the lower wins. The page's total is compared, else prep + cook; with only one of them the page can miss but never meet (the judge decides). A page with no times is the judge's, told the reading. A part's time ("under 15 minutes of prep") is no limit on the whole. "Quick", "fast", "easy" stay the judge's.
- **Either-or is no wish** (`statesNoConstraint` in `wishes.ts`): "savory or sweet", "hot or cold", "spicy or mild", "meat or vegetarian" and "either", "any kind", "no preference", "doesn't matter" make no chip. "Sweet and savory", "chicken or beef" and "with or without nuts" are unchanged.
- **"You have" matches the food** (`yoursFoods`, `yoursRows` in `onlineSets.ts`): the subject is read into foods, one per "or" alternative (a head word plus the words that narrow it); a row must name a head as a whole word. Left out: meal words, a known pan's own words, narrowing words alone ("white", "ground"), and compounds that are another thing ("vanilla bean", "green beans", "fish sauce", "<x> stock"). Two kinds of one food are one food ("black beans or white beans"). Rows that also name the narrowing words come first.
- **A side is no whole meal**: a wish for a whole meal or a main is read against the page's yield ("serves 4 as a side" misses; "serves 2 as a main" meets). "For a dinner party" is no such wish.
- `askTimeWish` lifts a weeknight word or the ask's own limit the read dropped into a wish.
- Cases **z3** (weeknight, `wishMet`), **z4** (either-or, `noWish`), **z5** ("You have", `yoursNameLacks`); the scorer gained `wishMet`, `noWish`, `yoursNameLacks`, `skipImports`.

### Decisions

- **Db-1** 45 minutes for a weeknight. **Db-2** No new wish kind for time; it stays `other` in the chip data and the check reads the words. **Db-3** A time wish from a first search stays nice (a slow page is held, marked "Misses"); a must only from a chip or a follow-up. **Db-4** A pick that misses a time or whole-meal check keeps no reason, so it is never self-approved. **Db-5** "You have" matches the head and only orders by the narrowing words.

### Traps

- `statesNoConstraint` must never drop a wish made only of filler words unless it has a no-preference word ("either", "any", "both"…).
- `mustCheck` returns none for any wish read against the page's facts, or "weeknight" would be looked for on the ingredient lines (a review's HIGH finding).

### Roger to confirm

1. A weeknight is 45 minutes or less, start to finish (total, else prep + cook).
2. "Quick", "fast", "easy" stay the judge's, with no number.
3. A weeknight wish in a first search is nice: a slow page can still be held, marked.
4. The either-or list: savory/sweet, salty/sweet, hot/cold, warm/cold, spicy/mild, meat/vegetarian, plus "either", "any kind", "no preference", "doesn't matter".
5. "You have" for "ground turkey" lists all turkey, ground first; for "white fish" all fish, white-fish ones first.
6. "Green beans" are not beans for "bean dinners" (nor vanilla, coffee, cocoa beans, sprouts); "fish sauce" is not fish; "<x> stock/broth" is not x.
7. A yield that says "as a side" misses "works as a whole meal".

## 63c — Varied picks, pan asks, collections and savory kinds

Merged as PR #29 (head `fd274371`) on 2026-12-11, after one review round whose ten fixes are the last Results bullet.

### Findings

F5: "3 weeknight salmon or white fish dinners" held three salmon, two of them the same dish; "lentil or chickpea dinners" held a stew and a soup of the same things. 53e's `closeDishName` scores whole names at 0.85 by word Dice, and both runs read exactly as many pages as asked, so the pick was a check, not a choice. F6: "3 things to make in an aebleskiver pan" returned three plain aebleskiver though Roger has two; "takoyaki pan dishes" was no equipment ask. F7: a BBC collections page, with a JSON-LD `Recipe` carrying a name and picture but no lines, was held as a recipe. F12: "savory" was a nice wish read also as an ingredient, so it could never be met. F14: "black bean or chickpea burger, taco or bowl" was one string nothing checked a page against.

### Results

- **A subject that names alternatives** (`subjectChoices`, `controller/agent/intents/onlinePicks.ts`): foods and forms joined by "or". Each gets its own search (at most 4), each read page is checked (`choiceFit`), and a page that is surely another main food or another form ("Southwest Chicken Bowls"; "… Salad" for burger, taco or bowl) is left out and said ("Left out: not what you asked for"). With two or more asked for, reads go on while an alternative has no page, and picks are ordered so the first N cover each alternative (`coverOrder`). "White fish" knows its members.
- **One dish once, by what the dish is** (`sameDishCore`): dressing words ("smoky", "creamy", "easy"), soft method words ("braised", "skillet", "pan-seared") and the soup/stew difference are left out and the names compared at 0.85, only with three core words or more and something beside the subject. Used among the picks and against yours. Words that make a version stay ("slow cooker", "instant pot", "grilled", "baked"; a diet or hard method one name has and the other lacks).
- **The judge names twins when it only checks** (`same` on a pick, `twinAllowed` in code): the run holds fewer ("2 of the 3, each a different dish") rather than search again.
- **Equipment** (`onlineSets.ts`): "takoyaki pan dishes", "things to make in a takoyaki pan" are the pan. When you already have the dish a pan is named for (`ownedNamesakes`) and the ask did not ask for the usual one, the searches are the pan's uses first, then a short known list for the two round-ball pans (paniyaram, kanom krok, poffertjes, the other pan's dish, egg bites, cake pops); a plain "Authentic Aebleskiver" is "Close to yours" (`namesakeOf`); a version ("Nutella Dessert Takoyaki") is something else.
- **Lists** (`listPageUrl`): `/collections/`, `/tag/`, `/topics/` are lists by address alone, never read or held as a recipe; `/category/`, `/courses/`, `/cuisines/`, `/occasions/`, `/gallery/` only beside a title that reads as a list. A page read with neither lines nor steps whose address or name says it lists recipes is a list too. Followed as 58g's roundups are, or dropped.
- **A kind of the dish is a must** (`kindMusts`): "savory", "sweet", "vegetarian", "vegan", "meatless", "gluten-free", "dairy-free", "pescatarian", "plant-based", said right before the dish and unhedged. A pick that misses it is left out and said, never held with "Misses “savory”".
- **A pick that meets none of two or more wishes** is left out, believing an empty `meets` only beside evidence. This changes 56e's De3: two `curatorOnlinePicks` tests held croquettes that met none of three wishes; they now hold the one that meets potatoes.
- Cases **z9–z13** with Roger's words, and a `picks` object on a `new-imports` case (`scripts/pickRules.ts`, written apart from the curator's readings): `cover`, `everyName`, `notPlain`, `urlLacks`, `answerLacks`.
- Ten review fixes, all in the same direction: a page is left out, or two pages called one dish, only on what a name surely says; anything else stays the judge's, as on main.

### Decisions

- **Dc1** Alternatives are read only from a list joined by "or", each of three words or fewer; a subject with equipment reads none. **Dc2** A page is left out for its food only when the ask chose between main foods. **Dc3** Coverage changes the order of reads and picks and keeps "enough" false; no new budget. **Dc4** The name rule needs three core words, so 53e's versions stay apart. **Dc5** The judge's `same` is asked only on a check. **Dc6** The namesake rule is the equipment ask's, not `closeRecipeName` ("Swedish Meatballs" must not be close to "Meatballs"). **Dc7** A must only for the nine kind words ("weeknight" and "quick" are 63b's). **Dc8** A recipe page with no ingredients in its data is not dropped on that alone.

### Traps

- `constraintIngredients` reads any one-word constraint on none of its three lists as an ingredient: a new kind word must go on `UNCHECKED_WORDS`, or every page "lacks" it.
- `equipment.others` holds search phrases ("takoyaki pan egg bites"): only the ones without "pan" may be junk-filter food words.
- Three tests of earlier epics changed on purpose: 62j's equipment shape gains `others`; 56e's two "partial pages" tests.
- 53e's own `closeRecipeName` still scores "Vegan Chocolate Chip Cookies" and "Chocolate Chip Cookies" at 0.857; outside this phase.

### Roger to confirm

- c01: "salmon or white fish" holds at least one of each when the pages give both, reading on (inside the usual budget) while one has none.
- c02: a page whose name says another main food or whose dish ends on another form is left out, though its ingredients may list the food; less sure stays the judge's.
- c03: a stew and a soup of the same things, and names that differ only in "smoky", "creamy", "braised", "skillet", are one dish.
- c04: the judge may call one page the same dish as another, and the run then holds fewer.
- c05: "things to make in an X pan" with the pan's dish already yours searches its uses first; the list of other dishes is short and known, for the takoyaki and aebleskiver pans only.
- c06: "savory", "sweet", "vegetarian", "vegan"… right before the dish is a must.
- c07: a pick that meets none of two or more wishes is left out; one that misses one is still held with its miss.
- ~~Open: a twin the judge names leaves the run one short; the result cards do not show `offAsk` (the answer text does)~~ (both done: `curator-follow-through.md`); cases z9–z13 have not run on a real model.

## 63d — Ingredient musts read real lines; searches that read too little

### Findings

F8: "3 dinners packed with leafy greens like kale, spinach, chard or collards" read one page and held nothing (the must "uses kale, spinach, chard, or collards" was bound through "like", and the page read named none); "3 lentil dinners that aren't soup" read no recipe page at all (health sites and "What Are Lentils?" explainers, 402s, a dropped host, the lists followed both refused). F10: case x failed 0/3 on qwen. F14: "soups with lots of greens like kale, escarole or chard" read three generic soups.

**All three logs ran on a SearXNG with Brave, DuckDuckGo and Google CSE down** (still so on 2026-12-10) and Bing answering mostly a query's first word.

### Results

- **Dd1 — leafy greens are a kind; their examples are not the must.** `wishes.ts` `listAfter` ends a list where examples start (`INLINE_EXAMPLES`: "like", "such as", "e.g.", "including"); 62f's `subjectBoundMust` then adds "uses leafy greens" as the must and the four examples stay a nice wish. `greensConstraint` / `greensVerdict` read the must on the lines (`leafyGreenLine`): chard, kale, spinach, collards, broccoli rabe, bok choy, escarole, arugula, mixed greens are "uses"; "green onions", "green beans", "spinach tortillas", "kale chips" are not; a garnish, a salad leaf or cabbage, or something made of a green is "maybe" (the judge's); "lacks" only when lines and name are plainly green-free. A one-word choice of three or more greens is read as examples.
- **Dd2 — a page about the food is no recipe.** `junkResult` drops unread a title that explains a food ("What Is …", "Health Benefits of …", "Types of …", "Nutrition Facts"), and nine health sites join `JUNK_HOSTS` (only when neither path nor title says "recipe").
- **Dd3 — more lists are worth following** (`roundupsToFollow`): a list of the subject's food without its plain meal word ("31 Easy Lentil Recipes" for "lentil dinner"), then a list of a food named as an example.
- **Dd4 — a site that refuses is not asked again in the job** (`refusedSites(run.job)`): 401, 402, 403 or a fetch-layer drop block at once, a 429 only on its second; shared by an ask's parts; said once; a refused list uses up none of the two lists (at most three refused are tried).
- **Dd5 — a kind of dish the ask rules out is left unread** (`ruledOutKinds`, `DISH_KINDS`): "aren't soup" leaves "Best Lentil Soup Recipe" unread; the wish stays a nice one.
- **Dd6 — an example that is what the dish has in it is searched with the dish** (`exampleDish`): "soups with lots of greens like kale, escarole or chard" searches "kale soup recipe", not "kale recipe"; only for a kind of ingredient. A followed list's link that is itself a list is not read.
- Cases **z6** (greens) and **z7** (lentils, not soup), scored by `mustUse`, `noReads` and `distinct`.
- Case x: the line reading was right. The five searches leading with "leftover" answered dictionaries; the six pages read each make their chili from the pot up, so "lacks" is 62f's intent. The lines F10 names already read as "uses" and are pinned in tests. **Not fixed**: on a first-word engine no wording finds a page that uses leftover chili.

### Decisions

- **Dd1** The greens must is read in code only for the kind "leafy greens"; other kinds with examples ("white fish such as cod") get the bound list right and stay the judge's. **Dd3** The wider list rules sit behind the old one. **Dd4** The refusal memory is the job's, not the machine's. **Dd5** Only a fixed list of dish kinds, and only when the whole negated wish is kinds. **Not changed**: the query wording ("best <subject> recipe" answered Best Buy again, but "<subject> … best" answers the same rows as the first query on this engine).

### Traps

- The search service was not healthy on 2026-12-09/10: check `unresponsive_engines` in a `web_search` step before reading a case result as a code miss.
- `page_inspect_list` answers a refused list as `status: 402, items: []` with the reason "this does not look like a roundup": read the status.
- `explainerTitle` is anchored at the title's start ("What's for Dinner: Lentil Bolognese" is read); a ruled-out kind counts only as the title's head ("Egg Salad Sandwich" for "no salads" is read).

### Roger to confirm

- d01: "packed with leafy greens like kale, spinach, chard or collards" asks for leafy greens (broccoli rabe and mixed greens too), the four being examples that are weighed, not required.
- d02: "that aren't soup" leaves a page whose title says it is a soup unread, though the wish stays a nice one.
- d03: pages about a food and nine health sites are never read.
- d04: a list of the food alone is followed for a "<food> dinner" ask, and a list of a food you named as an example.
- d05: a site that answers 402 or 403 once is not asked again in the same run.
- d06: case x cannot pass while the engines answer only the first word; rerun when Brave or DuckDuckGo are back.
- d07: "soups with lots of greens like kale, escarole or chard" searches "kale soup recipe" and "escarole soup recipe".

## 63e — A local model is never run beside the transcription lane

### The incident

At 23:34 on 2026-12-09 a Local check the orchestrator ran (the owed 61/62 check, `inspect --model local`) while a speech-to-text run resumed **oversubscribed the card and caused a global out-of-memory kill**: the kernel's OOM killer took other running programs with it.

The job's step log and Ollama's own log show the mechanism (F11, job `01M9F3HHC1R3XJJYXR2QSBV6W9`, logged at 04:31Z):

- The VRAM check passed on a snapshot (others 1.09 GB, 7.48 GB free, the model needing ~7.19 GB). Half a second later, as the transcription started, Ollama's loader saw 6,902 MiB free, could not keep its own 1,024 MiB target, and put 36 of 37 layers on the GPU (91%).
- Writing at 2.3 tok/s, 184 tokens in, the driver gave out (`radv/amdgpu: Not enough memory for command submission`, `device lost`). Ollama answered **HTTP 200 with the text so far and `done: false`**; our client only treated an empty `done: false` as a runner failure, so the partial text went to `JSON.parse` and the job said "the answer is not JSON".
- amdgpu evicts VRAM buffers to system memory when the card is oversubscribed (about 8.6 GB active against 0.7 GB RSS in the kernel's dump), and the OOM killer finished the job.
- The cut was not ours: no timeout, no `num_predict`, no stream cut. The miss was the half second between the look and the load, not the margin (it stays 1.0 GB).

### Results

1. **The lane refuses every local call** (`checkGpuFit`, `controller/llm/client.ts`; `controller/llm/gpuLane.ts`, new). If a watched transcription process is running, the call is refused as a `GpuFullError` (`verdict: "lane"`) before the VRAM numbers are compared: "the transcription lane is running, so qwen3:8b is not run beside it — GPU has 7.5 GB free…". Local: the refusal stands (an import with `llm: auto` goes on without the model; `force` fails with it). Auto that chose local earlier re-decides to Claude for the rest of the job (a second `model.choose`, `why: "gpu-full"`, with `lane`); Auto with no Claude key is now refused too. It covers a model already loaded, an OpenAI-style local server and no VRAM counters, only for a model on this machine. A paused lane does not count for a call to start. Nothing is started, stopped or signalled.
2. **After the check passes, the model is loaded with nothing asked, and where it landed is read** (`loadThenPlace`, `preloadModel`, an `llm.load` step): `POST /api/generate` with no prompt, then `/api/ps`. Wholly on the GPU: the call goes ahead. Partly after a "fits" verdict: unloaded (`llm.unload`, reason `spilled`) and refused (`fit.spill`); Auto goes to Claude, Local stops with the numbers. Db2's desktop-only partial placement (62b) still runs unless another program holds VRAM after the load.
3. **A stopped answer says so**: Ollama `done: false` with text becomes `LlmError("model")`, `runnerFailed`: "the local model qwen3:8b stopped mid-answer after 146 s (184 tokens, …; done: false) while running 91% on the GPU, … — its runner likely failed; unloading the model". An answer cut at the limit (`done_reason: "length"`) says so with `num_ctx`. "Not JSON" says its excerpt is an excerpt (the first 120 of N characters).
4. **A spilled load's size is never remembered** (`/api/ps` listed 6.6 GB for the 91% load against 6.19 GB whole).
5. **Review: nothing of ours stays loaded beside the lane.** A lane refusal unloads every model Ollama lists (`unloadOurs`). **A watcher** (`watchLoadedModels`, every 3 s, `RECIPE_GPU_LANE_POLL_MS`; off with `RECIPE_GPU_LANE_WATCH=0`) looks for the lane while a model is loaded and unloads on sight, running or paused. The lane is read again after the load and every poll while a call runs (`underLaneWatch`): on sight the request is aborted, ours unloaded and a lane `GpuFullError` thrown, so Auto reads with Claude. "Already loaded" now means this model at this context, wholly on the GPU. A load that does not answer in 180 s is unloaded and refused. A spill is remembered for 60 s (`SPILL_REFUSAL_MS`). The probe (`laneState`) reads `/proc/<pid>/cmdline` for any process naming the lane, not only the GPU binary's comm; an unreadable `/proc` warns once and goes ahead on the VRAM numbers.

Every local-load path goes through `onGpuLine`, so imports of every kind, fill gaps, step uses, Edit with AI, grams, nutrition, alternatives, Tidy and the shopping asks, Ask, the curator's loop and its plans, and `--model local` on the CLI, HTTP and MCP are all covered. The curator's loop ends its run with the message and offers "Continue with Claude" (62i). No curator case: F11 is a CLI `inspect`, not an ask.

### Traps

- **VRAM oversubscription spills into system RAM through GTT and can OOM the whole machine.** A local model must never be loaded beside the transcription lane, and never left loaded partly on the CPU. **Never load a model to "test" this** (the incident was exactly such a check).
- **Ollama answers 200 with half an answer** when its runner stops mid-answer; a finished answer is always `done: true`.
- **A free-VRAM snapshot is not a reservation**: only the placement after the load says where the model landed.
- **`/api/ps` `size` grows when a load spills**: never record it as the model's size.
- The error excerpt is 120 characters; a "truncated answer" in a message is no evidence of a truncated answer.
- **The lane is a tree, not a process**: its driver is a `node` process that spawns the GPU binary per chunk, so matching the binary's comm reads the gaps as idle. Match the command line (an editor with such a file open reads as the lane; accepted).
- A model stays loaded for `keep_alive` (10 minutes) with nobody looking: refusing the next call is not enough, something has to watch. A paused process keeps its VRAM.
- A watcher timer outlives a test's `fetch` stub: `RECIPE_GPU_LANE_WATCH=0` in `setupTests.js`.
- `gpuFit.test.ts`' stub answers `/api/generate` 404, so its "fits" cases run the "load could not be made" path; `gpuSpill.test.ts` has the stateful stand-in.

### Roger to confirm

- e01: Local (and Auto with no Claude key) is refused whenever the transcription process runs, even if the model is loaded and the numbers say it fits. A paused lane does not count.
- e02: a cold local load makes one extra request; a load that lands partly on the CPU after "fits" is unloaded and refused (Auto goes to Claude).
- e03: the refused, partly-loaded model is unloaded by the code.
- e04: the curator's stop reads "Stopped: GPU full — the transcription lane is running (…)", keeping 62i's prefix.
- e05: the headroom stays 1.0 GB.
- **e06**: not real-checked on the GPU (shared; tests are stand-ins): that Ollama 0.40.16 reuses the runner after a no-prompt load at the same `num_ctx`. If it reloaded instead, the cost is a second load and the placement warning still speaks. Owed, with the lane idle.
- e07: the watcher unloads every model Ollama lists, including one loaded by hand with `ollama run`.
- e08: the lane's signature is a command line naming it, replaceable by `RECIPE_GPU_BUSY_PROCESSES`.
- e09: a call in flight is aborted when the lane starts.
- e10: an unreadable `/proc` warns and goes ahead on the VRAM numbers.
- e11: a spilled load is not retried for 60 s.

## 63f — A plan reads "fish twice", "a bean or lentil dinner" and "lots of greens"

### Findings

F13, the top priority. Run `01M9F4CTCRA3FRJG40EDR4TDC1` (Claude, intent plan): "plan dinners for next week for 2, with fish twice, a bean or lentil dinner, and lots of greens" gave pernil ×2, beef & broccoli ×2, gyudon ×2 and meat loaf. "Bean or lentil dinner" was read as a dish to resolve (`unresolved`), and the other two wishes left no trace.

### Results

- **Kind-of-dish wishes** (`common/util/planKinds.ts`, new, pure; `readPlanKind`): a **quota** ("fish twice", "salmon 3 times", "two fish dinners", "a bean or lentil dinner", "a couple of meatless nights", "fish twice a week") or a **weight** ("lots of greens", "more vegetables", "mostly vegetarian"). Not kind wishes, and unchanged: a dish ("fish tacos twice", "pork and beans"), a placed dish ("fish on Friday"), a span, a diet or a bare word. Only "or" and "/" join kinds.
- **Kinds are the collection's own tags** (`dishKinds`): seafood, beans, vegetables, chicken, beef, pork, turkey, tofu, eggs, pasta, vegetarian, plus soup and salad; fish, shellfish → seafood; bean, legume → beans; lentil, chickpea, salmon, shrimp are narrower kinds; **greens** is a dish named for a leafy or green vegetable, or a `vegetables` / `salad` dish with one in its lines. A main-ingredient kind counts the main; vegetables, greens and salad the main or the side.
- **Which meals a wish is over** (`kindWishCovers`): the meal it names, else lunches and dinners (breakfasts too for eggs). A wish over a meal the plan lacks is not met and says so.
- **A quota counts different dinners cooked**: a pot eaten again is one, one recipe cooked twice is one; with one fish recipe the plan cooks it once and says "only 1 of 2 dinners".
- **The planner** (`common/util/planDays.ts`): `DaysInput.kinds`, `PoolDish.kinds`. A must short costs 12 per dinner (`KIND_SHORT_COST`, more than a repeat or an off-target calorie dinner), a nice quota 1, a nice weight 0.5 a meal; the search also tries the dishes of a wished kind past the first 40; a plan is not "clean" while a must is short. Each wish comes back counted (`DaysPlan.kinds`).
- **Fish is cooked for its own night** (`PoolDish.fresh`, tag `seafood`): a seafood cook feeds one meal, never leftovers, said in Assumed; a cook budget may lift it, naming each such meal.
- **The days mode** (`intents/planDays.ts`): kind clauses are chips read in code (`kindClauses`), a quota a must, a weight nice (the Must toggle works as 59c). Their own number and meal stay out of the days read ("two fish dinners" is no two-day plan). "For two weeks" is a 14-day plan from Monday. A model's "dish" that is a kind is the wish, never looked up. A vegetarian quota over all its meals is the plan's diet for the judge, as before (`kindIsDiet`).
- **Follow-ups** (`planFollow.ts`, `planFollowRead.ts`): "make it fish twice", "fish 3 times", "lots of greens", "one more fish dinner"; one family is one subject; a kind wish that is new, changed or newly a must and short frees as many kept meals as it is short.
- **The answer and the card**: "**You asked for:** fish twice: 2 of 2 dinners (Wed, Thu)", "— short" when not met (`PlanDaysOutcome.kinds`, `PlanDaysCard`).
- Case **z8** (kind `days`) and a case field `tagQuotas` (`[{tags, count, meal?}]`): the runner reads each planned recipe's tags and counts meals holding a recipe with every tag (z8: at least 2 dinners `seafood` + `main`, at least 1 `beans` + `main`).
- `scripts/plan-days-dry.ts` prints the kind wishes' counts.

### The pool question (F13's last paragraph)

Measured on a scratch copy of the content (1,071 recipes, 2026-12-10):

- **The bank is not what keeps fish and beans out.** The dinner pool is 221 recipes, 199 counted. Seafood mains 15 of 17 counted, beans 12 of 12. Tonight's imports are in once they carry a course tag (63a).
- **The collection is meat-heavy**: of 203 `main` recipes, pork 52, beef 47, chicken 45 (71%), vegetarian 29, seafood 17, beans 12, tofu 4.
- **The default dinner share (60a, 600–800 kcal) favours heavy mains.** Counted mains inside it: pork 11, beef 8, chicken 4, seafood 0 of 15 (median 422 kcal), beans 1 of 12 (median 316). A light main with one side lands under 600 and each dinner under costs 10 × its shortfall, so a plan with no wish picks from about 25 heavy meat mains. Left as it is; a kind wish now outweighs it.
- The bank under-counts some bean dishes against their page labels (mujadara 127 vs 386 kcal, orzo and beans 92 vs 415), which makes them look lighter still. Noted, not changed.

The dry run of Roger's ask on the first version of the branch (before review): kale chicken casserole ×2, pan-seared salmon, fried shrimp tacos, white beans with greens ×2, glow bowls; fish 2 of 2, greens 7 of 7, every dinner in 600–800 kcal.

### Decisions

- **Df1** A quota is "at least"; more than asked is said. **Df2** A quota counts different dinners cooked. **Df3** Seafood is single-meal in every plan, wishes or not. **Df4** "Lots of greens" is met at half the meals or more (a Must: every meal). **Df5** With one fish recipe and "fish twice", the plan cooks it once and says why. **Df6** A vegetarian quota over all its meals is the judge's diet, no tag quota. **Df7** `wishes.ts` is untouched. **Df8** A wish over a meal the plan lacks adds no slot. **Df9** "Twice a week" on a 14-day plan is four over the plan. **Df10** Only a kind wish the follow-up changed frees kept meals.

### Not done

- "At most" quotas ("no more than one beef dinner", "less red meat"). "One more fish dinner" counts by tags and name, not lines. No change to how a plan with no wishes picks.

### Traps

- A kind clause's own number and meal must stay out of the days read: `MEALS_COUNT` reads "two fish dinners" as two days.
- A kind chip given back on Run again may read as `slot` in `readWish`; `givenOf` skips kind chips.
- Sides repeat like mains (`REPEAT_COST` 3), so two greens sides give a nice "lots of greens" two dinners, not seven.
- `PlanDaysCard` is a client component: `kindReportLine` lives in `common/util/planKinds.ts`.
- A fresh dish must not take a cook that others eat from (`eatersFit`): a must's cost is higher than the over-cap cost, so the score alone lets it.

### Roger to confirm

1. "Fish twice" means at least two different fish dinners; more is allowed and said.
2. Fish is never planned as leftovers, in any plan; a cook budget lifts it and the plan says so.
3. "Lots of greens" is met at half the dinners or more; a Must puts greens at every dinner.
4. "Fish twice a week" over two weeks is four in the plan, wherever they fall.
5. "Five vegetarian dinners this week" is still the judge's diet; "a vegetarian dinner" is a tag quota whose side must be vegetarian too.
6. A wish for a meal the plan doesn't have adds no lunches; the plan says it has none.
7. "Fish once or twice" holds one and weighs the second.
8. **f06 (from the real check below).** Heavy-main skew: 0 of 15 counted seafood mains and 1 of 12 bean mains reach 600 kcal a serving. Options: let a light main take two sides, lower the share's weight, or widen it to 450–800. Left alone.
9. The planner never uses a page label, only the worked-out one. Option: count an under-weighed dish by its page label.
10. The card's "You asked for" list was not looked at in a browser.

## 63g — A Claude run searches with Claude

### Findings

F15: in every run of the night SearXNG's Brave, DuckDuckGo and Google CSE were down and Bing answered mostly a query's first word ("lentil dinner recipe" gave pages about lentils; "best X recipe" gave Best Buy). The online plan's `web_search` was SearXNG even on Claude runs, though the open loop on Claude already used Anthropic's server search (44b). Roger, 2026-12-09: "Use Claude where possible for recipe AI curation/searching."

### Results

- **`controller/agent/tools/claudeSearch.ts` (new)**: the plan's code asks the searches, so there is no model turn to hang Anthropic's server tool on. Each search is one small Messages request: a cheap model (`claude-haiku-5-5`, or `RECIPE_SEARCH_CLAUDE_MODEL`) told to call the basic `web_search_20250305` tool once (`max_uses: 1`, effort low) with the query word for word. Rows are the result block's `url`, `title` and `page_age`; http(s) only, each URL once, at most 8, the same rules as SearXNG's rows. The model's words are never read. `site` is the tool's `allowed_domains`.
- **Fallback to SearXNG** on an API error, a search error block or a model that never searched, said once in the answer's Heads up. A stopped run is `cancelled`, never a fallback. Review: an empty Claude answer is asked of SearXNG too (no Heads up); a breaker skips Claude for the rest of a run after a refused request or key (400/401/403) or two failures in a row; both failing keeps both reasons; a query the search model rewrote is warned once a run.
- **Cost and the cap**: each search answers `spent`, priced on the search model; `IntentRun.tool` adds it to the run's usage, writes a `turn` record so `/curator`'s live budget moves, and checks the run's cost cap (46d) before every search (a run at its budget stops with `budget:cost`).
- **The step log**: `web_search` carries `backend: "claude" | "searxng"` (and the model, searches and cost); the run's start logs `agent.search`.
- **Which runs**: a planned intent whose config is the Claude API (picked, a "Continue with Claude" pick-up, or an Auto that resolved to Claude) with the setting on. A local run keeps SearXNG.
- **Setting**: Settings › Tools › Advanced, "Search with Claude on Claude runs" (`curatorClaudeSearch`, on unless exactly `false`; `GET/PUT /api/settings/curator/search`).
- **Poor SearXNG answers** (`intents/searchQuality.ts`, `firstWordAnswer`): an answer of 3+ rows where most carry none of the query's words after its first. When half or more of the judged open-web searches were poor, the Heads up leads with "Web search returned poor results: N of M searches answered mostly a query's first word, so the search engines may be struggling", `outcome.searchPoor` holds the count, and each is a warning in the step log.

### Decisions

- **Dg-1** A cheap model drives one search per query (its tokens are about 1/20 of Sonnet's); the basic tool version on purpose (no code-execution blocks; dynamic filtering would hide rows the plan's junk filter should see). **Dg-2** No snippets on Claude's rows (the API returns `encrypted_content` only): a row with no snippet is judged by its site and path, and the page's own lines decide once read; 62g's snippet ordering simply does not fire. **Dg-3** Without SearXNG the plan still has no `web_search`, so the Pi's online asks keep running the open loop exactly as before; lifting that is one line in `intentToolset` and is left for Roger's word. **Dg-4** The setting defaults on and fails open. **Dg-5** `curatorOnlineSearch.test.ts` passes `claudeSearch: false`.

### Cost per search (estimate, then measured)

Anthropic bills $10 per 1,000 searches plus tokens; on Haiku 5.5 a search's results are 3–8k input tokens, about **$0.011 a search**, so an online plan of 3–12 searches costs **$0.03–0.13**, inside the $1 cap. The real check measured about $0.012 a search. A failed search is not billed its $0.01.

### Traps

- A Claude plan run in a test now calls `fetch` on `api.anthropic.com` for its searches unless the test passes `claudeSearch: false` or stubs it; with no stub the search fails and falls back to SearXNG.
- `readSearchBlocks` (the response reader) and `readClaudeSearch` (the setting) are different things in different modules.
- If `claude-haiku-5-5` ever answers 400 for the tool, every search falls back to SearXNG and each step says `backend: "searxng"` with the reason: set `RECIPE_SEARCH_CLAUDE_MODEL`.
- Not covered: the Pi. With no `RECIPE_SEARCH_URL` the plan has no `web_search` at all.

### Roger to confirm

1. Default on: Claude runs search with Claude, about a cent a search.
2. The search model `claude-haiku-5-5`; say if a stronger one should drive it.
3. Claude's rows have no snippets.
4. A later results page on a Claude run still goes to SearXNG (Anthropic's search has no paging), or should a Claude run skip it?
5. The Pi (no SearXNG): let the online plan run there on Claude's search instead of the open loop (Dg-3)?
6. The poor-results threshold: half or more of the judged SearXNG searches.

## Real checks on the workstation (2026-12-10)

Run by the orchestrator after the merges, the workstation on `864ccc1b` at about 08:30 (63a and 63c not in it).

- **A plan ask with kind wishes** (Claude): the plan met all three wishes (fish, a bean or lentil dinner, greens). It **scaled light dishes ×4**, an open question recorded as **f06**: it is probably the 600–800 kcal dinner share at work (see the pool question), not yet confirmed.
- **A Claude run's online search** (63g): found the kale and escarole soups the engines had missed on 2026-12-09, at about $0.012 a search.
- **Not run:** a Local import while the transcription lane runs (never, after the incident); e06; the qwen w03 rerun.

## What's owed

- **The qwen w03 rerun of every case** (the existing ones and z, z3–z13) in a GPU window from the transcription session. It never pauses the lane. No new case has run on a real model.
- **Case x** waits on SearXNG: Brave, DuckDuckGo and Google are down and Bing answers only a query's first word. Rerun when they answer (check `unresponsive_engines`).
- **e06** (63e): whether Ollama reuses the runner after a no-prompt load, with the lane idle.
- **Roger's pick on the `/curator` canvas**: https://claude.ai/artifact/K8rwftosn6Jng9AGD6KbKQ
- **The confirm page**: https://claude.ai/artifact/6UnmU6PvEPkCWH326h9NRV
- **Auto-approve** (F9, Roger's call, not a worker's): none of the night's Sally's picks approved themselves, because "the model did not pick it with a reason" when the fits were exactly the count (no pick step). Goes on the confirm page.
- **The workstation update** to main. The ship runner (#31, `.ship-runner.json`) runs it, and then the Pi deploy, after the next PR it ships with its deploys on; by hand it is `bash scripts/workstation-editor.sh update`.

## Close-out

| PR  | What                                                                                            |
| --- | ----------------------------------------------------------------------------------------------- |
| #23 | 63b: weeknight is a time, either-or is no wish, "You have" matches the food (merged)            |
| #24 | 63a: imports carry the ask's course and ingredient tags, name tidy (merged)                     |
| #25 | 63e: a local load that spills re-decides; the lane guard; say why a local read stopped (merged) |
| #26 | 63f: a plan reads fish twice, a bean dinner and lots of greens (merged)                         |
| #27 | 63d: ingredient musts read real lines; searches that read too little (merged)                   |
| #28 | 63g: a Claude run searches with Claude (merged)                                                 |
| #29 | 63c: varied picks, pan asks, collections and savory kinds (merged)                              |
| #30 | Close-out: this doc and CLAUDE.md                                                               |

- **Reviews.** Every phase had a read-only review before it merged, and each found real issues (63b's weeknight looked for on the ingredient lines; 63d's explainer titles too broad; 63e's model left loaded beside the lane; 63c's ten ways the first cut read too much).
- **CI.** The heavy slot was held by other sessions for most of the night; 63c's and 63g's local typechecks queued 30–45 minutes or never started, so CI (typecheck, the whole vitest suite, the main-checkout-shape build) was their gate.
- **Claude spend:** about $0.012 a search on a Claude plan run, inside the $1 cap; the content round's imports ran on Claude through `/curator`.
- **Real model runs of the new cases:** none yet (see What's owed).

**Confirm page:** https://claude.ai/artifact/6UnmU6PvEPkCWH326h9NRV. The `/curator` canvas awaiting a pick: https://claude.ai/artifact/K8rwftosn6Jng9AGD6KbKQ.

**Roger's steps:** the workstation update, by hand or with the next shipped PR (whose deploy also deploys the Pi); a pick on the canvas; answers on the confirm page.
