import type { CuratorModelOption } from "recipe-editor/controller/agent/curator";
import {
  SUGGEST_WHATS,
  type BuildChoices,
} from "recipe-editor/controller/agent/askComposer";
import {
  isAgentIntent,
  type AgentIntent,
} from "recipe-editor/controller/agent/intents/guess";

/** The ask as the installed app keeps it (70c). */
export interface KeptAsk {
  draft: string;
  choices?: BuildChoices;
  buildOpen: boolean;
  setAside: string | null;
  intent?: AgentIntent;
  handed?: { prompt: string; intent: AgentIntent };
  model?: CuratorModelOption["id"];
  newerWebTools: boolean;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object";

/** Every field the panel reads, as it reads it. */
function isChoices(value: unknown): value is BuildChoices {
  if (!isObject(value)) return false;
  const { what, plan, counts, people, onHand, weeknight, wishes, kinds } =
    value;
  return (
    SUGGEST_WHATS.some((known) => known === what) &&
    (plan === "week" || plan === "days") &&
    isObject(counts) &&
    SUGGEST_WHATS.every(
      (known) => known === "tonight" || typeof counts[known] === "number",
    ) &&
    typeof people === "number" &&
    typeof onHand === "boolean" &&
    typeof weeknight === "boolean" &&
    Array.isArray(wishes) &&
    wishes.every(
      (wish) =>
        isObject(wish) &&
        typeof wish.text === "string" &&
        typeof wish.kind === "string",
    ) &&
    Array.isArray(kinds) &&
    kinds.every((kind) => typeof kind === "string")
  );
}

/** What was kept, checked: another version of the app may have written it. */
export function readKeptAsk(kept: unknown): KeptAsk | null {
  if (!isObject(kept) || typeof kept.draft !== "string") return null;
  const intent = (value: unknown) =>
    typeof value === "string" && isAgentIntent(value) ? value : undefined;
  const handed = isObject(kept.handed) ? kept.handed : undefined;
  const handedAs = intent(handed?.intent);
  return {
    draft: kept.draft,
    ...(isChoices(kept.choices) ? { choices: kept.choices } : {}),
    buildOpen: kept.buildOpen === true,
    setAside: typeof kept.setAside === "string" ? kept.setAside : null,
    intent: intent(kept.intent),
    ...(typeof handed?.prompt === "string" && handedAs
      ? { handed: { prompt: handed.prompt, intent: handedAs } }
      : {}),
    ...(typeof kept.model === "string"
      ? { model: kept.model as CuratorModelOption["id"] }
      : {}),
    newerWebTools: kept.newerWebTools === true,
  };
}
