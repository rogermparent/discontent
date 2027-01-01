# The curator cases read a saved web

Roger, 2026-12-31, on "the check should reuse saved search results": "Yes,
build it".

The night before, one check of the curator cases asked SearXNG 239 searches in
an hour (read from that check's results on the workstation). Brave and Google
answered "too many requests" to 223 of them, about a quarter of the recipe pages
could not be read, and six online cases scored 0. Two of those, e and j, had
passed earlier the same evening. The editor on the same machine asks the same
SearXNG, so it can come up short too.

Now what the web answers is saved once, on purpose, and every check reads that.

|                       | asks the live web                            | scores |
| --------------------- | -------------------------------------------- | ------ |
| `--web saved` (usual) | never                                        | yes    |
| `--web save`          | for what is not saved yet, a search a minute | no     |
| `--web live`          | for everything, as the editor does           | yes    |

`scripts/agent-measure.ts` takes the flag; `scripts/savedWeb.ts` is the web it
reads. The ship gate passes `--web saved` (`.ship-runner.json`).

## Saving it

On the workstation, with the GPU free and SearXNG answering:

```
git clone ~/Projects/recipe-content "$SCRATCH/content"
cd websites/recipe-website/editor
RECIPE_LLM_URL=http://127.0.0.1:11434 RECIPE_SEARCH_URL=http://127.0.0.1:8888 \
pnpm exec tsx scripts/agent-measure.ts --content-dir "$SCRATCH/content" \
  --model qwen3.5:9b --intent auto --repeat 3 --wait-room 10 \
  --jobs-dir "$SCRATCH/jobs" --web save
```

It runs the cases that look for new recipes, three tries each, because the model
words its searches a little differently from one try to the next. What an earlier
try saved is not asked again.

- **It takes hours, not minutes.** One search a minute (the check that got
  refused asked one every 15 s), and 15 s between two pages of one site. The
  first time is roughly 100 to 200 searches and as many pages, so two to four
  hours. Both are estimates from that check; nobody has run it yet.
- **It is resumable.** Stopped at any point, it keeps what it saved. A case with
  many searches can reach the curator's 20 minutes for one run; its next try
  goes on from there.
- **An engine that says "too many requests" is left out** for the rest of the
  run, and the others go on (`RECIPE_SEARCH_FALLBACK_ENGINES`, else Bing, Brave
  and Yahoo). It stops when none is left, or none answered three searches
  running, says so, and exits 75. Run the same command a few hours later: it
  goes on from there.
- **Second best is asked again** by a later `--web save`: a search saved while
  an engine was left out (a day later at the soonest, so a run started again goes
  on with what is not saved yet), a page that answered 403 or 5xx or not at all.
- **`--web-fresh`** asks again for everything saved before. A worse answer never
  replaces a better one.

Save again when a new case is added, when a check says a case was "not scored",
or when most of what is saved has since been imported: a page Roger has is no
new recipe, so the online cases slowly run out of pages.

## Where it is

`~/.local/share/recipe-curator-web` (`--web-dir`, or `RECIPE_CURATOR_WEB_DIR`):
`searches/`, `pages/` and `videos/`. They are copies of other sites' pages and
this repository is public, so the script refuses a folder inside any repository.
Made-up pages were the other choice. They would test only what we thought to make
up, and most misses so far came from what real pages do.

## Decisions

- **Below the curator, not inside it.** The script replaces `fetch` and the
  yt-dlp program in its own process. The curator's searching, reading, retrying
  and parsing all run as they do live, and the editor has no code that could read
  a saved answer (`test/savedWeb.test.ts` scans for it). The one hook in the
  editor's code is `setPacingTesting`: a saved 403 must not tell the machine's
  queue that a site refuses, and nothing waits 15 s for a page on disk.
- **Pages too, not only searches.** A search saved without its pages would
  still leave a quarter of the reads to chance. A refusal is saved as a refusal.
- **A search in other words.** Exactly the saved words answer first; then the
  same words in another order; then one word more or less, with two in common, on
  the same site and results page. The run's line and the summary say which saved
  search answered.
- **Anything else is missing**, and it is said: the search fails with "not saved
  for the curator cases", the line's `web.missing` has it, and the end of the run
  names the case. It is never asked live, which would bring the problem back
  unseen, and never answered with "nothing found", which would blame the curator.
- **A try that failed and missed something is not scored.** It counts as
  `skipped` and the case is tried again. A pass counts, whatever was missing. A
  crash or an unasked write is a failure all the same.
- **A page on a site whose every saved page refused** is answered with that
  refusal. While saving, a site that refused twice is not asked a third time, so
  its other pages never get saved.
- **The default settings**, never the ones saved in the checkout: the first
  searches go to the preferred sites, so both sides must have the same.
- **A local model only.** Claude searches with its own web search, on Anthropic's
  side, which this cannot save. `--web saved` refuses it; give `--web live`.

## Traps

- **One refusal looks like many.** SearXNG asks an engine that refused nothing
  for a few minutes, and names it as "Suspended: too many requests" on every
  search until then. The first saving (2026-12-31) counted those as refusals: it
  stopped after three searches, twice, for one answer from Brave each time.

- **Scores compare only over the same saved web.** The summary's `web.id` changes
  with what is saved. The ship runner keeps main's scores and does not look at it
  yet, so after a save they are of the older web until the content or the
  curator changes.
- **The runner's comment does not name cases that were not scored.** They are in
  the run's log and in `runs.summary.json` (`web.notScored`). A curator change
  that searches for something new is untested on those until the next save.
- `when` in `.ship-runner.json` lists these files, so main is scored again after
  a change to them. The scores kept before this (e and j at 0) went that way.
