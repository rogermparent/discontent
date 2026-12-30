/**
 * `pnpm recipes <command>` — the curator's hands.
 *
 * ## Why the argv is split before it is parsed
 *
 * `node:util`'s `parseArgs` is strict and flat: it has no notion of a
 * subcommand, so one call would have to know every command's options at once
 * and would accept `recipes list --dry-run` happily. Two strict passes give
 * real per-command validation — an unknown flag is an error rather than a
 * silently ignored token — at the cost of splitting the argv by hand first.
 *
 * The split's one subtlety is that a *global* may appear before the command
 * (`recipes --json list`) or after it (`recipes list --json`). Tokens before
 * the command go to `head` and are parsed against the globals alone; everything
 * after goes to `tail` and is parsed against the globals **merged with** the
 * command's own options. The operand of `--content-dir`/`--author` has to be
 * dragged along with its flag, or `recipes --content-dir ./x list` would take
 * `./x` for the command name.
 *
 * `create-user.ts`'s `parseArgs` call is not a template for this: it disallows
 * positionals outright (fact 2).
 */
import process from "node:process";
import { parseArgs, type ParseArgsOptionsConfig } from "node:util";
import {
  CurationError,
  UsageError,
  exitCodeFor,
} from "../controller/curation/errors";
import { resolveBackend } from "./backend/resolve";
import { agentCommand, agentNoteCommand } from "./commands/agent";
import { EDITOR_DIRECTORY, loadEditorEnv } from "./editorEnv";
import { gpuUsedHere, setJobsRoot } from "../controller/jobs/location";
import { setJobMirror } from "../controller/jobs/log";
import type { CuratorBackend } from "./backend/types";
import { createCommand } from "./commands/create";
import { deleteCommand } from "./commands/delete";
import {
  featuredCommands,
  featureCommand,
  unfeatureCommand,
} from "./commands/featured";
import { fillCommand } from "./commands/fill";
import { readyCommand } from "./commands/ready";
import { videoTimesCommand } from "./commands/videoTimes";
import { gramsCommand } from "./commands/grams";
import { nutritionCommand } from "./commands/nutrition";
import { nutritionBackfillCommand } from "./commands/nutritionBackfill";
import { linkedCommand } from "./commands/linked";
import { reviseCommand } from "./commands/revise";
import { scalingCheckCommand } from "./commands/scalingCheck";
import { checkUpApplyCommand } from "./commands/checkUpApply";
import { scalingApplyCommand } from "./commands/scalingApply";
import { retagCommand } from "./commands/retag";
import { migrateSlugsCommand } from "./commands/migrateSlugs";
import { gitCommands } from "./commands/git";
import { groupCommands } from "./commands/group";
import { healthCommand } from "./commands/health";
import { holidaysCommand } from "./commands/holidays";
import { pushKeysCommand } from "./commands/pushKeys";
import { imageCommand } from "./commands/image";
import { importCommand } from "./commands/import";
import { importListCommand, inspectListCommand } from "./commands/importList";
import { inspectCommand } from "./commands/inspect";
import { inventoryCommands } from "./commands/inventory";
import { jobsCommands } from "./commands/jobs";
import { notesCommands } from "./commands/notes";
import { listCommand } from "./commands/list";
import { reindexCommand } from "./commands/reindex";
import { searchCommand } from "./commands/search";
import { shoppingCommands } from "./commands/shopping";
import { showCommand } from "./commands/show";
import { tagsCommand } from "./commands/tags";
import { termCommands } from "./commands/term";
import type { CommandDef } from "./commands/types";
import { updateCommand } from "./commands/update";
import { interruptCli } from "./interrupt";
import { emit, emitError, warn } from "./output";

const GLOBAL_OPTIONS: ParseArgsOptionsConfig = {
  json: { type: "boolean" },
  "content-dir": { type: "string" },
  author: { type: "string" },
  /** Drive a running editor over HTTP instead of this content directory. */
  remote: { type: "string" },
  /** Which editor a *local* write should tell about itself. */
  "editor-url": { type: "string" },
  notify: { type: "boolean" },
  help: { type: "boolean", short: "h" },
};

/** Flags whose operand is a separate token, so it must not be read as a command. */
const GLOBAL_VALUE_FLAGS = new Set([
  "--content-dir",
  "--author",
  "--remote",
  "--editor-url",
]);

const COMMANDS: Record<string, CommandDef<unknown>> = {
  inspect: inspectCommand,
  import: importCommand,
  /* Roundup ("meta-list") import (34f). */
  "inspect-list": inspectListCommand,
  "import-list": importListCommand,
  create: createCommand,
  update: updateCommand,
  /* A recipe's gaps from its source, written nowhere (45b). */
  fill: fillCommand,
  /* "Get ready to cook": groups, step uses and times, written nowhere (65i). */
  ready: readyCommand,
  /* Where each step is in the recipe's video, written nowhere. */
  "video-times": videoTimesCommand,
  /* A recipe's lines given grams (51f). */
  grams: gramsCommand,
  /* A recipe's nutrition label, written nowhere (58b). */
  nutrition: nutritionCommand,
  /* The source pages' own labels for the recipes with none (59b). */
  "nutrition-backfill": nutritionBackfillCommand,
  /* "Edit with AI" from the command line, written nowhere (47i). */
  revise: reviseCommand,
  /* "Is anything broken?": what points at nothing, written nowhere. */
  health: healthCommand,
  /* Stored lines whose scaling tags read wrong, written nowhere (scale tags). */
  "scaling-check": scalingCheckCommand,
  "scaling-apply": scalingApplyCommand,
  "check-up-apply": checkUpApplyCommand,
  /* A recipe's code-read tags read again, as a diff (65b). */
  retag: retagCommand,
  /* Stored tags as term slugs, a record for every tag in use (slug refs). */
  "migrate-slugs": migrateSlugsCommand,
  /* The recipes existing recipes' pages link to (50e). */
  linked: linkedCommand,
  image: imageCommand,
  show: showCommand,
  list: listCommand,
  search: searchCommand,
  tags: tagsCommand,
  delete: deleteCommand,
  feature: featureCommand,
  unfeature: unfeatureCommand,
  reindex: reindexCommand,
  /* The holidays, for the agents (42h). */
  holidays: holidaysCommand,
  /* The editor's agent from the shell (44c). */
  agent: agentCommand,
  /* A VAPID key pair for push notifications, into an env file (69n). */
  "push-keys": pushKeysCommand,
};

/**
 * The commands that take a subcommand after them, and what each dispatches to.
 *
 * One table rather than a chain of `===` tests, because the *split* and the
 * *dispatch* have to agree about exactly this list: a command in one and not
 * the other would either eat its subcommand as a positional or report a
 * perfectly good subcommand as unknown.
 */
