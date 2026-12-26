#!/usr/bin/env node
/*
 * 66t1: flaky tests in plain sight. CI retries a failed test (twice, see
 * `playwright.config.ts`), and a test that passes on a retry turns the run
 * green with nothing on the page to say so. Each shard runs this over its own
 * JSON report, and the merge job, when a shard failed, over the merged one:
 * every test that passed only on a retry, and every one that never passed,
 * goes into the run's summary (`$GITHUB_STEP_SUMMARY`) with its file, line and
 * first error, and into `flaky.json` for later tooling.
 *
 *   node scripts/playwright-ci-summary.mjs results.json [--flaky-out flaky.json]
 *     [--title "shard 1/4"]
 *
 * Without `GITHUB_STEP_SUMMARY` the summary goes to stdout. Exits 0 either
 * way: the shards' own status is the gate.
 */
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

import { fileTimes, flattenTests, retriedTests } from "./playwright-report.mjs";

const SPEC_PREFIX = "websites/recipe-website/editor/playwright/";

function cell(text) {
  return String(text ?? "")
    .replace(/\|/g, "\\|")
    .replace(/\s+/g, " ")
    .slice(0, 200);
}

/** The summary's Markdown for one report; `title` says which shard's. */
export function summarize(report, title = "") {
  const { flaky, failed } = retriedTests(report);
  const tests = flattenTests(report);
  const count = (status) => tests.filter((t) => t.status === status).length;
  const lines = [
    `## Recipe Playwright${title && `, ${title}`}: retried tests`,
    "",
    `${count("expected")} passed first time, **${flaky.length} passed only on a retry**, ` +
      `${failed.length} failed, ${count("skipped")} skipped.`,
    "",
  ];
  const table = (title, rows) => {
    if (rows.length === 0) return;
    lines.push(`### ${title}`, "");
    lines.push("| Project | Test | Attempts | First error |");
    lines.push("| --- | --- | --- | --- |");
    for (const row of rows) {
      lines.push(
        `| ${row.project} | \`${SPEC_PREFIX}${row.file}:${row.line}\` ${cell(row.title)} | ${row.attempts} | ${cell(row.errors[0])} |`,
      );
    }
    lines.push("");
  };
  table("Passed only on a retry (flaky)", flaky);
  table("Failed every attempt", failed);
  if (flaky.length === 0 && failed.length === 0)
    lines.push("Every test passed on its first attempt.", "");

  const times = Object.entries(fileTimes(report)).sort((a, b) => b[1] - a[1]);
  lines.push(
    "<details><summary>Slowest spec files (all attempts, both projects)</summary>",
    "",
    "| File | Time |",
    "| --- | --- |",
    ...times
      .slice(0, 15)
      .map(([file, ms]) => `| \`${file}\` | ${(ms / 1000).toFixed(0)} s |`),
    "",
    "</details>",
    "",
  );
  return { markdown: lines.join("\n"), flaky, failed };
}

function main(argv) {
  const [input, ...rest] = argv;
  if (!input) throw new Error("give the JSON report's path");
  let flakyOut;
  let title;
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === "--flaky-out") flakyOut = rest[++i];
    else if (rest[i] === "--title") title = rest[++i];
    else throw new Error(`unknown argument ${rest[i]}`);
  }
  const report = JSON.parse(readFileSync(input, "utf8"));
  const { markdown, flaky, failed } = summarize(report, title);
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown + "\n");
  else process.stdout.write(markdown + "\n");
  if (flakyOut)
    writeFileSync(
      flakyOut,
      JSON.stringify(
        {
          run: process.env.GITHUB_RUN_ID ?? null,
          sha: process.env.GITHUB_SHA ?? null,
          flaky,
          failed,
        },
        null,
        2,
      ) + "\n",
    );
  // One line in the job log, and a warning annotation the checks page shows.
  if (flaky.length > 0)
    process.stdout.write(
      `::warning title=Flaky tests::${flaky.length} test(s) passed only on a retry; the run's summary lists them\n`,
    );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`playwright-ci-summary: ${error.message}\n`);
    process.exit(2);
  }
}
