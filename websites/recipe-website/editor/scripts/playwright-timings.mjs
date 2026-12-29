#!/usr/bin/env node
/*
 * 66t1: refresh `playwright/timings.json`, the per-spec times CI's recipe
 * shards are cut by (`playwright-shards.mjs`). Read-only on GitHub: it
 * downloads the latest green whole-suite runs' reports with `gh` and takes each
 * spec file's median over them. Those are the ship queue's groups, and main's
 * own runs of a commit no group tested.
 *
 *   node scripts/playwright-timings.mjs                # the last 6 such runs
 *   node scripts/playwright-timings.mjs --runs 10
 *   node scripts/playwright-timings.mjs --run 50232381573 --run 50228357737
 *
 * A green run is read from its shards' blob reports, merged here with
 * `playwright merge-reports --reporter=json`; one from when the merge job ran
 * every time, from its `playwright-results` artifact.
 * Downloads go to a scratch directory under `test-results/` (`--work-dir` to
 * choose), removed afterwards unless `--keep`. Then it prints the shards'
 * estimates under the new times; commit the file if they look right.
 */
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { fileTimes } from "./playwright-report.mjs";
import {
  listSpecFiles,
  planShards,
  readTimings,
  TIMINGS_PATH,
} from "./playwright-shards.mjs";

const EDITOR_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");
/** CI's shards (`MAX_SHARDS`), for the printed estimates. */
const SHARDS = 6;

function gh(args) {
  return execFileSync("gh", args, {
    cwd: EDITOR_DIR,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

/** The branches whose pushes run the whole suite. */
export const WHOLE_SUITE = /^(main$|ship-queue\/)/;

/** The newest green runs that hold a whole suite's reports. */
function latestGreenRuns(count) {
  const api = (path, jq) =>
    gh(["api", `repos/{owner}/{repo}/actions/${path}`, "--jq", jq])
      .split("\n")
      .filter(Boolean);
  const found = [];
  for (let page = 1; page <= 5 && found.length < count; page++) {
    const runs = api(
      `workflows/playwright.yml/runs?event=push&status=success&per_page=50&page=${page}`,
      '.workflow_runs[] | "\\(.id) \\(.head_branch)"',
    ).map((line) => line.split(" "));
    if (runs.length === 0) break;
    for (const [id, branch] of runs) {
      if (found.length >= count) break;
      if (!WHOLE_SUITE.test(branch)) continue;
      // Main's run of a commit its group tested has no shards.
      const reports = api(
        `runs/${id}/artifacts?per_page=100`,
        '.artifacts[] | select(.expired | not) | .name | select(test("^(playwright-results|blob-report-[0-9]+)$"))',
      );
      if (reports.length > 0) found.push(id);
    }
  }
  return found;
}

/** Every file under `dir` whose name ends `.zip`, recursively. */
function zipsUnder(dir) {
  const found = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) found.push(...zipsUnder(path));
    else if (name.endsWith(".zip")) found.push(path);
  }
  return found;
}

/** One run's merged JSON report, downloaded or merged from its blobs. */
function reportForRun(run, workDir) {
  const dir = join(workDir, run);
  mkdirSync(dir, { recursive: true });
  try {
    gh(["run", "download", run, "-n", "playwright-results", "-D", dir]);
    const path = join(dir, "results.json");
    if (existsSync(path)) return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    // No merge job ran, as on any green run: merge its blobs instead.
  }
  const blobs = join(dir, "blobs");
  gh(["run", "download", run, "-p", "blob-report-[0-9]*", "-D", blobs]);
  const flat = join(dir, "flat");
  mkdirSync(flat, { recursive: true });
  for (const zip of zipsUnder(blobs)) {
    const name = `${zip.split("/").at(-2)}-${zip.split("/").at(-1)}`;
    copyFileSync(zip, join(flat, name));
  }
  const output = join(dir, "results.json");
  execFileSync(
    "pnpm",
    ["exec", "playwright", "merge-reports", "--reporter=json", flat],
    {
      cwd: EDITOR_DIR,
      stdio: ["ignore", "ignore", "inherit"],
      env: { ...process.env, PLAYWRIGHT_JSON_OUTPUT_NAME: output },
    },
  );
  return JSON.parse(readFileSync(output, "utf8"));
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function main(argv) {
  let count = 6;
  const runs = [];
  let workDir;
  let keep = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--runs") count = Number(argv[++i]);
    else if (argv[i] === "--run") runs.push(argv[++i]);
    else if (argv[i] === "--work-dir") workDir = argv[++i];
    else if (argv[i] === "--keep") keep = true;
    else throw new Error(`unknown argument ${argv[i]}`);
  }
  if (runs.length === 0) runs.push(...latestGreenRuns(count));
  if (runs.length === 0) throw new Error("no green whole-suite runs found");

  if (workDir) mkdirSync(workDir, { recursive: true });
  else {
    mkdirSync(join(EDITOR_DIR, "test-results"), { recursive: true });
    workDir = mkdtempSync(join(EDITOR_DIR, "test-results", "timings-"));
  }

  const perFile = {};
  try {
    for (const run of runs) {
      process.stderr.write(`run ${run}…\n`);
      const times = fileTimes(reportForRun(run, workDir));
      for (const [file, ms] of Object.entries(times))
        (perFile[file] ??= []).push(ms);
    }
  } finally {
    if (!keep) rmSync(workDir, { recursive: true, force: true });
  }

  const files = {};
  for (const file of Object.keys(perFile).sort())
    files[file] = Math.round(median(perFile[file]));
  const before = readTimings();
  writeFileSync(
    TIMINGS_PATH,
    JSON.stringify(
      {
        _about:
          "ms per spec file, all attempts and both projects, the median over these green main runs. Refresh with `node scripts/playwright-timings.mjs` (66t1).",
        runs,
        files,
      },
      null,
      2,
    ) + "\n",
  );

  /*
   * The cut the old file made, weighed by the new times, beside the new
   * cut: how far the shards had drifted, and what refreshing buys.
   */
  const specs = listSpecFiles();
  const minutes = (ms) => (ms / 60_000).toFixed(1);
  const fresh = planShards(specs, files, SHARDS);
  const weigh = (shard) =>
    shard.files.reduce((sum, f) => sum + (files[f.file] ?? fresh.fallback), 0);
  const show = (label, shards) =>
    process.stdout.write(
      `${label}: ${shards.map((s) => `~${minutes(weigh(s))}`).join(" / ")} min\n`,
    );
  if (Object.keys(before.files ?? {}).length > 0)
    show("old cut", planShards(specs, before.files, SHARDS).shards);
  show("new cut", fresh.shards);
  process.stdout.write(`wrote ${TIMINGS_PATH} from ${runs.length} run(s)\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`playwright-timings: ${error.message}\n`);
    process.exit(2);
  }
}