const SUBCOMMAND_TABLES: Record<string, Record<string, CommandDef<unknown>>> = {
  group: groupCommands,
  featured: featuredCommands,
  git: gitCommands,
  inventory: inventoryCommands,
  /* The shared shopping list (35c). */
  shopping: shoppingCommands,
  /* The vocabulary's records and carriers (31c). */
  term: termCommands,
  /* The job store (epic 37): list, show, log, cancel, retry. */
  jobs: jobsCommands,
  /* A recipe's own notes (47j): the migration out of the steps. */
  notes: notesCommands,
};

/**
 * What a table command means with no subcommand. Only the two lists have
 * one: `recipes inventory` and `recipes shopping` read as "show me the
 * list", where a bare `group` or `git` names no obvious action and stays a
 * usage error.
 */
const DEFAULT_SUBCOMMANDS: Record<string, string> = {
  inventory: "list",
  shopping: "list",
};

/** Own properties only, so `recipes toString x` is not a `Function`. */
function subcommandTableFor(
  command: string | undefined,
): Record<string, CommandDef<unknown>> | undefined {
  return command !== undefined && Object.hasOwn(SUBCOMMAND_TABLES, command)
    ? SUBCOMMAND_TABLES[command]
    : undefined;
}

/**
 * 51e: a plain command that also takes a subcommand. `recipes agent
 * "<ask>"` is the command; `recipes agent note <run>` its one subcommand.
 * Only that exact bare word is taken for it, so a quoted ask ("note the
 * …") stays an ask.
 */
const OPTIONAL_SUBCOMMANDS: Record<
  string,
  Record<string, CommandDef<unknown>>
> = {
  agent: { note: agentNoteCommand },
};

/** The optional subcommand `token` names after `command`, if any. */
function optionalSubcommandFor(
  command: string | undefined,
  token: string | undefined,
): CommandDef<unknown> | undefined {
  if (command === undefined || token === undefined) return undefined;
  if (!Object.hasOwn(OPTIONAL_SUBCOMMANDS, command)) return undefined;
  const table = OPTIONAL_SUBCOMMANDS[command];
  return Object.hasOwn(table, token) ? table[token] : undefined;
}

