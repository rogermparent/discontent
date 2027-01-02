# content-engine

A pnpm workspace: a reusable CMS engine plus the sites built on it.

## Shape

- `packages/cms` — the engine (`@discontent/cms`): content types, LMDB
  indexes, pagination, aggregates, forms, git commits, incremental
  regeneration. Other `packages/*` are the component library and collection
  plugins.
- `websites/recipe-website` — the main consumer, three packages:
  - `common/` (`recipe-website-common`) — schema, controller, shared React
    components used by both apps.
  - `editor/` (`recipe-editor`) — the Next.js CMS: authoring UI, server
    actions, the JSON API, and the `pnpm recipes` CLI in `editor/cli/`.
  - `export/` (`recipe-website`) — the read-only static site built from the
    same content.
- `websites/portfolio`, `websites/resume-builder` — smaller consumers. Each
  has a CLI (`pnpm --silent portfolio`, `pnpm --silent resumes`) and an MCP
  server in `.mcp.json`, built on `packages/content-tools`; the READMEs say
  what they leave out. Never run one on Roger's own content for a test: name
  a folder with `--content-dir`.
- `websites/articles` — a small site of articles, with a private overview of the
  cases behind them. Nothing in its private folder may reach the public site:
  its README, and `test/articlesExport.test.ts`, before changing either.

**Content lives in a separate repo.** `websites/recipe-website/editor/content`
is a symlink to it (and is gitignored here). Never commit anything under
`editor/content`, and never point a test or script at it without saying so.

## Curating recipes

