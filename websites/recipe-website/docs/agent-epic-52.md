# Epic 52 — Follow-through: the curator's follow-up loop, renames that keep links, video embeds, shopping refresh, the curator on Claude

> **This is the durable source of truth for epic 52.** Read it before
> touching the agent loop's input checks (`editor/controller/agent/loop.ts`),
> recipe renames (`updateRecipe` with a new `slug`), the import's video
> choice (`common/util/importRecipeData.ts` `getVideoUrl`), or a shopping
> list's items. The orchestrator updates the roadmap **Status** column and
> the **Now** line; workers add their phase's **Results** and **Traps**
> under their own headings, with decision amendments numbered by phase
> letter (`Da1`, `Db1`…). Background: `agent-epic-51.md` (intents, the case
> runner, curator-drive), `agent-epic-50.md` (shopping layers by item id,
> 50e linked recipes and their per-line marks, the Confirm changes),
> `agent-epic-44.md` (the loop: Ea6 trimming, Ea8 input checks, budgets),
> `agent-epic-31.md` (F32: group items follow renames), `backlog.md`
> (Import — video).

Status vocabulary: ✅ done · 🟡 next / in progress · ⏸️ deferred · ⤴️ superseded · 📝 proposed.

**Now:** 52a and 52b in progress (2026-11-29).

## Context

