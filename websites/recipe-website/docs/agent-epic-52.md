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

**Now:** 52a–52e merged 2026-11-29 (main `86dce83c`); 52f is a confirm page awaiting Roger's picks (see the Close-out). Nothing widens until he answers.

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

| Phase | What                                                                                                 | Size    | Branch                       | Status  |
| ----- | ---------------------------------------------------------------------------------------------------- | ------- | ---------------------------- | ------- |
| 52a   | The curator's follow-up loop: JSON-string arguments unwrapped, a parent's page text carried as stubs | S       | `agent/52a-agent-args`       | ✅ #381 |
| 52b   | A recipe rename rewrites the links to it, in one commit                                              | S–M     | `agent/52b-rename-links`     | ✅ #383 |
| 52c   | Imports keep a page's embed, never a raw video file                                                  | S       | `agent/52c-video-embed`      | ✅ #382 |
| 52d   | Refresh a shopping list from its recipes                                                             | S       | `agent/52d-shopping-refresh` | ✅ #385 |
| 52e   | The curator on Claude beside qwen3.5:9b; the online plan prefers a page over a video                 | M, ≤ $5 | `agent/52e-claude-cases`     | ✅ #384 |
| 52f   | Widening the curator's scope: a proposal and questions for Roger                                     | S       | —                            | 🟡      |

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

### Results (52a)

**JSON-text arguments** (`controller/agent/loop.ts`). `coerceInput(schema,
input)` runs in `runToolCall` before `checkInput`. It walks the schema the
way `checkInput` does: properties, `items`, and `anyOf` / `oneOf` branches,
at any depth. A string where the schema wants an object or an array, whose
trimmed text starts with `{` or `[` and `JSON.parse`s to a type the schema
takes, is replaced by the parsed value. The tool runs on the unwrapped
input, and so do the write summary (44d) and the held preview (48b). The
tool's step end line carries `coerced: ["recipe"]` (paths relative to the
input: `sections[0].lines`, `spec`). The call in the transcript stays as
the model sent it. A string is left alone where the schema takes a string:
a `type` list with `string`, or an `anyOf` / `oneOf` with a string branch.
So is text that does not parse, and a parse of the wrong kind (an object
where an array belongs). Then `checkInput` answers, now worded "input.recipe
should be object, not string — pass the object itself, not JSON text" (or
"the array itself"). The wording only changes for a string where an object
or array belongs. Every other mismatch reads as before.

**A held write sent as JSON text** (found while building this; this job was
a held run). The review (48b) applies a held call from the transcript's
call input: the model's string. Saving a held `recipe_create` like this
job's would have failed at the tool's own parse. So the tool result message
now keeps the paths the loop unwrapped (`coerced`, never sent to the model).
`heldCalls` unwraps the same paths (`unwrapPaths` in `held.ts`, pure and
browser-safe). The review's phrase, its rows and Save then all see the
object that ran.

**A follow-up's page text as stubs** (`stubCarried` in `loop.ts`, applied
in `runAgentJob` when `continues` is set). Every carried result of
`page_inspect`, `page_inspect_list` or `web_fetch` longer than
`CARRY_STUB_MIN_CHARS` (2,000) is marked `trimmed`. The model is sent
Ea6's stub ("[page_inspect result trimmed to save context (N characters);
call the tool again if you still need it]"). The calls stay, so the URLs
read are still in view. The transcript is unchanged: the follow-up copies
the earlier one whole (Ec3), and history messages are never re-emitted. The
job log gets an `agent.carry` note (`stubbed`, `chars`). Other results stay
whole: `web_search` rows (~3k characters each), `recipe_search`, and a held
`recipe_import`'s dry run (what a follow-up about that import needs).

**Measured** on the real parent transcript `01M8MEQ8TW73W4VE49X91W1025`
(22 messages, a copy in scratch; Claude toolset: 46 tools, hold on,
`estimateTokens`, no model call). The ask is the follow-up's own.

| Turn 1, estimated tokens     | Before | After  |
| ---------------------------- | ------ | ------ |
| System prompt (74,477 chars) | 25,070 | 25,070 |
| Tool schemas (46)            | 18,100 | 18,100 |
| Carried history              | 39,094 | 6,124  |
| **Total**                    | 82,302 | 49,332 |

Six `page_inspect` results (99,270 characters) became stubs, and turn 1
fell by 40%. For scale, the real run's turn 1 was 109,406 Claude tokens
(cache write), so in Claude's tokens the same cut is about 44k a turn,
every turn. Most of what is left is the system prompt and the tool
schemas. Those are out of 52a's scope; see Da2.

**Decisions**

- **Da1 — The token budget stays a raw count** (the optional item, not
  done). At 0.1× for cache reads, 2M weighted tokens of a Sonnet run cost
  far more than the $1 cap, so for a priced run the token budget would
  never bind before the cost cap. Today it is a second guard: it stopped
  this job at $0.88. With JSON-text arguments unwrapped and page text
  stubbed, that loop should not recur. The cost cap (46d) remains the guard
  that matters for priced runs.
- **Da2 — The skill prompt's size is left alone.** At 74k characters
  (~25k estimated tokens) it is now the biggest share of each turn.
  Condensing it for Claude, as 44e did for qwen, is a separate change with
  its own risk to curation quality. Noted for 52e's measurements, not done
  here.
- **Da3 — Unwrapped only when the text parses to a type the schema takes.**
  A schema that also takes a string keeps the string, even when it parses.
  No partial repair is tried (a cut-off JSON string stays an error).

**Gates** (host, through the heavy slot):

- `pnpm --filter recipe-editor typecheck`: clean, before and after the
  held-write change.
- `pnpm --filter recipe-website exec tsc --noEmit`: clean.
- `pnpm exec vitest run`: 4,638 / 4,639 passed. The one failure was
  `siteWrites.test.ts` › "git_status and pending index refreshes", a
  5,000 ms timeout under machine load (the tests took 1,354 s in total). It
  is not code 52a touches.