const USAGE = `Usage: pnpm recipes <command> [options]

  inspect <url> [--out draft.json] [--llm auto|force|off] [--verbose]
  import <url> [--tags a,b] [--slug s] [--name N] [--image <url>]
               [--dry-run [--out draft.json]] [--overwrite] [--allow-partial]
               [--llm auto|force|off] [--linked auto|off]
               [--all | --pick "Name",… | --as-one] [--fresh] [--verbose]
  import --text <file|-> [--source <url>] [the same options, no --llm]
  import --photo <file> [<file>…] [--source <url>] [--photo-as-image]
               [the same options, no --llm]
  inspect-list <url> [--verbose]
  import-list <url> (--pick 1,3,5-7|<url>,… | --all) [--term <slug> [--term-label L]]
              [--limit 1-6] [--dry-run] [--llm auto|force|off] [--verbose]
  import-list --links <file|-> [--pick 1,3|<url>,…] [--limit 1-6] [--dry-run]
              [--llm auto|force|off] [--verbose]
  jobs list [--status queued|running|done|failed|cancelled|interrupted|live]
            [--kind <kind>] [--limit 50]
  jobs show <id>
  jobs log <id> [--follow] [--from <byte>]
  jobs cancel <id>
  jobs retry <id> [--fresh]
  create (--file recipe.json | --stdin) [--overwrite] [--reuse-former-slug]
         [--dry-run]
  update <slug> (--file patch.json | --stdin) [--reuse-former-slug] [--dry-run]
  fill <slug> [--no-estimate] [--uses | --no-uses] [--all-uses]
       [--model auto|local|claude] [--out patch.json] [--verbose]
  fill <slug> --groups [--dry-run] [--yes] [--model auto|local|claude]
       [--out patch.json]
  ready <slug> [--model auto|local|claude] [--out patch.json]
  video-times <slug>
  revise <slug> "<request>" [--claude] [--model auto|local|claude]
         [--out patch.json] [--verbose]
  health
  scaling-check [--slug s …]
  scaling-apply <corrections.json> [--apply] [--slug s …]
  check-up-apply <check-up.json> [--apply] [--skip-guesses]
                 [--only yield,times,tags,video] [--slug s …]
  retag <slug…> | --all [--only vegetarian,quick,…] [--apply [--remove]]
  migrate-slugs [--apply (--notify | --editor-stopped)]
  grams <slug> [--paste file] [--model] [--with auto|local|claude] [--dry-run]
  nutrition <slug> [--model] [--with auto|local|claude]
  nutrition-backfill [--apply] [--limit N] [--resume] [--seed S]
  linked --scan [--slug s …] [--limit n] [--dry-run] [--llm auto|force|off]
  linked <url> [--pick 1,3|<url>,… | --all] [--limit 1-6] [--dry-run]
         [--write-parent] [--llm auto|force|off] [--model auto|local|claude]
  notes migrate [--dry-run]
  image <slug> (--url <image-url> | --file <path> | --clear)
  show <slug>
  list [--tag t] [--limit 20] [--offset 0]
  search <query…> [--deep] [--limit 20] [--offset 0]
  tags
  delete <slug> [--yes]
  group create --name N [--kind meal-plan] [--description D] [--slug s]
               [--date d] (--file items.json | --item slug[:label][@scale] …
               [--group-item slug[:label] …]) [--force] [--reuse-former-slug]
  group update <group> [--name N] [--description D] [--kind K] [--date d]
               [--slug s] [--image-url U | --clear-image] | (--file patch.json | --stdin)
               [--reuse-former-slug]
  group add <group> (<recipe> | --group <group>) [--label L] [--note N]
            [--scale 2] [--force]
  group remove <group> (<recipe> | --group <group>)
  group set-items <group> (--file items.json | --stdin) [--force]
  group show <group>
  group list [--limit 20] [--offset 0]
  group delete <group> [--yes]
  term list [--records] [--limit n] [--offset 0]
  term get <slug>
  term create --label L [--slug s] [--description D] [--parent p] [--pin recipe …]
              [--alias A …] [--image-url U] [--date d] | (--file term.json | --stdin)
  term update <slug> [--label L] [--description D] [--parent p | --clear-parent]
              [--pin recipe … | --clear-pinned] [--alias A … | --clear-aliases]
              [--image-url U | --clear-image] [--date d] | (--file patch.json | --stdin)
  term image <slug> (--url <image-url> | --file <path> | --clear)
  term assign <slug> [--add carrier …] [--remove carrier …] [--type recipe|group]
              [--force]
  term rename <slug> <new-slug-or-label> [--label L]
  term merge <slug> <into> [--yes]
  term delete <slug> [--unassign] [--yes]
  feature (--recipe s | --group s | --term s) [--note N] [--date d] [--slug s]
  unfeature <slug> [--yes]
  featured list [--limit 20] [--offset 0]
  reindex [contentType]
  inventory [list]
  inventory add <item…>
  inventory remove <item…>
  inventory set --file <list.txt|list.json>
  inventory make [<query…> | --query <q>] [--feature <name> …] [--limit 20]
                 [--no-staples]
  holidays [<slug>] [--date YYYY-MM-DD]
  push-keys --subject <mailto:…|https://…> --env-file <file> [--replace]
  shopping [list] [--store <id>]
  shopping add (--recipe <slug> | --group <slug>) [--scale 2] | <line…> [--id <ulid>…]
  shopping check <id|name…>
  shopping uncheck <id|name…>
  shopping remove <id…> | --recipe <slug> | --group <slug> | --for <slug>
  shopping clear [--all] [--yes]
  shopping refresh [--dry-run]
  shopping settings [set <key> <value…>]
  shopping merges
  shopping merge <id> [--name <name>] [--amount <amount>] [--note <text>]
  shopping keep-apart <id> [--note <text>]
  shopping split <id>
  shopping ask <id> --note "<note>" [--claude]
               [--model auto|local|claude|<m>] [--wait]
  shopping tidy [--model auto|local|claude|<m>] [--original] [--wait]
                [--dry-run]
  shopping tidy-models
  shopping suggestions [--run <id>] [--all]
  shopping accept <suggestion-id>
  shopping skip <suggestion-id>
  shopping list --as-written
  shopping changes
  shopping change add (--file <json> | --stdin) | on <id> | off <id> | rm <id>
  shopping leave-off <name…> [--reason <text>]
  shopping restore <name…>
  shopping lists [--all]
  shopping lists new <name…> [--plan <slug>] [--scale 2]
  shopping lists rename <list> <name…> | rm <list> | restore <list>
  (every shopping command takes --list <id|name>: the list, main without one)
  git status [--fetch]
  git fetch [<remote>]
  git pull [<remote>]
  git sync [<remote>] [--ssh-host <host> --mirror-dir <dir>]
  git log [--type recipe|group|featured|term] [--slug s] [--limit 30] [--offset 0]
  git show <hash> [--max-chars 50000]
  git file <type> <slug> <rev>
  git diff <from> [<to>] [--path p]
  git revert <hash> [--yes]
  git restore <type> <slug> <rev> [--yes]
  git push [<remote>] [--set-upstream]
  agent ("<ask>" | --ask-file <file|->) [--run <id>] [--max-turns 1-40] [--intent <id>]
        [--newer-web-tools] [--hold] [--claude] [--verbose]   (one ask per line: each its own part)
        [--wish "must: <wish>" | "nice: <wish>" …]   (an online search with these wishes as written)
        [--compare <slug,slug,…>]   (compare these recipes; without it, "compare my brownies" finds them first)
  agent note <run> --verdict approved|left-for-you|rerun|miss
        (--text "<note>" | --text-file <file|->) [--case <id> …] [--by claude-code|you]

Globals: --json  --content-dir <dir>  --author "Name <email>"  --help
Remote:  --remote <url>  |  --notify [--editor-url <url>]

Two ways to reach a running editor:

  --remote <url>       Send every command to that editor's JSON API. The server
                       does the write and revalidates its own caches, so the
                       site is up to date the moment the command returns. Reads
                       go there too, so you search the corpus you write to.
  --notify             After a *local* write, POST /api/revalidate to
                       --editor-url (or RECIPE_EDITOR_URL) so a running editor
                       drops its caches. A failed notify is a warning: the write
                       already landed, so the exit code stays 0.

Environment:
  RECIPE_API_URL       Base URL of a running editor; same as --remote
  RECIPE_API_TOKEN     rcp_… bearer token; required for remote writes and
                       --notify. Mint one with \`pnpm create-token\` in the
                       editor package. Never passed on argv.
  RECIPE_EDITOR_URL    Same as --editor-url
  RECIPE_ENV_FILE      The file RECIPE_API_TOKEN, RECIPE_EDITOR_URL, the
                       RECIPE_LLM_* variables (the vision model's too),
                       RECIPE_SEARCH_URL, the RECIPE_AGENT_* settings,
                       RECIPE_JOBS_DIR, RECIPE_QUEUE_DIR and the
                       RECIPE_GPU_* hooks are read
                       from when the environment lacks them (default
                       websites/recipe-website/editor/.env; nothing else in
                       it is read)
  RECIPE_LLM_URL       A local model server for imports (Ollama, e.g.
                       http://localhost:11434); unset, --llm auto does
                       nothing and --llm force fails. With
                       RECIPE_LLM_API=anthropic it is optional (default
                       https://api.anthropic.com) and must be https://
  RECIPE_LLM_MODEL     The model (default qwen3:8b; with anthropic,
                       claude-sonnet-5 — claude-haiku-4-5 is cheaper)
  RECIPE_LLM_VISION_MODEL
                       The vision model that transcribes photos for
                       import --photo, on the same server (e.g.
                       qwen2.5vl:7b); unset, photo import is off — except
                       with anthropic, where it defaults to the model
  RECIPE_LLM_USES      1 to have \`fill\` ask a local model what each step
                       uses too (default: only the Claude API is asked;
                       qwen3:8b measured no better than the automatic
                       guess); read from editor/.env too
  RECIPE_LLM_EDIT_MODEL
                       The local model \`revise\` (and the edit page's "Edit
                       with AI") asks, on RECIPE_LLM_URL's server (default
                       RECIPE_LLM_MODEL); read from editor/.env too
  RECIPE_LLM_EDIT_THINK
                       0 to have that local model answer without thinking
                       first (default: it thinks — slower, measured better)
  RECIPE_LLM_CLAUDE_API_KEY
                       The Claude API's key beside a local model: \`revise
                       --claude\` (never ANTHROPIC_API_KEY);
                       RECIPE_LLM_CLAUDE_MODEL picks the model (default
                       claude-sonnet-5). Read from editor/.env. Since 61a
                       also import --model claude, and Auto's Claude when
                       the GPU is busy; since 61b every AI task's --model
                       claude (fill, revise, grams/nutrition --with,
                       shopping tidy/ask)
  RECIPE_GPU_BUSY_PROCESSES
                       Processes (comma separated) whose running makes the
                       GPU busy for Auto — an import, or (61b) another AI
                       task (default parakeet-cli); read from editor/.env too
  RECIPE_LLM_API       ollama (default), openai (/v1/chat/completions) or
                       anthropic (the Claude API, /v1/messages)
  RECIPE_LLM_API_KEY   The Claude API's key (required with anthropic; never
                       ANTHROPIC_API_KEY), or an openai server's bearer
  RECIPE_SEARCH_URL    A SearXNG server (JSON output on) that gives \`agent\`
                       a web_search with a local model; unset, a local
                       model has none (the Claude API brings its own).
                       Read from editor/.env too
  RECIPE_SEARCH_ENGINES
                       SearXNG engines sent with every web_search, comma
                       separated (default: SearXNG's own); editor/.env too
  RECIPE_SEARCH_FALLBACK_ENGINES
                       When a search finds nothing and SearXNG says engines
                       are down, it is asked once more on these (default
                       bing,brave,yahoo; off for none); editor/.env too
  RECIPE_AGENT_MODEL   The local model \`agent\` runs (and /curator) use, on
                       RECIPE_LLM_URL's server (default RECIPE_LLM_MODEL),
                       so imports can keep another (qwen3.5:9b agent beside
                       qwen3:8b imports); read from editor/.env too
  RECIPE_AGENT_NUM_CTX The context a local model's \`agent\` run asks for:
                       12288 (default) or 16384; read from editor/.env too
  RECIPE_AGENT_THINK   1 to let a local model think in \`agent\` runs
                       (default 0); read from editor/.env too
  RECIPE_AGENT_MAX_COST_USD
                       A Claude \`agent\` run's cost budget in dollars
                       (default 1; at most 50): the run stops at it. A
                       local model has no cap. Read from editor/.env too
  RECIPE_AUTHOR       "Name <email>" for local commits; same as --author
  CONTENT_DIRECTORY    Local content directory; same as --content-dir
  YTDLP_PATH           yt-dlp binary for video imports (else the Settings
                       page's path, else \`yt-dlp\` on the PATH)
  RECIPE_JOBS_DIR      Where import jobs keep their records and step logs
                       (default websites/recipe-website/editor/jobs); read
                       from editor/.env too. A relative path is the editor
                       package's (websites/recipe-website/editor), never the
                       shell's directory, so the editor and the CLI agree
  RECIPE_QUEUE_DIR     The machine-wide queue every import waits in for the
                       GPU, yt-dlp and each site (default
                       ~/.cache/discontent/queue); relative as
                       RECIPE_JOBS_DIR
  RECIPE_GPU_ACQUIRE_CMD
                       Shell command run before the first model call after
                       an idle spell (e.g. pause another GPU program); off
                       unless set, 30 s timeout
  RECIPE_GPU_RELEASE_CMD
                       Shell command run once the GPU has been idle for
                       RECIPE_GPU_IDLE_MS (by the editor when it runs, else
                       when the CLI exits)
  RECIPE_GPU_IDLE_MS   Idle time before the release command (default 60000)
  DISCONTENT_WRITE_LOCK_TIMEOUT_MS
                       How long a write waits for another write's lock on
                       the content repository (default 30000) before it
                       fails with code \`busy\`

What's on hand: \`inventory make\` judges the saved inventory as /make
judges it, with the editor's saved "Assume I always have" list (else salt,
pepper, water and ice) and the pantry staples (flour, sugar, butter, eggs,
oil, milk, baking soda and powder) assumed — \`--no-staples\` drops the
pantry, as /make's "Assume pantry staples" switch does (\`--no-bean-swaps\`
is accepted and ignored: that group went in 43m). Pattern items on the
list — \`bean*\` (a word starting "bean"), \`/may(o|onnaise)/\` (a regular
expression over the line's name) — count as /make counts them. \`--feature lime\`
features an ingredient as the page does, and the answer's \`link\` is the
/make page showing the same (\`recipes inventory make --help\` has the JSON).
The site's /make and /drinks lead with each visitor's own list, kept in
their browser; a signed-in editor's /make can count from the saved list
(Count from), and the saved list reaches the static export only
when the Export page's "Share my saved inventory on the export" is on (off
by default): the build then bakes it in as SITE_HOUSE_INVENTORY, a JSON array
of items, which a hand-run export build may also set.

Holidays: \`holidays\` lists every child of the holidays term soonest first,
with its next date, countdown and recipes per kind (undated ones last);
\`holidays <slug>\` is that holiday's menu — dishes by course, drinks by
style — as /holidays/<slug> shows it. \`--date 2026-12-01\` asks as of that
day (\`recipes holidays --help\` has the JSON).

Exit codes: 0 done; 1 failed (also \`term assign\` when a named carrier does
not exist: --force lets an --add through as \`missing\`, printed, exit 1);
2 slug_conflict; 75 busy — another write (or,
for git sync, another sync) held the repository's lock and nothing was
written: run the same command again after a few seconds. With --remote, a
bare 503 from a proxy in front of the editor is read as busy too; the
editor's own names what held the lock, a proxy's cannot promise that nothing
was written, so check (show, git log) before repeating a create.

A bearer token over plain HTTP is only safe on localhost or a trusted LAN. Put
the editor behind TLS before using --remote across the internet.

Author resolution: --author > RECIPE_AUTHOR > the content repo's git identity.
Content directory: --content-dir > CONTENT_DIRECTORY > ./content.

The tweak loop: \`inspect <url> --out d.json\` (or \`import <url> --dry-run --out
d.json\`), edit d.json, \`create --file d.json --dry-run\`, then \`create --file
d.json\`. Fix a picture later with \`image <slug> --url|--file|--clear\`.

Linked recipes: a URL import follows the recipes its page links to — a link on
an ingredient line ("poach the pears as instructed here"), a card step's or
note's link naming a line, a post link that says "recipe" — at most 5, one
level deep, each page read once on its site's queue. One already here (by
its source link) is linked to; the others are imported first, each its own
commit, with the import's --tags only where their own page says so. The line
each makes becomes a sub-recipe line ("2 cups (600g) [pear puree](/recipe/
poached-pears)"), so the shopping list opens it; one no line makes gets a
"Uses: [Poached Pears](/recipe/poached-pears)" note. The result's \`linked\`
says what was done (a dry run, what would be). --linked off imports the
page's recipe alone. \`linked --scan [--slug s] [--dry-run]\` does the same for
recipes already here: each one's source page read again (politely; local
only), its links matched against the stored lines.

To choose which: \`linked <url>\` lists the recipes a page links to (up to 25,
those here already marked; nothing written), and \`linked <url> --pick 1,3\`
(or --all) imports the picks as one batch — a few per run like import-list,
the rest as \`remaining\` to pass back as --pick; one here already is linked
to, a page with nothing that reads as a recipe is "not-a-recipe" without a
model reading it. A pick must be one of the page's links. The answer's
\`linked\` says which of the recipe's lines would link them; with
--write-parent, when the page's recipe is here already (imported with
--linked off), those lines are rewritten in one commit. Without it, nothing
of the page's recipe is written.

Grams: \`grams <slug>\` gives a recipe's lines grams in the house form,
"2 cups (400g) brown sugar" (the grams scale with the recipe). A pasted
metric list (--paste file, any shape: "400 gbrown sugar" is fine) wins; the
gram bank (Settings › Conversions: King Arthur's chart built in, your own
values over it) fills the cups and spoons it leaves. Counted lines ("2
eggs") take a paste or the model; a pinch or "to taste" never get grams. One
commit; --dry-run says what it would write. --model asks the configured
model for the rest, one line at a time, and only shows its grams: they are
never written here (keep them on the edit page, Add grams, where each is
marked until you keep it). Over --remote, --model needs a write token.

Groups: \`fill <slug> --groups\` adds the ingredient and step groups its
source page's recipe card shows ("For the crust", "For the filling") — the
page's recipe data often flattens them. Headings go in around the lines;
no line is reworded, added or dropped, and a line that matches nothing on
the page stays where it is (said). It writes what the card gives, one
commit. A page with no card the code can read is grouped by the model from
its text: that is shown, and written only with --yes. --dry-run writes
nothing; a list already grouped is left alone.

Ready to cook: \`ready <slug>\` proposes what the cook view needs, written
nowhere: groups (the source page's card, else read from the recipe's own
steps — "For the crust: …" by code, else by the model; a recipe in one
part gets none), what each step uses where it stores no list, and the
empty prep and cook times, estimated. It prints each part, what the cook
view shows now and with the changes, and the patch: write it with
\`update <slug> --file patch.json\` (--out writes it there).

Video times: \`video-times <slug>\` guesses where each step is in the
recipe's YouTube or Vimeo video, from its chapters and captions, with the
words each guess rests on and a link that starts there. yt-dlp reads the
video once, on this machine. No model, and nothing is written.

Nutrition: \`nutrition <slug>\` prints the recipe's label per serving, as the
recipe page's Nutrition panel works it out (USDA's SR Legacy built in, your
Settings › Conversions › Nutrition entries over it), what it counted and
what it couldn't. It never writes. --model asks the configured model about
what the bank lacks (an ingredient's nutrients per 100 g, what one piece
weighs), one ingredient at a time, and only shows its checked answers: keep
them on the edit page (Add nutrition: Keep, then Save to the bank). Over
--remote, --model needs a write token.

Page labels: a recipe's \`nutrition\` is its source page's own label. An
import keeps it; \`create\` / \`update\` (and an inspect draft) may carry one,
and the write reads source.url again and stores what that page publishes —
refused when the values differ beyond rounding (±5 kcal, ±1 g or mg), there
is no source page, or the page has none. \`nutrition-backfill\` reads the
labels for the recipes with none: alone, 58c's dry run over a seeded sample
(--limit 40); with --apply it writes every label it finds, \`nutrition\` only,
one commit per 25, on each site's polite queue (15 s apart), and keeps a
record so --resume carries on. Run it through the editor (--remote, or
RECIPE_API_URL with a write token): jobs log <job> --follow shows each page,
jobs cancel <job> stops it after committing what was read.

Filling gaps: \`fill <slug>\` reads the recipe's source link (or its video) as
\`import --dry-run\` would and fills only what is empty — the description,
times, yield, ingredients and steps when there are none, the picture, video
and drink spec when absent; never the name, slug or tags (the source's tags
come back as suggestions). The times and yield the source doesn't state are
estimated by the configured model (RECIPE_LLM_*), one call, marked as
estimated with its one-sentence basis; --no-estimate skips it, and with no
model configured the fill is the source's alone. With the Claude API the
model also reads what each step brings in (a step's \`uses\`): the patch's
\`instructions\` carry it for the steps where that differs from what the page
shows, listed as "uses suggested" — a suggestion to read before writing. A
local model is asked only with --uses (or RECIPE_LLM_USES=1): qwen3:8b
measured no better than the automatic guess. Steps that already store a
\`uses\` are left alone unless --all-uses (then a new list replaces the
stored one, marked "replaces its stored list"); --no-uses asks no model. A
patch with a uses change carries the whole \`instructions\` array, every
step as it was read, so write it before editing the steps: applied later,
it puts the old steps back. Nothing
is written: it prints the patch (--out patch.json writes it) for \`update
<slug> --file patch.json\`. The editor's edit page has the same as "Fill
gaps from the source", reviewed in the form before Save.

Asking for a change: \`revise <slug> "remove the parentheses from the
ingredients"\` sends the stored recipe and the request to the local model
(RECIPE_LLM_EDIT_MODEL, else RECIPE_LLM_MODEL), or to the Claude API with
--claude (or where it is the only model). The model has no tools; its answer
is checked as the edit page checks it — the recipe's schema, never the slug,
date, picture or video, and no ingredient section, step group, set of
alternatives or stored \`uses\` dropped unless the request is about them —
and printed as each changed field's before → after with the patch. Nothing
is written: \`update <slug> --file patch.json\` is the write (--out writes
it). The edit page has the same as "Edit with AI", reviewed in the form.

Which numbers scale: a number tagged \`<Multiplyable baseNumber="2" />\`
scales with the recipe. Imports, pastes and typed lines tag the amounts
and leave sizes, temperatures, times and a can's size alone; a person sets
any number either way in a row's menu ("Scales with the recipe"), and the
choice survives later edits of the line. The model reads and writes the
same tags in the ingredients, the yield and the steps: \`revise <slug> "Fix which numbers scale"\` or
"make the yield multiplyable". \`scaling-check\` lists stored lines whose
tags read wrong (a scaled size, an unscaled yield) and writes nothing.
\`scaling-apply <file>\` stores a reviewed list of corrections: a dry run
unless --apply, each line changed only while it still reads as reviewed.
\`check-up-apply <file>\` does the same for a reviewed list of missing
servings, times and tags: a gap is filled only while it is still empty, a
stored value corrected only while it still says what was reviewed, and a
link to a site's raw video file becomes "the page has a video".

Is anything broken? \`health\` reads every recipe, plan, homepage pick and tag
and lists what points at nothing: a photo or video file that is missing, a
plan row or homepage pick whose recipe is gone, a link to a recipe, plan, tag
or upload of this site that leads nowhere, a tag with no record, a file that
can't be read. Each comes with the page to fix it on. Recipes with no photo
and uploads nothing shows come after, as they break nothing. It changes
nothing, builds no index and visits no other site.

Tags read again: \`retag <slug…>\` (or --all) reads a recipe's code-read
tags against its current name, lines and times — vegetarian (a line's
vegetarian choice, "chicken or vegetable broth", and a meatless option of a
set of alternatives counted), quick (its own time 30 minutes or less), an
ingredient tag no line shows — and prints the diff: + an add, ? a doubt.
Nothing is written without --apply, which writes the adds; --remove takes
the doubts off too. Course, cuisine and other tags are never touched.

The shopping list's merges, asked of a model: \`shopping ask <id> --note "use
grams"\` sends one proposal or merge (\`shopping merges\` lists their ids)
and the note to the same model \`revise\` asks (--claude for the Claude API);
the answer is checked — only the lines asked about, a name, an amount that
reads — and printed with the merge it would make; nothing is written. A
local run waits for the model; with --remote, --wait follows the job, and
without it the job's id is printed. /shopping has the same in "Same thing,
different names", with Accept.

"Tidy with the model" (50b): \`shopping tidy\` sends the whole list — each
row with its recipe lines — and the recipes' steps that bear on buying to a
model, which suggests judgement calls: leave off what a step makes, fry in
the oil already on the list, make the cinnamon sugar from its parts, store
sizes, check the cupboard first. The model is picked per run (--model; \`shopping
tidy-models\` lists RECIPE_LLM_MODEL, the RECIPE_LLM_TIDY_MODELS and Claude
when RECIPE_LLM_CLAUDE_API_KEY is set, with why a model is not offered);
--original reads the list as written plus the rules, not your accepted
changes. The check is structural (rows on the list, ops that read, a reason
for every leave-off); the run is kept (one commit) with every suggestion
pending. \`shopping suggestions\` lists the latest run's, \`shopping accept
<id>\` writes one as a change of this list (\`change off\` undoes it),
\`shopping skip <id>\` tells later runs not to repeat it, and \`shopping ask
<id> --note "…"\` asks again about that one card. (\`shopping find-merges\`
is replaced by the tidy run.)

The shopping list is composed: its rows as written, then the rules for
every list (merges; leave-off — water is left off built in, \`shopping
restore water\` brings it back), then this list's changes. \`shopping
changes\` lists the changes (layers of ops tied to item ids: merge, rename,
drop, amount, note, aisle); \`shopping change add --file change.json\` adds
one, \`change off <id>\` undoes it (the file stays), \`change on\` redoes it,
\`change rm\` removes it. \`shopping list --as-written\` shows the rows before
any of it. Clearing a change's last lines removes the change with them.

A roundup ("40+ Thanksgiving Pies"): \`inspect-list <url>\` lists its recipes,
\`existing\` marked; \`import-list <url> --pick 1,3 [--term <slug>]\` imports
the picks one commit each, 15 s apart per site (images and 403 retries
count), at most --limit per run (3, or 6 for --dry-run; 6 at most). Re-run with
--pick <the remaining URLs> to continue; a run forgets the last one's clock,
so leave 15 s between runs against one site.

Several links of your own (62m): \`import-list --links <file|->\` reads every
http(s) link in the file (or stdin), each page once, at most 50, and imports
them the same way. A page with its own recipe data, read by no model, its
slug free and no recipe of a close name here is imported; anything else that
is a recipe is listed \`needs-you\` with why (the model read it, several
recipes, a partial reading, a taken slug, a close name, a video) and never
written — import those from the editor's form, or its /import/batch page.

A local model (RECIPE_LLM_URL): --llm auto (the default) has it read a page
with no Recipe node; --llm force has it read every page, its lines replacing
the schema's; --llm off never asks it. The result's \`llm\` says how many
ingredient lines it found on the page — fewer than half and its reading is
dropped, fewer than 90% and the result stays partial. A call takes ~5–45 s.

A pasted recipe: \`import --text recipe.txt\` (or \`--text -\` for stdin) has the
local model read the text — a YouTube description, an email, a note — and
skip the links, sponsors and timestamps around it. \`--source <url>\` cites
where it came from (a video URL is also the recipe's video); it is never
fetched. With no model configured it fails (import_failed).

A photo of a recipe — a card, a cookbook page, a handwritten note:
\`import --photo card.jpg\` (up to 4 photos, the pages in order) has the
vision model (RECIPE_LLM_VISION_MODEL) transcribe it, then the local model
reads the transcription as it reads pasted text, and checks its lines
against it. --dry-run prints the transcription. --photo-as-image also makes
the first photo the recipe's image (off by default: a card is rarely a
picture of the dish). JPEG, PNG, WebP, AVIF, TIFF and GIF are read; HEIC is
refused — save the photo as a JPEG. With no vision model configured it fails
(usage).

Several recipes in one video or paste (three side dishes, a recipe and the
sauce it refers to): each is read and checked on its own, and the import
refuses (usage) until you say which — --all, or --pick "Green Bean
Casserole" by name (positions, --pick 1,3, work too but can shift between
readings); --as-one reads it as one recipe instead. --dry-run lists them
all (--out d.json writes d-1.json, d-2.json, …). Each becomes its own
commit, its source starts at its video chapter, and a line that names
another recipe of the batch ("see recipe below") links to it. A recipe
already imported from the same source is skipped (existing), so --all
again after a partial run imports only what is missing. A page that
publishes several recipes of its own is the same kind of batch, read by no
model (--as-one imports its first). The model's reading is kept for half
an hour in the job store, so --pick after a refusal, or a create after a
--dry-run, of the same URL or text is not read again; --fresh reads it
again anyway (and keeps that reading), as does \`jobs retry <id> --fresh\`
— for a photo, the photos are transcribed again too. A video whose
description holds no recipe but links one recipe page imports that page,
the video kept as its video.

Every import, inspect and roundup call runs as a job: its result carries
\`job\`, and its steps — the fetch, yt-dlp, each model call with its tokens,
rate and GPU share, the writes — go to the job's log, printed on stderr as
they happen when stderr is a terminal (or with --verbose). \`jobs show <id>\`
prints a job and its steps afterwards; <id> may be the eight characters the
step lines show. \`jobs list\` lists them newest first, \`jobs log <id>
--follow\` prints a running job's steps until it ends, \`jobs cancel <id>\`
stops one wherever it runs (the editor, another CLI), and \`jobs retry <id>\`
runs one again with this process's content directory and author — a job
recorded against another content directory is refused. With --remote they
read and act on the editor's jobs, and a retry runs there. A cancelled job
fails with code \`cancelled\` (Ctrl-C too, exit 130).

The agent: \`agent "find three vegetarian dinners under 45 minutes"\` runs the
editor's curator agent — the configured model (RECIPE_LLM_*: a local model,
or the Claude API) with the curator's tools: search, inspect, import,
create, terms, groups, the shopping list, web_fetch, and web_search — as a
job, printing the model's words and each tool call as they happen. It
writes (one commit per tool call), so a committer is needed. \`--run <id>\`
follows up on a run with its conversation as history; \`--max-turns\` lowers
the 40-turn budget. A Claude run stops at its cost budget
(RECIPE_AGENT_MAX_COST_USD, default $1); \`--newer-web-tools\` gives it
Claude's newer web search (dynamic filtering) on a model that has it (4.6 or
later, not Haiku), kept on its follow-ups and ignored elsewhere.
\`--intent\` says what the ask is for: online (new recipes from the web, what
you already have left out, imports), mine (which of your recipes fit, judged
by the model), plan (a meal plan from a holiday's menu and the dishes you
name), organize (tags), homepage (put a recipe, plan or collection on the
homepage), pantry (what's on hand: bought, run out of, what can I make),
shopping (the shopping list: add, tick, take off) or any (the open loop, the
default); auto guesses it. With --remote the editor runs it and this follows it (a
Ctrl-C stops following, not the run: \`jobs cancel <id>\`). --json prints one
object at the end; exit 1 when the run failed, 130 when it was cancelled.
--hold holds the run's writes for review, as /curator's runs do (approve
them there, or POST /api/agent/<id>/review); --claude asks Claude where the
editor has it beside a local model. \`agent note <run> --verdict … --text …\`
keeps a review note beside an ended run (plain text, at most 4,000
characters): approved, left-for-you, rerun or miss, with --case <id> for the
cases in editor/scripts/curator-cases.json a miss became. It writes no
content; with --remote it needs a write token, as approving does.

Piping --json: run it as \`pnpm --silent recipes …\`. Without --silent, pnpm
prints its own script banner on stdout ahead of the object, so the stream is
not a single JSON value.`;

