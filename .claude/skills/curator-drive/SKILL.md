---
name: curator-drive
description: The way every recipe curation ask is done — importing, finding, planning or organizing recipes ("3 pulled pork recipes I don't already have", "import this recipe", "which of my recipes suit a milk frother", "plan Christmas with the pernil", "tag my soups as winter"), and the homepage strip, what's on hand and the shopping list ("feature the Christmas cookies", "I bought Gnista", "what can I make?", "put the pernil on the shopping list", "I bought eggs") — by running it through the recipe editor's own curator (/curator, the local model on the workstation), then judging its held writes, approving the sure ones, leaving the rest for Roger, writing a review note, and turning each miss into a test case and a fix. Also "run it through /curator", "drive the curator", "see how the curator does on …", "rerun the curator cases", and rerunning the cases after any change to the curator's code. Not for what the curator can't do — editing a recipe's text, a one-field fix, git — which stays with the recipes MCP tools (recipe-curator).
---

# Drive the curator

The ask is `$ARGUMENTS` (or Roger's message).

You (Claude Code) don't do the curation yourself here: the editor's curator
does it, on the workstation's local model, and you review it (epic 51, D6).
The run shows in `/curator` history with your note on it.

## When to use it

**Every curation ask goes through here** (Roger, 2026-11-30, epic 52's
w01): importing recipes, finding them (on the web or among his own),
planning meals, and organizing (tags, collections) — and since epic 54
(54c, a03) the homepage strip ("put the pernil on the homepage", "feature
the Christmas cookies"), what's on hand ("I bought Gnista", "I'm out of
eggs", "what can I make?") and the shopping list ("put this week's plan on
the list", "add the pernil", "I bought eggs", "take off the simple syrup
lines"). Don't do these yourself with the `recipes` MCP tools, even when it
would be quicker: running them through `/curator` is how its misses are
found and fixed. Taking something off the homepage (`unfeature`),
replacing the whole on-hand list and clearing the shopping list stay
Roger's: the curator says so and holds nothing.

Direct `recipes` tool calls (the `recipe-curator` skill) stay for what the
curator can't do: editing a recipe's text (a step, a note, an ingredient
line), a one-field fix (a tag, a yield, an image, a source), and git
(status, log, pull, push). Also when Roger says to do it directly. When the
editor is down or stale, or the GPU is busy (steps 1–2), tell Roger and
wait; don't fall back to the tools on your own.

Every call below goes through `.claude/skills/curator-drive/drive.sh`
(from the repo root). It reads `RECIPE_API_URL` (default the workstation,
`http://localhost:3000`) and `RECIPE_API_TOKEN` (default the main checkout's
`websites/recipe-website/editor/.env`). **Never print, echo or paste the
token**; the script keeps it off the command line.

## 1. Check the editor

```
.claude/skills/curator-drive/drive.sh check
```

- `editor: up`, `token: accepted`, `code: has review notes (51e)` → go on.
- `STALE: …` or `STALE?: …` (the build's commit can't be told, or it had
  uncommitted changes) → the workstation runs the main checkout's build, so new code
  needs `pnpm workstation update` (it pulls main, builds and restarts; a
  few minutes, heavy). Tell Roger and ask before running it; don't run a
  stale editor's curator to test a fix it doesn't have.
- Not up → `systemctl --user status recipe-workstation.service`; tell Roger.

## 2. Mind the GPU (a local run)

```
.claude/skills/curator-drive/drive.sh gpu
```

Start a local run only when it says **free**: under 2 GB of VRAM in use
_besides Ollama's own loaded models_. A model Ollama keeps resident after a
run (qwen3.5:9b, ~5.6 GB, for ~10 minutes) is ours, not another user's: it
answers "free for a local run (Ollama holds qwen3.5:9b 5618 MiB; …)". It
says **BUSY** while parakeet-cli is transcribing, or when 2 GB or more is in
use that Ollama's models don't explain. Parakeet transcriptions (Roger's
transcription session) hold ~8 GB: that lane is Roger's to hold — never pause,
stop or message it yourself; tell Roger and wait. Claude runs need no GPU.

## 3. Run the ask, writes held

Pick the intent from the words (or `auto` for the editor's guess):
`online` (new recipes from the web), `mine` (which of Roger's fit), `plan`
(a meal plan from a holiday's menu and named dishes), `organize` (tags),
`homepage` (put a recipe, plan or collection on the homepage strip),
`pantry` (what's on hand: bought, run out of, what can I make), `shopping`
(the shopping list: add, tick, take off), `any` (the open loop: a URL, a
change to one recipe).

```
.claude/skills/curator-drive/drive.sh start auto "3 pulled pork recipes I don't already have"
.claude/skills/curator-drive/drive.sh wait <job>
```

**One ask per line** (57a). When Roger asks for several things at once,
put each on its own line and send them as one run: each line runs as its
own part, through its own intent, held on its own card (list markers like
`1.` or `-` are dropped). Pass the lines on stdin with `-`, or as one
quoted argument (`$'…\n…'`); words given as several arguments are one line.

```
printf '%s\n' "take the turkey off the Thanksgiving plan" \
  "put the pernil on the shopping list" "I bought eggs" |
  .claude/skills/curator-drive/drive.sh start auto -
```

Use `auto` (or a plan's intent) for a run of lines: `organize` and `any`
give the open loop the whole text as one ask. A line ending in ":" heads a
list — it and the lines under it, up to a blank line, are one ask ("Import
these:" over addresses), so leave a blank line after a list. A line the
open loop runs (tags, a URL) makes the whole text one ask for the loop, as
before: send loop asks on their own. Every other line must read as an ask
of its own: when one doesn't — it points back at another ("put **them** on
the list"), it goes on from the line before ("that use a slow cooker"), or
the rules can't place it — the run holds nothing and its answer names the
line; say each line in full, or send that one on its own. A single line
runs as one ask, as before. From the CLI: `--ask-file <file|->` takes the
lines.

The local model is the default. Use `start-claude` only when Roger says
so (a Claude run costs up to $1). `wait` follows the run to its end (up to
25 min; run it in the background for a long one). The same run from the
CLI: `pnpm --silent recipes --remote http://localhost:3000 agent "<ask>"
--intent auto --hold --json` (add `--claude` only when asked).

**A follow-up to an online ask searches again** (57d): `… agent --run <job>
"<follow-up>" --hold --json` (no `--intent`) runs the online plan once more
with the earlier ask and the follow-up read together, leaving out every
page the conversation was shown. Judge it as an online run (section 5) —
each pick new, fitting the earlier ask and the follow-up's wishes — and
none of the earlier picks repeated. Since 57e it holds only pages that meet
the follow-up's own wishes, so fewer than asked (or none, said in the
answer with what it read) is right; a held pick marked "Misses" one of
them is a miss.

## 4. Read it

```
.claude/skills/curator-drive/drive.sh answer <job>
.claude/skills/curator-drive/drive.sh review <job>
```

`answer` is the answer, the intent the run took and the plan's outcome;
`review` lists each held write: its call id, state, tool, phrase, and the
slug, name and URL its dry run found.

**`SEARCH DOWN` (53f).** When every web search of an online run returned
nothing, `answer` ends with `SEARCH DOWN: …` and the engines the search
service named as down (SearXNG's DuckDuckGo CAPTCHA, a suspended Google).
That is the search service's miss, not the curator's, and not "you have
them all": note the run `rerun`, make no case of it, and tell Roger which
engines were down (SearXNG's config is his).

## 5. Judge against the ask

- **The intent**: is it what Roger meant? A wrong intent is a miss.
- **Each import is new (D2)**: not the same page as a recipe he has, and not
  a name close to one of his (`pnpm --silent recipes --remote
http://localhost:3000 search "<dish>" --json`, and `search
"source:<site>"`). A different version of a dish (oven vs slow cooker) is
  new. "Close to yours" and "Already yours" in the answer are the run's own
  checks: confirm them.
- **Each fits**: the recipe page is a recipe (not a roundup, a video when a
  page was there, a shop), it matches the subject and the constraints.
- **A plan is complete**: tagged as asked, every named dish resolved (to the
  right recipe), a dish per course asked, servings scaled from a yield in
  servings.
- **A homepage, pantry or shopping change is the one asked** (54c): the
  recipe, plan or collection found is the one Roger named (`answer`'s
  outcome names its `target` and each change's `items`), nothing already
  so is held again (already featured, already on hand, already on the
  list), and "I bought X" ticked X when it was on the shopping list and
  added it to what's on hand only when it wasn't. These are low-stakes and
  undoable in Git, but approve them as any other: only when plainly right.

## 6. Approve only what you are sure of

**Approving writes to Roger's real content repository through the editor**
— one commit per call, synced to the Pi. Approve a held call only when it
is plainly right against the ask and the checks above:

```
.claude/skills/curator-drive/drive.sh approve <job> <call> [<call>…]
```

Leave everything else pending, for Roger in `/curator`: anything a matter of
taste (which of several good recipes, a plan's side), anything you doubt,
and anything you would skip. Never skip or narrow a call yourself; say in
the note what you would skip and why. When in doubt, approve nothing.

**Already applied by the curator (53b).** With Settings › Preferred sources'
"Import from these without asking" on (the default), an online run imports
its picks from a preferred source itself at the end of the run: `review`
shows them `applied` with `[applied by the curator: preferred source …,
commit …]`. Since 57b the same goes for an online part of an ask of
several lines or a compound ask, at the end of that part; every other
part's calls stay held. They are written already. Judge them as you would a held one,
and when one is wrong, say so in the note (verdict `miss`) with its commit,
for Roger to revert in Git. Never revert it yourself.

**A taken slug (54a).** A pick whose slug another recipe holds, yours or an
earlier pick's, is held under its own slug, and `review` shows `[taken by
…: suffix saves it as <slug>-<site>]` — the card's "Import as …". A plain
`approve` of it fails `slug_conflict` before its page is read (nothing
renamed without asking).
Import it under the suffix with `drive.sh suffix <job> <call>` only when you
would have approved it and it is not the same dish as the recipe holding
the slug; otherwise leave it for Roger. A call that failed `slug_conflict`
shows `[retry saves it as …]`: `drive.sh retry <job> <call>`, on the same
terms. With Settings › Tools › Advanced's "Rename taken slugs
automatically" on, such a pick is held at `<slug>-<site>` instead (53b's
e06 rule), and an import whose slug was taken after the hold still lands
at `<slug>-<site>`.

## 7. Write the review note

Write the note to a scratch file (plain text, at most 4,000 characters, no
HTML), then:

```
.claude/skills/curator-drive/drive.sh note <job> <verdict> <note-file> [<case>,…]
```

Verdicts: `approved` (you approved some or all), `left-for-you` (nothing
approved: taste or doubt), `rerun` (ask again: a stale editor, a busy GPU, a
failed fetch), `miss` (the run got it wrong; name the cases it became). Say
what you checked, what you approved, what you left and why, and each miss.
The CLI does the same: `pnpm --silent recipes --remote
http://localhost:3000 agent note <job> --verdict … --text-file <file>
[--case i]`. `drive.sh notes <job>` reads them back; `/curator` shows them
on the run.

## 8. A miss becomes a case and a fix

For each miss, in a worktree on a new branch (the normal workflow: never
the main checkout, never `editor/content`):

1. Add a case to `websites/recipe-website/editor/scripts/curator-cases.json`
   with the next free id (`drive.sh next-case`), the same schema as the
   others: `new-imports` (`count`), `answer` (`include` / `exclude` slugs)
   or `plan` (`tag`, `require`, `minItems`), Roger's own wording as `ask`,
   and `good` in words. Slugs must exist in the content.
2. Fix the code (`editor/controller/agent/*`), with a unit test on a
   stand-in model — never a real model in tests.
3. Open a PR; put the note's run id in it.

## 9. After curator code changes, rerun the cases

**Unasked** (Roger, 2026-11-30, epic 52's w03): after any change to the
curator's code (`editor/controller/agent/*`, its intents, prompt, judge or
tools), rerun every case in `curator-cases.json` before calling the change
done.

- **qwen3.5:9b first, when the GPU is free** (step 2: under 2 GB of VRAM in
  use besides Ollama's models). Never pause, stop or message Roger's transcription lane
  to free it: wait, or say the rerun is waiting for the GPU.
- **Claude only up to $1 a run** (each run's line says its
  `costEstimateUsd`).
- **Each miss becomes a case and a fix** (step 8), then the cases run
  again.

On a scratch clone of the content (never `editor/content`), from the
worktree with the change, GPU free as in step 2:

```
git clone ~/Projects/recipe-content "$SCRATCH/content"
cd websites/recipe-website/editor
pnpm exec tsx scripts/agent-measure.ts --content-dir "$SCRATCH/content" \
  --model qwen3.5:9b --cases scripts/curator-cases.json --intent auto --repeat 3 \
  --jobs-dir "$SCRATCH/jobs" --out "$SCRATCH/runs.jsonl"
```

`--model a,b` compares models. The end prints the scores on stderr (case ×
model, passes over the repeats, the median time) and writes
`runs.summary.json` beside `--out`. `--repeat-misses` runs a case that passes
its first run only that once (the ship gate runs the cases this way). `--wait-room 10`
loads a local model once first: when it does not fit wholly on the graphics card
it says what is missing and which programs hold the card, tries again for up to
10 minutes in all, and else ends unscored with exit 75 (never as a miss). Put the table in the PR; delete the
clone afterwards. `$SCRATCH` is a directory on disk, not `/tmp`.

The searches, recipe pages and videos come from what was saved on the
workstation, never from the live web (`--web saved`, the default): 239 searches
a check got Brave and Google to refuse the editor's own. A case the end calls
"not scored" searched for something not saved. Say so in the PR, never as a pass
or a miss. Saving is a step of its own (`--web save`), for when Roger asks for
it: `websites/recipe-website/docs/curator-saved-web.md`.
