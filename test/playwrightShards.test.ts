// @vitest-environment node
//
// 66t1: CI's recipe shards dealt by measured time, and the merge job's list of
// tests that passed only on a retry.
import { describe, expect, it } from "vitest";

import { summarize } from "../websites/recipe-website/editor/scripts/playwright-ci-summary.mjs";
import {
  fileTimes,
  retriedTests,
} from "../websites/recipe-website/editor/scripts/playwright-report.mjs";
import {
  listSpecFiles,
  planShards,
  readTimings,
} from "../websites/recipe-website/editor/scripts/playwright-shards.mjs";

describe("planShards", () => {
  it("deals every file to exactly one shard, the same way every time", () => {
    const files = ["a", "b", "c", "d", "e", "f", "g"].map(
      (n) => `tests/${n}.spec.ts`,
    );
    const weights = Object.fromEntries(files.map((f, i) => [f, (i + 1) * 10]));
    const first = planShards(files, weights, 3);
    const again = planShards([...files].reverse(), weights, 3);
    const dealt = first.shards.flatMap((s) => s.files.map((f) => f.file));
    expect([...dealt].sort()).toEqual(files);
    expect(again.shards.map((s) => s.files.map((f) => f.file))).toEqual(
      first.shards.map((s) => s.files.map((f) => f.file)),
    );
  });

  it("evens the shards by weight, not by count", () => {
    const weights = {
      "tests/big.spec.ts": 300,
      "tests/s1.spec.ts": 100,
      "tests/s2.spec.ts": 100,
      "tests/s3.spec.ts": 100,
    };
    const { shards } = planShards(Object.keys(weights), weights, 2);
    expect(shards.map((s) => s.ms)).toEqual([300, 300]);
    expect(shards[0].files.map((f) => f.file)).toEqual(["tests/big.spec.ts"]);
  });

  it("weighs a file with no recorded time at the median", () => {
    const weights = { "tests/a.spec.ts": 10, "tests/b.spec.ts": 30 };
    const { shards, fallback } = planShards(
      ["tests/a.spec.ts", "tests/b.spec.ts", "tests/new.spec.ts"],
      weights,
      1,
    );
    expect(fallback).toBe(20);
    expect(shards[0].files.find((f) => f.file === "tests/new.spec.ts")).toEqual(
      { file: "tests/new.spec.ts", ms: 20, estimated: true },
    );
  });

  it("starts every shard at the warm-up, which its own file already holds", () => {
    const weights = {
      "tests/sweep.spec.ts": 500,
      "tests/s1.spec.ts": 200,
      "tests/s2.spec.ts": 200,
      "tests/s3.spec.ts": 200,
      "tests/s4.spec.ts": 200,
    };
    const { shards } = planShards(Object.keys(weights), weights, 2, {
      file: "tests/sweep.spec.ts",
      ms: 200,
    });
    // The sweep weighs 300 here, and the other shard carries the 200 of
    // compile the sweep's time already held: 200 + 300 + 200 against
    // 200 + 3 × 200. (Without it: sweep + s4 = 700 against 600.)
    expect(shards.map((s) => s.files.map((f) => f.file))).toEqual([
      ["tests/s3.spec.ts", "tests/sweep.spec.ts"],
      ["tests/s1.spec.ts", "tests/s2.spec.ts", "tests/s4.spec.ts"],
    ]);
    expect(shards.map((s) => s.ms)).toEqual([700, 800]);
  });

  it("covers the real suite: every spec once across four shards", () => {
    const files = listSpecFiles();
    expect(files.length).toBeGreaterThan(100);
    expect(files.every((f) => /^tests\/.+\.spec\.ts$/.test(f))).toBe(true);
    const { files: weights, warmup } = readTimings();
    const { shards } = planShards(files, weights, 4, warmup);
    const dealt = shards.flatMap((s) => s.files.map((f) => f.file)).sort();
    expect(dealt).toEqual(files);
    const longest = Math.max(...shards.map((s) => s.ms));
    const mean = shards.reduce((sum, s) => sum + s.ms, 0) / 4;
    // The 66t1 target: the longest shard within ~2 min of the mean.
    expect(longest - mean).toBeLessThan(120_000);
  });
});

/** A merged JSON report's shape, trimmed to what the scripts read. */
const report = {
  suites: [
    {
      title: "tests/a.spec.ts",
      file: "tests/a.spec.ts",
      specs: [
        {
          title: "steady",
          file: "tests/a.spec.ts",
          line: 3,
          tests: [
            {
              projectName: "e2e",
              status: "expected",
              results: [{ status: "passed", retry: 0, duration: 1000 }],
            },
          ],
        },
      ],
      suites: [
        {
          title: "a group",
          file: "tests/a.spec.ts",
          specs: [
            {
              title: "wobbly",
              file: "tests/a.spec.ts",
              line: 9,
              tests: [
                {
                  projectName: "mobile",
                  status: "flaky",
                  results: [
                    {
                      status: "failed",
                      retry: 0,
                      duration: 4000,
                      errors: [
                        {
                          message:
                            "\u001b[31mError: timed out\u001b[39m\n  at x",
                        },
                      ],
                    },
                    { status: "passed", retry: 1, duration: 2000 },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
    {
      title: "tests/b.spec.ts",
      file: "tests/b.spec.ts",
      specs: [
        {
          title: "broken",
          file: "tests/b.spec.ts",
          line: 5,
          tests: [
            {
              projectName: "e2e",
              status: "unexpected",
              results: [
                { status: "failed", retry: 0, duration: 500, errors: [] },
                { status: "failed", retry: 1, duration: 500, errors: [] },
              ],
            },
          ],
        },
      ],
    },
  ],
};

describe("the report readers", () => {
  it("adds every attempt of both projects to its file's time", () => {
    expect(fileTimes(report)).toEqual({
      "tests/a.spec.ts": 7000,
      "tests/b.spec.ts": 1000,
    });
  });

  it("names the tests that passed only on a retry, and those that never did", () => {
    const { flaky, failed } = retriedTests(report);
    expect(flaky).toEqual([
      {
        project: "mobile",
        file: "tests/a.spec.ts",
        line: 9,
        title: "a group › wobbly",
        attempts: 2,
        errors: ["Error: timed out"],
      },
    ]);
    expect(failed.map((t) => t.title)).toEqual(["broken"]);
  });

  it("puts them in the run's summary with their files", () => {
    const { markdown } = summarize(report);
    expect(markdown).toContain("**1 passed only on a retry**");
    expect(markdown).toContain(
      "`websites/recipe-website/editor/playwright/tests/a.spec.ts:9` a group › wobbly | 2 | Error: timed out",
    );
    expect(markdown).toContain("### Failed every attempt");
  });
});