Roger, 2026-11-29, after epic 51's close: investigate why curator job
`01M8MN48R3R0YM2BCH1KDZ87X9` kept failing and fix it; "definitely fix"
renames that break links (50's Roger to confirm 2); plan the suggested next
steps in order. In the same session, before this epic: the four locked
worktrees of epics 50–51 were removed, the main shopping list was cleared
(66 items, with the nine pending Claude tidy cards), and Roger confirmed
D50c1's suffix form (`whipped-cream-zoebakes`: "seems fine to me").

### The failing job

A follow-up ("Find a recipe for a whole tart and not just the curd, I'd
like a suggested crust and topping for my first attempt.") on Claude
Sonnet 5, free loop, held writes, $1 cap, continuing the online plan run
`01M8MEQ8TW73W4VE49X91W1025`:

- Turn 3 called `recipe_create` with `recipe` as a JSON-encoded **string**
  (a large nested object). `checkInput` answered "input.recipe should be
  object, not string".
- The model sent the same string twice more, then bisected the schema with
  nine `Test Recipe` dry runs (all passed), sent the string a fourth time,
  and stopped at `budget:tokens` (2,000,000 input tokens; 1,956,082 of them
  cache reads) after 16 turns, 137 s and about $0.88 — no answer, no held
  write.
- Every turn re-sent 110–130k tokens: the skill prompt (~80k characters),
  46 tool schemas, and the parent run's transcript (~130k characters,
  mostly six raw `page_inspect` page texts the follow-up never used).

## Roadmap

| Phase | What                                                                                                 | Size    | Branch                       | Status |
| ----- | ---------------------------------------------------------------------------------------------------- | ------- | ---------------------------- | ------ |
| 52a   | The curator's follow-up loop: JSON-string arguments unwrapped, a parent's page text carried as stubs | S       | `agent/52a-agent-args`       | 🟡     |
| 52b   | A recipe rename rewrites the links to it, in one commit                                              | S–M     | `agent/52b-rename-links`     | 🟡     |
| 52c   | Imports keep a page's embed, never a raw video file                                                  | S       | `agent/52c-video-embed`      | 📝     |
| 52d   | Refresh a shopping list from its recipes                                                             | S       | `agent/52d-shopping-refresh` | 📝     |
| 52e   | The curator on Claude beside qwen3.5:9b; the online plan prefers a page over a video                 | M, ≤ $5 | `agent/52e-claude-cases`     | 📝     |
| 52f   | Widening the curator's scope: a proposal and questions for Roger                                     | S       | —                            | 📝     |

## Decisions

- **D1 — Autonomy.** Workers take the conservative, reversible option at a
  real choice and record it under **Roger to confirm**.
- **D2 — No new MCP tool** unless a phase needs one; the 59 / 45 counts in
  `CLAUDE.md`, `.claude/settings.json` and the skill stay.
- **D3 — Never a real model in tests or CI**; real runs go through the
  orchestrator on a scratch clone.

## 52a — The curator's follow-up loop

Scope (the plan): before `checkInput`, unwrap a string argument whose
schema (property, item or `anyOf` branch, at any depth) wants an object or
array and whose text parses to that type; the step log names what was
unwrapped. A string that does not parse stays an error, worded to say
"pass the object itself, not JSON text". A follow-up carries its parent's
already-seen large results (at least untrusted page text) as Ea6 stubs;
measure turn 1's estimated prompt on this job's transcript before and
after. A test from this job. Optional: the token budget weighs cache reads
at their price for a priced model.

## 52b — Renames rewrite the links

Scope: on a slug change, in the same write (one commit), rewrite every
`/recipe/<old-slug>` link (with `#anchor` or `?query`, and the absolute
site form if one is written) in every other recipe — ingredients (50e's
linked lines and marks), steps, notes, description, choice sections — and
in the renamed recipe itself, and repoint shopping-list items' recipe
sources. The result names the recipes rewritten (edit page, MCP
`recipe_update`, CLI `--json`). No redirect for old slugs (a backlog row).

### Decisions (52b)

- **Db1 — Which links count.** `/recipe/<old>` wherever it starts a URL —
  a markdown target, `<…>`, a reference definition, an `href`, or bare in
  prose — with `#anchor`, `?query`, a subpath (`/cook`) or a title kept;
  the slug must end there (`pie` never touches `pie-crust`, `pie2`,
  `pie.html`), and a path inside a longer one (`/uploads/recipe/pie/…`,
  `/en/recipe/pie`) is left alone. Absolute links are rewritten on this
  site's own hosts only: a bare name (`uraninite:3000`, `localhost`), a
  private or loopback address, or a `.local` / `.lan` / `.home.arpa` /
  `.internal` name. `https://example.com/recipe/pie` is that site's pie and
  stays. (The readers, `recipeLinkSlugs`, take any host; the corpus has one
  absolute link, on `uraninite:3000`.) `common/util/recipeLinkRewrite.ts`.
- **Db2 — Where.** Every string field of every recipe (so ingredients and
  50e's linked lines, steps, choice sections, notes, description, and
  whatever a later field adds), groups' and features' prose (descriptions,
  item notes and labels, feature notes) and terms' descriptions — plus a
  term's `pinned` slugs, which no rename followed before. 50e's per-line
  marks live only in the import form, never on disk, so there is nothing
  stored to follow. Pages are not scanned (`pages-collection` is not a
  dependency of `common`); `uses` (47f) store ingredient names, not slugs.
- **Db3 — In the engine, as an edge.** `ReferenceSpec.rewrite(data, old,
new)` (F36) sits beside F32's paths on `recipeContentConfig.referencedBy`:
  on a rename `updateDependents` runs it over the dependent type's data
  files, writes and reprojects each one it changed (index, pagination,
  aggregates — the same pass F32 dependents get) and reports them in
  `dependents`. It follows renames only: a retitle scans nothing, and
  `rebuildIndex` never cascades along it. So every write path — the edit
  form, the API, the CLI, MCP, linked-recipe renames — gets it for free,
  and the renamed recipe's own links follow too (its file already sits at
  the new slug when the pass runs).
- **Db4 — Shopping items through `onRename`.** The lists are not a content
  type, so `updateContent` gained `onRename` (run inside the write's lock,
  after the dependents, before the commit; its paths come back as
  `renamePaths`). The editor's form config and `updateRecipe` both pass
  `repointShoppingRecipe`: every list, saved and deleted ones too, `recipe`
  and `for[].slug`; ids, text and `recipeName` unchanged, so ticks and
  layers by id survive.
