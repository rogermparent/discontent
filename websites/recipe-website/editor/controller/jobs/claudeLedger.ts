/**
 * A running calendar-month total of Claude API spend (65d, Roger's e61-a03:
 * "Add a running monthly total") that outlives the jobs it came from.
 *
 * Settings' spend line (61a, Da6) adds up the jobs kept — 14 days, at most
 * 300 (`JOB_RETENTION_*`) — so a month was not there to add. This ledger is:
 *
 * - **Written when a job ends** (`run.ts`' outcome) that spent anything on
 *   Claude: an import read with Claude, another AI task (fill gaps, Edit
 *   with AI, grams, nutrition, alternatives, Tidy…), a curator run — the
 *   same figure `/jobs` shows for the job (`jobCostUsd`, the job's
 *   `meta.claude` and an agent run's own `usage`).
 * - **One small file** in the jobs directory, `claude-ledger.json`: per
 *   month (`"2026-12"`, the machine's local calendar) the estimated USD and
 *   the jobs counted, and the last `LEDGER_RECENT_IDS` job ids (so a job is
 *   never counted twice). Never pruned with the jobs (`pruneJobs` removes
 *   job files only), never in the content repository.
 * - **Concurrency-safe**: the read-modify-write holds
 *   `claude-ledger.lock` (the cms `fileLock`) across processes — the
 *   editor, the CLI and the stdio MCP server share the jobs directory — and
 *   writes atomically.
 * - **Started from the kept jobs**: the first write counts the jobs still
 *   kept, so the month it starts in is as whole as the store allows;
 *   `startedAt` says from when the ledger itself counts.
 *
 * Ask (43q) runs as no job, so its few Claude calls are counted in neither
 * this nor the kept-jobs line. A failure here is warned and never fails the
 * job.
 */
import { mkdir, readFile, rename } from "node:fs/promises";
import path from "node:path";
import {
  acquireLock,
  processIdentity,
  releaseLock,
  type LockRecord,
} from "@discontent/cms/git/fileLock";
import { writeJsonAtomic } from "@discontent/cms/fs/atomicWrite";
import { ulid } from "@discontent/cms/util/ulid";
import { listJobs, type JobMeta } from "./store";

export const CLAUDE_LEDGER_FILE = "claude-ledger.json";
const LEDGER_LOCK_FILE = "claude-ledger.lock";
const LEDGER_LOCK_ID = "ledgerId";
/** A write takes milliseconds; this is a crashed holder's. */
const LEDGER_LOCK_STALE_MS = 30_000;
export const LEDGER_LOCK_WAIT_MS = 10_000;
/** Job ids remembered against a second count: more than the store keeps. */
export const LEDGER_RECENT_IDS = 1_000;

export interface LedgerMonth {
  /** Estimated USD, to the micro-dollar. */
  usd: number;
  /** Jobs that spent anything. */
  jobs: number;
}

export interface ClaudeLedger {
  v: 1;
  /** Epoch ms of the ledger's first write: what it counts from. */
  startedAt: number;
  /** By local calendar month, `"YYYY-MM"`. */
  months: Record<string, LedgerMonth>;
  /** The last job ids counted, oldest first. */
  recent: string[];
}

/** What one month spent, as Settings and `/jobs` say it. */
export interface MonthSpend {
  /** `"2026-12"`. */
  month: string;
  usd: number;
  jobs: number;
  /**
   * Epoch ms the count starts from when that is inside the month: the
   * ledger began then (or, with no ledger yet, the oldest job kept).
   */
  since?: number;
  /** `since`'s day of the month on this machine's calendar (a page never reckons it in another time zone). */
  sinceDay?: number;
  /** No ledger yet: the figure is the kept jobs' only. */
  keptOnly?: true;
}

const round6 = (usd: number) => Math.round(usd * 1_000_000) / 1_000_000;

