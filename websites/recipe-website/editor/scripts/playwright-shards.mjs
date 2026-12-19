#!/usr/bin/env node
/*
 * 66t1: CI's recipe shards split by measured time, not by test count.
 *
 * Playwright's own `--shard=i/n` cuts the suite into n runs with the same
 * number of tests, and the tests here differ by two orders of magnitude (an
 * accessibility sweep, the git page, a one-assertion redirect). Measured over
 * eight green main runs before this: shard 1 22–27 min, shard 3 14–21 min, for
 * the same four-way split.
 *
 * This cuts the spec files, in name order, into runs of about equal recorded
 * time (`playwright/timings.json`, written by `playwright-timings.mjs`): the
 * cut whose longest shard is shortest. It prints one shard's files as a
 * Playwright `--test-list`. Every shard computes the same cut from the same
 * files, so each file runs exactly once. A file has both projects' tests (e2e
 * and its `@mobile` ones): files are the unit, as Playwright's own sharding
 * has them with `fullyParallel: false`.
 *
 *   node scripts/playwright-shards.mjs --shard 1/4 > shard.txt
 *   pnpm exec playwright test --project=e2e --project=mobile --test-list shard.txt
 *   node scripts/playwright-shards.mjs --plan 4      # every shard's estimate
 *   node scripts/playwright-shards.mjs --shard 1/2 --only specs.txt
 *
 * `--only` cuts just the files a list names (one `tests/x.spec.ts` a line):
 * a pull request's affected specs (66t2, `playwright-affected.mjs`).
 *
 * A spec missing from the timings (new since the last refresh) weighs the
 * median of the recorded ones; a recorded spec that no longer exists is
 * ignored.
 *
 * **Why runs in name order, and not the files dealt out largest first.** #59
 * tried the deal first, three times. CI's shards run `next dev`, which
 * compiles a page the first time a shard opens it. Neighbours by name share
 * pages (`shopping-*`, `curator-*`, `search-*`), so a run of them compiles
 * each page once. Dealt out, every shard opened more pages: the four shards
 * spent 85–88 job-minutes against main's median 82. And a file's time
 * carries whatever compile it paid where it last ran, so the deal's
 * estimates missed by up to 5 min a shard. Cut in name order, each shard
 * looks like the runs the timings were measured in.
 *
 * One shard's own time still moves 2–4 min from run to run: some runners
 * run every spec 20–30 % slower. No cut evens that out.
 */
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const EDITOR_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");
/** The config's `testDir`: test-list lines and report paths are relative to it. */
export const ROOT_DIR = join(EDITOR_DIR, "playwright");
export const TESTS_DIR = join(ROOT_DIR, "tests");
export const TIMINGS_PATH = join(ROOT_DIR, "timings.json");

/** Spec files under `testsDir`, as `tests/<name>.spec.ts` relative to the root. */
export function listSpecFiles(testsDir = TESTS_DIR, rootDir = ROOT_DIR) {
  const found = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== "__screenshots__" && !entry.name.startsWith("."))
          walk(path);
      } else if (/\.spec\.[cm]?[jt]sx?$/.test(entry.name)) {
        found.push(relative(rootDir, path).split("\\").join("/"));
      }
    }
  };
  walk(testsDir);
  return found.sort();
}

/** `{ files: { "tests/x.spec.ts": ms } }`, or no files when there is none. */
export function readTimings(path = TIMINGS_PATH) {
  if (!existsSync(path)) return { files: {} };
  return JSON.parse(readFileSync(path, "utf8"));
}

function median(values) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Cut `files`, in name order, into `total` consecutive runs whose longest is
 * as short as it can be (ties to the earliest cut). Pure and deterministic,
 * so every shard job computes the same cut.
 *
 * @param {string[]} files
 * @param {Record<string, number>} weights ms per file
 * @param {number} total
 */