- **Db5 — What the result says.** `updateRecipe` on a rename answers
  `previousSlug` and `relinked: {recipes, groups?, terms?, featured?,
shoppingItems?}` (the renamed recipe itself is not in `recipes`); the
  CLI's human output prints a line per kind, `--json` and MCP
  `recipe_update` carry it as is. The edit form lands on
  `/recipe/<new>?renamed=<old>&relinked=a,b&plans=n&terms=n&shopping=n`
  (recipes capped at 20 by name, the rest counted), and the recipe page
  shows a notice above the recipe naming the recipes it rewrote, linked.
  Features are left out of the notice: they always followed silently, and
  a rename that moved only features keeps the bare URL (existing specs pin
  it). The commit message is unchanged (`Update recipe: <new>`).
- **Db6 — A rename's follow-through never fails the rename** (review
  finding 1). By the time `onRename` runs the recipe has moved and its
  dependents are rewritten on disk and in the indexes, so a hook that threw
  used to leave all of it uncommitted (the old URL 404s, a retry under the
  old slug is `not_found`, the tree stays dirty, a batch's "(partial)"
  commit omits the move). Two guards: `repointShoppingRecipe` is
  best-effort — a list it cannot read, or an item it cannot read or write,
  is skipped and said through `RenameContext.warn`, and every item it did
  repoint still lands; and `updateContent` catches a hook that throws
  anyway, commits what the write did without the hook's paths, and reports
  the error. Both come back as `ContentWriteResult.warnings` (and
  `console.warn`); `updateRecipe` appends them to its `warnings` (MCP, CLI,
  API), and the edit form's redirect carries their count (`&skipped=n`), so
  the notice says some shopping-list items still name the old slug. A
  skipped item keeps the old slug — a re-save does not retry it.

### Results (52b)

- **New:** `common/util/recipeLinkRewrite.ts` (`rewriteRecipeLinks`,
  `rewriteRecipeLinksDeep`, `isSiteHost`), `editor/controller/renameFollow.ts`
  (`relinkedOf`, `renameNoticeQuery`, `parseRenameNotice`), the recipe
  page's `RenameNotice.tsx`, `test/renameLinks.test.ts`,
  `playwright/tests/rename-links.spec.ts`.
- **Engine** (`packages/cms/content/`): `ReferenceSpec.rewrite`,
  `findViaRewrite` in `updateDependents` (rename only), the `rebuildIndex`
  cascade skipping `rewrite` edges, `UpdateContentOptions.onRename` and
  `ContentWriteResult.renamePaths`, `EditorContentConfig.onRename`, and
  `ContentSuccessConfig.redirectTo(slug, {result, previousSlug})`. A write
  without these options returns and commits exactly what it did (no new
  keys). F36 row in `incremental-regeneration.md`.
