import type { CuratorModelOption } from "recipe-editor/controller/agent/curator";
import {
  isAgentIntent,
  type AgentIntent,
} from "recipe-editor/controller/agent/intents/guess";

/** The ask as the installed app keeps it (70c). */
export interface KeptAsk {
  draft: string;
  handed?: { prompt: string; intent: AgentIntent };
  model?: CuratorModelOption["id"];
  newerWebTools: boolean;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object";

/**
 * What was kept, checked: another version of the app may have written it.
 * One from before "Just ask" may hold its builder's choices too: the words
 * in the box are what comes back.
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
    ...(typeof kept.model === "string"
      ? { model: kept.model as CuratorModelOption["id"] }
      : {}),
    newerWebTools: kept.newerWebTools === true,
  };
}
