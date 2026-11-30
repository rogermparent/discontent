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

## 54c — More of the curator

## Close-out