- **Site:** four `rewrite` edges on `recipeContentConfig.referencedBy`
  (recipes, groups, features, terms — `pinned[]` plus links);
  `repointShoppingRecipe` in `curation/shopping.ts` (imported on demand by
  `updateRecipe`, so the CLI's startup does not load the shopping seat);
  `recipes` → `/recipe` and `tag-terms` → `/tags` in
  `RECIPE_DEPENDENT_ITEM_BASE_PATHS`, so the editor revalidates the pages
  of what a rename rewrote; the MCP `recipe_update` description and the
  curator skill (regenerated `skillText.generated.ts`) say what a rename
  rewrites and that the old URL is not redirected. No new tool (59 / 45).
- **Backlog:** "Old recipe slugs redirect to the new one" added (Curation).
- **Measured** (a copy of the real corpus's `recipes/data`, 1,014 recipes,
  workstation under load, deleted afterwards): the scan a rename adds —
  read, parse and rewrite every recipe — 314–356 ms; renaming
  `simple-syrup-acouplecooks` (the most-linked slug) finds 45 recipes with
  45 links, and `simple-syrup` (its prefix) finds 0. 77 recipes hold a
  `/recipe/` link; one is absolute (`http://uraninite:3000`). The real
  repo's rewrite count is 0 until Roger renames something.
- **Review fixes** (one medium, two low, test gaps; no blockers):
  1. A throwing `onRename` left a moved, uncommitted rename → Db6: the
     shopping repoint is best-effort per list and item, and `updateContent`
     commits what the write did if the hook throws anyway, both as
     `warnings` (and `&skipped=n` on the form's notice).
  2. A path inside an external URL's query or after a comma
     (`https://ex.com/x?next=/recipe/pie`) was rewritten → the rewriter takes
     an absolute URL whole (up to whitespace, `<>"'` or the next `](`) and
     rewrites only a site host's `/recipe/<old>` right after the host (Db1).
  3. A stale edit form, saved after a rename, writes the old links back →
     not fixed here (not new: any concurrent edit is lost the same way); a
     backlog row, "A stale edit form undoes a rename's link rewrite".
  4. Tests: the saved list's `for[]` check is no longer vacuous; a deleted
     list's items and a feature with both a target and a prose link follow
     a rename in one commit; an unreadable item is skipped with a warning
     while the rest commit; a throwing hook still commits; the URL-token
     cases; and the e2e puts Kefir on the shopping list first, so the form
     path's `onRename` is covered (the notice counts the items, the API
     shows them repointed).
  - Found by the gates: the repoint's own `readdir` raised the "Dynamic
    filesystem access causes tracing of the whole project" warning (#269)
    → `/*turbopackIgnore: true*/` on its reads; and the e2e expected the
    ingredient link to navigate in place, but markdown links open a new
    tab (`component-library` `Markdown`) → it follows the popup.
- **Gates** (finisher, head after the fixes): `recipe-editor` typecheck
  and export `tsc --noEmit` clean; the affected vitest files
  (`renameLinks`, `references`, `shopping`, `shoppingLists`,
  `shoppingLayers`, `editFormRoundTrip`) 6 files / 160 tests; full vitest
  220 files / 4,646 tests. Playwright in Docker, production:
  `rename-links`, `reference-updates`, `edit` (the regex also took
  `term-edit`), `groups`, `shopping`, `git` — 102 / 103,
  the one failure the new spec's in-place click (fixed above), then
  `rename-links` 1 / 1 with no Turbopack warning. Dev mode (Docker):
  `rename-links` flaky at first — the save's redirect took over 5 s on the
  first try — so it waits 20 s (as `edit-form-frame` waits 15 s), then
  1 / 1. No screenshot moved.
- **Roger to confirm:**
  1. Absolute links on a public host are left alone (Db1) — the readers
     would have counted them as links to this site.
  2. The notice lands on the recipe page the edit form saves to (not the
     edit page, which a save leaves), and omits features (Db5).
  3. A term's `pinned` slugs now follow a rename too (Db2); before, a
     renamed pinned recipe silently dropped off its term's front.

## 52c — Embed over raw file

Scope: `getVideoUrl` prefers a URL on an embeddable host (YouTube, Vimeo)
from `embedUrl`, `url`, `contentUrl`; a raw file or player API URL is not
stored as `video`. No marker, no downloads, no migration of the existing
links — the rest of the video note stays on hold in `backlog.md`.

## 52d — Refresh a shopping list

Scope: "Refresh from the recipes" on `/shopping` (and CLI, API) re-reads
each recipe-sourced item from its recipe at its scale, keeping item ids
where the line still exists so ticks and layer ops survive; a line gone
from its recipe drops its item; one commit; a report of what changed.

## 52e — The curator on Claude

Scope: cases e–i, 3× each, Claude Sonnet 5 beside qwen3.5:9b on a scratch
clone, stopping at $5; a table of pass rate, turns, seconds and dollars.
Then the online plan prefers the same dish's web page over a video, with a
case.

## 52f — Widening the curator's scope

Scope: after 52e, a confirm page for Roger (x02, 2026-11-28: "I'll
probably ask to be more liberal with the curator once it's more proven
out") with the evidence and options. Nothing widens until he picks.

## Close-out
