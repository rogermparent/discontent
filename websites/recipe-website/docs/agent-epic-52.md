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

## 52f — Widening the curator's scope

Scope: after 52e, a confirm page for Roger (x02, 2026-11-28: "I'll
probably ask to be more liberal with the curator once it's more proven
out") with the evidence and options. Nothing widens until he picks.

## Close-out
