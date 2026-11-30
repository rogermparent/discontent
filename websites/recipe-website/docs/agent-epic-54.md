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

**Now:** 54a and 54b in progress (2026-11-30).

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

| Phase | What                                                                                              | Size | Branch                   | Status |
| ----- | ------------------------------------------------------------------------------------------------- | ---- | ------------------------ | ------ |
| 54a   | Taken slugs: an explicit "Import as …" offer by default; the proactive suffix an advanced setting | S    | `agent/54a-slug-offer`   | 🟡     |
| 54b   | The open loop can't replace an existing meal plan's items                                         | S    | `agent/54b-no-overwrite` | 🟡     |
| 54c   | The homepage strip, the pantry and the shopping list through `/curator`                           | M    | `agent/54c-curator-more` | 📝     |

## Decisions

- **D1 — Autonomy** as in epics 52–53.
- **D2 — No new MCP tool**; the MCP server's 59 / 45 counts stay. 54b
  changes only the in-editor agent's grant.
- **D3 — Never a real model in tests or CI**; w03 reruns follow merges.

## 54a — Taken slugs offered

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
5. Dc7: a recipe already on the shopping list isn't added again unless the
   ask says "again", "another" or "more".
6. Dc1: the intent row's three new names — "Feature on the homepage",
   "What's on hand", "Shopping list".

## Close-out