export interface SplitArgv {
  head: string[];
  command?: string;
  subcommand?: string;
  tail: string[];
}

export function splitArgv(argv: string[]): SplitArgv {
  const head: string[] = [];
  let index = 0;
  let command: string | undefined;

  for (; index < argv.length; index += 1) {
    const token = argv[index];
    if (token.startsWith("-")) {
      head.push(token);
      if (
        GLOBAL_VALUE_FLAGS.has(token) &&
        index + 1 < argv.length &&
        !argv[index + 1].startsWith("-")
      ) {
        index += 1;
        head.push(argv[index]);
      }
      continue;
    }
    command = token;
    index += 1;
    break;
  }

  let subcommand: string | undefined;
  if (
    subcommandTableFor(command) &&
    index < argv.length &&
    !argv[index].startsWith("-")
  ) {
    subcommand = argv[index];
    index += 1;
  } else if (optionalSubcommandFor(command, argv[index])) {
    /* 51e: `agent note`; anything else after `agent` is its ask. */
    subcommand = argv[index];
    index += 1;
  }

  return { head, command, subcommand, tail: argv.slice(index) };
}

/**
 * Let `search -tag:baked` mean what it says.
 *
 * A leading `-` is the query language's negation operator, and `parseArgs`
 * would read `-second` as the short flags `-s -e -c …` and fail. POSIX's answer
 * is `search -- -second`, which works and stays supported — but a negation is
 * ordinary query syntax rather than an escape hatch, so for the one command
 * whose positionals are a query, unrecognized dash tokens are moved behind an
 * inserted `--` instead of being rejected.
 *
 * Only *unrecognized* ones: `--limit 5` and `--json` still parse as flags, so
 * the transformation cannot swallow a real option, and a genuine typo
 * (`--limitt`) becomes a query word rather than an error — which is the price,
 * and a smaller one than being unable to type a negation at all.
 */