The `recipe-curator` skill (`.claude/skills/recipe-curator/`) imports, cites,
groups and features recipes (and sets a recipe's `choice` alternatives, documented there) through the **`recipes` MCP server** — `.mcp.json`
registers its 59 tools, `.claude/settings.json` pre-approves its 45
non-destructive ones, and the skill's frontmatter lists the same 45. Held back,
deliberately (the other 14):
`recipe_delete`, `group_delete`, `term_delete`, `term_merge`, `unfeature`,
`reindex`, `git_revert`, `git_restore`, `git_push`, `git_pull`, `git_sync`,
`inventory_set`, `shopping_clear`, `shopping_settings_set`. `git_fetch` is
pre-approved: it moves only remote-tracking refs; so are `job_list` and
`job_get`, which read the import job store, and `holiday_list` and
`holiday_get` (42h), which read the holidays. The server reads `CONTENT_DIRECTORY` (or
`RECIPE_API_URL` for a running editor, with `RECIPE_API_TOKEN`); with neither
set it writes — and commits — to the real content repo through that symlink.

The editor's `/curator` page (and `pnpm recipes agent`) runs 44 of those 45
tools in-process on the configured model — all but `group_set_items`, held
back from the loop since 54b so a plan is always a new group unless the ask
names one to change (`AGENT_LOOP_HELD_BACK`) — the Claude API with all 44 (plus
`web_fetch` and Anthropic's `web_search`), or a local qwen with a condensed
view of 8 of them plus `web_fetch` and SearXNG's `web_search`; both
refuse a local `path` / `photos` argument. See `agent-epic-44.md`. Since
epic 51 an ask can carry an intent (`online`, `mine`, `plan`, `organize`,
`homepage`, `pantry`, `shopping`, `any`, or `auto` to guess), and all but
`organize` and `any` run as plans in code: "already
have" is checked by source and close name, search reads steps and notes, a
judge sorts fits, and imports and plans are held for approval — except a
picked import from a preferred source, which the curator approves itself
(53b, a switch in Settings). Since 54c the homepage strip, what's on hand
and the shopping list are plans too: the thing named is found in code, what
is already so is said, and each change is one held write with a Save card
(`unfeature`, `inventory_set` and `shopping_clear` stay held back). Since
55c, "take X off my Y plan" finds the plan and the dish in code and holds
one `group_remove_item`; it never makes a plan, and an ask it can't read
holds nothing. Since 56a several dishes hold one removal each (Save per
row, or Save all). Since 56b an ask that starts with a removal or replace
and goes on ("… and give me a plan for 8") is split into parts, each held
on its own card. Since 56c, "replace my X plan with …" holds a Before/After
card. Its Replace is a `group_set_items` that code builds and only a click
runs, and the click fails if the plan changed since the run; the
alternative is Save as a new plan. Since 57a each line of an ask is its own
part (list markers stripped; a line ending in ":" heads a list that is one
ask; a line that is the open loop's sends the whole text to the loop), and
a line it can't read holds the whole ask and is named. Since 57b an online
part self-approves its preferred-source picks as a standalone search does.
Since 57c saving a new plan asks for its name. Since 57d a follow-up to an
online search runs the search again, leaving out what it showed. Since 58d
an online search's wishes are chips you can edit and Run again. Since
58e1/58e2 a plan can be whole days (meals, cooks and leftovers, components,
daily nutrition targets from wishes or Settings › My days) shown as a day
grid, and its follow-ups plan again. Since 58g the online search drops junk
results, searches named dishes and follows roundups. Since 58h a nutrient
number in an ask is a must, and a Claude run never loads the local model.
Since 59c a whole-day plan's leftovers go to any later meal, an egg dish can
be dinner, a day with no target aims at about 2,000 kcal (a default chip),
and plan chips have the Must toggle (nice weighs, must holds). Since 60a a
plan of one meal (dinners alone) aims each at its share (600–800 kcal),
and how many meals one cook feeds (2–4) is set in My days or the ask.
Since 60b an online ask's "ones that use X" / "made with X" / "with X" is
a must, while "I'd like to try X", hedges and "with or without" stay nice
and an "or" is a choice. Since 61a a local run's imports follow Settings'
import model, so with the GPU busy they read with Claude. Since 62e a read that finds nothing gives its place back, an ingredient must is read from the page's lines, and a holiday is no food word; since 62f a "from scratch" dough must and "uses leftover X" are read from the lines too, and the row naming the dish is read per site; since 62g a follow-up searches the dish (never "scratch" words) and weighs the first search's set-aside twins again. Since 62h a page that names or links its homemade dough recipe meets a from-scratch must; since 62i a local run that stops on a full GPU offers "Continue with Claude" (`recipes agent --run <id> --claude`). Since 62j a split count is quotas over the set (each pick fits one group; the answer reports per group) and an equipment ask searches the pan's uses; since 62k Import on `/curator` queues a server-side job, so several can run with the page closed. Since 62l a list page whose SEO names one recipe is read by its post cards, page by page; since 62m `/import/batch` imports pasted links in turn and flags what needs you; since 62n "Add groups from the source" puts a page's ingredient and step groups around a recipe's lines. Every case passed on qwen3.5:9b by 2026-12-07 (62's Close-out). Since 63f a plan reads kind wishes ("fish twice", "a bean or lentil dinner", "lots of greens") as quotas and weights over its dinners, reports each met or short, and cooks fish for its own night, never as leftovers. Since 63g a Claude run's online search uses Anthropic's web search (about a cent a search, in the run's $1 cap; SearXNG is the local run's and the fallback; Settings › Tools › Advanced). Since 63a an online ask's held imports are tagged from its words (course and main ingredient, never coined), and imported names lose "Recipe" and marketing asides. Since 63b "weeknight" is 45 minutes or less by the page's times, "savory or sweet" is no wish, and "You have" matches the food. Since 63c an "X or Y" ask covers each alternative, near-twins are one dish, a pan ask searches the pan's other uses, lists are never held as recipes, and "savory X" is a must. Since 63d "leafy greens" is read on the lines, pages about a food are dropped unread, and a site that refused is asked once a run. Since 63e a local model is never run beside the transcription lane (the call is refused, a model of ours loaded beside it is unloaded, Auto reads with Claude). Since 65a a preferred-source pick the judge confirmed meets everything asked approves itself even when no choosing was needed (a page it never judged still waits), and a Claude run with no SearXNG (the Pi) plans on Claude's search, saying so when every search fails. Since 65b a page's own category fills the course when the ask names none (marked "from the page"), "quick" writes `quick` for a page of 30 minutes or less, a cuisine in the ask writes its term (not "Thai basil", "French toast"), a meat line offering a vegetarian choice keeps `vegetarian`, and `pnpm recipes retag <slug…> | --all [--apply]` re-reads a recipe's code-made tags as a diff. Since 65c a recipe with no yield takes its servings from its page's label, a light main may take a starch side, a cook's scale is capped at twice its servings per eater (one meal always), and a dish far under its page's label counts by the page, said in the plan's notes. Since 65e `/curator` had a "Waiting on you" view (every held change across runs, from `GET /api/agent/waiting`, ticked only when sure, one Import bar) and "One at a time" walks them (Import / Skip / Later; a full-screen modal on a phone); `?run=<id>` is the run's story as before. Since 65f the header has a Curator link, the installed app's shortcuts list Curator and Import, and the home page had an "Ask the curator" box (gone in 66a: the home search's Ask hands curation asks to `/curator`). Since 65g an equipment ask's non-standard picks must name the pan or one of its other dishes, and a vegetarian must is read on the lines (a choice line and an unqualified broth are doubts). Since 65h a shared link opens the import (`/share`), recipes have Keep screen on, and the app icon's badge counts what's waiting (`GET /api/agent/waiting/count`). Chrome for Android ignores that badge (epic 69's research); since 69b the app icon's shortcuts are Shopping list, Curator, Import, and since 69n push alerts (timers, imports, the curator) go to devices that turned them on. Since 65i2 "get X ready to cook" is a `ready` intent: it runs the edit page's Get ready to cook in code (groups from the steps, what each step uses, empty times) and holds one `recipe_update` per recipe with a Before/After card, whose Save fails if the recipe's ingredients, steps or times changed since the run. Since 65k a plan can hold one recipe twice as different variations (`variation.picks` on an item), and "take the pistachio linzers off my plan" removes only the batch it names (`planRemove`, one held `group_remove_item` with the variation); since 65k2 a batch can also carry a fill-in's value and a name. Since 66c `/curator` is one column (Ask → Working → Review: results first, a one-line work log you can open), with history at `/curator/history`, and it opens on the ask, with Waiting on you (N) behind a button in its bar. Since 2026-12-25 `/curator` is "Just ask": one empty box, ready asks that run on a tap (nothing ever types in the box), one question back when the words don't say which kind, and "How I read it" on the run as parts to change (`curator-ask.md`); it replaced 66e's "Build it" panel, and `/suggest` redirects there. Since 2026-12-26 `/curator` opens on its jobs (`?job=<id>` is a job's ask, and the job decides the intent, never the words), an ask with no job is read by `src/curator/readAsk.ts` ("new" is online; it asks when it could be either), and who answers is Settings › Tools (Claude with the newer web tools where it is set up; the CLI and HTTP are unchanged). Since 67r a page's recipe list follows new content through a per-type `GET /search/version` stamp, and each queued curator Import revalidates as it lands. Since 68s there is one scale rule, `common/util/servingsScale.ts` (counted pieces never under one batch; pans and pies scale down), and `/curator` with no model offers a week of dinners picked from tags, held for approval. The workstation
curator runs `RECIPE_AGENT_MODEL` (qwen3.5:9b). See `agent-epic-51.md`,
`agent-epic-54.md`, `agent-epic-55.md`, `agent-epic-56.md`,
`agent-epic-57.md`, `agent-epic-58.md`, `agent-epic-59.md`,
`agent-epic-60.md`, `agent-epic-61.md`, `agent-epic-62.md`, `agent-epic-63.md`, `agent-epic-65.md`, `agent-epic-66.md`, `agent-epic-67.md` and `agent-epic-68.md`.

**Model choice (epic 61).** Imports and the other AI tasks pick their
model through one registry (`controller/llm/aiModels.ts`: `modelFor`,
`gpuBusy`). Each takes `auto | local | claude`, from the request (`--model`,
an optional `model` on HTTP and the MCP import tools) or else Settings ›
Tools. Auto reads locally unless the GPU is busy (transcription running,
others' VRAM ≥ 2 GiB, the model on the CPU, or a queue wait over 30 s), and
then reads with Claude. It never pauses the transcription lane. A read
token never spends on Claude. Since 62b a local load first checks free VRAM (others' programs only; Ollama's own models are room): Auto then reads the rest of the job with Claude, Local refuses with the numbers. Since 63e a local call is refused whenever the transcription lane is running (a watcher unloads any model of ours while it is), and a load that lands partly on the CPU is unloaded and refused, with the same Auto → Claude fallback; never load a local model to test it beside the lane. Since 65d the other AI tasks' Auto follows the last model you picked explicitly (a per-run pick or `--model`, not Settings' Auto): that model, the other when it can't run; with no pick, Claude where a key is set, else local; the lane guard always wins, imports' Auto is unchanged. Settings and `/jobs` show a running monthly Claude total that survives job pruning.

**The GitHub repo was recreated on 2026-12-04**, so PR numbers restarted at
#1. SHAs and PR numbers quoted in docs before then are the old repo's.

Docs, commits and PRs describe this repo only.

The `curator-drive` skill (`.claude/skills/curator-drive/`, Claude Code only)
runs an ask through the workstation editor's `/curator` instead of doing the
curation itself, judges what the run holds, approves only the sure writes,
leaves a review note on the run, and turns each miss into a case in
`editor/scripts/curator-cases.json` plus a fix. **Every curation ask goes
through it** (w01, 2026-11-30): importing, finding, planning and organizing
recipes, and since 54c (a03) the homepage, the pantry and the shopping list.
The `recipes` tools directly (recipe-curator) stay for what the
curator can't do: editing a recipe's text, a one-field fix, git — or when
Roger says so. **After any change to the curator's code, rerun the cases
unasked** (w03): qwen3.5:9b when the GPU is free, Claude only up to $1 a
run; each miss becomes a case and a fix. It never pauses the GPU's
transcription lane, which is Roger's.

The same operations exist as a CLI fallback, `pnpm --silent recipes <command>
… --json` from the repo root (`--silent` keeps pnpm's banner out of the JSON).
`pnpm --silent recipes --help` lists every command, global and environment
variable.

`pnpm --silent recipes health` answers "is anything broken?": missing photos,
plan rows and homepage picks that point at nothing, dead links between
recipes, tags with no record. It reads the data files, changes nothing and has
no MCP tool (`controller/curation/health.ts`).

## Slugs

**Slugs are stored identities; the generator only proposes** (dependency
wave 2e).

- A recipe's, group's, featured entry's or page's slug is written once.
  An update keeps it unless a _different_ slug is typed
  (`keepOrProposeSlug`). A blank slug field never renames.
- On screen a slug is the **page address** and a group is a **plan**; code, the
  API, the CLI and MCP keep `slug` and `group`. A plan refused for a taken
  address is offered a free one (`freeGroupSlug`, `copySlugs.ts`).
- New slugs come from `proposeSlug`, the npm slugify, which may change.
- Every key derived on read (tags → `/tags/<slug>` and terms, `tag:`,
  choice picks, fill-in keys) goes through `slugKey`
  (`packages/cms/util/slugKey.ts`). That is slugify 3.0.1 frozen in the
  repo; never upgrade or edit it.
- Guessing a stored slug from a name tries both (`slugCandidates`).
- No content migration was needed: `slugKey` equals what every stored slug
  and key was made with. See `packages/cms/README.md` › Slugs.

**References store slugs; labels come from term records** (slug refs).

- A recipe's or group's `tags` are term slugs, never display names. Every
  write path resolves what it was given through `tagsForWrite`
  (`common/controller/tagRefs.ts`): a term's slug, label or alias (any
  case) stores that term's slug; any other name stores `nameSlug(name)`
  (`slugKey` of the lowercased name, so "TidyMom®" is `tidymom`).
  Those paths are the recipe and group forms (`formTags.ts`), the curation
  seats behind MCP, the CLI, HTTP and the curator (`seatTags` in
  `editor/controller/tagWrite.ts`), and term assign, rename and merge.
- Every tag in use has a term record
  (`taxonomies/tag/data/<slug>/term.json`). A write that introduces a new
  tag creates the record in the same commit, through the engine's
  `alongside` hook: inside the write's lock, before the item, the names are
  resolved again and the records written; all or nothing (a failed record
  takes back the others and stops the write; a write failing after them
  takes them back too). The record has `label` = the name exactly as typed
  (whitespace tidied; a slug typed as a slug is its own label). Its parent
  is `drink` when the recipe also carries `drink` (and `drink` has a
  record), else none. Such a record carries `"auto": true`; `term create`
  on it fills it in (after the alias checks) instead of refusing, and
  `term create` / `term update` clear the mark.
- Display reads the record's `label` (`tagLabel`, `useTagLabel` /
  `TagName` under the app layout's `TagLabelsProvider`). A tag with no
  record shows as stored, the last resort, and it logs a warning.
- `pnpm recipes migrate-slugs` is a dry run by default: per-file changes,
  the records to create, and a summary. A slug-shaped stored tag's new
  record is labelled in sentence case ("Agua fresca"; a word the carriers'
  prose capitalises mid-sentence keeps it: "Tom and Jerry"); a word the
  carriers write with one accent takes it ("Frosé"), one written two ways
  is listed for a person to settle. Its parent
  is `drink` when every carrier carries `drink`. `--apply` writes
  everything as one commit under the write lock, to a named content
  directory, and needs `--notify` (a running editor refreshes after) or
  `--editor-stopped` — no file says an editor serves a directory. It is
  idempotent, local only, and needs no `indexVersion` bump: index keys
  were already `slugKey(tag)`.
- Choice option and fill-in keys are still `slugKey(label)` at read time.
  Stored keys for them are a follow-up.

**Renames leave former slugs; old URLs redirect** (after slug refs).

- A recipe or group keeps the slugs it was renamed away from in
  `formerSlugs` (oldest first). The engine owns the field
  (`ContentTypeConfig.formerSlugs`, `packages/cms/content/formerSlugs.ts`):
  every rename path appends the old slug and drops the new one, other
  updates keep the list whatever they send, creates store none.
- A derived `former-slugs` aggregate (former → current) answers lookups.
  The editor's `/recipe/<old>` and `/group/<old>` (and `/edit`) answer
  308 to the current slug; `GET /api/recipe|group/<old>` answers 308 too.
  The export writes a page at each former slug that sends the reader on
  (meta refresh, canonical link).
- Creating or renaming onto another item's former slug is `slug_conflict`
  naming that item, unless `reuseFormerSlug` (MCP `recipe_create`,
  `recipe_update`, `group_create`, `group_update`; HTTP
  `?reuseFormerSlug=1`; CLI `--reuse-former-slug`; the recipe form's
  "Take the slug", the group form's box). Reusing takes it off the other
  item in the same commit. Recipe `indexVersion` "4", group "2".
- Imports treat a former slug as taken (`slugIsTaken`, `placeLinkedSlug`),
  so they take the site suffix or the "taken by …" offer; the curator loop
  never sees `reuseFormerSlug`. An overwrite or re-import drops the
  recipe's former slugs (a create stores none). Code from before this
  drops them on save: deploy both machines and restart MCP servers first.
- Folding one recipe into another (`/duplicates`, a person's press only) leaves
  its slugs to the one kept: `websites/recipe-website/docs/recipes-twice.md`.

## Durable docs

Read these before planning work in their areas; they are the memory that
survives a cleared context.

- `websites/recipe-website/docs/agent-curation.md` — the agent-curation phases
  (provenance, groups, the CLI, remote write, this skill): decisions, traps,
  gate results.
- `websites/recipe-website/docs/curator-ask.md` — `/curator` since 2026-12-26:
  pick a job, then ask. One empty box, asks that run on a tap, "From your own
  recipes, or new ones online?" when no job is picked and the words don't say,
  "How I read it" as parts to tap and change, and who answers as a setting.
  Nothing there may ever write in the box for the person. "Import it anyway"
  on a page close to yours is one press too, with its site's name on the end.
- `websites/recipe-website/docs/curator-saved-web.md` — the curator cases read
  searches, pages and videos saved on the workstation, never the live web:
  `--web saved` (the default), `--web save` to save them, what "not scored"
  means, and why the folder is outside every repository.
- `websites/recipe-website/docs/agent-mcp.md` — the Recipe MCP epic (23a–23f:
  curation seats, the stdio server, nested groups, git seats, MCP over HTTP,
  the skill rewrite): decisions, traps, gate results.
- `websites/recipe-website/docs/agent-taxonomy.md` — the universal-taxonomy
  epic (24a–24f: the engine kind, site adoption, term records, search, seats,
  close-out): decisions, traps, gate results.
- `websites/recipe-website/docs/search-by-tool.md` — search by tool: `tool:`, and
  "slow cooker" or "no mixer" in plain words (quotes keep them words); the names
  (`common/util/kitchenTools.ts`), how a recipe's tools are read when the index
  is built (`recipeTools.ts`, recipe `indexVersion` "5"), what `mixer?` means,
  and why the curator's search reads only a typed `tool:`.
- `websites/recipe-website/docs/agent-mixology.md` — epic 25, the drinks
  track: the `drink` spec on recipes, drink styles as tag terms, bar
  inventory.
- `websites/recipe-website/docs/agent-import-tools.md` — epic 26, import
  tooling (26a–26c: page parsing and image ranking, the SEO fallback, yt-dlp
  server-side, checked image downloads, `inspect` / drafts / the `image`
  seat, the import UI): decisions, traps, gate results.
- `websites/recipe-website/docs/agent-epic-27.md` — epic 27 (27a–27d: CI
  hygiene, Pi content sync and token scopes, bar tools, search ranking and
  the legacy "Imported from" migration): decisions, traps, gate results.
- `websites/recipe-website/docs/agent-epic-28.md` — epic 28: workstation and
  mirror roles, event-driven sync (workstation startup, ref watcher, mirror
  pings), reindex on foreign HEAD moves, git-annex for large media; phases
  28a–28f.
- `websites/recipe-website/docs/agent-epic-29.md` — epic 29: faster reindex —
  a batched, atomic full rebuild and its measurements (29a, Pi 13.5 s →
  2.5 s); after a pull, a revert or a foreign HEAD move only the records that
  changed are read (29b–29c, `catchUpIndexes`), and a rebuild someone asks for
  is still a full one.
- `websites/recipe-website/docs/agent-epic-30.md` — epic 30: readers that
  never create indexes (F30) and other engine hygiene, accent contrast in the
  cyan/teal band, group thumbnails on ⌘K and `/search` from the corpus, and a
  content round under a polite-scraping rule (30a–30d).
- `websites/recipe-website/docs/agent-epic-31.md` — epic 31: the taxonomy
  finished (24d hierarchy-aware search, 24e term seats/CLI/MCP, a term edit
  form), F32 group items that follow renames, curation and import polish
  (image size, polite 403 retry, feature dedupe), and a content cleanup
  (31a–31f).
- `websites/recipe-website/docs/agent-epic-32.md` — epic 32, an unattended
  sequential run: features that follow a deleted term or group, term image
  upload, F34 one commit per multi-carrier term write, the by-term record
  measured and split (24g), ingredient completion in search, meal-plan item
  `scale`, a type-agnostic Make page, `SidebarLayout` on sticky-chrome,
  search-only term aliases, and a proposed food vocabulary (32a–32k). Closed
  2026-10-10; its morning checklist (pull, workstation update, real-repo
  reindex, Pi deploy) is in the doc's Close-out.
- `websites/recipe-website/docs/agent-epic-33.md` — epic 33, the food
  vocabulary (32k + the 24f backfill): four facet roots (course, main
  ingredient, cuisine, speed & effort) applied to the real repo, quick vs
  easy defined, the drink `spirit` root and drink-name families; method,
  counts, and the workstation-sync lock trap for scripted real-repo runs.
- `websites/recipe-website/docs/agent-epic-34.md` — epic 34: facets
  follow-through (term pages list their subtree, curator skill v4, renames
  keep the old slug), engine write safety (ULID write ids, a cross-process
  write lock, private-index commits with a CAS on HEAD, atomic file writes,
  the `busy` code), roundup ("meta-list") import with a Sally's preference,
  and a seasonal content round (34a–34f).
- `websites/recipe-website/docs/agent-epic-35.md` — epic 35: the shopping
  list (amounts, aisles, a shared per-item store in the content repo, every
  feature a switch, `/shopping`), Halloween and Christmas content rounds,
  curation polish (`term assign` unknown slugs, root-page pins, the CLI
  loading `editor/.env`, the roundup picker) and editor hygiene (F6/F7
  paging, lazy CLI startup).
- `websites/recipe-website/docs/agent-epic-36.md` — epic 36: local-model
  recipe imports (Qwen via Ollama, workstation only, `RECIPE_LLM_*` in
  `editor/.env`): page text, the extractor and its grounding guard, the
  `--llm auto|force|off` mode on every import surface, and a pasted-text
  import mode (36a–36c), and 36d: a video URL's pinned comment and tags,
  and a form that says "give it the URL"; 36e: several recipes in one
  video or paste (`--all` / `--pick`, a picker, linked components, chapter
  starts). Roger's steps (`RECIPE_LLM_URL`,
  workstation update, no reindex) are in the doc's Close-out.
- `websites/recipe-website/docs/agent-epic-37.md` — epic 37, import jobs
  (closed): every import runs as a job with a structured step log (JSON
  lines, named steps, redaction) in `RECIPE_JOBS_DIR`, a machine-wide,
  cross-process queue per contended resource (the GPU, yt-dlp, each site)
  with GPU hooks and a placement check, the `fileLock` primitive, the
  form's live import panel, and the `/jobs` page, API, CLI and MCP
  surfaces (37a–37c, 37-close).
- `websites/recipe-website/docs/agent-epic-38.md` — epic 38, follow-through:
  reader UX (the /drinks 60-day seasonal window and drink families,
  alias-aware counts, /tags aliases, agave ages in Make, staples saved in
  the editor), jobs polish (dish names, idle /jobs refresh, Jobs on every
  role, `?import=` on click, roundup live steps, host-keyed pacing), import
  reading fixes (deterministic tidy rules for 36-T23–T36, several JSON-LD
  recipes, a video's recipe link, the kept reading, Vimeo starts), shopping
  v2 (`OR:` lines, sub-recipes, pinch merge, Done shopping), photo /
  recipe-card import (qwen2.5vl transcription then the text path; 1024 px
  cap) and a content round (38a–38f). Roger's steps (workstation update,
  `RECIPE_LLM_VISION_MODEL`, optional Pi deploy, no reindex) are in the
  doc's Close-out.
- `websites/recipe-website/docs/agent-epic-39.md` — epic 39: import
  reliability (an unstored job's panel, the model named in notes and
  warnings, `--fresh`, the vision digest in the transcript key; 1568 px
  still crashes the vision runner), reindex follow-through (an index-version
  stamp that rebuilds stale indexes at start, reindex and git sync as jobs
  on a per-repo queue line, the 29b–29d no-go), cooking UX (held ticks
  expire, undo a sub-recipe expansion, jump anchors), unattended Pi sync
  (the Pi sees a workstation conflict, `RECIPE_NOTIFY_URL`, export
  staleness), hygiene (`paceKey` by registrable domain, resume-builder
  `@source`) and content calls (39a–39f). Roger's steps (workstation
  update, 38g key lines, Pi deploy, optional notify URL; no manual reindex)
  are in the doc's Close-out.
- `websites/recipe-website/docs/agent-epic-40.md` — epic 40: the local
  model's context sized to the input and honest placement wording (40a),
  resume-builder green with its own CI job and portfolio on Turbopack (40b),
  `shopping remove --for`, a bounded rebuild retry, Select/Checkbox on Radix
  and the `/export` actions fix (40c), term clouds measured — a no-go with a
  reopen trigger (40d), a Thanksgiving round (40e), CI flakes fixed at the
  root with `expectHydrated` (40f), axe coverage for the remaining pages
  (40g), patch/minor dependency updates (40h); and the overnight OOM that
  put every heavy job in a memory-capped scope and baselines in Docker.
  Roger's steps and the "Roger to confirm" list are in the doc's Close-out.
- `websites/recipe-website/docs/agent-epic-41.md` — epic 41: incremental
  reindex measured and re-deferred (Pi warm 3.72 s, reopen ~1,050 recipes),
  a write gate for test resets and a CI job building the main checkout's
  symlink shape, zod / markdown-to-jsx / simple-git / sharp holds lifted,
  `--input` at 3:1 and WCAG 2.2 AA, React 19.3 / Tailwind 4.3 / Playwright
  1.64 / Prettier 3.9 (`.git-blame-ignore-revs`), Thanksgiving extras, and
  the Make page redesigned (41h: the question as the title, tape labels,
  Count from, featuring by the matcher) with its MCP/CLI parity (41i).
  Overnight design-variant canvases for four pages are linked in the
  Close-out.
- `websites/recipe-website/docs/agent-epic-42.md` — epic 42: the variants
  Roger picked, built — the recipe page in cooking order (42c1: a sticky
  ingredients rail, confident step↔ingredient matches, heads-up notes,
  three wide columns), the cook view one step at a time with timer buttons
  and drinks counted (42c2), `/holidays` the almanac and `/holidays/<slug>`
  the menu (42e) with `holiday_list` / `holiday_get` for the agents (42h,
  59 tools / 45 pre-approved), `/shopping` plan at home / shop in the store
  (42g), `/drinks` pour from your shelf (42d), the homepage now and next
  (42f); epic 41's follow-ups (42a), a 100 px screenshot budget (42b), bean
  swaps and the `any bean` matcher on Make (42m, 42m2), search built in
  memory instead of IndexedDB (42s), and content: holidays across the year
  and 18 bean salads (42k, 42n). The next four design canvases (42j),
  "Roger to confirm" and Roger's steps are in the Close-out.
- `websites/recipe-website/docs/agent-epic-43.md` — epic 43: the 42j
  variants Roger picked, built on one facet model (43f, `facets.ts`;
  `tag:` matches a term's subtree only) — `/search` sorted by what it is
  (43s: a Narrow column, Drinks / Food bands, a `tag:` query opening on its
  term, ⌘K's "All N results"), `/tags` narrow it down (43t: the board with
  Find and Combine, term pages with Narrow chips, root pages), the meal
  plan in Plan / Cook modes with `planTimes.ts` (43p1) and C's run sheet
  (43p2), and the edit form review-then-save (43e1: the section rail,
  Start from, a duplicate check at Import; 43e2: tags by facet, ingredient
  rows, step checks, the drink Method); ingredient names (43n: ranges,
  synonyms, `canned X`; 43n2: "2 and 1/4 cups"), What can I make from an
  empty list with pattern items (`bean*`, `/regex/`) and both switches gone
  (43m), Ask — a question fills in a page, editor only (43q) — 42's
  follow-ups (43a) and a tag cleanup (43k: Other tags 90 → 0). No reindex;
  64 "Roger to confirm" items and Roger's steps are in the Close-out.
- `websites/recipe-website/docs/agent-epic-44.md` — epic 44, the curator in
  the editor: a model layer with tool calling and an agent loop (44a: Claude
  API, Ollama, OpenAI-compatible), the 45-tool grant bridged from the MCP
  registry with `web_fetch` and `web_search` (44b, SearXNG for qwen,
  Anthropic's search for Claude), the `agent` job kind with
  `transcript.jsonl`, `/api/agent` and `pnpm recipes agent` (44c), the
  `/curator` page and ⌘K's hand-off (44d), and a condensed prompt and tool
  view for qwen with a measurement harness (44e: 8b off is the local
  default, 12,288 stays, bulk tagging and web search go to Claude). No
  reindex; 23 "Roger to confirm" items and Roger's steps (SearXNG, workstation
  update, Pi deploy) are in the Close-out.
- `websites/recipe-website/docs/agent-epic-45.md` — epic 45: a quieter tag
  picker (45a: chips, a field and suggestions as you type), the edit page's
  "Fill gaps from the source" with marked estimates (45b: `fillGaps`,
  `estimateTimes`, the `fill` job, `pnpm recipes fill`), import errors that
  say what and where plus blank rows dropped (45d), and alternatives — a
  `choice` set of parallel sections the reader picks one of (45e1: the
  data, the recipe page, cook view, shopping, Make and `indexVersion` "2";
  45e2: the form's choice sets, ties and marked suggestions). Reindex
  automatic; the workstation and Pi run 45e1 (`f7a161a6`), not yet 45e2; 18
  "Roger to confirm" items and Roger's steps are in the Close-out.
- `websites/recipe-website/docs/agent-epic-46.md` — epic 46: an SSRF guard
  on every importer and editor fetch (46a: `guardedFetch`, `CheckedFetch`
  branding, per-hop checks), YouTube source keys and two flakes fixed (46b),
  a decisions checklist Roger answered (46c), the curator's $1 cost cap and
  newer web tools per run (46d), ⌘K holidays and card times (46e),
  per-option times on alternatives and "look for alternatives with the
  model" (46f, `indexVersion` "3"), 15 ingredient merges (46g), Roger's
  seven checklist changes (46h), and the first real Claude runs (46k: four
  asks on Sonnet 5, $0.59). Reindex automatic; deployed to the workstation
  and the Pi 2026-11-09; 24 "Roger to confirm" items in the Close-out, and
  the Playwright image pinned by digest (#331, Node 26 dropped corepack).
- `websites/recipe-website/docs/agent-epic-47.md` — epic 47, closed
  2026-11-17: DNS rebinding closed in the fetch guard (47a, a per-hop undici
  `Agent` pinned to the vetted addresses), the CMS `fileImportUrl` fetch
  guarded (47b), a content round of 58 recipes and three more rounds (47c),
  four design-canvas sets for `/curator`, `/jobs`, Settings + `/git` and the
  homepage awaiting Roger's picks (47d, built in epic 48), auth on Better Auth
  (47e: an app-owned `/login` that stays on the host you used, password only,
  remember this device, sign out everywhere), a step's stored "uses" (47f),
  the model suggesting it on demand (47g), "Edit with AI" on the edit page
  (47i, `recipes revise`), a recipe's own Notes with learned per-site
  selectors and a migration (47j), and 19 fixes found along the way (47h).
  No `indexVersion` change, so no reindex. Not deployed: the workstation and
  Pi run epic 46's `b54d0efe`; 59 "Roger to confirm" items and Roger's steps
  (workstation update, `deploy:pi`, sign in once per device, the optional
  `RECIPE_LLM_CLAUDE_API_KEY`) are in the Close-out.
- `websites/recipe-website/docs/agent-epic-48.md` — epic 48, closed
  2026-11-18: Roger's picks built — the seven epic 46 decisions he changed
  (48a: a tagging run's post-check of what its search found and it left out,
  one ⌘K holiday row while typing, prep + cook on a card with no total, King
  Arthur AP flour and a bare pepper merged, `/drinks`' Strength & method its
  own column, a holiday menu's drinks grouped as the reader picks), then
  variant B of the four 47d canvases (48b `/curator`, 48c `/jobs` with a
  page's own picture skipping the polite gap, 48d Sync & upkeep and Account &
  devices with an API token screen, 48e the homepage), a Next.js 16.4.6
  security bump (#343), and a content round (48k: 10 terms, two choice
  conversions, New England and Maine, 31 imports). Tag taxonomy version "4",
  so the editors reindex at start. Deployed to the workstation and the Pi
  2026-11-18; 30 "Roger to confirm" items and Roger's steps (sign in once per
  device, the optional `RECIPE_LLM_CLAUDE_API_KEY`, maybe pin Roast Turkey,
  try a token) are in the Close-out.
- `websites/recipe-website/docs/agent-epic-50.md` — epic 50, the shopping
  list as layers: base → rules (49a's merges, leave-off with water built
  in) → this list's layers (merge, rename, drop, amount, note, aisle by
  item id, on/off), the Changes and Left off panels and As written (50a);
  then "Tidy with the model" (50b, a per-run model picker, kept runs), the
  walkthrough (50c: one card at a time, "Always do this"), saved lists
  (50d), imports that follow linked recipes (50e) and the recipe page's
  group picker with holiday tag chips (#362). Closed and deployed
  2026-11-24; the confirm page (with the linked-recipe dry run s01–s05) is
  linked in the Close-out.
- `websites/recipe-website/docs/agent-epic-51.md` — epic 51, the curator
  by intent: `RECIPE_AGENT_MODEL` (qwen3.5:9b) and test cases e–i with a
  runner that scores any model (51a), search over steps and notes plus a
  judge step (51c), intents as code-run plans with "already have" in code
  and held writes (51b), the `/curator` redesign (51d: the intent row and
  guess, live steps, result cards) and Claude Code driving the curator
  (51e: the `curator-drive` skill, review notes on runs, a `BUILT_FROM`
  stamp). Cases e–i pass 3/3 on qwen3.5:9b (before, on the open loop, only the
  frother case passed). Then 51g (Roger's confirm changes: preferred
  sources as a setting, yields in pieces, dozens and whole items scaled,
  notes from `/curator`) and 51f (gram conversions: a King Arthur seed and a
  bank in `conversions/grams.json`, paste / bank / model on the edit page,
  every gram marked until kept, Show grams, Settings › Conversions,
  `recipes grams`). Closed and deployed to both machines 2026-11-28
  (`356f5d3b`); the confirm page, linked in the Close-out, is fully
  answered (round 2 all OK).
  SearXNG is permanent on the workstation.
- `websites/recipe-website/docs/agent-epic-52.md` — epic 52, follow-through,
  closed 2026-11-29 (main `86dce83c`): the curator unwraps an object sent
  as JSON text and a follow-up carries its parent's page text as stubs
  (52a, job `01M8MN48R3R0YM2BCH1KDZ87X9`); a recipe rename rewrites every
  link to it — recipes, groups, features, terms' text and pins, shopping
  items — in one commit (52b); imports keep a YouTube/Vimeo embed and never
  a raw video file (52c); "Refresh from the recipes" on `/shopping` and
  `recipes shopping refresh`, matching by ingredient name and asking before
  it drops lines (52d); cases e–i on Claude Sonnet 5 ($2.00: as good as
  qwen3.5:9b, 2–2.5× faster) and the online plan preferring a page over a
  video, with case j (52e). 52f's proposals for widening the curator are on
  the confirm page linked in the Close-out.
- `websites/recipe-website/docs/agent-epic-53.md` — epic 53, closed
  2026-11-30 (main `bf3d4e6f`): Roger's epic 52 answers built — "for N"
  scales a whole plan and every curation ask goes through `/curator` (53a),
  "butterm" settled from the recipe's steps (53c), preferred-source imports
  approved by the curator and taken slugs given a site suffix (53b), a
  shorter Claude prompt (53d), distinct picks that weigh the ask's
  constraints with case k (53e), SearXNG fallback engines and an honest
  "search returned nothing" (53f), and four qwen regressions the case
  rerun caught (53g). Cases e–k pass on qwen3.5:9b; the confirm page is in
  the Close-out.
- `websites/recipe-website/docs/agent-epic-54.md` — epic 54, closed
  2026-12-01 (main `2814b30e`): Roger's epic 53 answers built — a taken
  slug offered, the proactive suffix an advanced setting (54a); the open
  loop can't overwrite a meal plan (54b); the homepage strip, the pantry
  and the shopping list through `/curator`, with cases l–p (54c); tests
  that broke at the month's turn (54d). The confirm page is in the
  Close-out.
- `websites/recipe-website/docs/agent-epic-55.md` — epic 55, closed
  2026-12-01 overnight (main `69c69ce4`): taking a dish off a plan from
  `/curator`, with cases q and q2 (55c); two focus flakes with one cause, a
  `requestAnimationFrame` focus after an `await` that ran before React's
  commit (55a curator review, 55d shopping Split and Restore); the footer
  year pinned in the test servers for 2027 (55b). The forced-date trap
  (copy `.env.local` first) and the confirm page are in the Close-out.
- `websites/recipe-website/docs/agent-epic-56.md` — epic 56, closed
  2026-12-01 (main `01fa0a45`), Roger's answers on the 54 and 55 confirm
  pages:
  - several dishes off a plan, with Save all (56a, case r);
  - an ask with several parts, split and held part by part (56b, cases s
    and s2);
  - replacing a plan, with Before/After and a held `group_set_items` that
    fails if the plan changed (56c, case t);
  - "I bought eggs" naming the saved list it ticks, the plan rule in the
    recipe-curator skill, and the homepage date-line wait (56d);
  - the online plan's read budget after SearXNG's bing and brave (56e:
    `go/v1` rows dropped, failed reads forgiven, fits before enough).

  The w03 results and the confirm page are in the Close-out.

- `websites/recipe-website/docs/agent-epic-57.md` — epic 57, closed
  2026-12-02 (main `bc60abf3`), Roger's answers on the 56 confirm page and
  his pinwheel follow-up:
  - a follow-up to an online search searches again with its wishes added
    and what was shown left out, as online result cards (57d, case v);
  - one ask per line, the hint, `recipes agent --ask-file`, `drive.sh
start <intent> -` (57a, cases u and u2);
  - an online part's preferred-source imports approved as standalone
    (57b);
  - a name field, pre-filled, when a new plan is saved (57c);
  - a follow-up's picks meet its own wishes, fewer or none said rather than
    a miss, and a wish carries down later follow-ups (57e, from w03's
    case v).

  The w03 results and the confirm page are in the Close-out.

- `websites/recipe-website/docs/agent-epic-58.md` — epic 58, closed
  2026-12-03 (main `8aedc261`):
  - nutrition: a USDA seed, the bank and a recipe's label (58a), the panel
    and Add nutrition (58b), the page's own labels (58c);
  - wishes as chips (58d);
  - whole-day plans and their day grid (58e1, 58e2);
  - the online search on a bad night (58g);
  - real-run fixes (58h).

  The w03 results and the confirm page are in the Close-out.

- `websites/recipe-website/docs/agent-epic-59.md` — epic 59, closed
  2026-12-03 (main `d20d941d`), Roger's answers on the 58 confirm page:
  - "Plain names mean" in Settings › Conversions › Nutrition, and a label
    that follows the reader's choice pick with Compare options (59a);
  - the planner: leftovers to any later meal, egg dinners, a ~2,000 kcal
    default, Must on plan chips (59c);
  - page labels written only as the source page states them (any create
    or update re-reads it), "1.200 kcal" and "<1 g" read, and `recipes
nutrition-backfill [--apply] [--resume]` through a running editor —
    run on the real repo: 271 labels (59b).

  The backfill's numbers, the w03 results and the confirm page are in the
  Close-out.

- `websites/recipe-website/docs/agent-epic-60.md` — epic 60, closed
  2026-12-04 (main `9bd11871`), Roger's answers on the 59 confirm page:
  - the planner: a one-meal plan's calorie share and how many meals one
    cook feeds, in My days or the ask (60a; a rollback past it resets My
    days);
  - "ones that use X" in a search ask is a must, with the "or", hedge and
    "with or without" rules (60b);
  - a plain name's kind can carry the person's own piece and cup weights
    (60c).

  The w03 results and the confirm page are in the Close-out.

- `websites/recipe-website/docs/agent-epic-61.md` — epic 61, code closed
  2026-12-05 (main `b6d32f96`; PRs #1 and #2 on the recreated repo):
  - one model registry, Auto (Claude when the GPU is busy) and the import
    model choice on the form, CLI, HTTP, MCP and Settings (61a);
  - fill gaps, step uses, grams, nutrition, alternatives, Edit with AI,
    Tidy and Ask on the same registry, with an "other AI tasks" default
    (61b).

  The reviews, what's still to run and the confirm page are in the
  Close-out.

- `websites/recipe-website/docs/agent-epic-62.md` — epic 62, code closed
  2026-12-08 (main `a5c84647`; PRs #4–#21), Roger's four picks and the
  w03 misses:
  - linked recipes as a pick list imported as one batch (62a,
    `recipes linked <url> --pick`, `linked` on the MCP list tools);
  - a VRAM check before a local load (62b);
  - Ask keeps the words no tag places (62c);
  - the curator's online search: reads, musts, holidays, scratch dough,
    follow-ups (62e, 62f, 62g);
  - a linked homemade dough meets a from-scratch must (62h, Roger's f01);
  - "Continue with Claude" when a local curator run stops on a full GPU (62i);
  - a split count ("two standard and two non-standard") as quotas over the set, equipment asks searching the pan's uses (62j);
  - queued imports on `/curator` that finish with the page closed, and Import all (62k);
  - a roundup from a category or archive page whose SEO names one recipe, page by page (62l, Roger's Cookie Palooza);
  - `/import/batch`: links imported in turn, what needs you flagged (62m, `recipes import-list --links`);
  - "Add groups from the source" on the create and edit pages (62n);

  The w03 results, the owed GPU-busy checks and the confirm page are in
  the Close-out.

- `websites/recipe-website/docs/agent-epic-63.md` — epic 63, closed 2026-12-11 (main `ba72d931`), from the
  2026-12-09/10 overnight: a weekly-planning content round (50 recipes via `/curator` on
  Claude: seafood, beans, tofu, vegetarian, greens) and the curator fixed
  where it did poorly (PRs #23–#29):
  - imports tagged from the ask's words, name tidy (63a);
  - weeknight as a time, either-or no wish, "You have" by food (63b);
  - alternatives covered, near-twins, pan asks, lists, savory musts (63c);
  - leafy-greens musts, explainer pages dropped, refused sites asked once
    (63d);
  - the GPU lane guard and a spilled load re-decided, after the VRAM
    oversubscription OOM of 2026-12-09 23:34 (63e);
  - a plan's kind wishes: "fish twice", "a bean or lentil dinner", "lots of
    greens" (63f);
  - a Claude run's online search through Anthropic's web search (63g).

  The real checks, what's owed (the qwen w03 rerun, case x, e06) and the
  confirm page are in the doc.

- `websites/recipe-website/docs/agent-epic-65.md` — epic 65, code closed 2026-12-17 (main `b12e4bac`; PRs #37–#52), Roger's
  answers on the 63 confirm page and the 60 and 61 pages (was 62d):
  - judged preferred-source fits save themselves; the Pi plans on Claude's search (65a);
  - tags from the page's category, "quick" and cuisine from the ask, vegetarian
    alternatives, `recipes retag` (65b);
  - the planner: page-label servings, a starch side, a scale cap (65c);
  - USDA kind weights, a monthly Claude total, the GPU hook before the lane
    guard, Auto following your last pick (65d);
  - `/curator` as "Waiting on you" and "One at a time", `GET /api/agent/waiting` (65e);
  - the curator within reach, w03 fixes and the phone app: header link and
    shortcuts, a pan use that names the pan, vegetarian read in code, a
    share target and the icon badge (65f–65h);
  - Get ready to cook on the edit page (65i) and as a curator ask (65i2, the
    `ready` intent, cases rc–rc3);
  - select on `/search` to make or add to a group (65j);
  - the same recipe twice in a plan under different picks (65k) and a
    recipe's fill-ins filled per batch (65k2).

  The w03 results, what's still owed and the confirm page are in the doc.

- `websites/recipe-website/docs/agent-epic-66.md` — epic 66, code closed 2026-12-18 (main `6b739f02`; PRs #54–#66), Roger's
  asks of the day:
  - a quieter homepage: no Tonight, holidays with all their latest year's plans,
    dated plans in date order among them (66a);
  - `/curator` as one column, Ask → Working → Review, history at `/curator/history` (66c);
  - the Suggestions builder moved into `/curator` as "Build it", `/suggest` a
    redirect (66b, 66e);
  - the static export installable and offline, with shopping lists stored in the
    browser and built from the recipes (66d1, 66d2);
  - CI: one shared production build, shards cut by time, affected specs only,
    per-worker servers and state, six shards × two workers; a Recipe run from
    24.0 min to about 8.6, flakes fixed by root cause (66t1, 66t2).

  The open questions, what's still owed and the confirm page are in the doc.

- `websites/recipe-website/docs/agent-epic-67.md` — epic 67, code closed 2026-12-18 (main `c6c7404c`; PRs #69–#73), Roger's
  answers on the 66 confirm page and a bug report:
  - a holiday's plans by usefulness (this year's, later years marked, the latest
    earlier year folded) and "Start a <year> plan" (67a);
  - CI seams for `/shopping` and `/make` guarded by an import-graph test, shard
    timings refreshed, a gap-test flake fixed (67t);
  - the browser's recipe list stale after curator imports: `GET /search/version`
    stamps and per-import revalidation, no reindex needed (67r);
  - the static export dark by default, and a Suggestions page that needs no model
    (67b).

  The open questions, what's still owed and the confirm page are in the doc.

- `websites/recipe-website/docs/agent-epic-68.md` — epic 68, code closed 2026-12-19 (main `1453568c`; PRs #75–#78), Roger's
  answers on the 67 confirm page:
  - Bookmarks follow the current recipes: renames followed only for an unshared
    date, gone recipes marked, not dropped (68b);
  - the queued-Import end-to-end check back through a test-mode allowance for
    `/uploads/` on the server's own origin (68r);
  - CI shards by recorded time, four for a PR's whole suite, measured (68t);
  - one Suggestions core and one scale rule, and the `/curator` builder's
    no-model picker (68s); w03 on Claude 49/51, the two misses content drift
    (cases q and t now name Christmas Baking, t2 pins the ambiguous wording).

  The open questions, what's still owed and the confirm page are in the doc.

- `websites/recipe-website/docs/agent-epic-64.md` — epic 64, the editor as
  an installed app (PWA) from the LAN HTTPS address, Roger's eight decisions
  (D1–D8) and the phases:
  - installable: the manifest, theme colours, edge to edge (64a ✅), with
    Roger's "Ledger card" logo as every icon (64a2 ✅);
  - a hand-written service worker that never serves a stale editor page
    (64b ✅);
  - saved recipes offline (64c ✅);
  - the shopping list offline with an outbox that syncs back (64d ✅);
  - share target, shortcuts and offline specs (64e).

  64b–64d were built in epic 69.

- `websites/recipe-website/docs/agent-epic-69.md` — epic 69, code closed
  2026-12-19 (main `9ccb6f39`; PRs #79–#82), Roger's PWA picks 1, 2 and 4:
  - the editor's service worker and a Shopping list shortcut first on the
    app icon (69b, 64b);
  - saved recipes kept offline, the newest 100 (69c, 64c);
  - the shopping list offline, an outbox of absolute changes that syncs back
    (69d, 64d);
  - push notifications: a kitchen timer that alerts from another app, import
    and curator alerts; off unless VAPID keys are set (69n);
  - from closed PR #42: the editor dark by default, a build stamp in
    Settings and each shopping change journalled to `localStorage` first
    (69x).

  The traps, Roger's push steps, what's still owed and the confirm rows are
  in the doc.

- `websites/recipe-website/docs/agent-epic-70.md` — epic 70, an app shell
  for the installed editor and the export site (one window, its own tabs,
  always resumes, views side by side), Roger's decisions D1–D14
  (2026-12-19):
  - 70a, the spike: link capture, the single-window hand-off, the shell's
    history beside Next's (by Navigation API key; `history.state` and entry
    state don't survive Next's writes) and the saved session, all go; a
    test-only prototype at `/test-shell` and `/test-views` (a 404 outside
    Playwright's servers) in `editor/src/pwa/shellSpike/`, and Da1
    (`focus-existing`, confirmed by Roger);
  - the shell must live in a layout above the routes it mirrors: inside a
    page, a `router.refresh()` replaces its views ("Router traps");
  - 70a (e): N views in one app, no iframe — a page split into a server
    loader (the first paint, and an endpoint later) and a client view whose
    route is shell state; parallel routes and raw RSC payloads ruled out;
    the per-page cost survey, the endpoints, and "Challenges for Roger"
    (actions that redirect the window, the recipe page's server-only
    grams and nutrition);
  - then one window (70b), resume (70c), drafts in a store other views
    read (70d), tabs (70e), the export site (70f), views and layouts with
    presets and a view bus (70g) and kiosk mode (70h);
  - since 70f both apps share one shell: `common/shell/` (framework-free) and
    `common/components/AppShell/`, which each app sets up in its
    `src/pwa/shellInstance.ts` and imports through its `src/pwa/shell.ts`;
  - since 70i a link held down (or right-clicked) in the installed app opens
    the app's own menu; a kind of item gets an action there with
    `useRegisterItemActions` (`AppShell/itemActions.ts`), an owner's in
    `editor/src/pwa/OwnerItemActions.tsx`.

  The browser facts with sources, the manual checklist and the traps are in
  the doc.

- `websites/recipe-website/docs/shopping-usuals.md` — "Your usuals" on
  `/shopping`: `shopping/usuals.json`, and what is typed most weeks read from the
  content repository's history rather than a tally.
- `websites/recipe-website/docs/agent-epic-71.md` — epic 71, recipes you can
  count on: 71a, `/search` offline in the editor (a fifth kept page and
  `search-v1`, network first always) and "Also look in steps and notes"
  (`/search/text`, `textMatch.ts` shared with the curator's deep search); 71b,
  `recipes check-up-apply <file>` (a reviewed list of missing servings, times
  and tags; a dry run unless `--apply`) and `pageVideo`, "the page has a
  video" beside a recipe's source; 71d, "Re-read tags" on the recipe page and
  in `/search`'s Select (`retag`'s reading, ticked by a person, one commit),
  picks kept across searches, Select on tag pages; 71i, a search whose words
  are nowhere shows the closest word's recipes and says so (`closeWord.ts`,
  `SearchContext`'s `correction`); the phases proposed after it.
- `websites/recipe-website/docs/agent-epic-72.md` — epic 72, every recipe
  wherever you are: 72a, the installed editor with the editor out of reach
  draws any recipe, plan, tag, holiday or list (`/away`, `src/away/`) from one
  "library" document (`common/library/`, `/library/all` in both apps), this
  device's or the public site's, whichever is newer; `public/sw-away.js` tells
  a gone editor from a slow one in about two seconds. The public site is only
  read: no cookies, no scripts of it. A new page field is published only when
  named in `library.ts`.
- `websites/recipe-website/docs/taken-plans.md` — "Take it with me" on a meal
  plan (its recipes, a photo of each and its shopping list kept on the device,
  and what "ready" is said of), and Settings › On this device: what the app
  keeps, how big and how old.
- `websites/recipe-website/docs/away-changes.md` — changes made away from home:
  adding to a list or a plan, Made it, a shared link and a recipe's edit form wait
  on the device and are sent once the editor answers; how each is made once however
  often it is sent,
  how a clash is settled, and what a new kind of change needs.
- `websites/recipe-website/docs/private-pages-away.md` — the owner's own pages
  (leftovers, the diary, cookbooks, what's on hand) with the editor out of reach:
  one document, `/library/mine`, kept for the signed-in owner only and deleted at
  sign-out, apart from the library the public site publishes; what can be changed
  there.
- `websites/recipe-website/docs/saved-everywhere.md` — saved recipes on each of a
  person's devices: a TinyBase store beside `recipe_bookmarks`, which every page
  still reads, how two lists become one, and what sign-out does with it.
- `websites/recipe-website/docs/shopping-shelf.md` — Shop keeps the screen on,
  and Done shopping asks whether what was bought goes on the shelf (what's on
  hand): what is offered, both lists it goes on, and how it waits offline in the
  shopping outbox.
- `websites/recipe-website/docs/shopping-live.md` — one list open on two phones:
  the app's one event stream (`/api/shopping/events`), which says a version and
  never the list, and the rules that keep a tick from coming back undone.
- `websites/recipe-website/docs/overnight.md` — the installed editor's kept
  copies brought up to date with the app closed: what it refreshes, where the
  browser allows it, and that it never sends anything.
- `websites/recipe-website/docs/title-bar.md` — the installed app's tabs in the
  window's title bar, on a computer: who turns it on, `--title-bar-height`, and
  what covers the whole window starting under it.
- `websites/recipe-website/docs/side-by-side.md` — a meal plan and a recipe in one
  window: which links open beside, what the page beside is drawn from, and what a
  component needs to be right in half a window (`usePageAddress()`, widths that are
  the pane's).
- `websites/recipe-website/docs/deploy-pi.md` — `pnpm deploy:pi`: the arm64
  editor image built here, run on the Pi `uraninite` with `docker run`,
  indexes built here and swapped in; setup, rollback, traps, and the proposed
  workstation/mirror roles.
- `websites/recipe-website/docs/save-check.md` — does saving a recipe work in the
  build an update installed: `pnpm workstation save-check` and `pnpm deploy:pi
--save-check` sign in, edit and save on a temporary copy, never the real
  recipes. What it checks, what it can't, and what to do when it fails.
- `websites/recipe-website/docs/shopping-trips.md` — a dated plan as two trips on
  one list: which lines won't keep, the two fields on an item (`day`, `buyOn`),
  and how what waits comes back by itself.
- `websites/recipe-website/docs/deploy-export.md` — the public site
  (`recipes.rogermparent.dev`) on Cloudflare Pages: Build and Deploy, the
  one-time setup, going back, and Pages' limits (20,000 files: what a recipe
  adds, how Build keeps it to 8, and the CI check that builds 1,500 recipes).
- `websites/recipe-website/docs/light-first-visit.md` — search and ⌘K load when
  they are first used: `useSearch()` needs a `SearchProvider` of its own (the
  root layout has none), what to use instead on other pages, and what keeps ⌘K
  working offline.
- `websites/recipe-website/docs/public-site-offline.md` — the public site on a
  weak signal or none: a kept page after 4 seconds, always with its age and an
  offer of the newer one, every recipe kept for the installed app or from
  Saved's button (`/kept`, drawn from `/library/all`), and the Install card.
- `websites/recipe-website/docs/in-season.md` — `/in-season`, the month's
  produce with the recipes for it: whose charts the months come from, which
  recipes count, and the region setting.
- `websites/recipe-website/docs/bottom-bar.md` — the phone's bottom bar: the four
  pages picked on each device (Settings › Bottom bar, or the phone's menu), and
  the number of things left to buy on Shopping.
- `websites/recipe-website/docs/way-back.md` — the screens for a wrong address, a
  page that crashes and the whole app crashing, in both apps (one component,
  `common/components/WayBack/`), and `/test-crash` to see them.
- `websites/recipe-website/docs/drinks-menu.md` — the guests' drinks menu
  (`/drinks/menu` makes the QR code, the public site's `/menu` is what guests
  see), `/drinks/bar`, guests' orders in line at home (a small server of its
  own, never the editor's pages), `/drinks/round`, several drinks made at once, and `/drinks/party`,
  people and hours as bottles, limes and ice on the shopping list.
- `websites/recipe-website/docs/cookbooks.md` — `/books`, paper cookbooks
  searched by their own indexes: photos read free unless Claude is picked (no
  Auto there), what is kept (dishes and pages, never a page's text), and why it
  is no content type.
- `websites/recipe-website/docs/homepage-holiday.md` — Next up on the homepage: a
  holiday's plan leads with its recipes and the menu's are smaller ideas under
  them; which plan that is, and what the public site shows of it.
- `websites/recipe-website/docs/goes-with.md` — "What goes with this" under a
  main dish: which recipes it can offer, where each reason comes from (plans,
  cuisine, a shared ingredient, a free oven), and why it asks no model.
- `websites/recipe-website/docs/step-video-times.md` — where each step is in a
  recipe's video: "Show me" on the step, the page where the times are set,
  `Recipe.videoTimes` and why it isn't on the steps (a new recipe write path calls
  `withVideoTimes`), and guessing them from chapters and captions, no model.
- `websites/recipe-website/docs/send-recipe.md` — "Send this recipe": a link to
  the public site, offered only once that site has the recipe, and whether what
  it has is older than the editor's (each published page says which version it
  is); a link to the editor, with who can open it; or the whole recipe as text;
  and Print, which says the size on the paper.
- `websites/recipe-website/docs/save-bookmark.md` — the "Save recipe" bookmark
  (Settings › Tools): the page you have open, signed in or not, into the
  new-recipe form; what is trusted on the way (`/new-recipe/clip`, the
  `form-clip` job).
- `websites/recipe-website/docs/read-everything.md` — "Read everything" on the edit
  page and after an import: one job for every AI part (`readAll.ts`), one review
  with a before and after each (`readAllReview.ts`, over the form as it is now),
  one press that takes them all and saves; the older actions folded under it.
- `websites/recipe-website/docs/reread-source.md` — a page whose recipe data has
  the ingredients and no steps (or stops short of what it shows): how an import
  reads the rest, "Re-read the page" on the edit page, which never replaces a
  field unasked, and `recipes health`'s list of recipes with half their text.
- `websites/recipe-website/docs/account-links.md` — Settings › People: a one-time
  link that invites someone or resets a password, why it works only on the editor
  that made it (`packages/auth/links.ts`), what a reset ends on both editors
  (`signedOutBefore`), and `pnpm account-link` when nobody can sign in.
- `websites/recipe-website/docs/change-a-line.md` — one ingredient or step
  changed on its own (`saveLine`): when it is refused, what goes with the line,
  Undo, and what the recipe page still needs.
- `websites/recipe-website/docs/recipe-history.md` — a recipe's earlier versions
  (`/recipe/<slug>/history`, linked from its edit page): what each save changed,
  and putting a version or a part of it back as a new save, never over a newer
  change.
- `websites/recipe-website/docs/app-state.md` — the app's stored state
  (`common/state/`): what a person has set or half done, by what it is about
  (a recipe's scale, the cook view's ticks, a form's unsaved draft), how long
  it counts, what sign-out clears, and what is still to move there (picks,
  settings). Add a kind there rather than another `localStorage` key; a new
  form keeps its typing with `useDraft` (or `useFieldsDraft` for a plain one).
- `websites/recipe-website/docs/whats-new.md` — what the app tells after an
  update: a merged PR's own title, or the line in `whats-new/<name>.txt`.
- `websites/recipe-website/docs/cook-screen.md` — cooking from the screen: a
  finished step stays readable, 44px touch areas (`touch-tall`), Clear ticks and
  a cancelled timer with Undo, and the small window that stays on top on a
  computer.
- `websites/recipe-website/docs/cooking-now.md` — several dishes on the go in the
  cook view, the strip on every other page (it shares the timers' tray and its
  `--timer-tray` room), and a timer for anything.
- `websites/recipe-website/docs/cook-another-screen.md` — "Carry on here": a dish
  started on one signed-in screen, carried on on another with its step, ticks,
  scale and timers, and which screen is right when they differ.
- `websites/recipe-website/docs/cook-aloud.md` — the cook view read aloud by the
  device's own voice, with buttons for messy hands; nothing listens.
- `websites/recipe-website/docs/pick-a-side.md` — the buttons under an "X or Y"
  ingredient line: which lines have them, and what follows a pick.
- `websites/recipe-website/docs/plan-make-ahead.md` — a plan's make-ahead work
  on real days ("Start this today"): which day a dish is eaten, how a wait is
  counted back, the thawing rules (always in the fridge, the USDA's days), and
  what phone alerts for it would need.
- `websites/recipe-website/docs/done-temperatures.md` — the USDA's inside
  temperatures on the step that cooks the meat: the table and its source, which
  step, when nothing is said, and what the recipe page still needs.
- `websites/recipe-website/docs/dinner-clock.md` — "Eat at" on a meal plan:
  one list of every dish's steps counted back from the meal, what happens when
  it runs late (nothing is shortened), and two heats in one oven.
- `websites/recipe-website/docs/pan-scaling.md` — "My pan" and "What I have"
  beside the scaler: how a recipe's pan is read (and when it asks instead), how
  much each pan holds and where that comes from. It sets the scale only; times
  and oven heat are never rewritten.
- `websites/recipe-website/docs/ready-by.md` — "Ready by" on a recipe: its steps
  counted back from a time, overnight waits included, and what it offers when that
  means a start at night (never a shorter wait).
- `websites/recipe-website/docs/ui-overhaul.md` — the UI roadmap.
- `websites/recipe-website/docs/ingredient-swaps.md` — "Out of it?" on the
  recipe page: what to use instead of an ingredient, how much, and what it does
  to a bake or brings in. Written from `common/util/swapTable.ts` by
  `test/swaps.test.ts` (`-u`): change the table, never the page.
- `websites/recipe-website/docs/photo-move.md` — a card's photo grows into the
  recipe's page and shrinks back on Back: when it runs, why it isn't the
  browser's view transition, and that nothing ever waits for it.
- `websites/recipe-website/docs/usual-week.md` — your usual week: a line for each
  weekday's dinner in Settings › My days (`usualWeek`), how it is read, and how
  every plan follows it unless the ask says otherwise.
- `websites/recipe-website/docs/made-it.md` — the cooked log (71f): "Made it"
  on the recipe page and in the cook view, one committed file per cooking in
  `<content>/cooked/`, never indexed and never on the export. Since 72a a
  signed-in tick on a meal plan is an entry too, and the planner leaves out
  what was cooked or planned in the last three weeks. Since 72b a finished
  plan asks "How did it go?" and the next one starts from the answers
  (`cooked/plans/<plan>.json`; the notes go in the log, never on the plan,
  which is public). Since 72c `/made` is the kitchen diary, the log by month
  with the cook's photos (`cooked/photos/`): signed in only, never through the
  site's image transforms, never on the public site.
- `packages/pages-collection/docs/citations.md` — sources in a page's text:
  `[^key]` marks and the source's own lines, why not a tag, what a source may
  hold, the closed Credits box that keeps names off the screen (`[^credits]:`),
  and the verdict label that isn't built.
- `packages/cms/docs/site-history.md` — `/history` in the portfolio editor and
  the resume builder: what a row's "Put back" means, menus and site details in
  the history, and the private backup (a place the owner names, only where the
  host turns a stranger away, never with force).
- `websites/recipe-website/docs/leftovers.md` — `/leftovers`, what is in the
  fridge and the freezer and what to eat first: one committed file per dish,
  never public; and `common/util/keepTimes.ts`, how long food keeps, where every
  number names the page it was read on (add none from memory) and nothing is
  ever called safe.
- `websites/recipe-website/docs/use-first.md` — "Use first" on `/make`: the day
  each thing went on the shared shelf (`inventory/since.json`), and
  `common/util/freshKeeps.ts`, how long fresh food keeps, under the leftovers
  table's rule on sources.
- `packages/cms/docs/incremental-regeneration.md` — how the engine
  invalidates and rebuilds derived state.

## Verification

```
pnpm --filter recipe-editor typecheck
pnpm --filter recipe-website exec tsc --noEmit
pnpm exec vitest run
pnpm --filter recipe-editor e2e-dev -- <spec>
```

The suite is **Playwright**; the root and recipe-website READMEs' test
sections say how to run it. `e2e-dev` runs against `next dev`; `pnpm
--filter recipe-editor e2e-start` builds and runs production. Prettier runs
on commit via lint-staged. A spec that interacts with a server-rendered
control right after a full page load waits for it to hydrate first —
`expectHydrated` in `playwright/support/hydration.ts` (40f) — or the click
is lost, a controlled `<select>` resets, or a form posts natively. CI's Recipe
suite runs on one shared production build, per-worker state (a PR's whole suite on 4×2 shards, 12 PR shards at once over all PRs; a ship group on 6×2; and narrowed runs get about 10 minutes of recorded time per shard), and a PR runs only the specs its changes reach (the
`full-e2e` label runs all; a ship group always does, and main's own run ends at once when its commit is one a group tested). The narrowing seams in shared
code (`ShoppingPage/`, `MakePage/`) are guarded by an import-graph unit test
(`test/playwrightAffected.test.ts`) that fails when another page starts importing
one of their files.

## Shipping a PR

A PR is shipped by the ship runner on the workstation, not by hand: open it
from a `claude/*` branch and add the `ship` label (or put `Ship: ready` in its
body). Once this repo's checks pass on the PR's head, the runner merges it
with the other waiting PRs on a `ship-queue/<id>` branch, where the workflows
named in `groupChecks` (`.ship-runner.json`) run once, in full, for all of
them. When they are green it runs the gate in `.ship-runner.json` on that same
commit (install, a production build, and the curator cases when the curator
changed: no case may score worse than main), moves main to it, then updates
the workstation editor and deploys the Pi. A PR need not be up to date with
main. A group that fails is tested in halves until the PR that fails is found.
It reports as the `ship-runner` status and one PR comment; a failure swaps the
label for `ship-failed` (add `ship` again to retry the same commit).
Both updates save a recipe on a temporary copy before they switch to the new
build, and keep the old one unless that passes (`docs/save-check.md`).
`Ship-Deploy: none` in the body merges without deploying. A change to the
gate itself is a change to `.ship-runner.json`, which takes effect only once
it is on main. A workflow renamed in `.github/workflows` must be renamed in
`groupChecks` too: a group waits for every workflow named there.

A PR's title is what the app tells its owner after the update, so write it for
the person using the app. `websites/recipe-website/whats-new/README.md` says how
to say it better, or say nothing.

## Worktrees

A fresh worktree under `.claude/worktrees/` is missing two gitignored files,
and both gates misbehave without them: copy `editor/.env.local` (no
`AUTH_SECRET` fails ~40 e2e tests) and `export/next-env.d.ts` (without it
`tsc --noEmit` reports `TS18003`) from the main checkout first. The portfolio
editor needs the same `AUTH_SECRET`: `websites/portfolio/editor/.env.local`
is missing from the main checkout too, so copy the recipe editor's there before running
portfolio Playwright (`[auth][error] MissingSecret` fails every signed-in
spec otherwise).

Killing a Playwright run mid-flight leaves stale LMDB envs (`MDB_BAD_RSLOT`,
phantom ENOENTs); recover with `rm -rf test-content test-settings test-remotes
test-clones test-jobs test-workers` from `websites/recipe-website/editor`.

An old worktree carries an old `editor/.next`: after a big merge Turbopack
spends minutes compacting that cache and the first request never returns, so
Playwright's `webServer` times out at 120 s while `next dev` reports "Ready".
`rm -rf websites/recipe-website/editor/.next` before the first run.
