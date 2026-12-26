#!/usr/bin/env node
/*
 * 66t2: which Recipe Playwright specs a pull request's changes can reach.
 *
 * Main's pushes run the whole suite, and so does a PR labelled `full-e2e` or
 * `ship`, or whose body has a `Ship: ready` line (68 t17; `prMarks` reads
 * them, from what the workflow's `changes` job fetches when the run starts).
 * Every other PR runs the specs this file maps its changed paths to, path by
 * path:
 *
 * 0. Prose (`PROSE`: docs, READMEs) reaches nothing.
 * 1. A path matching `FULL` means the whole suite: code every page renders
 *    (`common/`, the root layout), the engine and shared packages, the
 *    suite's own plumbing (support code, config, the fixture users, the
 *    shard scripts), the lockfile, any `package.json`, the workflows, the
 *    build config, the editor's public assets.
 * 2. Otherwise the first of `RULES` that matches decides: a spec or its
 *    baselines run themselves, a content fixture runs the specs that name
 *    it, the curator runs the specs that say "curator" (and MCP's and the
 *    CLI's), the static export and its suite are the `export` job's, and
 *    the curator's cases, the unit tests and the repo's notes reach nothing.
 *    Since 67t, `/shopping`'s and `/make`'s own files (in `common/` too)
 *    run the specs that name their pages.
 * 3. Any other path in the recipe site means the whole suite: narrowing is
 *    opt-in, one seam at a time. A path outside it and outside `FULL`
 *    (another site) reaches no recipe spec.
 *
 * A rule may say who may reach its files, and the unit test holds it to
 * that against the source: `importedFrom` (every module that imports one
 * of its files, directly or not, is another of its files or matches one of
 * these) and `calledFrom` (every file that names `url`, and every module
 * that reaches one of those, matches one of `files`). A rule whose files
 * include any under `common/` must have `importedFrom`, and every file
 * `FULL`'s `common/` pattern leaves out must fall to such a rule or to
 * none.
 *
 * **Why seams by path, with the import graph only as their check.** 66t2
 * tried the graph as the mapping first: from a changed file through its
 * importers to the app's route files, then the specs naming those routes.
 * It ran the whole suite for 110 of the last 114 recipe PRs. The root
 * layout's islands (Ask, the curator's link and setup, the jobs chip) and
 * the server's `instrumentation.ts` (the job runner, which imports every
 * job kind) together import 400-odd of the site's 1,100-odd modules, nearly
 * all of `common/util` and `controller/`, so by module nearly every file
 * reaches every page. Telling which names a page really uses needs the type
 * checker. The path seams narrowed 34 of those 114, nearly all of them
 * curator PRs, to about a sixth of the suite; 67t's page seams, checked
 * against the graph, add one more of the last 120.
 *
 * A seam is a guess about what a change can reach, and a spec that reaches
 * a page only by clicking to it can fall outside it. Main runs the whole
 * suite after every merge, so a miss costs a red main run, not a broken
 * merge. `test/playwrightAffected.test.ts` checks the seams.
 *
 *   node scripts/playwright-affected.mjs --base origin/main     # git diff base...HEAD
 *   node scripts/playwright-affected.mjs --files changed.txt    # one path per line
 *   node scripts/playwright-affected.mjs --base HEAD^1 --pr --github-output   # CI
 *   node scripts/playwright-affected.mjs --full "a push to main" --github-output
 *   PR_JSON="$(gh pr view N --json labels,body)" \
 *     node scripts/playwright-affected.mjs --base HEAD^1 --pr --marks-env PR_JSON --github-output
 *
 * `--pr` (68t): a pull request's run, so the whole suite takes
 * `PR_SHARDS` shards, not main's `MAX_SHARDS`.
 *
 * `--marks-env NAME` (68 t17): the env var holding the PR's
 * `{labels: [{name}], body}` as `gh pr view --json labels,body` prints it.
 * The body comes through the environment, never through the shell's text,
 * so nothing in it can run. `prMarks` turns it into a whole-suite reason
 * (and whether that run is a PR's, on `PR_SHARDS`, or the ship's, on
 * `MAX_SHARDS`), or none.
 *
 * Prints JSON: `{ "full": true, "reason": "<path>: <why>" }` or
 * `{ "full": false, "specs": ["tests/x.spec.ts", …], "reasons": {…} }`.
 * Changed paths are repo-relative; spec paths are relative to the config's
 * `testDir` (`playwright/`), as `--test-list` and `playwright-shards.mjs`
 * want them.
 */
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { ROOT_DIR, listSpecFiles, readTimings } from "./playwright-shards.mjs";