/** `"YYYY-MM"` of `ms` on this machine's calendar. */
export function monthKey(ms: number): string {
  const date = new Date(ms);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function sinceOf(ms: number): { since: number; sinceDay: number } {
  return { since: ms, sinceDay: new Date(ms).getDate() };
}

/** Epoch ms of the start of `ms`'s local month. */
function monthStart(ms: number): number {
  const date = new Date(ms);
  return new Date(date.getFullYear(), date.getMonth(), 1).getTime();
}

function objectOf(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/**
 * What a job spent on Claude, estimated: its own calls (`meta.claude`, 61a)
 * and an agent run's loop (`result.usage`, 44a) — never the same calls
 * (`claudeUsage.ts`). Undefined when it recorded neither. The figure
 * `/jobs` shows (`boardJob`).
 */
export function jobCostUsd(meta: JobMeta): number | undefined {
  const usage = objectOf(objectOf(meta.result)?.usage);
  const runCost =
    meta.kind === "agent" && typeof usage?.costEstimateUsd === "number"
      ? usage.costEstimateUsd
      : undefined;
  const callsCost = meta.claude?.costEstimateUsd;
  return runCost === undefined && callsCost === undefined
    ? undefined
    : round6((runCost ?? 0) + (callsCost ?? 0));
}

function ledgerPath(dir: string): string {
  return path.join(dir, CLAUDE_LEDGER_FILE);
}

function checkedLedger(raw: unknown): ClaudeLedger | undefined {
  const file = objectOf(raw);
  if (!file || file.v !== 1 || typeof file.startedAt !== "number") {
    return undefined;
  }
  const months: Record<string, LedgerMonth> = {};
  for (const [month, value] of Object.entries(objectOf(file.months) ?? {})) {
    const entry = objectOf(value);
    if (
      /^\d{4}-\d{2}$/.test(month) &&
      typeof entry?.usd === "number" &&
      Number.isFinite(entry.usd) &&
      typeof entry.jobs === "number"
    ) {
      months[month] = { usd: entry.usd, jobs: entry.jobs };
    }
  }
  const recent = Array.isArray(file.recent)
    ? file.recent.filter((id): id is string => typeof id === "string")
    : [];
  return { v: 1, startedAt: file.startedAt, months, recent };
}

/** The ledger as found: read, not there yet, or there and unreadable. Never throws. */
type LedgerFound =
  { ledger: ClaudeLedger } | { missing: true } | { bad: string };

async function loadLedger(dir: string): Promise<LedgerFound> {
  let text: string;
  try {
    text = await readFile(/*turbopackIgnore: true*/ ledgerPath(dir), "utf8");
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT"
      ? { missing: true }
      : { bad: error instanceof Error ? error.message : String(error) };
  }
  try {
    const ledger = checkedLedger(JSON.parse(text));
    return ledger ? { ledger } : { bad: "not a version 1 ledger" };
  } catch (error) {
    return { bad: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * The ledger, or undefined when there is none yet — or it is unreadable,
 * which is warned (the next write sets it aside). Never throws.
 */
export async function readClaudeLedger(
  dir: string,
): Promise<ClaudeLedger | undefined> {
  const found = await loadLedger(dir);
  if ("bad" in found) {
    console.warn(
      `[jobs] unreadable Claude ledger (${found.bad}); the month is shown from the jobs kept`,
    );
  }
  return "ledger" in found ? found.ledger : undefined;
}

/** Where an unreadable ledger is set aside (65d review): kept, never rebuilt over. */
export function corruptLedgerName(at = Date.now()): string {
  return `claude-ledger.corrupt-${at}.json`;
}

async function withLedgerLock<T>(
  dir: string,
  waitMs: number,
  fn: () => Promise<T>,
): Promise<T> {
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, LEDGER_LOCK_FILE);
  const id = ulid();
  const record: LockRecord & Record<string, unknown> = {
    ...processIdentity(),
    [LEDGER_LOCK_ID]: id,
    op: "claude ledger",
  };
  await acquireLock(file, record, {
    idKey: LEDGER_LOCK_ID,
    deadline: Date.now() + waitMs,
    staleMs: LEDGER_LOCK_STALE_MS,
  });
  try {
    return await fn();
  } finally {
    await releaseLock(file, LEDGER_LOCK_ID, id).catch(() => undefined);
  }
}

function add(ledger: ClaudeLedger, meta: JobMeta): boolean {
  const usd = jobCostUsd(meta);
  if (usd === undefined || !(usd > 0) || ledger.recent.includes(meta.id)) {
    return false;
  }
  const month = monthKey(meta.endedAt ?? meta.updatedAt ?? meta.queuedAt);
  const was = ledger.months[month] ?? { usd: 0, jobs: 0 };
  ledger.months[month] = { usd: round6(was.usd + usd), jobs: was.jobs + 1 };
  ledger.recent.push(meta.id);
  return true;
}

/**
 * Count an ended job's Claude spend in its month (see the module note).
 * Answers whether the ledger changed; a job with no spend, or one counted
 * already, changes nothing. Never throws: a lock not had in
 * `LEDGER_LOCK_WAIT_MS` or a write that fails is warned.
 */
export async function recordClaudeSpend(
  dir: string,
  meta: JobMeta,
  { waitMs = LEDGER_LOCK_WAIT_MS }: { waitMs?: number } = {},
): Promise<boolean> {
  const usd = jobCostUsd(meta);
  if (usd === undefined || !(usd > 0) || meta.endedAt === undefined) {
    return false;
  }
  try {
    return await withLedgerLock(dir, waitMs, async () => {
      const found = await loadLedger(dir);
      let ledger: ClaudeLedger;
      if ("ledger" in found) {
        ledger = found.ledger;
      } else if ("missing" in found) {
        ledger = { v: 1, startedAt: Date.now(), months: {}, recent: [] };
        /* Start from the jobs kept, oldest first: their months as whole as the store allows. */
        const kept = (await listJobs(dir).catch(() => [] as JobMeta[]))
          .filter((each) => each.endedAt !== undefined && each.id !== meta.id)
          .reverse();
        for (const each of kept) add(ledger, each);
      } else {
        /* 65d review: unreadable — set aside, never rebuilt from the kept
         * jobs over its earlier months. A new ledger counts from now; one
         * that can't be moved stops the write (warned below). */
        const aside = corruptLedgerName();
        await rename(ledgerPath(dir), path.join(dir, aside));
        console.warn(
          `[job ${meta.id}] the Claude ledger was unreadable (${found.bad}); set aside as ${aside}, and a new one counts from now`,
        );
        ledger = { v: 1, startedAt: Date.now(), months: {}, recent: [] };
      }
      if (!add(ledger, meta)) return false;
      ledger.recent = ledger.recent.slice(-LEDGER_RECENT_IDS);
      await writeJsonAtomic(ledgerPath(dir), ledger);
      return true;
    });
  } catch (error) {
    console.warn(
      `[job ${meta.id}] could not add its Claude spend to the month's ledger: ${error instanceof Error ? error.message : String(error)}`,
    );
    return false;
  }
}

/**
 * This month's Claude spend (`now`'s local month): the ledger's, or —
 * before its first write — the kept jobs' that ended this month, said as
 * such (`keptOnly`). Never throws.
 */
export async function monthClaudeSpend(
  dir: string,
  now = Date.now(),
): Promise<MonthSpend> {
  const month = monthKey(now);
  const start = monthStart(now);
  const ledger = await readClaudeLedger(dir);
  if (ledger) {
    const entry = ledger.months[month] ?? { usd: 0, jobs: 0 };
    return {
      month,
      usd: entry.usd,
      jobs: entry.jobs,
      ...(ledger.startedAt > start ? sinceOf(ledger.startedAt) : {}),
    };
  }
  let usd = 0;
  let jobs = 0;
  let oldest: number | undefined;
  for (const meta of await listJobs(dir).catch(() => [] as JobMeta[])) {
    oldest = Math.min(oldest ?? meta.queuedAt, meta.queuedAt);
    if (meta.endedAt === undefined || monthKey(meta.endedAt) !== month) {
      continue;
    }
    const cost = jobCostUsd(meta);
    if (cost !== undefined && cost > 0) {
      usd += cost;
      jobs += 1;
    }
  }
  return {
    month,
    usd: round6(usd),
    jobs,
    ...(oldest !== undefined && oldest > start ? sinceOf(oldest) : {}),
    keptOnly: true,
  };
}