export function protectDashedPositionals(
  tail: string[],
  options: ParseArgsOptionsConfig,
): string[] {
  const flags: string[] = [];
  const rest: string[] = [];
  let sawSeparator = false;

  for (let index = 0; index < tail.length; index += 1) {
    const token = tail[index];
    if (sawSeparator) {
      rest.push(token);
      continue;
    }
    if (token === "--") {
      sawSeparator = true;
      continue;
    }
    const named = /^--([^=]+)(=.*)?$/.exec(token);
    const definition = named ? options[named[1]] : undefined;
    if (!definition) {
      rest.push(token);
      continue;
    }
    if (
      definition.type === "string" &&
      !named?.[2] &&
      index + 1 < tail.length
    ) {
      index += 1;
      const value = tail[index];
      /* `--query -tag:drink` (41i): `parseArgs` refuses a dashed value
       * after a space as ambiguous, and takes it inline. Only a negation
       * (one dash, then a character): `--feature --json` still errors
       * rather than featuring "--json". */
      flags.push(
        ...(/^-[^-]/.test(value) ? [`${token}=${value}`] : [token, value]),
      );
    } else {
      flags.push(token);
    }
  }

  return rest.length > 0 ? [...flags, "--", ...rest] : flags;
}

function isParseArgsError(error: unknown): boolean {
  return (
    typeof (error as NodeJS.ErrnoException)?.code === "string" &&
    (error as NodeJS.ErrnoException).code!.startsWith("ERR_PARSE_ARGS_")
  );
}

