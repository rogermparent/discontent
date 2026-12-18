/*
 * 66t1: reading Playwright's JSON report (`--reporter=json`, or
 * `merge-reports --reporter=json` over the shards' blobs). Shared by the shard
 * timings (`playwright-timings.mjs`) and CI's flaky-test summary
 * (`playwright-ci-summary.mjs`).
 */

/**
 * Every test in the report, flattened: one entry per test per project, with
 * its file (relative to the config's root, `tests/x.spec.ts`), line, the
 * describe titles and its own, its outcome (`expected`, `flaky`,
 * `unexpected`, `skipped`) and each attempt.
 */
export function flattenTests(report) {
  const out = [];
  const walk = (suite, titles) => {
    const here =
      suite.file && suite.title === suite.file
        ? titles
        : [...titles, suite.title];
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests ?? []) {
        out.push({
          project: test.projectName,
          file: spec.file,
          line: spec.line,
          titles: [...here, spec.title],
          status: test.status,
          results: (test.results ?? []).map((r) => ({
            status: r.status,
            retry: r.retry,
            duration: r.duration ?? 0,
            error: firstLine(r.errors?.[0]?.message ?? r.error?.message),
          })),
        });
      }
    }
    for (const child of suite.suites ?? []) walk(child, here);
  };
  for (const suite of report.suites ?? []) walk(suite, []);
  return out;
}

function firstLine(text) {
  if (!text) return undefined;
  const plain = text.replace(/\u001b\[[0-9;]*m/g, "");
  return plain
    .split("\n")
    .find((line) => line.trim())
    ?.trim();
}

/** ms per spec file, every attempt and both projects counted: what a shard spends on it. */
export function fileTimes(report) {
  const times = {};
  for (const test of flattenTests(report)) {
    const ms = test.results.reduce((sum, r) => sum + r.duration, 0);
    times[test.file] = (times[test.file] ?? 0) + ms;
  }
  return times;
}

/** The tests that passed only on a retry, and the ones that never passed. */
export function retriedTests(report) {
  const tests = flattenTests(report);
  const pick = (status) =>
    tests
      .filter((t) => t.status === status)
      .map((t) => ({
        project: t.project,
        file: t.file,
        line: t.line,
        title: t.titles.join(" › "),
        attempts: t.results.length,
        errors: t.results.map((r) => r.error).filter(Boolean),
      }));
  return { flaky: pick("flaky"), failed: pick("unexpected") };
}
