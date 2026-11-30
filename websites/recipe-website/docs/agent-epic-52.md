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
production build — started; result in the PR body.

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