export async function main(argv: string[]): Promise<number> {
  /* pnpm and npm both hand a bare `--` through when a script is called with one. */
  const args = argv[0] === "--" ? argv.slice(1) : argv;
  const { head, command, subcommand, tail } = splitArgv(args);

  /*
   * Read before either parse, not from their results: a usage error thrown by
   * stage 2 (`recipes list --bogus --json`) would otherwise fall back to prose,
   * and the one line of contract the CLI has is that `--json` means one object
   * on stdout no matter what happened.
   */
  const json = args.includes("--json");
  let backend: CuratorBackend | undefined;

  try {
    const headParse = parseArgs({
      args: head,
      options: GLOBAL_OPTIONS,
      strict: true,
      allowPositionals: false,
    });
    if (!command) {
      if (headParse.values.help === true) {
        process.stdout.write(`${USAGE}\n`);
        return 0;
      }
      throw new UsageError("No command given.");
    }

    const table = subcommandTableFor(command);
    const chosen =
      subcommand ??
      (Object.hasOwn(DEFAULT_SUBCOMMANDS, command)
        ? DEFAULT_SUBCOMMANDS[command]
        : undefined);
    const definition = table
      ? chosen && Object.hasOwn(table, chosen)
        ? table[chosen]
        : undefined
      : (optionalSubcommandFor(command, subcommand) ?? COMMANDS[command]);

    if (!definition) {
      throw new UsageError(
        table
          ? `Unknown ${command} subcommand: ${subcommand ?? "(none)"}`
          : `Unknown command: ${command}`,
      );
    }

    const commandOptions = { ...GLOBAL_OPTIONS, ...definition.options };
    const { values, positionals } = parseArgs({
      args: definition.takesDashedPositionals
        ? protectDashedPositionals(tail, commandOptions)
        : tail,
      options: commandOptions,
      strict: true,
      allowPositionals: true,
    });
    if (headParse.values.help === true || values.help === true) {
      process.stdout.write(`${definition.usage}\n`);
      return 0;
    }

    /* A global may sit on either side of the command; the tail wins. */
    const global = (name: string) =>
      (values[name] ?? headParse.values[name]) as string | undefined;

    /*
     * A job's step lines (epic 37, D7): on stderr when it is a terminal, or
     * with `--verbose` — never on stdout, which `--json` keeps for its one
     * object.
     */
    setJobMirror(
      values.verbose === true || process.stderr.isTTY
        ? (text) => process.stderr.write(`${text}\n`)
        : null,
    );

    /*
     * One function, shared with the MCP server (D11), so the two entry points
     * cannot disagree about which corpus a bare invocation talks to.
     */
    backend = await resolveBackend({
      remote: global("remote"),
      contentDir: global("content-dir"),
      author: global("author"),
      notify: values.notify === true || headParse.values.notify === true,
      editorUrl: global("editor-url"),
    });

    const result = await definition.run({
      backend,
      positionals,
      options: values,
      json,
    });

    emit(definition, result, json);

    /* A dry run wrote nothing: no stale-editor hint, no `--notify` (26b). */
    const dryRun = (result as { dryRun?: unknown } | null)?.dryRun === true;
    if (definition.write && !dryRun && backend.afterWrite) {
      const hint = await backend.afterWrite();
      if (hint) warn(hint);
    }
    /* Warnings ride the result object for JSON callers; humans get them on stderr. */
    const warnings = (result as { warnings?: string[] })?.warnings;
    if (Array.isArray(warnings) && json) {
      for (const message of warnings) warn(message);
    }
    return definition.exitCode?.(result) ?? 0;
  } catch (error) {
    const mapped = isParseArgsError(error)
      ? new UsageError((error as Error).message)
      : error;
    if (mapped instanceof CurationError && mapped.code === "usage" && !json) {
      warn(USAGE);
    }
    emitError(mapped, json);
    return exitCodeFor(mapped);
  } finally {
    await backend?.close();
  }
}

