import {
  isAgentIntent,
  type AgentIntent,
} from "recipe-editor/controller/agent/intents/guess";
import type { JobId } from "./jobs";

/** The ask as the installed app keeps it (70c). */
export interface KeptAsk {
  draft: string;
  handed?: { prompt: string; intent: AgentIntent };
  /**
   * The job it was typed for. Never read back (the address says it): it makes
   * a change of job a change of what is kept, so words carried from one job
   * to the next are kept at that address too.
   */
  job?: JobId;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object";

/**
 * What was kept, checked: another version of the app may have written it.
 * One from before "Just ask" may hold its builder's choices too: the words
 * in the box are what comes back. Who answers is a setting since 2026-12-26,
 * so a model kept with an older ask is left out too.
 */
export function readKeptAsk(kept: unknown): KeptAsk | null {
  if (!isObject(kept) || typeof kept.draft !== "string") return null;
  const handed = isObject(kept.handed) ? kept.handed : undefined;
  return {
    draft: kept.draft,
    ...(typeof handed?.prompt === "string" &&
    typeof handed.intent === "string" &&
    isAgentIntent(handed.intent)
      ? { handed: { prompt: handed.prompt, intent: handed.intent } }
      : {}),
  };
}
