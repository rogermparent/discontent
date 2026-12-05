/**
 * What a job spent on the Claude API through `chatJson` / `chatText` (61a):
 * every such call's tokens and estimated cost, added up per job log, and
 * written to the job's meta when it ends (`JobMeta.claude`) — so the
 * import panel, `/jobs` and Settings › Tools can say what a Claude import
 * cost without reading its step log.
 *
 * Per log, not per process: a curator run's imports run inside the run's
 * own job (`runSpecInline`), so their calls count on the run's meta. The
 * run's own model calls are not counted here — they are the run's `usage`
 * (44a): the loop's turns go through `chatTools`, which never adds here,
 * and a plan's classify, plan and judge calls go through `chatJson` with
 * `countedByRun`, which `callClaude` leaves out of this total. `/jobs`
 * adds the two (`boardJob`), so a call must land in exactly one of them.
 */
import type { JobLog } from "./log";

export interface ClaudeUsage {
  /** Calls made. */
  calls: number;
  inputTokens: number;
  outputTokens: number;
  /** Estimated (`claudeCostEstimate`); absent when no call had a price. */
  costEstimateUsd?: number;
}

const usageByLog = new WeakMap<JobLog, ClaudeUsage>();

/** Add one Claude call to its job's total. A log that is not live keeps none. */
export function addClaudeUsage(
  log: JobLog,
  call: {
    inputTokens?: number;
    outputTokens?: number;
    costEstimateUsd?: number;
  },
): void {
  if (!log.live) return;
  const total = usageByLog.get(log) ?? {
    calls: 0,
    inputTokens: 0,
    outputTokens: 0,
  };
  total.calls += 1;
  total.inputTokens += call.inputTokens ?? 0;
  total.outputTokens += call.outputTokens ?? 0;
  if (call.costEstimateUsd !== undefined) {
    total.costEstimateUsd =
      Math.round(
        ((total.costEstimateUsd ?? 0) + call.costEstimateUsd) * 1_000_000,
      ) / 1_000_000;
  }
  usageByLog.set(log, total);
}

/** The job's total so far, or undefined when it made no Claude call. */
export function claudeUsageOf(log: JobLog): ClaudeUsage | undefined {
  const total = usageByLog.get(log);
  return total ? { ...total } : undefined;
}