/*
 * `require.main === module` rather than an import.meta check: tsx runs this
 * file as CJS (the editor package has no `"type": "module"`), the same way
 * `scripts/create-user.ts` does. Setting `process.exitCode` rather than calling
 * `process.exit` lets the stdout write flush — a piped `--json` run loses its
 * object otherwise.
 *
 * `editor/.env`'s token and editor URL are loaded here, for a real run only
 * (35-D11): a test that imports `main` keeps the environment it set up.
 */
if (require.main === module) {
  loadEditorEnv();
  /* The job store's default home, `editor/jobs/` (epic 37, D1). */
  setJobsRoot(EDITOR_DIRECTORY);
  const finished = main(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error) => {
      emitError(error, false);
      process.exitCode = 1;
    })
    /*
     * D6 (37b): a run that used the GPU and finds no editor alive to keep
     * the release closes the spell before it exits. Loaded only then.
     */
    .then(settleGpu);
  exitOnSignals(finished);
}

/** D6: close a GPU spell this run began, if no editor keeps it. */
async function settleGpu(): Promise<void> {
  if (!gpuUsedHere()) return;
  const { settleGpuAtExit } = await import("../controller/jobs/gpuHooks");
  await settleGpuAtExit();
}

/** How long a Ctrl-C waits for the command to wind down, the GPU's release included. */
const SIGNAL_GRACE_MS = 10_000;