const SITE = "websites/recipe-website/";

/**
 * Prose: docs and READMEs, read by no build. Checked first, as the
 * `changes` job's filter does (it leaves out every `docs/` directory), so
 * the engine's docs run nothing.
 */
export const PROSE = /(^|\/)docs\/|(^|\/)README\.md$|^CLAUDE\.md$/;

/** `[pattern, why]`: any match runs the whole suite. */
export const FULL = [
  [/^packages\//, "the engine and shared packages"],
  [/(^|\/)package\.json$/, "a package manifest"],
  [/^pnpm-(lock|workspace)\.yaml$/, "the lockfile or workspace"],
  [/^\.github\/workflows\//, "a workflow"],
  [
    // Less the two page directories `RULES` narrows file by file (67t);
    // their other files fall through to the whole suite.
    /^websites\/recipe-website\/common\/(?!components\/(ShoppingPage|MakePage)\/)/,
    "shared site code every page renders",
  ],
  [
    /^websites\/recipe-website\/editor\/src\/app\/(layout\.tsx|globals\.css|not-found\.tsx|error\.tsx|global-error\.tsx)$/,
    "the root layout",
  ],
  [
    /^websites\/recipe-website\/editor\/src\/(instrumentation|middleware|proxy)\.ts$/,
    "server start-up",
  ],
  [
    /^(scripts\/check-playwright-image\.sh|Dockerfile\.playwright)$/,
    "CI's Playwright image",
  ],
  [
    /^websites\/recipe-website\/editor\/playwright\/support\//,
    "the suite's support code",
  ],
  [
    /^websites\/recipe-website\/editor\/playwright\.config\.ts$/,
    "the Playwright config",
  ],
  [
    /^websites\/recipe-website\/editor\/playwright\/fixtures\/users\//,
    "the fixture users every spec signs in as",
  ],
  [
    /^websites\/recipe-website\/editor\/scripts\/playwright-/,
    "the shard and report scripts",
  ],
  [
    /^websites\/recipe-website\/(editor|common)\/(next\.config\.mjs|tsconfig\.json|postcss\.config\.mjs)$/,
    "the build config",
  ],
  [/^websites\/recipe-website\/editor\/public\//, "a public asset"],
];

/**
 * `{ name, match, specs }`, first match wins. `specs` is an array of spec
 * paths (`tests/x.spec.ts`), `{ mentioning: [text, …] }` (the specs whose
 * text contains any, case-insensitively), or a function of the match giving
 * either. `importedFrom` and `calledFrom`, where given, are the unit test's
 * (see the head of this file).
 */
export const RULES = [
  {
    name: "a spec or its baselines",
    match:
      /^websites\/recipe-website\/editor\/playwright\/tests\/(?:__screenshots__\/)?([^/]+\.spec\.ts)(?:\/|$)/,
    specs: (m) => [`tests/${m[1]}`],
  },
  {
    // `resetData("<name>")` loads one; the specs that name it are its users.
    name: "a content fixture",
    match:
      /^websites\/recipe-website\/editor\/playwright\/fixtures\/test-content\/([^/]+)\//,
    specs: (m) => ({ mentioning: [`"${m[1]}"`] }),
  },
  {
    // The curator: its controller, its components and page, its API, and
    // what it reaches by import — the MCP registry (its tools) and the CLI's
    // local backend (the registry's seat). The specs that say "curator" are
    // the page, its reach (header link, home box, ⌘K, badge), its settings
    // and My days; `mcp-http.spec` and `api-write.spec` (the CLI over HTTP)
    // cover the rest.
    name: "the curator, MCP and CLI",
    match:
      /^websites\/recipe-website\/editor\/(controller\/agent\/|src\/curator\/|src\/app\/\(editor\)\/curator\/|src\/app\/api\/agent\/|mcp\/|cli\/)/,
    specs: { mentioning: ["curator", "mcp", "cli/index.ts"] },
  },
  {
    // 67t: `/shopping`'s own code. `common/` is shared, so only the files
    // that page alone imports: `AddToShopping` and `useShoppingList` are
    // the recipe, group, home and curator pages' too, and stay with the
    // whole suite (and `ShoppingRowView` is the export's `/shopping` too,
    // the `export` job's). The route's own files, and the two server
    // actions only it calls. `importedFrom` is checked against the import
    // graph by `test/playwrightAffected.test.ts`: a new importer from
    // another page fails it. These files, like all of `common/components`,
    // are Tailwind `@source`s of both apps' `globals.css`: write class names
    // out whole here, and never let another page rely on a class only
    // these files name.
    name: "the shopping page",
    match:
      /^websites\/recipe-website\/(common\/components\/ShoppingPage\/(?!AddToShopping\.|useShoppingList\.)[^/]+\.tsx?|editor\/src\/app\/\(recipes\)\/shopping\/.+\.tsx?|editor\/controller\/actions\/shopping(Ask|Tidy|Usuals)\.ts)$/,
    specs: { mentioning: ["shopping"] },
    importedFrom: [/^websites\/recipe-website\/export\//],
  },
  {
    // 67t: the shopping API. No module imports a route; it is reached by
    // its URL — from `/shopping` and its outbox (64d), the editor's
    // service worker's Background Sync, the sign-out dialog every signed-in
    // page mounts (so `layout.tsx`, its importer), the CLI and MCP. `calledFrom` is
    // checked by the unit test: a new caller of `/api/shopping` elsewhere
    // (a service worker in either app's `public/` included), or a new
    // importer of a caller, fails it.
    name: "the shopping API",
    match: /^websites\/recipe-website\/editor\/src\/app\/api\/shopping\//,
    specs: { mentioning: ["shopping"] },
    importedFrom: [],
    calledFrom: {
      url: "/api/shopping",
      files: [
        /^websites\/recipe-website\/common\/components\/ShoppingPage\/index\.tsx$/,
        // 64d: `/shopping`'s outbox sender — the page's hook and parts, which
        // only `/shopping` imports (`AddToShopping` stays out: the other
        // pages'). The pure outbox and its store don't name the URL.
        /^websites\/recipe-website\/common\/components\/ShoppingPage\/(?!AddToShopping\.)[^/]+\.tsx?$/,
        /^websites\/recipe-website\/common\/util\/shoppingOutboxSync\.ts$/,
        // Its Background Sync, which sends only what `/shopping` queued; and
        // the sign-out dialog, which sends only when a sign-out finds
        // changes waiting — and only a spec that says "shopping" makes any.
        /^websites\/recipe-website\/editor\/public\/sw-shopping\.js$/,
        /^websites\/recipe-website\/editor\/src\/pwa\/SignOutGuard\.tsx$/,
        // The count on the phone's bottom bar, for an owner who put Shopping
        // there: only a spec that says so (and "shopping") does.
        /^websites\/recipe-website\/editor\/src\/shopping\/ShoppingCount\.tsx$/,
        /^websites\/recipe-website\/editor\/src\/app\/layout\.tsx$/,
        /^websites\/recipe-website\/editor\/src\/app\/\(recipes\)\/shopping\//,
        /^websites\/recipe-website\/editor\/src\/app\/api\/shopping\//,
        // The CLI's HTTP backend, and the MCP stdio server that drives a
        // running editor through it: a spec using either's shopping
        // commands or tools (`shopping_*`) says "shopping".
        /^websites\/recipe-website\/editor\/(cli|mcp)\//,
        // The specs that fetch it say "shopping" by naming it.
        /^websites\/recipe-website\/editor\/playwright\/tests\//,
      ],
    },
  },
  {
    // 67t: `/make`'s own code: the page, its suggestions, tag picks and
    // staples, and the route. The rest of `MakePage/` is the recipe page's,
    // the drinks', the holidays' or the server's (`kinds`, `makeMath`,
    // `scope`, `useInventory` reach the root layout through the curator),
    // and `make.css` is in both apps' `globals.css`: the whole suite. The
    // Tailwind note on the shopping page holds here too.
    name: "the Make page",
    match:
      /^websites\/recipe-website\/(common\/components\/MakePage\/(index|MakeSuggestions|TagPicks|TagSearch|stapleLimits|tagTree|useSavedStaples)\.tsx?|editor\/src\/app\/\(recipes\)\/make\/.+\.tsx?)$/,
    specs: { mentioning: ["/make", "what can i make", "open in make"] },
    importedFrom: [
      /^websites\/recipe-website\/export\//,
      // The staples' server action, which only `/make` calls.
      /^websites\/recipe-website\/editor\/controller\/actions\/makeStaples\.ts$/,
    ],
  },
  {
    // 72a: the pages drawn with the editor out of reach (`/away`), which
    // only the service worker serves, and only its specs open.
    name: "the pages drawn away from the editor",
    match: /^websites\/recipe-website\/editor\/src\/(away|app\/away)\//,
    specs: { mentioning: ["/away"] },
  },
  {
    // 67t: the Make page's question, kind menu, results, ticker and toast,
    // which `/drinks` and `/holidays` render too, in `/away` as well (72a).
    name: "the Make page's parts in Drinks and Holidays",
    match:
      /^websites\/recipe-website\/common\/components\/MakePage\/(KindMenu|MakeQuestion|MakeResults|MakeTicker|Toast)\.tsx$/,
    specs: {
      mentioning: [
        "/make",
        "what can i make",
        "open in make",
        "/drinks",
        "/holidays",
        "/away",
      ],
    },
    importedFrom: [
      /^websites\/recipe-website\/export\//,
      /^websites\/recipe-website\/common\/components\/MakePage\/(index|MakeSuggestions)\.tsx$/,
      // `LibraryPages/`: both apps' pages drawn from the library (72a).
      /^websites\/recipe-website\/common\/components\/(DrinksPage|HolidaysPage|LibraryPages)\//,
      /^websites\/recipe-website\/editor\/src\/app\/\(recipes\)\/(make|drinks|holidays)\//,
      /^websites\/recipe-website\/editor\/src\/(away|app\/away)\//,
    ],
  },
  {
    // The lines told after an update: a file a pull request, so none of them
    // may cost it the whole suite. No spec goes by their words.
    name: "the What's new lines",
    match: /^websites\/recipe-website\/whats-new\/[^/]+\.txt$/,
    specs: ["tests/whats-new.spec.ts"],
  },
  {
    // The shard cut's recorded times: which shard runs a spec, not what
    // it does.
    name: "the shard timings",
    match: /^websites\/recipe-website\/editor\/playwright\/timings\.json$/,
    specs: [],
  },
  {
    // The static export and its own suite are the `export` job's, which
    // runs on every recipe change.
    name: "the static export",
    match:
      /^websites\/recipe-website\/(export\/|editor\/playwright\/export\/|editor\/playwright\.export\.config\.ts$)/,
    specs: [],
  },
  {
    // The scripts that make fixtures. CI never runs them, and what they
    // make is checked in (a content fixture, above).
    name: "the fixture generators",
    match:
      /^websites\/recipe-website\/editor\/playwright\/fixture-generators\//,
    specs: [],
  },
  {
    // The curator's settings on Settings › Tools.
    name: "the curator's settings",
    match:
      /^websites\/recipe-website\/editor\/src\/app\/\(editor\)\/\(settings\)\/settings\/tools\/(curator|Curator|preferredSources|PreferredSources)[^/]*$/,
    specs: { mentioning: ["curator", "/settings/tools"] },
  },
  {
    // The editor's scripts: the curator's cases and their runner, the
    // skill text generator (its output, `skillText.generated.ts`, is the
    // curator's), the user and token scripts. No server imports them,
    // except `nutritionFromSources.ts` (the nutrition backfill), which the
    // rule leaves to the whole suite. `playwright-*` is CI's, in `FULL`.
    name: "the editor's scripts",
    match:
      /^websites\/recipe-website\/editor\/scripts\/(?!nutritionFromSources\.)[^/]+$/,
    specs: [],
  },
  {
    name: "the editor's env example",
    match: /^websites\/recipe-website\/editor\/\.env\.example$/,
    specs: [],
  },
  {
    name: "unit tests and repo notes",
    match: /^(test\/|\.claude\/|\.ship-runner\.json$|CLAUDE\.md$)/,
    specs: [],
  },
];

function specsMentioning(list, specFiles, readSpec) {
  const needles = list.map((w) => w.toLowerCase());
  return specFiles.filter((file) => {
    const text = readSpec(file).toLowerCase();
    return needles.some((needle) => text.includes(needle));
  });
}

/**
 * @param {string[]} changed repo-relative paths
 * @param {{ specFiles?: string[], readSpec?: (file: string) => string }} [io]
 */
export function affectedSpecs(changed, io = {}) {
  const specFiles = io.specFiles ?? listSpecFiles();
  const specCache = new Map();
  const readSpec =
    io.readSpec ??
    ((file) => {
      if (!specCache.has(file))
        specCache.set(file, readFileSync(join(ROOT_DIR, file), "utf8"));
      return specCache.get(file);
    });
  const picked = new Set();
  const reasons = {};
  const note = (why, path) => (reasons[why] ??= []).push(path);
  for (const path of changed) {
    if (PROSE.test(path)) continue;
    const full = FULL.find(([pattern]) => pattern.test(path));
    if (full) return { full: true, reason: `${path}: ${full[1]}` };

    let rule;
    let match;
    for (const candidate of RULES) {
      match = candidate.match.exec(path);
      if (match) {
        rule = candidate;
        break;
      }
    }
    if (rule) {
      let specs =
        typeof rule.specs === "function" ? rule.specs(match) : rule.specs;
      if (!Array.isArray(specs))
        specs = specsMentioning(specs.mentioning, specFiles, readSpec);
      for (const spec of specs) if (specFiles.includes(spec)) picked.add(spec);
      note(rule.name, path);
      continue;
    }

    if (path.startsWith(SITE))
      return {
        full: true,
        reason: `${path}: no rule narrows it (scripts/playwright-affected.mjs)`,
      };
  }
  return { full: false, specs: [...picked].sort(), reasons };
}

/**
 * The whole suite's shards on main's pushes and on a PR marked to ship
 * (the `ship` label, or since 68 t17 a `Ship: ready` line in its body):
 * the shortest path (66t2: about 8–9 min through the build, the slowest
 * shard and the merge).
 */
export const MAX_SHARDS = 6;
/**
 * 68t (t12): the whole suite's shards on any other pull request (its
 * changes reach every spec, or it is labelled `full-e2e`). Fewer, longer
 * shards pay the per-shard start-up (checkout, install, the build's
 * download, two servers: 1.1–1.2 min measured) fewer times, so the
 * same suite costs fewer job-minutes for a few more minutes of path.
 * Measured on real CI against six; the numbers are in the README.
 */
export const PR_SHARDS = 4;
/**
 * About this much recorded test time per shard of a narrowed run, on
 * average: `ceil(total / MS_PER_SHARD)` bounds the mean shard, not each
 * one (a file is never split, so one shard can hold more). Since 67t the times are recorded on two workers a shard (each test about
 * 1.7× slower, two at once), so 10 min of them is about 5 min of a shard's
 * test step. 68t (t14): a narrowed run of 10–20 min takes two shards,
 * where until then one shard ran anything under 18 min; the curator's
 * seam (about 8 min) stays on one, the shopping and Make seams (11–13)
 * take two.
 */
export const MS_PER_SHARD = 10 * 60_000;

/**
 * How many shards to run a narrowed run's `specs` on, by their recorded
 * times (a spec with none weighs the median): enough that they average
 * no more than `MS_PER_SHARD` a shard, at least 1, and never more than its spec files
 * (a file is the smallest unit a shard runs) or `cap` (a PR's whole
 * suite's).
 */
export function shardCount(specs, weights, cap = PR_SHARDS) {
  const known = Object.values(weights)
    .filter((ms) => ms > 0)
    .sort((a, b) => a - b);
  const median = known.length ? known[Math.floor(known.length / 2)] : 30_000;
  const total = specs.reduce(
    (sum, spec) => sum + (weights[spec] > 0 ? weights[spec] : median),
    0,
  );
  return Math.max(
    1,
    Math.min(cap, specs.length, Math.ceil(total / MS_PER_SHARD)),
  );
}

/**
 * How many shards a run takes: the whole suite on `MAX_SHARDS` for main
 * and a PR marked to ship, on `PR_SHARDS` for any other pull request's
 * (`pr`), and a narrowed run by `shardCount`.
 */
export function runShards(result, weights, { pr = false } = {}) {
  if (result.full) return pr ? PR_SHARDS : MAX_SHARDS;
  return shardCount(result.specs, weights);
}

/**
 * 68 t17: a `Ship: ready` line, by the ship runner's own rule: the whole
 * line, any case, spaces around the colon and at either end allowed, CRLF
 * or LF. "Ship: ready now" or a `Ship-Gate:` line is not one.
 */
export const SHIP_READY = /^\s*Ship\s*:\s*ready\s*$/i;

/** Whether a PR body has a `Ship: ready` line (`SHIP_READY`). */
export function shipReady(body) {
  return String(body ?? "")
    .split(/\r?\n/)
    .some((line) => SHIP_READY.test(line));
}

/**
 * What a pull request's marks ask of its run, read when the run starts
 * (labels from `gh pr view`, the body likewise; editing the body starts
 * no run): the `ship` label or a `Ship: ready` line run the whole suite
 * on `MAX_SHARDS`, as main does (68 t17: the body line counts as the
 * label); `full-e2e` runs it on `PR_SHARDS`; anything else, `null`, and
 * the run is narrowed by its changes.
 *
 * @param {{ labels?: Array<string | { name?: string }>, body?: string | null }} marks
 * @returns {{ reason: string, pr: boolean } | null}
 */
export function prMarks({ labels = [], body = "" } = {}) {
  const names = (labels ?? []).map((l) =>
    typeof l === "string" ? l : l?.name,
  );
  if (names.includes("ship"))
    return { reason: "the PR is labelled ship", pr: false };
  if (shipReady(body))
    return { reason: "the PR body says Ship: ready", pr: false };
  if (names.includes("full-e2e"))
    return { reason: "the PR is labelled full-e2e", pr: true };
  return null;
}

function changedSince(base) {
  const out = execFileSync(
    "git",
    ["diff", "--name-only", "--no-renames", `${base}...HEAD`],
    { encoding: "utf8" },
  );
  return out.split("\n").filter(Boolean);
}

/**
 * The workflow's outputs (`--github-output`): `run` (any spec at all),
 * `shards` (the matrix, `[1, …, n]`), `total` (n) and `specs` (`all`, or the
 * `--test-list` lines), and a line for the run's summary page.
 */
function writeGithubOutput(result, { pr }) {
  const weights = readTimings().files;
  const specs = result.full ? null : result.specs;
  const shards = runShards(result, weights, { pr });
  const run = specs === null || specs.length > 0;
  const lines = [
    `run=${run}`,
    `shards=${JSON.stringify(Array.from({ length: shards }, (_, i) => i + 1))}`,
    `total=${shards}`,
    "specs<<SPECS_END",
    ...(specs === null ? ["all"] : specs),
    "SPECS_END",
  ];
  appendFileSync(process.env.GITHUB_OUTPUT, lines.join("\n") + "\n");
  const summary = result.full
    ? `Recipe Playwright: the whole suite on ${shards} shards (${result.reason}).`
    : specs.length === 0
      ? "Recipe Playwright: no spec reaches this change, so no shard runs."
      : `Recipe Playwright: ${specs.length} of ${listSpecFiles().length} spec files on ${shards} shard(s), by ${Object.keys(result.reasons).join("; ")} (\`scripts/playwright-affected.mjs\`). Label the PR \`full-e2e\` and rerun for the whole suite.\n\n${specs.map((s) => `- \`${s}\``).join("\n")}`;
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + "\n");
  process.stdout.write(summary + "\n");
}

/**
 * The PR's marks from the env var `name` (`--marks-env`): JSON as
 * `gh pr view --json labels,body` prints it. Unset, empty or unreadable
 * (the fetch failed) reads as no marks, so the run is narrowed as before.
 */
function marksFromEnv(name) {
  const text = process.env[name];
  if (!text) return null;
  try {
    return prMarks(JSON.parse(text));
  } catch {
    process.stderr.write(
      `playwright-affected: ${name} is not JSON; no marks\n`,
    );
    return null;
  }
}

function main(argv) {
  let changed;
  let full;
  let githubOutput = false;
  let pr = false;
  let marksEnv;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--base") {
      const base = argv[++i];
      changed = () => changedSince(base);
    } else if (arg === "--files") {
      const file = argv[++i];
      changed = () => readFileSync(file, "utf8").split("\n").filter(Boolean);
    } else if (arg === "--full") full = argv[++i];
    else if (arg === "--github-output") githubOutput = true;
    else if (arg === "--pr") pr = true;
    else if (arg === "--marks-env") marksEnv = argv[++i];
    else throw new Error(`unknown argument ${arg}`);
  }
  if (!changed && full === undefined)
    throw new Error("give --base <ref>, --files <list> or --full <reason>");
  const marks = full === undefined && marksEnv ? marksFromEnv(marksEnv) : null;
  if (marks) {
    full = marks.reason;
    pr = marks.pr;
  }
  const result =
    full !== undefined
      ? { full: true, reason: full }
      : affectedSpecs(changed());
  if (githubOutput) writeGithubOutput(result, { pr });
  else process.stdout.write(JSON.stringify(result) + "\n");
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`playwright-affected: ${error.message}\n`);
    process.exit(2);
  }
}