export function planShards(files, weights, total) {
  if (!Number.isInteger(total) || total < 1)
    throw new Error(`shard total must be a positive integer, got ${total}`);
  const sorted = [...files].sort();
  const known = sorted.map((f) => weights[f]).filter((w) => w > 0);
  const fallback = Math.round(median(known)) || 30_000;
  const weighed = sorted.map((file) => ({
    file,
    ms: weights[file] > 0 ? weights[file] : fallback,
    estimated: !(weights[file] > 0),
  }));
  const n = weighed.length;
  const prefix = [0];
  for (const item of weighed) prefix.push(prefix.at(-1) + item.ms);
  const span = (from, to) => prefix[to] - prefix[from];

  /*
   * best[k][i]: the shortest longest run cutting the first i files into k
   * runs; cut[k][i] where the last of those runs starts. 124 files × 4
   * shards is nothing to compute.
   *
   * 68t: a run may be empty only when there are fewer files than shards.
   * Otherwise ties went to the earliest cut, so k shards that did no
   * better than k − 1 left shard 1 empty (10.5, 5, 5 min over three gave
   * `[], [a], [b, c]`), and an empty `--test-list` is no shard's work.
   */
  const minRun = n >= total ? 1 : 0;
  const best = Array.from({ length: total + 1 }, () =>
    new Array(n + 1).fill(Infinity),
  );
  const cut = Array.from({ length: total + 1 }, () => new Array(n + 1).fill(0));
  best[0][0] = 0;
  for (let k = 1; k <= total; k++) {
    for (let i = 0; i <= n; i++) {
      for (let j = 0; j <= i - minRun; j++) {
        const longest = Math.max(best[k - 1][j], span(j, i));
        if (longest < best[k][i]) {
          best[k][i] = longest;
          cut[k][i] = j;
        }
      }
    }
  }
  const bounds = [n];
  for (let k = total; k > 0; k--) bounds.unshift(cut[k][bounds[0]]);
  const shards = [];
  for (let k = 0; k < total; k++) {
    const files = weighed.slice(bounds[k], bounds[k + 1]);
    shards.push({ ms: span(bounds[k], bounds[k + 1]), files });
  }
  return { shards, fallback };
}

function parseShard(value) {
  const match = /^(\d+)\/(\d+)$/.exec(value ?? "");
  if (!match) throw new Error(`--shard wants current/total, got ${value}`);
  const current = Number(match[1]);
  const total = Number(match[2]);
  if (current < 1 || current > total)
    throw new Error(`--shard ${value}: current must be 1..${total}`);
  return { current, total };
}

function main(argv) {
  const args = { timings: TIMINGS_PATH, testsDir: TESTS_DIR };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--shard") args.shard = parseShard(argv[++i]);
    else if (arg === "--plan") args.plan = Number(argv[++i]);
    else if (arg === "--timings") args.timings = argv[++i];
    else if (arg === "--only") args.only = argv[++i];
    else throw new Error(`unknown argument ${arg}`);
  }
  if (!args.shard && !args.plan)
    throw new Error("give --shard current/total or --plan total");

  let files = listSpecFiles(args.testsDir);
  if (files.length === 0) throw new Error(`no spec files in ${args.testsDir}`);
  if (args.only) {
    const wanted = new Set(
      readFileSync(args.only, "utf8").split("\n").filter(Boolean),
    );
    files = files.filter((file) => wanted.has(file));
    if (files.length === 0) throw new Error(`no spec files in ${args.only}`);
  }
  const { files: weights } = readTimings(args.timings);
  const total = args.shard ? args.shard.total : args.plan;
  const { shards, fallback } = planShards(files, weights, total);

  const minutes = (ms) => (ms / 60_000).toFixed(1);
  const mean = shards.reduce((sum, s) => sum + s.ms, 0) / total;
  const lines = shards.map(
    (s, i) =>
      `shard ${i + 1}/${total}: ${s.files.length} files, ~${minutes(s.ms)} min` +
      (s.files.some((f) => f.estimated)
        ? ` (${s.files.filter((f) => f.estimated).length} untimed at ${Math.round(fallback / 1000)} s)`
        : ""),
  );
  lines.push(`mean ~${minutes(mean)} min`);

  if (args.plan) {
    process.stdout.write(lines.join("\n") + "\n");
    return;
  }
  // The estimate goes to stderr, so the job log shows it beside the list.
  process.stderr.write(lines.join("\n") + "\n");
  const mine = shards[args.shard.current - 1];
  process.stdout.write(mine.files.map((f) => f.file).join("\n") + "\n");
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`playwright-shards: ${error.message}\n`);
    process.exit(2);
  }
}
