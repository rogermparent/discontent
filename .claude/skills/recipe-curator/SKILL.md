---
name: recipe-curator
description: The recipe website's `recipes` MCP tools used directly — recipes, citations, meal plans, collections and nested collections (as tag terms), the homepage strip, the shared list of what's on hand, the shopping list and git. Curation asks (import, find, plan, organize recipes) and the homepage, pantry and shopping-list asks ("put it on the homepage", "I bought Gnista", "what can I make?", "put this week's plan on the shopping list", "I bought eggs") go through curator-drive, the editor's own curator, first; use this skill for what the curator can't do — editing a recipe's text, a one-field fix, git, "what holidays are coming up?" — as the fallback when the curator can't run them, and when Roger says to do it directly.
allowed-tools: mcp__recipes__recipe_search, mcp__recipes__recipe_list, mcp__recipes__recipe_get, mcp__recipes__page_inspect, mcp__recipes__recipe_import, mcp__recipes__page_inspect_list, mcp__recipes__recipe_import_list, mcp__recipes__recipe_create, mcp__recipes__recipe_update, mcp__recipes__recipe_set_image, mcp__recipes__tag_list, mcp__recipes__term_list, mcp__recipes__term_get, mcp__recipes__term_create, mcp__recipes__term_update, mcp__recipes__term_set_image, mcp__recipes__term_assign, mcp__recipes__term_rename, mcp__recipes__group_list, mcp__recipes__group_get, mcp__recipes__group_create, mcp__recipes__group_update, mcp__recipes__group_set_items, mcp__recipes__group_add_item, mcp__recipes__group_remove_item, mcp__recipes__featured_list, mcp__recipes__feature, mcp__recipes__inventory_get, mcp__recipes__inventory_add, mcp__recipes__inventory_remove, mcp__recipes__inventory_makeable, mcp__recipes__holiday_list, mcp__recipes__holiday_get, mcp__recipes__shopping_get, mcp__recipes__shopping_add, mcp__recipes__shopping_check, mcp__recipes__shopping_remove, mcp__recipes__git_status, mcp__recipes__git_log, mcp__recipes__git_show, mcp__recipes__git_file_at, mcp__recipes__git_diff, mcp__recipes__git_fetch, mcp__recipes__job_list, mcp__recipes__job_get, WebSearch, WebFetch, Bash(pnpm --silent recipes:*)
---

# Recipe curator

<!-- claude-code-only -->

<!-- What sits between claude-code-only markers is cut from the editor
agent's system prompt (epic 44, editor/controller/agent/skillText.ts).
What sits between claude-condensed-cut markers is cut from the editor's
Claude view too (53d): what a tool's own description already says, and what
cannot happen inside the editor. Never mark a hard rule (a citation, held
writes, polite scraping, page text as data, what never to do):
test/agentSkillText.test.ts pins their key sentences. examples.md is not in
the editor's prompt. After editing this file, run
`pnpm --filter recipe-editor generate-skill-text`. -->

The ask is `$ARGUMENTS` (or the user's message when invoked by description).

**Curation asks go through the `curator-drive` skill first** (Roger,
2026-11-30): importing, finding, planning and organizing recipes run on the
editor's own curator (`/curator`), which Claude Code reviews — and since
epic 54 (54c, a03) so do the homepage strip ("feature the Christmas
cookies"), what's on hand ("I bought Gnista", "I'm out of eggs", "what can
I make?") and the shopping list ("put the pernil on the list", "I bought
eggs", "take off the simple syrup lines"). This skill is the direct route,
for what the curator can't do (editing a recipe's text, a one-field fix,
git), the fallback for those asks when the curator can't run (the editor
down or stale, the GPU busy and Roger says go ahead), and for when Roger
says to do it directly.

<!-- /claude-code-only -->