- Rerun after the held-write change: `siteWrites`, `curatorHeld`,
  `agentLoop`, `agentJobs`, `curatorIntents` and `curatorReviewRoute`, 137 /
  137 passed. The `siteWrites` test passed on this run.

Playwright: not run. No UI changed. The loop's new behaviour is covered by
the vitest tests below, and the `/curator` page reads the same transcript
and step lines as before.

**Tests:** `test/agentLoop.test.ts` adds `coerceInput (52a)`: unwrapping a
top-level property; depth (an item, a nested property, an `anyOf` branch);
string branches, a `type` list with string, unparsable text and a
wrong-kind parse left alone, with the new wording; a stand-in model that
sends `recipe` as JSON text once, after which the tool runs on the object,
the step says `coerced: ["recipe"]`, and the loop ends on turn 2; a
cut-off JSON string answered with the new error. It also adds
`stubCarried (52a)` (which results become stubs, and a follow-up's first
request is smaller by the page). `test/agentJobs.test.ts` adds two job-level
tests over the stubbed Claude API: `recipe_create` with `recipe` as JSON
text creates the recipe in two turns, and the job log's step carries
`coerced`; and a follow-up of a run that read a long page sends the stub,
not the page, while its transcript holds the page whole and logs
`agent.carry`. `test/curatorHeld.test.ts` adds a held run whose create came
as JSON text: the held call's input is the object, the result message keeps
`coerced`, and Save creates the recipe. It also adds `unwrapPaths` (nested
paths, a missing path, a root string, an outer path before an inner one).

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

### After 52b — former slugs and redirects (2026-12-20)

52b rewrote every link it could find, but the old URL itself 404'd:
bookmarks, shared links, search engines and the export's readers had
nothing to follow. Roger's call after slug refs (#97): slugs stay
backwards compatible. Built on the engine so every rename path — the edit
forms, the JSON API, the CLI, MCP `recipe_update` / `group_update`, the
curator and 52b's own rewrite — is covered by one change.

Decisions:

- **Engine-owned `formerSlugs`** (`ContentTypeConfig.formerSlugs: true`
  on recipes and groups; `packages/cms/content/formerSlugs.ts`). The form
  rebuilds a record from its fields and would drop any field it does not
  render, so `updateContent` carries the stored list itself and ignores
  what a caller sends; the curation schemas are strict, so a patch cannot
  name it either. A rename appends the slug left (deduped) and drops the
  slug landed on: `a → b → c` stores `["a", "b"]` (every old URL one hop
  away), and `c → a` stores `["b", "c"]`. A create (an import, a copy, an
  overwrite) stores none.
- **The lookup is an aggregate** (`former-slugs`, former → current),
  appended by `aggregatesOf` like a taxonomy's: every write keeps it in
  step, `rebuildIndex` and the fixture script re-derive it, readers get a
  cache tag (`createCachedAggregateRead`), and it needs the index value to
  carry `formerSlugs` — hence recipe `indexVersion` "4" and group "2"
  (each editor reindexes once at start). A live slug always wins over a
  former one; two items claiming one (only a merge can) leaves it with the
  older.
- **Editor pages: `permanentRedirect` (308)** in the page and its
  `generateMetadata` (either may run first). No `loading.tsx` wraps these
  routes, so the redirect is a real 308, not the streamed meta tag the Next
  16.5 docs warn of. `/recipe/<old>/edit` and `/group/<old>/edit` follow too,
  and the query string is kept (`?pick=`, `?mode=cook`).
- **JSON API: 308, not a `redirectedFrom` field.** The recipe GET's body is
  the bare record and its shape is load-bearing (the featured picker);
  every HTTP client already follows a 308. Only GETs: a write to an old
  slug stays `not_found`, so nothing is written somewhere unnamed.
- **Export: a page at each former slug** (`generateStaticParams` adds them;
  `MovedPage`): meta refresh 0, `<link rel="canonical">`, a
  `location.replace` for in-app navigation, a plain link, `noindex`. The
  export is a static `output: "export"` site deployed by Netlify, which has
  `_headers` but no `_redirects`; a static page works on any host and
  Netlify serves a file before its redirect rules anyway, so no
  `_redirects` file was added.
