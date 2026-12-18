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
 * This deals spec files to shards by their recorded times
 * (`playwright/timings.json`, written by `playwright-timings.mjs`), the
 * largest first, each to the shard with the least so far, and prints one shard's
 * files as a Playwright `--test-list`. Every shard computes the same deal from
 * the same files, so each file runs exactly once. A file has both projects'
 * tests (e2e and its `@mobile` ones): files are the unit, as Playwright's own
 * sharding has them with `fullyParallel: false`.
 *
 *   node scripts/playwright-shards.mjs --shard 1/4 > shard.txt
 *   pnpm exec playwright test --project=e2e --project=mobile --test-list shard.txt
 *   node scripts/playwright-shards.mjs --plan 4      # every shard's estimate
 *
 * A spec missing from the timings (new since the last refresh) weighs the
 * median of the recorded ones; a recorded spec that no longer exists is
 * ignored.
 *
 * The `warmup` in the timings file is what no file's time shows. CI's shards
 * run `next dev`, and each shard compiles every page the first time one of
 * its specs opens it. The accessibility sweep opens nearly every page first
 * thing, so in its shard that compile is inside its own time, and it costs
 * nothing extra afterwards. Every other shard pays it spread over whichever
 * of its specs open a page first. So every shard starts at `warmup.ms`, and
 * `warmup.file` weighs that much less. #59's first run, dealt without it,
 * finished 17.0 / 21.7 / 23.9 / 20.1 min of tests against 18.7 estimated
 * each; the shard with the sweep was the short one. The gap between the
 * other shards' overrun and the sweep's shard's was 5.0 min there and 2.2
 * min in the second run (with 300 s); 216 s is their mean. One shard's time
 * moves ±2–3 min from run to run on its own, so this is a rough mean.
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
 * Deal `files` into `total` shards by weight: longest processing time first,
 * ties by name, each to the lightest shard (the lowest index on a tie). Pure
 * and deterministic, so every shard job computes the same deal.
 *
 * @param {string[]} files
 * @param {Record<string, number>} weights ms per file
 * @param {number} total
 * @param {{ file: string, ms: number }} [warmup] the compile every shard
 *   pays, already inside `warmup.file`'s time (see the header)
 */
export function planShards(files, weights, total, warmup) {
  if (!Number.isInteger(total) || total < 1)
    throw new Error(`shard total must be a positive integer, got ${total}`);
  const known = files.map((f) => weights[f]).filter((w) => w > 0);
  const fallback = Math.round(median(known)) || 30_000;
  const start = warmup && files.includes(warmup.file) ? warmup.ms : 0;
  const weighed = files.map((file) => {
    const ms = weights[file] > 0 ? weights[file] : fallback;
    return {
      file,
      ms: start && file === warmup.file ? Math.max(0, ms - start) : ms,
      estimated: !(weights[file] > 0),
    };
  });
  weighed.sort((a, b) =>
    b.ms !== a.ms ? b.ms - a.ms : a.file < b.file ? -1 : 1,
  );
  const shards = Array.from({ length: total }, () => ({
    ms: start,
    files: [],
  }));
  for (const item of weighed) {
    let lightest = 0;
    for (let i = 1; i < total; i++)
      if (shards[i].ms < shards[lightest].ms) lightest = i;
    shards[lightest].ms += item.ms;
    shards[lightest].files.push(item);
  }
  for (const shard of shards)
    shard.files.sort((a, b) => (a.file < b.file ? -1 : 1));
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
    else throw new Error(`unknown argument ${arg}`);
  }
  if (!args.shard && !args.plan)
    throw new Error("give --shard current/total or --plan total");

  const files = listSpecFiles(args.testsDir);
  if (files.length === 0) throw new Error(`no spec files in ${args.testsDir}`);
  const { files: weights, warmup } = readTimings(args.timings);
  const total = args.shard ? args.shard.total : args.plan;
  const { shards, fallback } = planShards(files, weights, total, warmup);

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
