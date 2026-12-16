// @vitest-environment node
//
// Epic 65, 65d (Roger's e61-a03, "Add a running monthly total"): a ledger
// of Claude spend by calendar month, written as each Claude-spending job
// ends and kept when the jobs it came from are pruned — concurrency-safe
// (the cms `fileLock`), in the jobs directory, never the content repo.
// Stand-in jobs only: no model, no network.

import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ulid } from "@discontent/cms/util/ulid";
import {
  CLAUDE_LEDGER_FILE,
  jobCostUsd,
  monthClaudeSpend,
  monthKey,
  readClaudeLedger,
  recordClaudeSpend,
} from "../websites/recipe-website/editor/controller/jobs/claudeLedger";
import {
  monthName,
  monthSpendWords,
} from "../websites/recipe-website/editor/controller/jobs/monthSpendWords";
import { addClaudeUsage } from "../websites/recipe-website/editor/controller/jobs/claudeUsage";
import { runJob } from "../websites/recipe-website/editor/controller/jobs/run";
import {
  metaPath,
  newJobMeta,
  writeJobMeta,
  type JobMeta,
} from "../websites/recipe-website/editor/controller/jobs/store";
import {
  boardJob,
  claudeSpend,
  jobsBoard,
} from "../websites/recipe-website/editor/controller/jobs/views";

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "claude-ledger-"));
  vi.stubEnv("RECIPE_JOBS_DIR", dir);
  vi.stubEnv("RECIPE_QUEUE_DIR", join(dir, "queue"));
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(dir, { recursive: true, force: true });
});

/** An ended job's record, `usd` spent on its own Claude calls, ended at `at`. */
function ended(
  usd: number | undefined,
  at = Date.now(),
  patch: Partial<JobMeta> = {},
): JobMeta {
  const id = ulid(at - 1_000);
  return {
    ...newJobMeta(
      id,
      { kind: "import-url", label: "x", spec: { kind: "import-url" } },
      at - 1_000,
    ),
    status: "done",
    startedAt: at - 1_000,
    endedAt: at,
    ...(usd !== undefined
      ? {
          claude: {
            calls: 1,
            inputTokens: 100,
            outputTokens: 10,
            costEstimateUsd: usd,
          },
        }
      : {}),
    ...patch,
  };
}

describe("what a job spent (jobCostUsd)", () => {
  it("is its own calls and an agent run's loop, as /jobs shows it", () => {
    expect(jobCostUsd(ended(0.03))).toBe(0.03);
    expect(jobCostUsd(ended(undefined))).toBeUndefined();
    const run = ended(0.02, Date.now(), {
      kind: "agent",
      result: { usage: { costEstimateUsd: 0.41 } },
    });
    expect(jobCostUsd(run)).toBe(0.43);
    expect(boardJob(run).costUsd).toBe(0.43);
    /* A run's usage counts on an agent run only. */
    expect(
      jobCostUsd(
        ended(undefined, Date.now(), {
          result: { usage: { costEstimateUsd: 1 } },
        }),
      ),
    ).toBeUndefined();
  });
});