- **Reuse guard.** A create or rename onto another item's former slug is
  `FormerSlugConflictError`, a `SlugConflictError`, so every surface already
  answers it (`slug_conflict`, exit 2, the form's Overwrite); the message
  names the owner (`recipes` / `groups` in the error object). Confirmed by
  `reuseFormerSlug` (MCP args on the four create/update tools, HTTP
  `?reuseFormerSlug=1`, CLI `--reuse-former-slug`, the recipe form's
  Overwrite — labelled "Take the slug", it deletes nothing — and the group
  form's box, since that form has no Overwrite). The slug comes off the
  owner's list in the same write and commit. A dry run reports
  `formerSlugOf`.

- **Imports never take a former slug.** `slugIsTaken` (every import's
  free-slug check) and `placeLinkedSlug` count a former slug as taken, by
  the recipe renamed away from it (`slugHolder`). So linked imports,
  `/import/batch`, the curator's held imports and their apply take e06's
  `<slug>-<site>` / 54a's "taken by …" offer, naming that recipe; the same
  page renamed is found as `existing`; a picked import or a roundup row
  fails as for a live slug; a copy's `-2`, `-3`… skips one. An
  `--overwrite` onto a former slug is refused _before_ its delete commits.
- **Neither 308 is cached.** The API's says `Cache-Control: no-store`; the
  pages are force-dynamic, so Next marks theirs uncacheable. A former slug
  can come back (`a → b → a`, or a reuse), and a cached `/a → /b` beside
  the server's `/b → /a` would loop.
- **The CLI's two backends read a former slug alike**: `not_found`, as a
  write to it is, naming the slug it was renamed to (`movedNotFound`). The
  HTTP backend follows the API's 308 and checks where it landed; before,
  it answered the moved record under the old slug while the local one said
  `not_found`. A read that found the moved recipe would hand its caller
  (term_assign's held preview, `retag`, `scaling-apply`) a slug every
  write refuses.
- **The curator loop never sees `reuseFormerSlug`**: it is left out of the
  four tools' schemas the model reads, and refused if sent. A person
  decides whether a slug's old links move.

Close-out notes:

- **An overwrite or re-import drops the recipe's former slugs, by design.**
  It is a create (delete, then create), and a create stores none: the old
  links stop redirecting. A rename is what keeps them.
- **Deploy before renaming.** A process on code from before this change —
  a stale MCP stdio server, the Pi on an older image, a workstation not yet
  updated — writes a record from its own schema and drops `formerSlugs` on
  any save. Update the workstation, deploy the Pi and restart MCP servers
  before relying on the redirects.

Not done: bookmarks (68's Db1) could now follow a rename exactly instead of
by date.

## 52c — Embed over raw file

Scope: `getVideoUrl` prefers a URL on an embeddable host (YouTube, Vimeo)
from `embedUrl`, `url`, `contentUrl`; a raw file or player API URL is not
stored as `video`. No marker, no downloads, no migration of the existing
links — the rest of the video note stays on hold in `backlog.md`.

### Results

- **`isEmbeddableVideoUrl`** (`common/util/videoUrl.ts`, beside the host
  checks it reuses): a YouTube video (any URL `youTubeVideoId` reads —
  `youtube.com`, `m.`, `youtu.be`, `youtube-nocookie.com`, `/watch`,
  `/shorts/`, `/embed/`, `/live/`) or a Vimeo video (`isVimeoUrl` plus a
  numeric segment: `vimeo.com/<id>`, `player.vimeo.com/video/<id>`,
  `vimeo.com/channels/…/<id>`). Never a file: a path ending `.mp4`, `.m4v`,
  `.mov`, `.webm`, `.ogg`/`.ogv`, `.m3u8`, `.mpd`, `.ts`, nor Vimeo's
  `progressive_redirect/…` and `external/…` file links. http(s) only; the
  anchored host match (46a) keeps `vimeo.com.attacker.example` out. These
  are the two players the recipe page's `VideoPlayer` (react-player 3)
  embeds and whose start parameters `videoStartSeconds` reads.
- **`getVideoUrl`** (`common/util/importRecipeData.ts`) now walks the
  JSON-LD `video` value — a string, a VideoObject, or an array of either,
  in order — collecting `embedUrl`, `url`, `contentUrl` per object
  (relative and protocol-relative URLs resolved against the page) and
  stores the **first embeddable** one, or no `video` at all. Before, it
  took `contentUrl || embedUrl || url` from one object, which is how 41
  recipes came to hotlink a jwplatform / Mediavine / Cloudinary / Food
  Network playback file.
- **Every other import path** checked: `mapRecipePage` is the only reader
  of a page's VideoObject, and `mapRecipeNodes` (38c's several-recipe
  pages), the LLM path (`importWithLlm`'s `mapped`), `inspect` drafts and
  `importAndCreate` all take its `videoImportUrl`. The extractor
  (`extractRecipe.ts`) sets `videoImportUrl` only to the input URL itself
  when that is a video page (`isVideoUrl`), as do `importRecipeData`'s
  video short-circuit, `ytdlpToRecipe` and `videoFollow`'s `withVideo` —
  all a video page's own URL, kept as before. The SEO fallback sets no
  video. A typed `videoUrl` (form, CLI `--video`, MCP) and an uploaded
  file are untouched.
- **No marker, no download, no migration**: the 41 existing raw links stay
  until the on-hold backlog row (now marked "new imports stopped in 52c")
  is picked up.
- **Dc1 — the embed field first, as written.** A VideoObject with a
  YouTube `embedUrl` and a YouTube `contentUrl` now stores the embed form
  (katsudon's fixture: `youtube.com/embed/lfK15ESkoUU?feature=oembed`
  instead of `watch?v=lfK15ESkoUU`). Both play and key alike
  (`youTubeSourceKey`), so no normalising to `watch?v=`.
- **Dc2 — an `@id` reference is not followed.** A Recipe whose `video` is
  only `{"@id": "…#video"}` stores no video (as before: the old code read
  no URL from it either). Following it needs `parseRecipePage` to hand out
  its `byId` map; reopen if a real page loses a YouTube embed that way.
- **Tests** (`test/videoEmbed.test.ts`, 32): the host check on 9 embeddable
  and 15 refused URLs (jwplatform mp4/m3u8/player, Mediavine, Cloudinary,
  Food Network's playback API, Vimeo's file links, channels, lookalike
  hosts), and through `parseRecipePage` + `mapRecipePage`: jwplatform mp4
  `contentUrl` + YouTube `embedUrl` → the YouTube embed; Mediavine /
  Cloudinary / jwplatform / playback-API only → none; a Vimeo `url` over
  its `progressive_redirect` file; a YouTube `contentUrl` alone (and a bare
  `youtu.be` string) kept; an array of VideoObjects read in order past a
  raw one; a Yoast `@graph` with a protocol-relative nocookie embed; and the
  video-URL path keeping a Dailymotion page's own URL.
- No `specVersions` pin covers these modules, and no import fixture
  changes; the Playwright fixtures' videos are YouTube (`youtube-recipe`,
  `blackstone-nachos`, `katsudon`) except `pork-carnitas` (a jwplatform
  mp4, which now imports with no video — no spec asserted it).

**Gates** (2026-11-29, heavy slot): `recipe-editor` typecheck clean;
`recipe-website` `tsc --noEmit` clean; `vitest run` 220 files / 4,660
tests passed. Playwright: `youtube-video.spec` (the spec that imports a
JSON-LD video, `youtube-recipe.html`'s YouTube `contentUrl`) in Docker,
production build — 10 passed (2.3 min).

## 52d — Refresh a shopping list

Scope: "Refresh from the recipes" on `/shopping` (and CLI, API) re-reads
each recipe-sourced item from its recipe at its scale, keeping item ids
where the line still exists so ticks and layer ops survive; a line gone
from its recipe drops its item; one commit; a report of what changed.

### Decisions (52d)

- **Dd1 — How an item finds its line.** An item stores `recipe`, `line`
  (its index in the ingredient list it was written in: the recipe's, or for
  a sub-recipe line the last `for` step's), the text at 1×, `scale` and
  `for[]` — no line id. Position alone is unsafe (a line inserted above
  would move "1 cup butterm" onto the eggs), so each stored (position,
  text) is matched against the recipe's lines now — every alternative's,
  since the list holds whichever option was picked: (1) same position,
  same text (case and spacing aside); (2) the same text elsewhere, nearest
  first — moved; (3) the line where it should be now (the stored position
  shifted as its nearest found neighbour's was, then the stored position
  itself) when it names the same ingredient — edited; (4) else gone.
  "The same ingredient" compares the two lines' ingredient names
  (`shoppingNameOf`'s key, the amount left out; an unparsed line's whole
  folded text), never the whole lines: the same key ("1 cup sugar" → "3/4
  cup sugar"), a name the other ends with, a word put in front ("1 cup
  syrup" → "1 cup maple syrup", "1/2 cup water" → "1/2 cup hot water"), or
  character-pair Dice over the names ≥ 0.75 ("butterm" → "buttermilk"
  0.80). Whole-line Dice (the first cut, ≥ 0.6) let a shared amount carry
  it: deleting "1/2 teaspoon ground cinnamon" rewrote it into "1/2 teaspoon
  ground nutmeg" sliding up into its place (0.73), and "2 cups chicken
  broth" → "2 cups chicken thighs" (0.77), "1/2 teaspoon salt" → "1/2
  teaspoon pepper" (0.71) read as edits. Over names those are 0, 0.67
  ("chicken broth" / "chicken thigh") and 0: gone. A recipe line takes one old line, except two lots of one position
  (added before and after an edit) share it. An item with no `line` is
  matched by name alone: the line whose name is most alike, if it names
  the same ingredient. `common/util/shoppingRefresh.ts`
  (`matchStoredLines`, `sameIngredient`).
- **Dd2 — What is rewritten, what stays.** Rewritten: `text`, `line`,
  `optional` (the line's, or its path's linking lines all optional, as an
  add works it out), `recipeName` and each `for[].name`. Kept: the id (so
  ticks, layers by id, on-hand `need`, a store pin stay), `scale`, `via`,
  `for[].slug` and `for[].called`. The scale is not re-derived for a
  sub-recipe line whose batch count changed ("1 batch" → "2 batches"): the
  item stores only the product of the two, so the old count is unknown.
- **Dd3 — Sub-recipe paths.** An item with `for: [A, B]` from recipe R is
  still on its path when R has an ingredient line linking A and A one
  linking B (any `/recipe/<slug>` link, not only the shape an add expands);
  otherwise its line is gone. A recipe on the path that no longer exists
  counts as missing: its items stay as they were, reported under that slug.
- **Dd4 — Drops, layers, OR lines.** A gone line's item is removed, and a
  layer left with no items goes in the same commit (50a's Da4, as Clear
  does). An `OR:` line is matched on its own like any line; it is not
  dropped with its parent.
- **Dd5 — No MCP tool (D2).** No existing shopping tool fits: `shopping_get`
  is a pre-approved read, and a write option on `shopping_check` would hide
  a list-wide rewrite behind "tick". The curator keeps `shopping_*` as it
  was (59 / 45); the CLI and API carry refresh.
- **Dd6 — The hint is a dry run after hydration, not in the render.** The
  dry run reads each recipe on the list (and its sub-recipes) and parses
  their lines — no index needed, nothing written. Measured on a copy of the
  real corpus (20 recipes, 198 items, a spread of every 37th recipe; the
  workstation at load average ~36): 58–110 ms, of which the recipe reads
  are 3–7 ms and `recipeLines` 22–35 ms. Too much to add to every render
  of `/shopping`, so the page renders as before and, once hydrated, asks
  the same server action with `dryRun` once; the hint appears when it
  answers. A failure, or a write that lands first, shows no hint.

### Results (52d)

- **New:** `common/util/shoppingRefresh.ts` (`planShoppingRefresh`,
  `matchStoredLines`, `sameIngredient`, `refreshSummary`), the seat's
  `refreshShopping` (`curation/shopping.ts`, `ShoppingRefreshSchema`), the
  server action `refreshShoppingList`, `GET`/`POST /api/shopping/refresh`
  (`?list=`; GET is the dry run, read scope), CLI `pnpm recipes shopping
refresh [--dry-run] [--list <id|name>] [--json]` (both backends; a dry
  run needs no git identity), the page's `RefreshFromRecipes`
  (`common/components/ShoppingPage/Refresh.tsx`) at the foot of What's on
  it, `test/shoppingRefresh.test.ts`,
  `playwright/tests/shopping-refresh.spec.ts`.
- **The write:** one `withWriteLock` scope, refused mid-merge and on a
  deleted list, the items written atomically through `applyItems` (the
  "(partial)" and restore rules of 35c), one commit "Refresh shopping list:
  2 lines updated, 1 gone" (a saved list's names it), none when nothing
  changed. A line whose only change is its position or a recipe's new name
  is rewritten too, but counted as updated only when its words changed.
- **The report:** `summary` ("N lines updated, M gone[, K recipes
  missing]"), `updated` [{id, recipe, from, to}], `removed` [{id, recipe,
  text}], `missing` [{recipe, name?, ids}], `rewritten`, `removedLayers`,
  `sourced`. The page's notice says it and lists each updated line "Updated:
  from → to", the gone lines and missing recipes; the CLI prints a line
  each and "Lines new in the recipes are not added."; `--json` is the
  object. The page flushes waiting ticks first and forgets the held ticks
  of dropped lines.
- **The page:** "Refresh from the recipes" (outline `Button`, `RefreshCw`)
  under What's on it, with a line saying ticks and changes stay and new
  lines are not added; the quiet hint ("Some lines changed in their recipes
  since they were added.") shows when the after-hydration dry run (Dd6)
  found any, and goes once a refresh answers.
- **Confirm before drops (review fix).** A click on Refresh runs the dry
  run first. When it would drop lines, nothing is written: an in-page
  question appears under the button ("1 line will leave the list: its
  recipe no longer has it." / "N lines will leave the list: …", the lines
  listed), a `role="group"` labelled by the question and described by the
  list, with "Refresh and remove it/them" (destructive) and Cancel (ghost);
  focus moves to Cancel, as 39c's "Remove these" does, and back to the
  Refresh button once answered and the refresh (if any) is done. The
  question is not a live region — focus carries it; the done notice stays
  the one `role="status"`. A refresh with no drops is one click, as
  before. No `window.confirm`. (The real refresh re-plans: a write landing
  between the question and the yes can change what it drops; the notice
  names what it did.)
- **Review fixes** (after 4a7e2cc8): the matcher compares names (Dd1, the
  blocker: cinnamon → nutmeg on a deleted line, spelled-out units), the
  notice names updates from → to, and the confirm above.
  `test/shoppingRefresh.test.ts` gains the subset-list deletion case
  (flour, cinnamon, salt on the list; cinnamon deleted, nutmeg slides up →
  gone), broth → thighs and salt → pepper gone, the no-position fallback
  not taking nutmeg for cinnamon, and `sameIngredient` with spelled-out
  units both ways. The e2e now asks first (the eggs), checks Cancel writes
  nothing and keeps focus, then "Refresh and remove it", the "Updated: 2
  tablespoons sugar → 3 tablespoons sugar" line, axe on the question; and a
  second test: a refresh that drops nothing is one click.
- **Known edges, recorded (review finding 4, no fix).** Step 2 (same text
  elsewhere, nearest first) can hop into another alternative's identical
  line, or swap two identical "1 egg" lines between their items — the same
  words either way, so harmless. An `OR:` line kept after its parent line
  was dropped (Dd4 matches it on its own) then reads as an alternative of
  whatever row sits above it. A layer `amount` or `rename` op by id keeps
  overriding a refreshed line, so the row is counted "updated" but reads
  the same on the page until the layer is removed. `merges` keyed by the
  old name key go dormant when a refresh changes the name (harmless: the
  rows simply stop merging under it).
- **Gates** (after the review fixes): `recipe-editor` typecheck and export
  `tsc --noEmit` clean; `test/shoppingRefresh.test.ts` 13/13, the 16
  shopping test files 321/321 (before the last four `sameIngredient`
  assertions), full vitest 222 files / 4,702 tests. Playwright in Docker,
  production: `shopping-refresh`, `shopping`, `shopping-layers`,
  `shopping-lists`, `shopping-modes`, `shopping-merge` 45/46 — the one
  failure `shopping-modes`' at-home view snapshot, moved by the new
  Refresh block (+111 px, nothing else); regenerated in Docker
  (`shopping-plan-e2e.png`, its own commit; opened and checked), then
  `shopping-modes` 15/15. The new spec once in dev mode (Docker): 2/2.
  (At head 4a7e2cc8, before the review: typecheck and tsc clean, the
  refresh tests 10/10, full vitest 222 / 4,699.)
- **Roger to confirm:**
  1. How alike an edited line must read to count as the same line (Dd1):
     its ingredient name only, never the amount — the same name, a word
     put in front ("syrup" → "maple syrup"), or names ≥ 0.75 alike
     ("butterm" → "buttermilk"). "1/2 teaspoon salt" → "1/2 teaspoon
     pepper" and "2 cups chicken broth" → "2 cups chicken thighs" are other
     lines (gone). Words put in front stay edits ("1 cup chocolate chips"
     → "1 cup semi-sweet chocolate chips", "olive oil" → "extra-virgin
     olive oil"), and so do synonyms the name keys already join ("chicken
     broth" → "chicken stock"). The cost: a transposed-letter typo fix
     ("1 cup mlik" → "1 cup milk", names 0) reads as gone — the confirm
     names it before it leaves.
  2. A replaced line ("2 eggs" → "½ cup applesauce" in the same place) is
     dropped as gone, and the applesauce is not added (new lines never
     are) — rather than rewritten in place.
  3. A sub-recipe line keeps its scale when the batch count linking it
     changes ("1 batch" → "2 batches"): the item stores only the product,
     so the old count is unknown (Dd2). Remove and re-add the recipe to
     pick up the new count.
  4. Refresh asks first, in the page, when it would drop lines (named,
     "Refresh and remove them" / Cancel); with no drops it is one click.
     The CLI and API do not ask (`--dry-run` / `GET` show the drops), and
     `git_revert` of the one commit undoes a refresh.

## 52e — The curator on Claude

Scope: cases e–i, 3× each, Claude Sonnet 5 beside qwen3.5:9b on a scratch
clone, stopping at $5; a table of pass rate, turns, seconds and dollars.
Then the online plan prefers the same dish's web page over a video, with a
case.

### Results (52e)

#### How the runs were made

- **The runner.** 51a's `scripts/agent-measure.ts` has no Claude switch:
  `--model` sets `RECIPE_LLM_MODEL`, and the API comes from the
  environment. So the runs used the Pi's shape, as 46k did:
  `RECIPE_LLM_API=anthropic`, `RECIPE_LLM_API_KEY` set from `editor/.env`'s
  `RECIPE_LLM_CLAUDE_API_KEY` (read by name, never printed),
  `RECIPE_LLM_URL=https://api.anthropic.com`, `--model claude-sonnet-5`,
  `--intent auto`, `RECIPE_SEARCH_URL` set to SearXNG. With the API set to
  anthropic, every model call in a run goes to Claude: the plan's reads,
  the judge, and an import's extractor. **No local model was called.**
  Every `llm.*` step in the job logs names `claude-sonnet-5`, and no log
  mentions Ollama or qwen.
- **The corpus.** A scratch clone of the content repo, checked out at
  `e9f34a56`, the commit epic 51's qwen3.5:9b runs used, so the two models
  read the same 1,007 recipes. The harness reindexes it and resets it
  between runs. A first e run at today's HEAD (`537bca11`, 1,014 recipes)
  held 1 of 3. Roger now has more pulled pork, and four of the web's top
  pages read as "close to yours".
- **Polite scraping.** Every run was sequential. The machine-wide per-site
  slot (37b) kept requests to one host 15 s apart across runs. One 403
  retry, then the host is dropped: `howtobbqright.com` was dropped on every
  run.
- **Cost.** Each run's `costEstimateUsd` was added to a running total, and
  the next run would not start once that total passed $4.50. **Spent: $2.00
  in all** ($2.0045), across 45 runs.

#### The table (Claude Sonnet 5, cases e–i, 3 runs each, on `origin/main` 4cabeb02)

qwen3.5:9b's numbers are epic 51's (scratch clone `e9f34a56`,
`--intent auto`): `tmp/51/51b/qwen3.5-9b-2.jsonl` for e, g and h, and
`tmp/51/case-i/runs.jsonl` for f and i after Db18. Seconds are wall time,
min–max (median). "Turns" counts model calls. A plan's turns are its
schema-bound reads and judge calls.

| Case                | Model           | Pass  | Turns | Tool calls | Seconds    | $ per run | $ for 3 |
| ------------------- | --------------- | ----- | ----- | ---------- | ---------- | --------- | ------- |
| e (pulled pork)     | qwen3.5:9b      | 3 / 3 | 1     | 11–12      | 54–85 (60) | 0         | 0       |
| e                   | claude-sonnet-5 | 2 / 3 | 1     | 10–13      | 38–87 (58) | 0.0012    | 0.0036  |
| f (frother)         | qwen3.5:9b      | 3 / 3 | 5     | 6          | 46–77 (48) | 0         | 0       |
| f                   | claude-sonnet-5 | 3 / 3 | 5     | 7–8        | 19–23 (21) | 0.067     | 0.20    |
| i (frother, strict) | qwen3.5:9b      | 3 / 3 | 5     | 6          | 47–54 (50) | 0         | 0       |
| i                   | claude-sonnet-5 | 3 / 3 | 5     | 8          | 19–21 (20) | 0.067     | 0.20    |
| g (Thanksgiving)    | qwen3.5:9b      | 3 / 3 | 3     | 2          | 30–41 (30) | 0         | 0       |
| g                   | claude-sonnet-5 | 3 / 3 | 3     | 2          | 13–17 (14) | 0.041     | 0.12    |
| h (Christmas)       | qwen3.5:9b      | 3 / 3 | 5     | 2          | 50–67 (51) | 0         | 0       |
| h                   | claude-sonnet-5 | 3 / 3 | 5     | 2          | 20–23 (21) | 0.070     | 0.21    |
| **total**           | claude-sonnet-5 | 14/15 |       |            |            |           | 0.74    |

- **e's miss** (run 3) is the one this phase fixes. The plan held 2 of 3,
  and one of the 2 was a YouTube video. Run 2 passed, but also with a video
  as its third import. Run 1 at HEAD held only a video. In all three, the
  pages fell short because of close names and sites that refused, so the
  Db12 fallback read the video.
- **A miss only Claude made** (fixed here, De2). Claude's read of "3
  pulled pork recipes I don't already have" put the ask's framing into the
  constraints every time: "not already have", "not already in my
  collection". The plan adds constraints to the query, so the web was
  searched for "pulled pork recipe not already have", and the open-web
  results were mostly roundups. qwen3.5:9b answered `[]`.
- **f and i:** Claude's fits were the London fog, both hot chocolates, the
  eggnog latte and the pumpkin spice latte. Its maybes were champurrado
  and Tom and Jerry. The slow-cooker chocolate and the panna cotta were
  never fits.
- **g:** the tart at 2 servings, plus a different judged side in each run:
  cornbread, make-ahead mashed potatoes, roasted Brussels sprouts.
- **h:** the pernil at ×3/4, eggnog pancakes and cranberry blondies. In
  run 3 Claude read "the pernil for 6" as that dish's servings alone, so
  the breakfast and the dessert stayed unscaled. The scorer passes it, and
  the ask can be read either way (Roger to confirm 2).

#### The open loop on Claude, once each (no intent; `INTENT=none`)

The plans pass because code does the work. The model only reads the ask,
judges and picks. To see what Claude does on its own, each case was run
once on the open loop: the full skill prompt and the 46 tools, as
`/curator` runs an "any" ask.

| Case | Pass  | Turns | Calls | Seconds | $    | What it did                                                                                                                                                                                                                                                                         |
| ---- | ----- | ----- | ----- | ------- | ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| e    | 0 / 1 | 9     | 16    | 152     | 0.79 | Held three good, different recipes (Kalua pork, slow-cooker sandwiches, Instant Pot), cited and tagged. It read each page with `page_inspect` and held a `recipe_create` instead of a `recipe_import`. The scorer counts imports only, so this scores 0. Read by eye, it is a pass. |
| f    | 0 / 1 | 3     | 3     | 13      | 0.06 | Searched for the word "frother" and named only the eggnog latte and the London fog. This is Db16's miss: matching the tool's name, not what suits it.                                                                                                                               |
| i    | 0 / 1 | 3     | 3     | 12      | 0.06 | The same as f.                                                                                                                                                                                                                                                                      |
| g    | 0 / 1 | 5     | 9     | 102     | 0.23 | Held a `group_set_items` that replaced the items of the existing "Thanksgiving" group with a new menu. It made no plan of its own, and approving it would have overwritten a group.                                                                                                 |
| h    | 0 / 1 | 4     | 4     | 19      | 0.10 | Read the menu, then asked which breakfast and which dessert instead of making the plan.                                                                                                                                                                                             |

Turn 1 of every loop run is about 55,200 Claude tokens: the system prompt
(the skill and its worked transcripts) plus the 46 tool schemas. The first
run of a 5-minute cache window writes it ($0.14). Each turn after that
reads it from the cache for about $0.013.

#### Where Claude is worth its cost

On e–i, Claude and qwen3.5:9b score the same, because the intents are plans
in code (51b): the model's part is small and checked. Claude is 2–2.5×
faster where the model does the work (mine's judge and plan's reads: 20 s
against 50 s), and it costs $0.04–0.07 a run there. On online it costs
about $0.001 a run and is no faster, because the time goes to the web and
the polite gaps. So on the workstation, where qwen3.5:9b runs these plans
for free, Claude buys speed but no better answers. Its cost is worth paying
in three places:

- **The Pi**, which has no local model (its AI is the Claude API only). There a plan
  costs cents.
- **Asks no plan covers** ("any", "organize", follow-ups). These run on
  the open loop, where qwen's 8-tool view can't group, plan or tag in bulk
  (44e). Claude's loop cost $0.06–0.79 a run here. Its e answer was good,
  but its misses on f, g and h are the reason the plans exist, so its loop
  writes still need the held review.
- **The judge alone**, if speed matters. Every case passed with code doing
  the work, and the judge is the one model step that took real time.

#### The online plan prefers a page over a video (De1–De4)

`controller/agent/intents/online.ts`:

- **De1 — a page of the dish before its video.** When the reading reaches
  a video (the pages left fewer than N, as in Db12), the plan first checks
  whether a page already read is the same dish (`closeRecipeName` against
  `videoDish(title)`). If one is, the video is left out ("Leaving out the
  video on youtube.com: … is the same dish"). Otherwise the plan searches
  the video's dish as a page: `videoDish` takes the title's dish up to the
  first `:` `!` `?` `(` `[` `|` that leaves two words of a dish, so "Pulled
  Pork Party for One: No Slow Cooker Needed!" becomes "Pulled Pork Party
  for One". It reads what that search finds through the usual checks
  (already yours, close to yours, one page a site, lists and shops never).
  The first page with a recipe stands in for the video. The video is read
  only when no page comes. If a page that stood in for a video then fails
  its import, the plan reads that video after all, through the same checks.
- **De2 — the read's constraints lose the ask's framing.**
  `searchConstraints` drops a constraint whose every word is framing
  ("not already have", "new ones", "I don't have them yet"). "No dairy",
  "not spicy" and "slow cooker" stay. The read's prompt now also says
  "never the ask's framing".
- **De3 — the reads in a video's place are the video's own.** The 6-read
  cap (30-D5) stays for the search's pages. A video's stand-in pages are
  read beside the cap, at most `ONLINE_VIDEO_PAGE_READS` (3), so the video
  keeps its slot. Without De3, the first build's runs (`after1` below) spent
  the last read on a stand-in page with no recipe and then had no read left
  for anything, which left e at 0/3.
- **De4 — then the subject's own second search.** A blog's page often has
  no recipe data (`partial`), and the dish's search on real pulled pork
  found only such pages. So the stand-in pages come from the video's dish
  search (at most 2 of them, `ONLINE_VIDEO_PAGE_READS_PER_SEARCH`), then
  from `best <subject> recipe` if that search was not asked yet.

Not changed: an ask that says "video", "YouTube" or "Vimeo" keeps the
search order (Db12). The pick, the held imports and the answer are as
before.

**Case j** (`curator-cases.json`): e's ask with `maxVideos: 0` (a new
optional field on `new-imports` cases, in `parseCases`, `checkNewImports`
and the runner). It is stricter than e. Pulled pork has plenty of recipe
pages, so a held video is a miss to read. De1 does still allow a video when
every page it tries has no recipe, so j can fail on the live web without a
bug.

**The real runs of the change** (Claude, same clone, `e` and `j` share the
ask, so six runs score both rules):

| Build                                           | e (3 held, none yours) | j (and no video) | Runs with a video held | Seconds |
| ----------------------------------------------- | ---------------------- | ---------------- | ---------------------- | ------- |
| origin/main (the table above)                   | 2 / 3                  | 1 / 3            | 2 of 3                 | 38–87   |
| first build (De1, De2)                          | 0 / 3                  | 2 / 3            | 0 of 6                 | 21–57   |
| + De3 and the stand-in fallback                 | 2 / 3                  | 1 / 3            | 4 of 6                 | 21–54   |
| + De4 (the subject's search)                    | 3 / 3                  | 2 / 3            | 2 of 6                 | 24–54   |
| + De4's two-a-search limit (this branch's head) | 3 / 3                  | 3 / 3            | 0 of 6                 | 24–55   |

In the last build's six runs, the six search reads gave three recipe pages
each time, so no run reached a video at all. That is the live web's
variation, not proof of De4's limit; the stand-in tests pin it. The
builds before show the video path itself: the stand-in page held in
place of the video, and the video held when no page had recipe data.
Every one of these runs cost about $0.001–0.004. Three or four of each
run's six reads went to `allrecipes.com` and `seriouseats.com`, which
answered 402 on every run, and `howtobbqright.com`, which answered 403.
This is the main reason the pages fall short at all (Traps).

**Optional, not done: condensing the skill prompt for Claude (Da2).**

- **De5 — the Claude skill prompt stays whole.** It is about 55k tokens a
  turn with the tools. Turn 1 of a loop run writes it to the cache ($0.14),
  and every later turn reads it for about $0.013. A condensed Claude view
  (as 44e did for qwen) would need its own measurements of loop quality.
  The loop runs above show where the loop already misses (f, g, h), and
  none of those misses is from too much prompt. Not small, so not done here.

**Tests:**

- `test/curatorIntents.test.ts` adds "online: a page before a video of the
  same dish (52e)". It checks:
  - `videoDish`;
  - `searchConstraints` and the prompt line;
  - a stand-in run where the video's dish search gives a page, which is
    held, and the video is never read; the framing never reaches a search;
    and case j's scorer passes;
  - De3: five reads of the search plus the dish's two, seven in all;
  - De4: two reads from the dish's search, then the subject's search gives
    the page;
  - a video of a dish a page already gave is never read and never searched.
- `test/curatorCases.test.ts`: case j in the file, `maxVideos` refused below
  0, and a held video failing at `maxVideos: 0` (counted at 1, not counted
  when unset).
- The fallback that reads a stood-in video after a failed import has no
  vitest test: it would read a real video host. The real runs exercised it
  (`after2`).

**Gates** (host, through the heavy slot, on the branch merged with
origin/main `d60a5e5c`):

- `pnpm --filter recipe-editor typecheck`: clean.
- `pnpm --filter recipe-website exec tsc --noEmit`: clean.
- `pnpm exec vitest run`: 220 files, 4,678 tests passed.
- Playwright: not run. No UI changed. `/curator` reads the same transcript,
  step lines and outcome as before; only the plan's own messages are new.

#### Traps (52e)

- **The case runner has no Claude flag.** Set the Pi's environment, as
  above. Set `RECIPE_LLM_URL` explicitly: `loadEditorEnv` keeps what is
  already set, and otherwise `editor/.env`'s Ollama address is used.
  The scripts are in `tmp/52/52e/run-claude.sh` (with the running cost
  stop) and `tmp/52/52e/cost.py`.
- **Don't edit plan code while the runner is going.** It runs `tsx` per
  run and loads the worktree's code fresh, so an edit mid-batch changes the
  later runs. Draft the change elsewhere and apply it between batches.
- **A 402 is not a 403.** `allrecipes.com` and `seriouseats.com` answered
  402 to every `page_inspect`. The polite drop only counts 403s, so each run
  spent two of its six reads on them. A follow-up could skip a host that
  answered 402 in the last hour, the way 403s are dropped (backlog
  candidate, not done).
- **Case e's corpus moves.** At today's HEAD the web's top pulled pork
  pages are close to Roger's own, and e gets 1 of 3 on any model. Compare
  models on `e9f34a56`.

#### Roger to confirm (52e)

1. De1–De4: a video is held only when no page could be found, either for
   its dish (2 reads) or for the subject's second search (1). A video
   whose dish a page already gave is left out. A video is read after all
   when its stand-in page will not import.
2. h's "the pernil for 6": Claude once read it as the pernil's servings
   only, and left the breakfast and the dessert unscaled. Should "for N"
   after a dish name scale the whole plan?
3. Case j stays a stricter bar on e's ask, as i is on f's, knowing that it
   can fail on the live web when every stand-in page lacks recipe data.
4. The scorer counts `recipe_import` only, as Da3 of 51a recorded. Claude's
   open loop answered e with held `recipe_create` calls built from
   `page_inspect` drafts. Should a held create with a source URL count?

## 52f — Widening the curator's scope

Scope: after 52e, a confirm page for Roger (x02, 2026-11-28: "I'll
probably ask to be more liberal with the curator once it's more proven
out") with the evidence and options. Nothing widens until he picks.

## Close-out

Closed 2026-11-29. All of 52a–52e merged (#381 52a, #383 52b, #382 52c,
#385 52d, #384 52e; skeleton #380); main `86dce83c`.

- **Workstation:** updated 2026-11-29 to `86dce83c` (`pnpm workstation update` in the capped heavy slot; `BUILT_FROM` stamp `86dce83c`, health OK).
- **Pi:** not deployed — `pnpm deploy:pi` is Roger's call. No phase
  changed an index version, so neither machine needs a reindex.
- **Spent on Claude:** $2.00 (52e, 45 runs), under the $5 cap.
- **Confirm page:** https://claude.ai/artifact/WJuNvWKE2gRJCwZ9NF4mfQ
  (source `orchestrator/confirm-52.html`, db `answers`): 52f's four
  proposals for widening the curator (w01 every curation ask through
  `/curator`, w02 preferred-source imports skip the hold, w03 case reruns
  after curator changes unasked, w04 a shorter prompt for Claude) and the
  phases' Roger to confirm items (a01–a03, b01–b04, c01–c02, d01–d04,
  e01–e04). Unanswered at close; answered 2026-11-30 (below).
- **Housekeeping:** every epic 52 worktree and branch removed.
- **Roger's own steps:** `pnpm deploy:pi` when convenient; answer the
  confirm page; optionally pre-approve
  `Bash(.claude/skills/curator-drive/drive.sh:*)` in
  `.claude/settings.local.json` (with
  `Bash(.claude/skills/curator-drive/drive.sh approve:*)` under `ask` to
  keep approvals prompting).

### Roger's answers (2026-11-30)

All 21 rows OK.

- **e02 (a question), yes:** "for N" after a dish's name scales the whole
  plan. Built in epic 53 (53a).
- **e04 (a question), yes:** the scorer counts a held `recipe_create` with a
  source URL. 53a.
- **w01, w02, w03, w04 approved:** every curation ask goes through
  `/curator` (w01, the skill and CLAUDE.md in 53a); imports from preferred
  sources skip the hold (w02, 53b); case reruns after curator code changes,
  unasked (w03, a working rule); a shorter prompt for Claude (w04, 53d).
- **d01, OK with a note:** "Ideally, something like butterm could look into
  instructions to distinguish if it means butter or buttermilk." 53c.
- Every other row: OK, no notes.