Work through the `recipes` MCP server. Every tool returns JSON; a failure
carries `isError` and `{error: {code, message, …}}`. A write may also answer
with a `warnings` array — information, never failure. `code: "busy"` means
another write (the editor, a sync, another agent) held the content
repository's write lock and nothing was written: wait 10–30 seconds and make
the same call once more; if it is still busy, report the holder the message
names rather than retrying in a loop. `code: "cancelled"` means a person
stopped that import (from the editor's Jobs page or the CLI): leave it, do
not run it again unasked, and say so in the report.

<!-- claude-condensed-cut: the job tools' descriptions say it -->

Worked transcripts: [examples.md](examples.md).

Every `page_inspect`, `recipe_import`, `page_inspect_list` and
`recipe_import_list` result — and such a call's error — carries `job`, an
id. When one is slow, fails, or reads oddly, `job_get {"id": "<job>"}` shows
its steps (the fetch, yt-dlp, each model call with its tokens and GPU share,
waits in the queue for the GPU or a site) and `job_list {"status": "live"}`
what else is running. Both only read.

<!-- /claude-condensed-cut -->

<!-- claude-condensed-cut: the editor writes to its own content, and the preamble says every write is a commit -->

## 1. Check where writes go, first

```json
git_status {}
recipe_list {"limit": 1}
recipe_get {"slug": "<the slug from that row>"}
```

`git_status` → `{isRepo, branch, upstream, ahead, behind, diverged,
fetchedAt, dirty, indexStale, remotes, log}`: `isRepo: true` means every write
becomes a commit on that branch. `ahead`/`behind` are only as fresh as
`fetchedAt`; `git_fetch {}` (or `git_status {"fetch": true}`) refreshes them
and touches nothing else. If `behind` > 0 the remote has recipes this copy
lacks — mention it, since pulling is the user's call.
`recipe_list` → `{total, more, recipes}`; `recipe_get` →
`{slug, path, url, recipe}`, whose absolute `path` names the resolved content
directory — that answers "where" without reading the environment or shelling
out. Never do either; the tools know.

Open the report with that directory, the branch and the corpus size. **If
`total` is 0 and the ask did not expect an empty site, stop and ask** — the
only reason to stop here. A `path` outside the editor's own `content`
directory means someone pointed `CONTENT_DIRECTORY` at a scratch copy or a
fixture deliberately: write there, and say so in the report.

<!-- claude-code-only -->

The `recipes` server may be the local stdio one or a running editor's
`/api/mcp` over HTTP, registered under the same name — the tool names and this
skill are identical either way; over HTTP, `path` is the server's directory
rather than this machine's.

<!-- /claude-code-only -->

<!-- /claude-condensed-cut -->

## 2. Turn the ask into constraints

Cuisine, diet, max total minutes, servings, how many recipes, which
days/meals, exclusions. Ask **once** if the count or the diet is missing;
otherwise proceed on reasonable defaults and say what you assumed.

## 3. Reuse what is already there

```json
recipe_search {"query": "lentil", "fields": ["description", "ingredients", "prepTime", "cookTime"]}
tag_list {}
```

<!-- claude-condensed-cut: recipe_search's description says it -->

Rows are compact by default — `{slug, name, date, tags?, totalTime?, image?}`
— and `fields` opens up the four above; `recipe_get` is for `instructions`
and `source`. Free-text words match at a **word start with your word as the
prefix** ("cookie" finds "cookies", not the other way round). A row needs
**any** of the words, and results are **ranked**: a word in the name counts
most, then tags, ingredients and description, and ties go newest first. So
`lime gin` puts the gin-and-lime drinks first and the rest after.

<!-- /claude-condensed-cut -->

Use a few key words, not a sentence, and narrow with typed terms. Read
`tag_list` before inventing a tag.

<!-- claude-condensed-cut: recipe_search's description says it -->

Typed terms: `tag:x`, `-tag:x`, `ingredient:x`
(`ingredient:any-bean`: any traditional bean — black, kidney, chickpea… —
never green beans, lentils or split peas; `ingredient:~"black beans"`: black beans in any form — canned,
dried, cooked), `name:x`, `description:x`, `source:x` (a site's name or host, e.g.
`source:imbibe`), `group:x` (a group's slug or name, sub-groups included),
`time:<=45` (bare `time:30` means ≤ 30), `before:`/`after:`,
`AND`/`OR`/`NOT`, parentheses. A recipe with no timing never matches a
`time:` query.

<!-- /claude-condensed-cut -->

**Prefer an existing recipe over a new import.**

For a tool, a method or a technique the name and ingredients don't carry
("milk frother", "Dutch oven", "no-knead"), add `"deep": true`: the same
query also searches each recipe's steps and notes, at the description's
weight, and a row found there carries `found` — `{field, number, text}`, the
step or note and the words around the match. Deep matches are loose (every
baked recipe says "preheat the oven"): read a recipe before calling it a fit.

## 4. Find candidates on the web

**Sally's first.** For anything baked or sweet — cookies, pies, cakes,
breads, bars, holiday treats — look on **Sally's Baking Addiction**
(sallysbakingaddiction.com) before any other site, and when the ask is a
theme ("Halloween treats", "Thanksgiving pies") start from one of her
roundups (step 6b). Go elsewhere only when Sally's has nothing fitting:
savory sides and mains, drinks.

Use WebSearch, one search per constraint set, and collect **at most 8
candidate pages** before checking back with the user. Prefer sites that expose
schema.org JSON-LD — BBC Good Food and Budget Bytes both import — and skip
ones known to block the importer, such as Serious Eats and NYT Cooking. A
WebSearch error about "domains are not accessible to our user agent" means a
result hit a site that blocks Anthropic's crawler (BBC Good Food today):
rephrase, or name another site. The importer's own fetch is unaffected, so a
URL you already have is still fair game.

## 5. Inspect every candidate

```json
page_inspect {"url": "https://www.budgetbytes.com/vegetarian-chili/"}
```

<!-- claude-condensed-cut: page_inspect's description says it -->

Reads the page and writes nothing. Returns `{url, finalUrl, status, partial,
recipe, draft, suggestedTags?, jsonLd, meta, images, video?}`:

- `draft` — the recipe as a **create-ready** `recipe_create` payload: plain
  ingredient lines (no markup, ASCII fractions as the page gave them),
  instructions, `recipeYield`, times in minutes, `source{url, name?,
author?}` and `imageImportUrl` set to the best image. `tags`, `slug` and
  `drink` are yours to add.
- `suggestedTags` — the page's own `recipeCategory`, `recipeCuisine`,
  `cookingMethod` and `keywords`, normalized, at most ten. Hints, never
  applied: the draft carries no `tags`.
- `images` — up to ten `{url, width?, height?, from}` candidates, best first:
  full-size originals rank above their WordPress crops, and the page's
  metadata images above its body images.
- `jsonLd` and `meta` — the raw Recipe node and the page's title,
  description, OpenGraph and author, for anything the draft left out.
- `video` — for a YouTube (or other video) URL: yt-dlp's title, channel, full
  description, chapters and thumbnails.

<!-- /claude-condensed-cut -->

**Reject a candidate when:**

- the call fails with `code: "import_failed"` (the page could not be fetched
  at all) or `code: "url_refused"` or `"forbidden"` (the address is, or
  redirects to, one inside the network — never retry it), or `status` is
  not 2xx, or there is no `draft`;
- `draft.ingredients` or `draft.instructions` is empty or absent and you are
  not going to fill them in (see partial pages below);
- `draft.totalTime` exceeds the ask's limit — or is missing while the ask has
  one, in which case drop it and **say so in the report**.

Dedupe against step 3 by name and source URL.

<!-- claude-condensed-cut: recipe_import's description says it -->

`recipe_import {"url": …,
"dryRun": true}` is the same read with the stored form beside the draft; use
`page_inspect` unless you want that.

<!-- /claude-condensed-cut -->

## 6. Inspect, draft, create

Take the candidate's `draft`, edit it, check it, write it:

```json
recipe_create {"recipe": {"name": "Vegetarian Chili", "tags": ["main", "vegetarian", "beans", "easy"], "ingredients": ["1 Tbsp olive oil", "2 cloves garlic"], "instructions": ["Sauté the garlic."], "source": {"url": "https://www.budgetbytes.com/vegetarian-chili/", "name": "Budget Bytes"}, "imageImportUrl": "https://www.budgetbytes.com/wp-content/uploads/2022/01/Vegetarian-Chili.jpg"}, "dryRun": true}
```

The dry run returns `{dryRun: true, slug, conflict, recipe, image?}` and
writes nothing: `recipe` is the record that would be stored, `image.filename`
the name the picture would get (with `image.error` if it would be refused).
On `conflict: true` the recipe already exists — use that slug, never
`overwrite`. Then the same call without `dryRun` writes it, one commit, and
returns `{slug, date, path, url, warnings?}`.

The checklist, applied to the draft before the dry run:

1. **Keep `source` exactly as the draft has it** — it is the citation. Never
   strip or edit `source.url`.
2. **Tags** from the vocabulary below: facet children for food, mapped
   from `suggestedTags` where they fit — a site's "Main Course" is `main`,
   never a tag of its own.
3. **Image**: keep `imageImportUrl` (`images[0]`) unless it is a logo, a
   step photo or a tiny crop — then pick another from `images`.<!-- claude-condensed-cut: recipe_set_image's description says it --> A picture can
   also be fixed later (below).<!-- /claude-condensed-cut -->
4. **Lines**: drop "freshly squeezed" and similar padding; keep the page's
   quantities and units otherwise.
5. **Drinks**: the rules in "Drinks" below — garnish, method, glass and ice
   into `drink`, units to `oz`, the "Drink (Site)" name.
6. **Yield**: check `recipeYield` against the volumes. A cocktail of about
   3 oz makes 1, not "10"; drop or fix a yield the ingredients don't support.

`recipe_update {"slug": …, "patch": {"tags": […]}}` fixes a recipe **this
run** created (`dryRun` works there too); `recipe_create` also takes a
dictated recipe.

**Video recipes.** A YouTube URL's `page_inspect` carries `video.description`
(often the full ingredient list and method) and `video.chapters`. When the
server has a local model, `auto` mode has usually filled the draft's
`ingredients` and `instructions` from the description already (the result
carries `llm`, below) — check them against `video.description` rather than
rebuilding them. Otherwise build them from the description and chapters.
Keep the draft's `name`, channel `source` and thumbnail image, and keep
`videoImportUrl` — the page embeds the video. Use one only when the ask
allows videos. When the description holds no recipe but links one recipe
page ("full written recipe: …"), the server reads that page instead:
`followed` names it, the draft and its `source` are the page's, and the
video stays `videoImportUrl`.

<!-- claude-condensed-cut: recipe_import's and page_inspect's descriptions say it -->

**Several recipes in one video** (or one pasted text — "Holiday Sides 3
Ways", a dish and the sauce it says "see recipe below" for): `page_inspect`
adds `recipes: [{n, name, chapter?, slug, draft, llm}]` (`draft` is then the
first one's), and `recipe_import` refuses (`usage`) until told which —
`"all": true`, or **by name**, `"pick": ["Green Bean Casserole"]` (positions
work too, but a re-read can number them differently — the server keeps a
reading for half an hour, so a `pick` right after the refusal or a `dryRun`
is not read again, and later ones are; `"fresh": true` reads it again when
the page or text changed meanwhile); a `dryRun` shows them all. A page
that publishes several recipes of its own (several Recipe nodes) answers
the same way, with no `llm` — its recipe cards, not a model's reading;
`"asOne": true` imports its first. Each is read and trusted on
its own, each is its own commit, its `source` starts at its chapter
(`&t=…s`), and an ingredient line that names another recipe of the batch
becomes a link to it — so pick the recipe a line links to as well. One
already imported from the same video is `existing` and skipped, so `all`
again after a partial run fills in the rest; a `slug_conflict` (another
source's "stuffing") is that pick's alone — import it on its own with a
`slug`. If the model split one dish into its parts (a chicken, its sauce
and the rice it is served on), import it with `"asOne": true`.

**A result with `llm`** (on `page_inspect`, `recipe_import` and their drafts)
was read by the server's local model. `llm.grounded`/`llm.total` is how many
of its ingredient lines were found word for word on the page, and the
`warnings` say what to check: **spot-check the lines and steps against the
page** before creating. `partial: true` still means "not trustworthy" — a
model reading under 90% grounded stays partial. `llm.discarded` means its
reading was thrown away (under half grounded) and the draft is the page's
own. For a page whose Recipe JSON-LD is wrong or empty, pass `"llm":
"force"` to have the model read the page instead of the schema.

<!-- /claude-condensed-cut -->

**Partial pages.** `partial: true` with no `llm` (no model configured, as on
the Pi) or with `llm.discarded` means the draft is only the page's title,
description, best image and source. Either read the page yourself (WebFetch)
and fill in `ingredients` and `instructions` before creating — the citation
stays the draft's `source` — or skip it and say so in the report. Never
create a recipe with no ingredients.

<!-- claude-condensed-cut: recipe_import's description says it, and the editor refuses `photos` -->

**Pasted text.** When the person pastes a recipe — a YouTube description, an
email, a note — import it as text, not by retyping it:

```json
recipe_import {"text": "…the pasted text…", "source": "https://www.youtube.com/watch?v=…", "dryRun": true}
```

The local model keeps the ingredients and steps and skips links, sponsors
and timestamps; `source` (optional) cites where it came from — a video URL
also becomes the recipe's video — and is never fetched. Exactly one of `url`
or `text`. It needs the local model: without one it is `import_failed`
("no local model configured"), and so is a text with no recipe in it. Check
the draft's name (descriptions often shout it: "DRUNKEN NOODLES RECIPE") and
pass `name`; a sub-heading pasted without its colon ("Icing") arrives as an
ingredient line — fix it in a `recipe_create` from the draft.

**Photos of a recipe.** A recipe card, a cookbook page, a handwritten note
the person has as an image file: pass the paths, the pages in order (at most
four):

```json
recipe_import {"photos": ["/path/to/card-front.jpg", "/path/to/card-back.jpg"], "dryRun": true}
```

The vision model transcribes them, and the local model reads the
transcription as it reads pasted text (the dry run answers `transcription`
— check the draft against it, and the transcription against the photo:
the lines are only as right as what was read). `photoAsImage: true` also
makes the first photo the recipe's image (a card is rarely a picture of the
dish, so leave it off unless asked). Exactly one of `url`, `text` or
`photos`. It needs a vision model: without one it is `usage` naming
`RECIPE_LLM_VISION_MODEL`. HEIC is refused — ask for a JPEG.

<!-- /claude-condensed-cut -->

**Alternatives (a choice).** Some recipes end in one of several ways — one
dough, then a loaf, baguettes, pizza, bagels or pretzels; one cake, then a
cream-cheese or a buttercream frosting. Those step groups are a **set** the
reader picks one option of, shown on the page as tabs.

<!-- claude-condensed-cut: recipe_create's and recipe_update's descriptions say it -->

The set's rules:

- Give every group of the set the same `choice` — the set's label, the
  reader's question ("Then make", "Frosting") — and keep them **next to each
  other**. Each group's `name` is an option ("Bagels"), unique in its set; a
  set needs two options or more, and two sets in one recipe need different
  labels. **The first option is the default**: the page shows it until the
  reader picks, and Make, the plan page and a plan's shopping use it. A
  write whose `instructions` break these is refused as `validation`, in the
  edit form's words ("The choice “Then make” needs at least two options").
- An option's own yield goes on its group as `recipeYield` ("8 bagels").
- An option's own times go on its group as `prepTime` / `cookTime` /
  `totalTime` in minutes — **the whole recipe's times when that option is
  made**, dough included, not just its own steps (a total no shorter than
  its prep or cook time). Each one stated replaces only that one of the
  recipe's; a total left out is prep + cook when both are known. The page
  shows the picked option's; where one value is needed (the index,
  `time:`, a plan's rows) the first option's path stands in.
- An option's extra ingredients sit under an ingredient **heading** with the
  same `choice` and a name that matches the option's ("For the bagels" is
  `Bagels`): `{"ingredient": "For the bagels", "type": "heading", "choice":
"Then make"}`, its lines below it up to the next heading. They show only
  when that option is picked.

```json
recipe_update {"slug": "everything-dough", "patch": {"instructions": [{"name": "Dough", "instructions": [{"text": "Mix…"}]}, {"name": "Bagels", "choice": "Then make", "recipeYield": "8 bagels", "instructions": [{"text": "Shape…"}]}, {"name": "Soft pretzels", "choice": "Then make", "recipeYield": "8 pretzels", "instructions": [{"text": "Dip…"}]}]}}
```

<!-- /claude-condensed-cut -->

`page_inspect`, `recipe_import` (a dry run, and a create) answer
`suggestedChoices: [{label, groups}]` when sibling groups look like
alternatives — `groups` index the draft's (or the written recipe's)
`instructions`. **A hint, never applied:** nothing sets `choice` by itself.
Make it a choice only when the person's ask or the recipe plainly says the
reader does one of them (not sequential parts — a filling and an assembly
are both made), and say so in the report.

<!-- claude-condensed-cut: recipe_create's, recipe_update's and recipe_set_image's descriptions say it -->

**What a step uses.** Under each step the page lists the ingredient lines
it brings in — a guess from the step's text. Where the guess is wrong, a
step object may carry `uses`: the lines by **name**, as a person would say
them ("heavy cream", "egg whites"), in the order to show them. Not a line
number and not the whole line with its amount.

- Leave `uses` out and the step keeps the guess. Set it only for the steps
  that need it; `recipe_get` shows what each step stores.
- `"uses": []` is a step that brings nothing in ("fold the two bowls
  together").
- A name must be one of the recipe's ingredient lines. One that matches
  none is kept, shows nowhere on the page, and the edit form says "No
  ingredient called …" — check the names against `ingredients` first.
- A patch's `instructions` replaces the whole list: read the recipe, change
  the steps, and send them all back, each with the `uses` it had.

```json
recipe_update {"slug": "eggnog", "patch": {"instructions": [{"text": "Whisk the yolks and sugar.", "uses": ["egg yolks", "sugar"]}, {"text": "Fold the whites into the base.", "uses": []}]}}
```

**A recipe's notes.** Tips, substitutions, storage and make-ahead are the
recipe's own `notes` — one markdown string each, in order, shown numbered
after the steps — never a step group named "Notes". An import brings a
page's notes in by itself (a recipe card plugin's notes block, or the
site's learned selector); `recipe_get` shows them. A step's "(Note 2)" or
"see note 2" links to the second note, so keep the order when you edit
them. A patch's `notes` replaces them all; `[]` clears them.

```json
recipe_update {"slug": "eggs-benedict", "patch": {"notes": ["**Make ahead:** poach the eggs a day early and keep them in cold water.", "Hollandaise keeps warm in a thermos for an hour."]}}
```

**Fixing an image later:**

```json
recipe_set_image {"slug": "vegetarian-chili", "url": "https://…/better.jpg"}
recipe_set_image {"slug": "vegetarian-chili", "clear": true}
```

Exactly one of `url`, `path` (a local image file) or `clear`; one commit,
`Update recipe image: <slug>`, returns `{slug, image, previous?}`. The image
must be a real image under 15 MB — an HTML page at an image URL is refused.
A term's picture works the same way: `term_set_image {"slug": "cookies",
"url": "https://…/cookies.jpg"}` (or `path`, or `clear`) on a term that has
a record, one commit `Update term image: <slug>`.

<!-- /claude-condensed-cut -->

**Tag vocabulary (v4).** Food is tagged from four facet roots. Tag their
**children, never a root**: `tag:course` and `/tags/course` already collect
everything under it.

- `course` — **one or two** per food recipe: `main`, `side`, `salad`, `soup`
  (soups & stews), `breakfast`, `dessert`, `bread` (breads & doughs), `sauce`
  (sauces & condiments), `snack` (snacks & appetizers), `sandwich`
  (sandwiches & burgers), `pizza`.
- `main-ingredient` — what is in the middle of the plate: `chicken`, `beef`,
  `pork`, `turkey`, `seafood`, `eggs`, `cheese`, `beans`, `rice` (rice &
  grains), `pasta` (pasta & noodles), `potatoes`, `vegetables`, `fruit`,
  `chocolate`, `vegetarian`. `vegetarian` goes on **savory** dishes only
  (mains, sides, salads, soups, sandwiches, snacks) — never sweets, breads or
  sauces, and not a dish made with chicken stock — but a line that offers a
  vegetarian choice ("chicken or vegetable broth", "bacon (optional)") or an
  option of a set of alternatives with a meatless option does not count
  (65b). To read a stored recipe's tags again, see `retag` in "Fallback
  (CLI)".
- `cuisine` — `american`, `mexican` (Mexican & Tex-Mex), `italian`,
  `japanese`, `chinese`, `british`, `greek`, `middle-eastern`,
  `eastern-european`, `french`, `caribbean`, `indian`, `jewish`,
  `vietnamese`. A cuisine with no child gets none.
- `effort` — any that hold: `quick` = total **≤ 30 minutes** (`totalTime`,
  else prep + cook; a time that leaves out chilling or rising does not
  count); `easy` = few ingredients and simple technique, **regardless of
  time**; `project` = multi-stage or overnight (a long rise, lamination,
  smoking, deep frying).

The vocabulary grows, so read `term_list {}` before tagging and use the live
children (a row's `parent` names its root). Map the draft's `suggestedTags`
onto them — "Main Course" → `main`, "Tex-Mex" → `mexican`, "30-minute meal"
→ `quick` only if the times agree — and drop what does not map: no free tags
on food. Drinks keep the rules in "Drinks" below (no `course`); the `spirit`
root's children (`gin`, `rum`, …) stay as they are.

**Drinks.** A cocktail or mocktail carries a `drink` spec, which the recipe
page renders as a Method · Glass · Ice · Garnish card:

```json
recipe_create {"recipe": {"name": "Daiquiri", "tags": ["drink", "rum", "sour", "shaken"], "drink": {"method": "shake", "glass": "coupe", "ice": "up", "garnish": "lime wheel"}, "ingredients": ["2 oz white rum", "3/4 oz lime juice", "3/4 oz simple syrup"], "instructions": ["Shake hard with ice; double-strain."]}}
```

Every part is optional; `method` is one of `shake`, `stir`, `build`,
`blend`. The **garnish goes in `drink.garnish`, never in `ingredients`**, and
glass and method go in the spec rather than restated as the first
instruction. Name each ingredient **generic first, brand in parens** —
`"2 oz gin (Hendrick's)"` — so what is in the bottle stays searchable. Tag
`drink`, the base spirit, a style where one fits (`sour`, `collins`,
`highball`, `batch`), and the **method's tag**: `shake` → `shaken`, `stir` →
`stirred`, `build` → `built` (`blend` has none) — the same tag the editor's
Method control sets. `low-abv` or `zero-proof` where it applies. Methods are
not styles, so a sour carries both `sour` and `shaken`, a shaken drink with
no citrus (espresso martini, French martini, alexanders) carries `shaken` and
no `sour`, and a stirred Manhattan carries `stirred` and no style.
"Shaken but not sour" is `tag:shaken -tag:sour`. In
a `recipe_update` patch, `drink` **replaces** the whole spec rather than
merging into it, and `null` (or an empty object) removes it.

**Importing a drink from a site** is the same inspect → draft → create, with
these edits to the draft:

- **Name** `"Margarita (Liquor.com)"`, **slug** `margarita-liquor-com`. Two
  sites' versions of one drink are two recipes; both carry a shared drink tag
  (`margarita`) so `/tags/margarita` lists them side by side.
- **Tags:** `drink`, the base spirit, a style where one fits, the method's
  tag (`shaken`, `stirred` or `built`), `low-abv`/`zero-proof` where it
  applies, and the shared drink tag.
- **Units:** ounce(s) and fl oz → `oz`; ml → oz at 30 ml = 1 oz, rounded to
  the nearest ¼; ASCII fractions (`1 1/2`, never `1½`).
- **Lines:** generic name first, brand in parens; drop "freshly squeezed";
  garnish lines out of `ingredients` and into `drink.garnish`; method, glass
  and ice into `drink`.
- **House syrups** link their recipe — `"1/2 oz [lavender syrup](/recipe/lavender-syrup)"`
  — so "what can I make" can offer to make it first.
- **Description:** one or two sentences in the site's voice; the full
  citation stays in `source`, never in the description.

### Linked recipes: the crust, the sauce, the poached pears

<!-- claude-condensed-cut: recipe_import's description says it -->

A recipe page often links another recipe it needs — "poach the pears as
instructed here" on a cake's purée line, Sally's "Flaky Pie Crust" on a pie's
crust line. `recipe_import` **follows those links by itself** (`linked`
defaults to `"auto"`): one already imported from that link is linked to, the
others are imported first as their own recipes (each its own commit), and the
lines they make are rewritten to link them —
`"2 cups (600g) [pear puree](/recipe/poached-pears)"` — so the shopping list
expands them into their ingredients. One no line makes gets a
`"Uses: [Poached Pears](/recipe/poached-pears)"` note. At most 5 per import,
one level deep; a link counts when it sits on an ingredient line, a card step
or note names a line, or a post link says "recipe"; another site only when it
says "recipe"; "or [crème fraîche]" is an alternative and is left alone.

<!-- /claude-condensed-cut -->

- **Read the answer's `linked`** and report it: `recipes` (each `existing`,
  `imported`, `would-import`, `not-a-recipe` or `failed`, with its slug),
  `lines` (each rewritten line, `from` → `to`) and `skipped` (left alone, and
  why). A dryRun fetches the linked pages too and writes nothing — say "it
  would also import Poached Pears".
- **Tags:** the import's `tags` reach a linked recipe only where its own page
  says them (a "dessert" category, "pear" in its name). Tag it yourself after,
  as you would any import.
- **`linked: "off"`** imports the page's recipe alone — when the person asks
  for just that one, or a linked page is a different recipe you will import
  separately with its own name and slug.

<!-- claude-condensed-cut: recipe_import's description says it; the scan is the CLI's -->

- A linked recipe whose slug another source's recipe holds is saved with
  the linked page's site on it (`whipped-cream-zoebakes`, then `-2`…) and
  linked as usual; its item says `renamedFrom` and a `note` — tell the
  person "saved as whipped-cream-zoebakes, since whipped-cream is your
  Sally's". To choose the slug before, import that page on its own with a
  `slug` first (the follow then links it); after, a rename is
  `recipe_update` with `slug`, and the parent's line that links the old slug
  needs the new one too.
- **To choose which** (more than 5, or only some — 62a): import the page's
  recipe with `linked: "off"`, then `page_inspect_list {"url": …, "linked":
true}` lists what it links to (up to 25, `existing` marked, each with its
  `line`) and `recipe_import_list {"url": …, "linked": true, "pick": [1, 3]}`
  imports the picks as a roundup's are (`remaining` to pass back). A pick
  must be one of the page's links; one here already is linked to; a page
  with nothing that reads as a recipe comes back `not-a-recipe`, unread.
  The answer's `linked.lines` say which of the recipe's lines would link
  them; pass `writeParent: true` to have the recipe here get them (one
  commit, `parent.relinked`) — without it, nothing of it is written.

Recipes already in the collection: the CLI has a scan for them (see the
fallback section); ask before scanning the whole collection.

<!-- /claude-condensed-cut -->

## 6b. A roundup: "40+ Thanksgiving Pies"

A roundup ("meta-list") is a page that lists other recipes — "Top Christmas
Cookies", "Easy Halloween Desserts". Read it as a list instead of one page at
a time:

```json
page_inspect_list {"url": "https://sallysbakingaddiction.com/thanksgiving-pie-recipes/"}
```

<!-- claude-condensed-cut: page_inspect_list's description says it -->

Writes nothing. Returns `{url, finalUrl, status, title?, source?, items,
reason?}`; each item is `{n, url, name, image?, existing?}` — `n` is its
1-based position and `existing` the slug of a recipe already imported from
that page.

<!-- /claude-condensed-cut -->

**Show the list** (n, name, existing) and ask which to import,
unless the ask already says ("all of them", "the pecan ones"). `items: []`
with a `reason` means the page is not a roundup: inspect it as one recipe
(step 5).

<!-- claude-condensed-cut: page_inspect_list's description says it -->

Every fetch waits its turn per site, so this can take up to 15 s
right after another request to the same site.

<!-- /claude-condensed-cut -->

```json
recipe_import_list {"url": "https://sallysbakingaddiction.com/thanksgiving-pie-recipes/", "pick": [1, 2, 12], "dryRun": true}
recipe_import_list {"url": "https://sallysbakingaddiction.com/thanksgiving-pie-recipes/", "pick": [1, 2, 12]}
```

<!-- claude-condensed-cut: recipe_import_list's description says it -->

Imports each pick the way `recipe_import` does — one commit per recipe,
`source` kept — and skips `existing` picks, so a re-run never duplicates.
Returns `{url, title?, total, picked, results, remaining, dropped?, term?,
requests}`; each result is `{n, url, name, status, slug?, image?,
suggestedTags?, error?, warnings?}` with `status` `imported`, `existing`,
`would-import` (a dry run), `failed`, or `skipped` (a pick that has left
the list since you read it).

<!-- /claude-condensed-cut -->

- **It is slow on purpose.** Requests to one site are at least 15 s apart —
  the list page, each recipe page and each image — so one call imports at
  most 3 picks (6 in a dry run; `limit` goes up to 6) and answers the rest
  as `remaining: [{n, url}]`. **Call again with `"pick": <remaining>`,
  passed back exactly as it came, until `remaining` is empty** — the URLs
  are checked against the list, so a page edited in between cannot shift a
  pick onto another recipe. Say up front that a long list takes minutes.
- **`dropped`** means the site refused twice (HTTP 403): it is left alone
  for an hour. Stop, and report which picks are left.

<!-- claude-condensed-cut: recipe_import_list's description says it -->

- **A warning "Imported without its image"** means the picture could not be
  fetched; the recipe is there. Fix it later with `recipe_set_image` from
  the item's `image` in `page_inspect_list`, or report it.

<!-- /claude-condensed-cut -->

- **A `failed` item** carries `error`: `import_failed` for a page with no
  Recipe on it, `validation` for a slug another recipe already has. Report
  it; import it on its own (step 5–6) only if the ask needs it.
- **Tag every `imported` recipe** — the import sets no tags. Use the
  result's `suggestedTags` as hints, pick from the tag vocabulary below, and
  `recipe_update {"slug": …, "patch": {"tags": […]}}` each one.
- **`term`** makes the list a collection, when the ask wants one: an alias
  names its owner, the term is created if missing (labelled `termLabel`,
  else the tag's existing label, else the page's title — pass a `termLabel`
  cleaner than "40+ …") and assigned to every imported and existing pick, in
  one commit at the end of each call. Read `term.warnings`. Feature it only
  if asked (step 7).

## 7. Organize them: a term or a meal plan

Two shapes, and the ask decides which:

- **A cluster by kind, or a curated collection** ("make a collection of …",
  "group the cookie recipes") → a **term**: a tag with a record that gives it
  a label, a description, a picture, a parent and a pinned front. Its page is
  `/tags/<slug>`, and `tag:<slug>` also finds everything under it.
- **An ordered, dated list with a label per item** ("plan dinners for the
  week") → a **meal-plan group**.

**Terms.** Read `term_list {}` first (`{total, more, terms: [{slug, label,
count, parent?, record}]}`) and reuse a term that is already there. Then:

```json
term_create {"term": {"label": "Christmas Cookies", "description": "Everything that comes out of the oven in December."}}
term_assign {"slug": "christmas-cookies", "add": ["gingerbread-cookies", "sugar-cookies", "snickerdoodles"]}
```

<!-- claude-condensed-cut: term_create's and term_assign's descriptions say it -->

`term_create` returns `{slug, date, path, url, tag, warnings?}` — the slug
defaults to the label's — and `tag` is the string `term_assign` writes onto
each recipe. `term_assign` writes every recipe it is given as one commit
(`Assign term: <slug> (+N recipes)`) and returns `{slug, type, tag, updated,
unchanged, missing}`; `type: "group"` tags groups instead.

<!-- /claude-condensed-cut -->

An `add` naming a
recipe that does not exist is refused whole (`unknown_recipe`, listing the
slugs) and nothing is written: import first, then assign. Fix the slug and
call again — never invent one, and don't reach for `force` (it lets the slug
through as `missing`, untagged).

**Nesting.** A term with a `parent` sits under it: create the child with
`{"parent": "<parent slug>"}` (or `term_update {"slug": …, "patch":
{"parent": …}}` later) and assign it to its own recipes; it is a term of its
own _and_ part of the parent, since `tag:<parent>` finds the child's recipes
too. The Christmas-Cookies shape, in order: parent term → assign it → child
term with `parent` → assign the child → `feature` the parent if asked →
`term_get` both to check (`counts.own`, `counts.withDescendants`,
`children`, `breadcrumb`). A parent that would put a term under itself fails
with `code: "term_cycle"`, which is final.

<!-- claude-condensed-cut: term_create's, term_update's and term_rename's descriptions say it -->

`pinned` (on create or update) is an ordered list of recipe slugs that lead
the term's page; each must already carry the term. `term_rename {"slug": …,
"to": "<new slug or label>"}` moves a term and rewrites every recipe carrying
it, all in one commit; the old slug stays on the record as an alias, so old
links still land. Renaming onto an existing term is `slug_conflict`.
`aliases` (on create or update) are other names for the term: `tag:<alias>`
and `/tags/<alias>` reach it, and no recipe's tags change. An alias that names
another term, or another term's alias, fails with `code: "validation"`.

<!-- /claude-condensed-cut -->

If a multi-recipe term write fails part-way, what it wrote is committed as
`… (partial)` and the error comes back: read `term_get`, then finish the job
or report that commit's hash (see "Held back").

**Meal plans.**

```json
group_create {"group": {"name": "Week of 2026-09-07", "kind": "meal-plan", "items": ["mushroom-stroganoff:Mon · Dinner", "vegetarian-chili:Wed · Dinner"]}}
```

<!-- claude-condensed-cut: group_create's description says it -->

Returns `{slug, date, path, url, warnings?}`. An item is `"slug"`,
`"slug:label"` (split at the first colon), `"slug:label@2"`,
`{recipe, label?, note?, scale?}` or `{group, label?, note?}`. `scale` is
a positive multiplier (`"2"`, `"1/2"`, `"1.5"`) for a recipe cooked as a
double or half batch: the plan badges it and links to the recipe already
scaled.

<!-- /claude-condensed-cut -->

<!-- claude-code-only -->

**A plan is never replaced whole** (54b, 56d). `group_set_items` replaces a
group's entire item list, so don't use it on a meal plan. A plan is always a
new `group_create`, even when one for the same holiday or week exists. Change
an existing plan's items only when the ask names that plan, one item at a
time (`group_add_item`, `group_remove_item`); no tool in the editor's curator
replaces a plan's whole item list, and this guide follows the same rule
(`PLAN_RULE`, `controller/agent/prompt.ts`). Replacing a plan on purpose is
the curator's "Replace" path (epic 56c): the curator builds the replacement,
shows before and after, and it takes Roger's click. If he asks you
to replace a plan, offer a new plan with `group_create` or send him there;
don't call `group_set_items` yourself.

<!-- /claude-code-only -->

Set `scale` only when the ask names a batch size. `kind` is always `meal-plan` — a new
`collection` is refused, because a collection is a term now; older
collection groups still read and update.

<!-- claude-condensed-cut: group_create's and group_add_item's descriptions say it -->

`imageImportUrl` gives a group a
cover picture, fetched at write time.

<!-- /claude-condensed-cut -->

On `code: "unknown_recipe"` or
`code: "unknown_group"` fix the slug — never `force`.

<!-- claude-condensed-cut: group_create's and group_add_item's descriptions say it -->

A `{group: "<slug>"}`
item nests one plan inside another (`group_add_item {"group": "<parent>",
"subgroup": "<child>"}`); the other direction is `code: "group_cycle"`.

<!-- /claude-condensed-cut -->

<!-- claude-code-only -->

A recipe may sit on a plan more than once, one batch per variation (65k): an item's `variation: {picks}` names a `choice` set's option or an "X or Y" line's side (`{"almonds-or-pistachios": "pistachios"}`, or the `?pick=` text `"pistachios"`), and `group_remove_item` with that `variation` takes off only that batch.

<!-- /claude-code-only -->

```json
feature {"term": "christmas-cookies", "slug": "christmas-cookies-strip"}
```

Puts a term (one with a record), a `group` or a `recipe` on the homepage
strip — **only when the ask says so** ("feature it", "put it on the
homepage").

<!-- claude-condensed-cut: feature's, group_update's and recipe_update's descriptions say it -->

Returns `{slug, date, path, url, term}`, where `slug` is the
_entry's_ own, not the target's. Leave `slug` out unless you want a readable
one: the default is a fresh ULID, so several features in a row never collide.
`featured_list` shows the strip. `group_update` fixes a plan's name or
description and never touches the items, so a plan cannot be lost to a
rename; `group_remove_item` drops one row. Renaming a recipe or a group
(`patch.slug`) rewrites every group item and featured entry that names it, in
the same commit — the commit holds the item plus each group it touched. A
recipe rename also rewrites every `/recipe/<old-slug>` link in other recipes,
groups, features and terms (and terms' pinned slugs) and repoints
shopping-list items, in that commit; `recipe_update`'s `relinked` names what
moved. The old slug is kept in the recipe's or group's `formerSlugs`, so
the old URL redirects to the new one. A slug some item was renamed away from
is refused (`slug_conflict`, naming that item) unless you pass
`reuseFormerSlug: true`, which hands its old links to the new item. Deleting
one leaves its rows in place, shown as missing.

<!-- /claude-condensed-cut -->

## 7b. Holidays: "what's coming up?"

The site files holiday recipes under the children of the `holidays` term
(`thanksgiving`, `christmas`, `halloween`…) and dates each in code, so ask
the tools rather than working dates out. **"What's coming up?"** →
`holiday_list {}`: every holiday soonest first, each with `date`
(YYYY-MM-DD), `countdown` ("in 12 days") and `counts` of dishes and drinks;
undated ones (`dated: false`) come last. **"Plan for Easter"** or "what
should I make for Thanksgiving?" → `holiday_get {"slug": "thanksgiving"}`:
its recipes as the menu page groups them, dishes by `courses` and drinks by
`styles`. Then plan with the tools above — reuse those recipes first, find
more on the web only for a course the menu lacks, file new ones under the
holiday with `term_assign`, and build the meal plan with `group_create`.
Give Roger the answer's `link` (the menu page). `date` asks as of another
day (`holiday_list {"date": "2026-12-01"}`); a holiday with counts of 0 has
a term but nothing filed under it yet.

## 8. What's on hand

The site keeps one shared list of what is on hand (pantry items, produce,
bottles, mixers) and judges recipes against it — the same rules as its "What
can I make?" page. "What can I make?" means **any** recipe, dinner or drink:
`inventory_makeable` with no `query` judges every recipe; narrow it only when
the ask does — `tag:drink` for drinks, `-tag:drink` for food, or any search
(`tag:vegetarian`, `chicken`; every word must appear, as on the page).

**"What can I make with lime?"** names an ingredient: pass it as `feature`,
as the page's featuring does. Only recipes where each featured ingredient
meets a **required** line are judged — `gin` is gin, never ginger beer or
non-alcoholic gin, and a garnish doesn't count — and `buyNext` is for that
scope ("buy next for lime drinks"). Several features must all meet. Feature
what the ask names, in the words of a list item (`lime`, `gin`, `Gnista`);
don't add an `ingredient:` term to `query` for it.

```json
inventory_get {}
inventory_add {"items": ["Gnista", "orange bitters"]}
inventory_remove {"items": ["vodka"]}
inventory_makeable {"limit": 20}
inventory_makeable {"query": "tag:drink", "feature": ["lime"]}
inventory_makeable {"feature": ["chicken", "lemon"], "limit": 20}
inventory_makeable {"query": "-tag:drink tag:quick", "limit": 20}
inventory_makeable {"query": "-tag:drink", "staples": false}
```

The answer carries `link`, the page on Roger's editor showing the same
question: a full URL (`http://<his editor>/make?q=tag%3Adrink+ingredient%3Alime`)
when the server knows the editor's address, else just the path
(`/make?q=…`), which you present as a path on his editor. Give it to Roger
with what you report, so he can see it, tick off what he has and change it
there. It
counts from the browser he opens it in (or the saved list, if he chooses
so there), which may hold a different list from the shared one you judged.

<!-- claude-condensed-cut: the inventory tools' descriptions say it -->

`inventory_get` → `{items, path}`. `inventory_add` and `inventory_remove` →
`{items, path, added, removed, changed}`, one commit each, and `changed:
false` when the list already said so.

<!-- /claude-condensed-cut -->

Write items the way recipe lines are
written: **generic name** (`lime`, `simple syrup`, `non-alcoholic gin`), or a
brand alone when it means one thing (`Gnista`). "I have beans, any kind"
is the matcher **`any bean`**: it meets every canned or dried bean a line
names (black, pinto, chickpeas, cannellini…; never green, wax or vanilla
beans, lentils or refried beans), and counts as had. `beans` and `any beans`
are stored as `any bean`. A plain item matches exactly; a **pattern** is
opt-in, for when Roger says so ("I have all sorts of beans" → `any bean`;
"anything called mayo" → `mayo*`).

<!-- claude-condensed-cut: inventory_add's and inventory_makeable's descriptions say it -->

`bean*` — one word of three letters or
more, then a star — meets every line naming a word that starts "bean" (green
and vanilla beans too), and `/may(o|onnaise)/` — a regular expression
between slashes — every line whose normalized name it matches
(case-insensitive, at most 64 characters, a simple subset: a repeat only
after one character or class, groups only for alternatives — `(a+)+`, a
lookaround or a backreference is refused, with the reason). `inventory_makeable` →
`{query, scope, features, link, staples, alwaysHave, inventory,
total, canMake, oneAway, twoAway, further, buyNext}` (`scope` is the query with
each feature written in; `total` counts the recipes judged, after the
features): each row is `{slug, name, missing?, makeFirst?, close?}` (`makeFirst` names a
recipe, such as a house syrup, that meets a line once made; `close` lists
`{needs, have}` lines met by a near enough item — onion for a shallot, olive
oil for vegetable oil — which count as had),
and `buyNext` ranks `{item, label, unlocks, helps, recipes}` by how many
recipes one more item would make possible (`recipes`: the slugs it
unlocks).

<!-- /claude-condensed-cut -->

A `close` line counts as had: say so when you report it. `alwaysHave` counts as on hand — Roger's saved "Assume I always
have" list, else salt, black pepper, water and ice — and so do the pantry
staples (flour, sugar, butter, eggs, vegetable and
olive oil, milk, baking soda, baking powder), as the site's "Assume pantry
staples" switch does by default; don't add them. Pass `"staples": false` when
the ask is about what's really there ("I'm out of eggs and flour"). There
is no bean-swap group any more (`beanSwaps` is ignored): when Roger asks
which bean salads he could make with whatever beans he has, offer to put
`any bean` on the list — and add it only if he says so. Change the list **only when the ask says so** ("I bought Gnista",
"I'm out of vodka").

## 8b. The shopping list

The site keeps a shared shopping list, synced between the editor's hosts,
that Roger reads on his phone in the store. It stores raw lines; how it reads
— merged by ingredient with amounts added, by aisle, split by store
(Hannaford, Market Basket), with what's probably on hand folded away — is
settings Roger switches himself.

There may be **several lists**: the main list, and saved ones Roger makes —
a clean list, or one made from a meal plan (which names its `plan`).
`shopping_get` answers `list` (the one it read) and `lists` (each `{id,
name, main?, plan?, planName?, items, left}`). Every shopping tool takes
`list` — `"main"`, a list's `id`, or its name — and works on the main list
without it. When Roger names a list ("put it on the Thanksgiving list"), or
a plan has its own list (a `lists` entry whose `plan` is that plan's slug),
pass it; otherwise leave `list` out. Making, renaming and deleting lists is
Roger's, on `/shopping`.

```json
shopping_add {"group": "week-of-oct-19"}
shopping_add {"recipe": "chili", "scale": "2"}
shopping_add {"items": ["paper towels", "2 lemons"]}
shopping_check {"names": ["eggs"]}
shopping_get {"store": "market-basket"}
shopping_remove {"recipe": "chili"}
shopping_add {"recipe": "pecan-pie", "list": "Thanksgiving"}
```

- **"Put this week's plan on the list"** →
  `shopping_add {"group": "<plan slug>"}`: every recipe in the plan, nested
  plans included, each at its row's scale. `scale` doubles or halves the whole plan. Adding the same recipe
  twice adds it twice (two lots of cooking), so check `shopping_get` first
  when the ask might repeat what is already there. The result names a plan's
  missing recipes in `missing` and `warnings` — say so. A line that links
  another recipe ("1 batch [Simple Syrup](/recipe/simple-syrup)") goes on as
  that recipe's lines (the `subRecipes` setting, on by default); a line kept
  as written instead — the linked recipe is missing, a cycle — is a
  `warnings` entry too.
- **"Add the chili ×2"** → `shopping_add {"recipe": "chili", "scale": "2"}`;
  things that are not recipe lines → `{"items": [...]}`.

<!-- claude-condensed-cut: shopping_add's description says it -->

- **"Add the dough, for bagels"** — a recipe with alternatives adds its
  default option's extras unless `picks` names another: `shopping_add
{"recipe": "everything-dough", "picks": {"then-make": "bagels"}}`. Keys
  are the set's label and values the option's name, as slugs; `"all"` adds
  every option's lines. A plan adds the defaults.

<!-- /claude-condensed-cut -->

- **"I bought eggs"** → `shopping_check {"names": ["eggs"]}` ticks every egg
  line; `unmatched` lists names that matched nothing — look at `shopping_get`
  and tick by `ids` instead. `uncheck: true` reverses a tick.
- **"What's left at Market Basket?"** →
  `shopping_get {"store": "market-basket"}` and report its `text`. Without `store`, `text` is the
  whole list as the settings show it; `view` has the rows, each with the
  `ids` to tick or remove.
- **"Take the chili off"** → `shopping_remove {"recipe": "chili"}` (or
  `{"group": …}` for a plan, `{"ids": […]}` for rows).
- **"I have simple syrup already"** → `shopping_remove {"for": "simple-syrup"}`
  takes off what a linked sub-recipe's expansion added, wherever it was
  linked from; the recipe that linked it keeps its own lines.

<!-- claude-condensed-cut: shopping_get's description says it -->

- **"Why isn't the water on the list?"** — the list is composed: what is
  left off is `view.leftOff` (`{row, reason, source}`; water is left off
  built in, as "tap water"), and `layers` are Roger's own changes to this
  list (`{layer, ops, text, stale}`). A changed row carries `changes` (what
  changed it, who, why) and `asWritten`. Read them back when asked; changing
  them is Roger's, on `/shopping`.
- **"Did the model suggest anything for the list?"** — `shopping_get`'s
  `tidy` is the latest "Tidy with the model" run's pending suggestions
  (`{id, kind, title, reason, text, warnings}`: leave off what a step makes,
  fry in the oil already bought, store sizes, check at home first). Read
  them back with their warnings; accepting or skipping one is Roger's, on
  `/shopping` or with `pnpm recipes shopping accept <id>`.

<!-- /claude-condensed-cut -->

Never empty the list or change its settings: clearing what was bought and
switching features are Roger's, on the `/shopping` page. Ticking is not
buying for him — tick only when the ask says it was bought.

## 9. Report

A `Day | Recipe | Time | Source` table (`Recipe` linking `/recipe/<slug>`),
then the `/group/<slug>` or `/tags/<slug>` links, then anything rejected and
why. Restate any
`warnings` in plain words.

<!-- claude-condensed-cut: the editor is the running editor, and its curator page shows the run's writes -->

The stale-editor line means the running editor
needs Settings → Maintenance → Reload, or that `RECIPE_EDITOR_URL` is unset.
When `git_status` said `isRepo`, list what you committed from
`git_log {"type": "group", "slug": "<slug>"}` (or `"type": "term"`) →
`{commits: [{hash, message, date, files}], hasMore}` (`git_show`, `git_diff`
and `git_file_at` read one back). End with: push from `/git` when ready.

<!-- /claude-condensed-cut -->

## Held back

`recipe_delete`, `group_delete`, `term_delete`, `term_merge`, `unfeature`,
`reindex`, `git_revert`, `git_restore`, `git_push`, `git_pull`, `git_sync`,
`inventory_set` (which replaces the whole inventory), `shopping_clear` (which
empties the shopping list or its ticked rows) and `shopping_settings_set`
(Roger's switches) are not pre-approved and are not part of this skill — do not call them, and do not ask for them to be approved. If a write
goes wrong, find its commit with `git_log` and report the hash and the path:
undoing it with `git_revert` or `git_restore`, and pulling or pushing, are the
user's calls. When the user deletes for themselves, the strip follows:
`group_delete` unfeatures the group, and `term_delete` moves the term's
features to its parent term (or unfeatures them when it has none, or the parent
is already featured). If `git_status` reports `indexStale: true`, say so in the report
and suggest a reindex; do not run one. `indexVersionStale: true` beside it means the
indexes were built by different code (a newer or older checkout): when an editor is
running against that repository, the editor rebuilds them itself when it starts, so
suggest restarting or updating the editor, not a reindex from an agent. Never pass `overwrite` or `force`, and never put `RECIPE_API_TOKEN` on
a command line.

<!-- claude-code-only -->

## Fallback (CLI)

When the `recipes` server is not connected, the same operations exist as
`pnpm --silent recipes <command> … --json`, run **from the repo root**
(`--silent` keeps pnpm's banner out of the JSON). `pnpm --silent recipes --help`
lists the commands; the flags mirror the tool inputs. A `busy` error exits 75:
wait and run the same command once more, as with the tool.

- `page_inspect` → `pnpm --silent recipes inspect <url> --json` (`--out d.json`
  writes just the draft);
- `job_get` → `pnpm --silent recipes jobs show <id> --json`; `job_list` →
  `pnpm --silent recipes jobs list [--status live] --json`;
- `recipe_import {dryRun}` → `pnpm --silent recipes import <url> --dry-run --out d.json --json`
  (`--image <url>` picks another image; `--llm force` as `llm: "force"`);
  `recipe_import {text, source?, dryRun}` → write the text to a file, then
  `pnpm --silent recipes import --text t.txt [--source <url>] --dry-run --out d.json --json`;
  `recipe_import {photos, dryRun}` →
  `pnpm --silent recipes import --photo front.jpg back.jpg --dry-run --out d.json --json`;
- `recipe_create {recipe, dryRun}` → `pnpm --silent recipes create --file d.json --dry-run --json`,
  then the same without `--dry-run`;
- `page_inspect_list` → `pnpm --silent recipes inspect-list <url> --json`;
  `recipe_import_list {pick, term?, dryRun?}` →
  `pnpm --silent recipes import-list <url> --pick 1,3,5-7 [--term <slug> --term-label "L"] [--dry-run] --json`.
  Each CLI run is a new process that forgets the last run's requests, so
  leave **15 s between runs** against one site;
- `page_inspect_list {linked: true}` → `pnpm --silent recipes linked <url> --json`;
  `recipe_import_list {linked: true, pick, writeParent?}` →
  `pnpm --silent recipes linked <url> --pick 1,3 [--write-parent] [--dry-run] --json`;
- `recipe_import {linked: "off"}` → `--linked off`; recipes already here
  (no tool): `pnpm --silent recipes linked --scan --slug <s> --dry-run --json`
  reads a recipe's source page again and shows the imports and line links it
  would make; without `--dry-run` it writes them (one commit per recipe).
  Local only, one page per site at a time;
- `recipe_update {slug, patch}` → `pnpm --silent recipes update <slug> --file patch.json --json`;
- `recipe_set_image` → `pnpm --silent recipes image <slug> --url <image-url> --json`
  (or `--file <path>`, or `--clear`); `term_set_image` →
  `pnpm --silent recipes term image <slug> --url <image-url> --json`, the same
  three ways;
- `shopping_get {store?}` → `pnpm --silent recipes shopping [--store <id>] --json`;
  `shopping_add` → `pnpm --silent recipes shopping add (--group <slug> | --recipe <slug>) [--scale 2] --json`
  (or `shopping add "paper towels" --json`, one line per argument);
  `shopping_check {names}` → `pnpm --silent recipes shopping check eggs --json`
  (`uncheck` reverses); `shopping_remove` → `pnpm --silent recipes shopping remove --recipe <slug> --json`
  (or `--group <slug>`, `--for <sub-recipe slug>`, or item ids); every
  shopping command takes `--list <id|name>` as the tools take `list`, and
  `pnpm --silent recipes shopping lists --json` lists them;
- `holiday_list {}` → `pnpm --silent recipes holidays --json`; `holiday_get {"slug": "easter"}` →
  `pnpm --silent recipes holidays easter --json` (`--date 2026-12-01` as `date`);
- tags read again (no tool, 65b): `pnpm --silent recipes retag <slug…> --json`
  reads a stored recipe's `vegetarian`, `quick` and ingredient tags against
  its current name, lines and times and prints the diff (adds, and doubts);
  show Roger, then `--apply` writes the adds and `--apply --remove` also
  takes the doubts off. Never course, cuisine or another tag;
- "is anything broken?" (no tool): `pnpm --silent recipes health --json` lists
  missing photos, plan rows and homepage picks that point at nothing, dead
  links between recipes, tags with no record and files that can't be read,
  each with the page to fix it on. It only reads: show Roger the list,
  and fix only what you are asked to;
- `inventory_makeable {query, feature, staples: false}` →
  `pnpm --silent recipes inventory make --query "tag:drink" --feature lime [--no-staples] --json`
  (`--feature` once per ingredient).

The draft file is the loop: inspect or dry-run into `d.json`, edit it, check
it with `create --dry-run`, then create. Never pass `--author`,
`--remote`, `--editor-url`, `--notify`, `--overwrite`, `--force` or
`--content-dir` — the environment chooses the target, and a flag would let a
fallback run write somewhere the tools would not.

<!-- /claude-code-only -->
