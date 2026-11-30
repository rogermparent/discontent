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

## 54b — Plans not overwritten

## 54c — More of the curator

## Close-out
