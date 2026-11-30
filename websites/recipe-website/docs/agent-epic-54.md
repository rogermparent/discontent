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

## Close-out