/** 37a's registry of this process's running jobs, there only once one ran. */
function jobsRanHere(): boolean {
  return (
    (globalThis as { __discontentRunningJobs?: Map<string, unknown> })
      .__discontentRunningJobs !== undefined
  );
}

/**
 * D6 (37b review): Ctrl-C (SIGINT) or SIGTERM must not leave the other GPU
 * program paused when no editor keeps the release. The running jobs are
 * cancelled through their own aborts (37a's registry), so the model call or
 * yt-dlp stops, the queue's slot is let go and the record ends `cancelled`;
 * the command winds down (its `finally`s close the backend), the spell is
 * closed (`settleGpuAtExit`, the same path as a normal exit), and the
 * process exits 130 or 143. The wait is capped at `SIGNAL_GRACE_MS`, then
 * the release is tried once more and the exit forced; a second signal exits
 * at once. SIGKILL cannot be caught: the spell it leaves is closed by the
 * next grant (D6, step 4).
 */
function exitOnSignals(finished: Promise<void>): void {
  let stopping = false;
  const capped = (work: Promise<unknown>, ms: number) =>
    Promise.race([
      work.then(() => true),
      new Promise<boolean>((resolve) =>
        setTimeout(() => resolve(false), ms).unref(),
      ),
    ]);
  const onSignal = (signal: NodeJS.Signals): void => {
    const code = signal === "SIGINT" ? 130 : 143;
    if (stopping) process.exit(code);
    stopping = true;
    /* A command that only waits (`jobs log --follow`) stops waiting now. */
    interruptCli(new Error(`interrupted (${signal})`));
    void (async () => {
      try {
        if (jobsRanHere()) {
          const { cancelJob, runningJobIds } =
            await import("../controller/jobs/run");
          const reason = new Error(`interrupted (${signal})`);
          for (const id of runningJobIds()) cancelJob(id, reason);
        }
        if (await capped(finished, SIGNAL_GRACE_MS)) {
          /* Wound down: a natural exit, so a piped `--json` object flushes. */
          process.exitCode = code;
          return;
        }
        await capped(
          settleGpu().catch(() => undefined),
          SIGNAL_GRACE_MS,
        );
      } catch {
        /* Exiting all the same. */
      }
      process.exit(code);
    })();
  };
  process.on("SIGINT", onSignal);
  process.on("SIGTERM", onSignal);
}

export default main;
