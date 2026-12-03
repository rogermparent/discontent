/**
 * 58e2: which conversation a follow-up continues a whole-day plan in
 * (`planChain`), and where that plan stands — kept light (no planner, no
 * nutrition seed), as `job.ts` and `runs.ts` read it before any plan runs.
 * The rerun itself is `planFollow.ts`.
 */
import { readJobMeta, type JobMeta } from "../../jobs/store";
import { heldCalls, savedPlan, type SavedPlan } from "../held";
import { readDecisions } from "../reviewStore";
import { readTranscriptText, transcriptRecords } from "../transcript";
import type { IntentChoice } from "./guess";
import { carriedOn, intentOf, resultOf } from "./onlineFollow";
import type { PlanOutcome } from "./plan";
import type { PlanDaysOutcome } from "./planDays";

/** A days plan's outcome: `PlanOutcome` with its days. */
export type DaysPlanOutcome = PlanOutcome & { days: PlanDaysOutcome };

/** What a follow-up to a whole-day plan knows of it (58e2). */
export interface PlanFollowUp {
  /** The run whose plan it reruns. */
  job: string;
  outcome: DaysPlanOutcome;
  /**
   * The plan as saved, when it was: its held `group_create` applied (under
   * the name the person gave), or — a follow-up's — its Replace applied or
   * the plan it would replace.
   */
  saved?: SavedPlan;
}

/** How far up a conversation `planChain` walks. */
export const PLAN_CHAIN_MAX = 50;

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/** An outcome that is a days plan (58e1's `days`, with its meals). */
export function isDaysPlanOutcome(value: unknown): value is DaysPlanOutcome {
  return (
    isObject(value) &&
    value.kind === "plan" &&
    isObject(value.days) &&
    Array.isArray(value.days.days) &&
    Array.isArray(value.days.cooks)
  );
}

/** Where the plan of run `meta` stands: saved (and where), or not. */
async function savedOf(
  dir: string,
  meta: JobMeta,
  outcome: DaysPlanOutcome,
): Promise<SavedPlan | undefined> {
  const text = await readTranscriptText(dir, meta.id).catch(() => undefined);
  const calls = text
    ? heldCalls(transcriptRecords(text)).filter((call) => call.job === meta.id)
    : [];
  const decisions =
    calls.length > 0
      ? await readDecisions(dir, calls).catch(() => new Map())
      : new Map();
  for (const call of calls) {
    const decision = decisions.get(call.id);
    if (call.tool === "group_create") {
      const saved = savedPlan(call, decision);
      if (saved) return saved;
    }
    if (call.tool === "group_set_items" && decision?.state === "applied") {
      const group = isObject(call.input) ? call.input.group : undefined;
      if (typeof group === "string" && outcome.replaces) {
        return { slug: group, name: outcome.replaces.name };
      }
    }
  }
  /* A follow-up of a saved plan whose Replace waits: that plan stands. */
  return outcome.replaces
    ? { slug: outcome.replaces.slug, name: outcome.replaces.name }
    : undefined;
}

/**
 * The whole-day plan run `runId`'s conversation reruns (58e2), read from
 * the job store — or `undefined` when a follow-up to it is no plan's:
 * walking up, the first run that took an intent of its own is not a days
 * plan.
 */
export async function planChain(
  dir: string,
  runId: string,
): Promise<PlanFollowUp | undefined> {
  const seen = new Set<string>();
  let id: string | undefined = runId;
  while (id && !seen.has(id) && seen.size < PLAN_CHAIN_MAX) {
    seen.add(id);
    const meta: JobMeta | undefined = await readJobMeta(dir, id).catch(
      () => undefined,
    );
    if (!meta || meta.kind !== "agent") return undefined;
    const intent: IntentChoice | undefined = await intentOf(dir, meta);
    const { outcome } = resultOf(meta);
    if (intent?.id === "plan" && isDaysPlanOutcome(outcome)) {
      if (!outcome.proposed && outcome.items.length === 0) return undefined;
      const saved = await savedOf(dir, meta, outcome);
      return { job: meta.id, outcome, ...(saved ? { saved } : {}) };
    }
    /* A follow-up that read nothing (no days of its own) carries it on. */
    if (
      intent?.id === "plan" &&
      intent.by === "follow-up" &&
      isObject(outcome) &&
      outcome.kind === "plan" &&
      outcome.days === undefined
    ) {
      id = (meta.spec as { continues?: string } | undefined)?.continues;
      continue;
    }
    if (!carriedOn(meta, intent)) return undefined;
    id = (meta.spec as { continues?: string } | undefined)?.continues;
  }
  return undefined;
}