describe("the month's ledger", () => {
  it("counts an ended job in its month, once, and keeps it after the job is pruned", async () => {
    const job = ended(0.05);
    await writeJobMeta(dir, job);
    expect(await recordClaudeSpend(dir, job)).toBe(true);
    expect(await recordClaudeSpend(dir, job)).toBe(false);
    const month = monthKey(job.endedAt!);
    expect((await readClaudeLedger(dir))?.months[month]).toEqual({
      usd: 0.05,
      jobs: 1,
    });
    /* Pruned: the ledger is not a job file. */
    await rm(metaPath(dir, job.id));
    expect((await claudeSpend(dir)).usd).toBe(0);
    expect(await monthClaudeSpend(dir, job.endedAt!)).toMatchObject({
      month,
      usd: 0.05,
      jobs: 1,
    });
    expect(existsSync(join(dir, CLAUDE_LEDGER_FILE))).toBe(true);
  });

  it("an unreadable ledger is set aside, never rebuilt from the kept jobs (65d review)", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      for (const bad of ["{ not json", JSON.stringify({ v: 2, months: {} })]) {
        await rm(dir, { recursive: true, force: true });
        dir = await mkdtemp(join(tmpdir(), "claude-ledger-"));
        /* A kept job that a rebuild would have counted. */
        await writeJobMeta(dir, ended(0.4));
        await writeFile(join(dir, CLAUDE_LEDGER_FILE), bad);
        /* Shown from the kept jobs, unwritten. */
        expect(await readClaudeLedger(dir)).toBeUndefined();
        expect(await monthClaudeSpend(dir)).toMatchObject({ keptOnly: true });
        const job = ended(0.03);
        expect(await recordClaudeSpend(dir, job)).toBe(true);
        const aside = (await readdir(dir)).filter((name) =>
          /^claude-ledger\.corrupt-\d+\.json$/.test(name),
        );
        expect(aside).toHaveLength(1);
        expect(await readFile(join(dir, aside[0]), "utf8")).toBe(bad);
        const ledger = await readClaudeLedger(dir);
        expect(ledger?.months[monthKey(job.endedAt!)]).toEqual({
          usd: 0.03,
          jobs: 1,
        });
        expect(ledger?.recent).toEqual([job.id]);
      }
      expect(warn).toHaveBeenCalledWith(
        expect.stringMatching(/set aside as claude-ledger\.corrupt-\d+\.json/),
      );
    } finally {
      warn.mockRestore();
    }
  });

  it("changes nothing for a job that spent nothing", async () => {
    expect(await recordClaudeSpend(dir, ended(undefined))).toBe(false);
    expect(await recordClaudeSpend(dir, ended(0))).toBe(false);
    expect(existsSync(join(dir, CLAUDE_LEDGER_FILE))).toBe(false);
  });

  it("starts from the jobs kept, and files each by the month it ended in", async () => {
    const now = Date.now();
    const lastMonth = new Date(now);
    lastMonth.setDate(1);
    lastMonth.setHours(0, 0, 0, 0);
    const before = lastMonth.getTime() - 60_000;
    const old = ended(0.1, before);
    const kept = ended(0.02, now - 5_000);
    await writeJobMeta(dir, old);
    await writeJobMeta(dir, kept);
    await writeJobMeta(dir, ended(undefined, now - 4_000));
    const job = ended(0.03, now);
    await writeJobMeta(dir, job);
    await recordClaudeSpend(dir, job);
    const ledger = (await readClaudeLedger(dir))!;
    expect(ledger.months[monthKey(before)]).toEqual({ usd: 0.1, jobs: 1 });
    expect(ledger.months[monthKey(now)]).toEqual({ usd: 0.05, jobs: 2 });
    expect(ledger.recent).toEqual([old.id, kept.id, job.id]);
    /* Counted already from the kept jobs: never twice. */
    expect(await recordClaudeSpend(dir, kept)).toBe(false);
  });

  it("is safe across writers at once: every job counted, none lost", async () => {
    const jobs = Array.from({ length: 12 }, (_, index) =>
      ended(0.01, Date.now() + index),
    );
    await Promise.all(jobs.map((job) => recordClaudeSpend(dir, job)));
    const month = monthKey(jobs[0].endedAt!);
    expect((await readClaudeLedger(dir))!.months[month]).toEqual({
      usd: 0.12,
      jobs: 12,
    });
  });

  it("before its first write, the month is the kept jobs' — said so", async () => {
    const now = Date.now();
    await writeJobMeta(dir, ended(0.04, now - 1_000));
    const spend = await monthClaudeSpend(dir, now);
    expect(spend).toMatchObject({ usd: 0.04, jobs: 1, keptOnly: true });
    expect(monthSpendWords(spend)).toBe(
      `Claude spend in ${monthName(spend.month)} (from the jobs kept): about $0.04, over 1 job.`,
    );
  });

  it("is written when a job that spent on Claude ends (run.ts), and the board reads it", async () => {
    await runJob(
      { kind: "inspect", label: "x", spec: { kind: "inspect" } },
      async (context) => {
        addClaudeUsage(context.log, {
          inputTokens: 1_000,
          outputTokens: 100,
          costEstimateUsd: 0.021,
        });
        return { ok: true };
      },
      { dir, mirror: null },
    );
    await runJob(
      { kind: "inspect", label: "y", spec: { kind: "inspect" } },
      async () => ({ ok: true }),
      { dir, mirror: null },
    );
    const month = monthKey(Date.now());
    expect((await readClaudeLedger(dir))!.months[month]).toEqual({
      usd: 0.021,
      jobs: 1,
    });
    const board = await jobsBoard({}, dir, join(dir, "queue"));
    expect(board.month).toMatchObject({ month, usd: 0.021, jobs: 1 });
    expect(board.month.keptOnly).toBeUndefined();
    expect((await claudeSpend(dir)).month).toEqual(board.month);
    const raw = JSON.parse(
      await readFile(join(dir, CLAUDE_LEDGER_FILE), "utf8"),
    );
    expect(raw).toMatchObject({ v: 1, recent: [expect.any(String)] });
  });
});

describe("the month in words", () => {
  it("names the month, the amount and the jobs, and where it counts from", () => {
    expect(monthSpendWords({ month: "2026-12", usd: 1.234, jobs: 14 })).toBe(
      "Claude spend in December 2026: about $1.23, over 14 jobs.",
    );
    expect(
      monthSpendWords({
        month: "2026-12",
        usd: 0.004,
        jobs: 1,
        since: 0,
        sinceDay: 16,
      }),
    ).toBe(
      "Claude spend in December 2026 (counted from 16 December): under $0.01, over 1 job.",
    );
    expect(monthSpendWords({ month: "2027-01", usd: 0, jobs: 0 })).toBe(
      "No Claude spend in January 2027.",
    );
  });
});
