/**
 * The `agent` job kind (epic 44, 44c, E2): one run of the editor's agent —
 * `runAgent` (44a) with the curator's tools (44b's bridge over an in-process
 * local backend, E1), the configured model (`RECIPE_LLM_*`, E3), E3's
 * budgets, and the job's own signal, log and queue place.
 *
 * - **Steps** are the loop's (Ea10): each model call an `agent.turn` step,
 *   each tool call a step named by the tool. An import or inspect a tool
 *   starts runs **inside this job** (Ec1), so its fetch, model calls and
 *   writes nest under the tool's step, and a cancel stops it.
 * - **The conversation** goes to `<id>.transcript.jsonl` as it happens
 *   (`transcript.ts`), with a final `end` record. A follow-up (`continues`)
 *   reads the run it continues back as `history`, and copies it first, so
 *   its own transcript is the whole conversation (Ec3).
 * - **Tools by model** (E6): Claude gets the loop's 44 (Claude Code's 45
 *   less `group_set_items`, 54b), our `web_fetch` (paced,
 *   403-polite, SSRF-guarded — never Anthropic's server fetch, which
 *   bypasses all three: 44a's finding) and Anthropic's server-side
 *   `web_search`. A local model gets `LOCAL_AGENT_TOOLS`, `web_fetch`, and
 *   SearXNG's `web_search` when `RECIPE_SEARCH_URL` is set, all in their
 *   local view (44e), and runs at `RECIPE_AGENT_NUM_CTX` with
 *   `RECIPE_AGENT_THINK` (`agentLocalOptions`).
 *
 * - **A cost budget** (46d): a Claude run with a priced model stops at
 *   `RECIPE_AGENT_MAX_COST_USD` (default $1, `agentCostBudget`) with
 *   `budget:cost`; a local model has no cap. **The newer web tools** (46d,
 *   Ea3's toggle): `newerWebTools` gives a Claude run the server search's
 *   dynamic-filtering version; a local model ignores it, and the log says so.
 *
 * What the job answers (its meta's `result`) is small — the final text, how
 * it stopped, the usage and counts — never the transcript.
 */
import {
  readPreferredSources,
  readPreferredSourcesAutoImport,
} from "./preferredSources";
import { readRenameTakenSlugs } from "./takenSlugs";
import { readClaudeSearch } from "./searchSetting";
import { claudeSearchModel, claudeSearchTool } from "./tools/claudeSearch";
import { WEB_SEARCH_TOOL } from "./tools/names";
import { webSearchConfigured } from "./tools/webSearch";
import { readMyDays, type MyDays } from "./myDays";
import { readUsualWeek } from "./usualWeek";
import type { UsualWeek } from "recipe-website-common/util/usualWeek";
import { thingsBefore } from "./intents/before";
import { listFollowAsk } from "./intents/listRef";
import { planChain } from "./intents/planChain";
import { followsPlanAsk } from "./intents/planFollowRead";
import { createLocalBackend } from "../../cli/backend/local";
import type { CurationContext } from "../curation/context";
import type { ReadyOptions } from "../curation/readyToCook";
import { UsageError } from "../curation/errors";
import type { JobContext } from "../jobs/context";
import { curatorTestAllowance } from "../urlGuard";
import {
  LLM_NUM_CTX,
  agentModelOverride,
  claudeApiConfig,
  llmConfig,
  takesNewerWebTools,
  type LlmApi,
  type LlmConfig,
} from "../llm/client";
import { withAgentModel, withClaudeRun } from "../llm/agentContext";
import {
  DEFAULT_AGENT_MAX_COST_USD,
  claudeCostEstimate,
  modelPrice,
} from "../llm/cost";
import { chatJson } from "../llm/client";
import { addUsage, emptyUsage } from "../llm/tools";
import { AGENT_PROMPT_MAX } from "./follow";
import { decisionsNote, heldCalls } from "./held";
import { runAgent, stubCarried, type RunAgentOptions } from "./loop";
import {
  LOCAL_AGENT_TOOLS,
  ORGANIZE_NOTE,
  claudeSystemPrompt,
  localSystemPrompt,
} from "./prompt";
import { agentTools, curatorOnlyTools, recipeAgentTools } from "./tools";
import type { AgentToolName } from "./tools/names";
import {
  PLANNED_INTENTS,
  type AgentIntentChoice,
  ONLINE_NO_SEARCH,
  type IntentChoice,
} from "./intents/guess";
import { checkCompare } from "./compareGiven";
import { settleIntent } from "./intents/classify";
import {
  heldImportsIn,
  mergeShown,
  onlineChain,
  planCallsIn,
} from "./intents/onlineFollow";
import type { IntentChat } from "./intents/runner";
import type { AskSpec } from "./askComposer";
import type { IntentOutcome, PlannedIntent } from "./intents";
import { readDecisions } from "./reviewStore";
import { checkWishes, type Wish } from "./wishes";
import {
  historyOf,
  readTranscriptText,
  transcriptRecords,
  transcriptWriter,
  type TranscriptRecord,
} from "./transcript";
import type {
  AgentMessage,
  AgentResult,
  AgentStopReason,
  AgentUsage,
  ServerTool,
} from "./types";

export { AGENT_PROMPT_MAX };

/** Claude's server-side searches per model call (`max_uses`, Ea3's basic tool). */
export const AGENT_WEB_SEARCH_MAX_USES = 5;

/** The spec an agent job records (`kinds.ts`'s `agent`). */
export interface AgentJobSpec {
  kind: "agent";
  contentDirectory: string;
  author?: { name: string; email: string };
  prompt: string;
  continues?: string;
  maxTurns?: number;
  /**
   * Claude's newer server web tools for this run (46d, Ea3's toggle);
   * ignored — and said so in the log — for a local model.
   */
  newerWebTools?: boolean;
  /**
   * Hold every write for the person's review (48b, Db1): the curator page's
   * runs. A held write answers the model and writes nothing; the page's
   * Save applies it. Unset (the CLI, the harness): writes as before.
   */
  hold?: boolean;
  /**
   * Who answers (48b, Db5): the Claude API or the local model, where this
   * editor has both (`curatorModels`). Unset: the editor's own model
   * (`RECIPE_LLM_*`), as before.
   */
  model?: CuratorModelId;
  /**
   * What the ask is for (51b, D1): a plan in code (`online`, `mine`,
   * `plan`), the loop with a short note (`organize`), or the loop (`any`);
   * `auto` guesses it (the rules, then one small model call). Unset: the
   * loop, exactly as before. A follow-up runs the loop (Db2) — but one to
   * an online run, unset or `auto` (or one that says `online`), runs the
   * online plan again (57d, Dd1).
   */
  intent?: AgentIntentChoice;
  /**
   * 58d (D11, Dd4): the wishes to run with, as written — the page's chips
   * ("Run again with these wishes") or the CLI's `--wish`: checked when the
   * run starts (`checkWishes`), taken only by an online search (with
   * `intent: "online"`), which then reads no wishes from the words.
   */
  wishes?: Wish[];
  /**
   * The recipes to compare, by slug (`intent: "compare"`): the set as it was
   * checked, from the page's "Compare these", `/search`'s Select or the CLI's
   * `--compare`. Without it a comparison finds the set and stops there.
   */
  compare?: string[];
  /**
   * 62i: "Continue with Claude" — this run picks up `continues`, a run on
   * the local model that stopped because the GPU was full: the same ask,
   * intent and wishes, on Claude, with its conversation carried. `follows`
   * is the run the stopped one followed up (absent for a first ask): the
   * follow-up rules (57d's search again, 58e2's plan again) read from it,
   * as they did for the stopped run.
   */
  pickUp?: { follows?: string };
  /**
   * 66e: the Build it panel's choices that wrote `prompt`, as sent
   * (`checkBuilt`): "Change and run again" sets the panel back from them.
   * Nothing that runs the ask reads them — but a picker run's (`picker`).
   */
  built?: AskSpec;
  /**
   * 68s (f02): no model is set up, so `built` (a week of dinners) runs
   * through the no-AI picker (`pickerRun.ts`), its plan held as a plan
   * run's is. Set only by `startAgentRun`, and only with no model.
   */
  picker?: true;
}

/**
 * Who may run the curator: the local model, or the Claude API (48b) — and,
 * where the curator has a local model of its own (`RECIPE_AGENT_MODEL`),
 * the import model beside it (`import`, 51d Dd2: qwen3:8b beside
 * qwen3.5:9b).
 */
export type CuratorModelId = "local" | "import" | "claude";

/** Every `CuratorModelId`, for a request's schema. */
export const CURATOR_MODEL_IDS = ["local", "import", "claude"] as const;

/** The models this editor can run the curator on (48b, Db5). */
export interface CuratorModels {
  local?: LlmConfig;
  /**
   * 51d (Dd2): the editor's own local model (`RECIPE_LLM_MODEL`, what
   * imports run on) when the curator has another (`RECIPE_AGENT_MODEL`).
   */
  import?: LlmConfig;
  claude?: LlmConfig;
  /** The editor's own model (`RECIPE_LLM_*`): what an ask runs on unless it picks. */
  primary?: CuratorModelId;
}

/** The env key that sets up the Claude API beside a local model (47i's). */
export const CURATOR_CLAUDE_KEY_ENV = "RECIPE_LLM_CLAUDE_API_KEY";
/** Its model (47i's, default claude-sonnet-5). */
export const CURATOR_CLAUDE_MODEL_ENV = "RECIPE_LLM_CLAUDE_MODEL";
/**
 * The curator's own local model (51a, Da1): `/curator` and `recipes agent`
 * run on it while imports keep `RECIPE_LLM_MODEL` (qwen3.5:9b agent beside
 * qwen3:8b imports). Unset: the curator runs on `RECIPE_LLM_MODEL`. Not read
 * when the editor's own model is the Claude API (the Pi).
 */
export const CURATOR_LOCAL_MODEL_ENV = "RECIPE_AGENT_MODEL";

/**
 * The curator's models (48b, Db5): the editor's own (`RECIPE_LLM_*`) — the
 * Claude API on the Pi, a local model on the workstation — and, beside a
 * local model, the Claude API when `RECIPE_LLM_CLAUDE_API_KEY` sets it up
 * (47i's key, as "Edit with AI" reads it). The local model is the agent's
 * own (`RECIPE_LLM_MODEL`), not the edit box's `RECIPE_LLM_EDIT_MODEL`.
 */
export function curatorModels(
  env: NodeJS.ProcessEnv = process.env,
): CuratorModels {
  const base = llmConfig(env);
  if (!base) return {};
  if (base.api === "anthropic") return { claude: base, primary: "claude" };
  /* 61b: the registry's one Claude config (`claudeApiConfig`, 47i's key). */
  const claude = claudeApiConfig(env);
  const agentModel =
    agentModelOverride(env) || env[CURATOR_LOCAL_MODEL_ENV]?.trim();
  return {
    local: agentModel ? { ...base, model: agentModel } : base,
    /* 51d (Dd2): the import model too, when the curator has its own. */
    ...(agentModel && agentModel !== base.model ? { import: base } : {}),
    primary: "local",
    ...(claude ? { claude } : {}),
  };
}

/** The model a run asks for, or why it can't have it. */
export function curatorModelFor(
  choice: CuratorModelId | undefined,
  models: CuratorModels = curatorModels(),
): { id: CuratorModelId; config: LlmConfig } {
  const id = choice ?? models.primary;
  const config = id ? models[id] : undefined;
  if (!id || !config) {
    throw new UsageError(
      id === "claude"
        ? `The Claude API is not set up in this editor (${CURATOR_CLAUDE_KEY_ENV}, or RECIPE_LLM_API=anthropic).`
        : id === "local"
          ? "No local model is set up in this editor (RECIPE_LLM_URL)."
          : id === "import"
            ? `The curator has no local model of its own here (${CURATOR_LOCAL_MODEL_ENV}), so there is no second one to pick.`
            : agentUnavailableMessage(),
    );
  }
  return { id, config };
}

/** What an agent job answers: its meta's `result`. */
export interface AgentJobResult {
  /** The model's last answer ("" when the run ended before one). */
  text: string;
  stopReason: AgentStopReason;
  error?: string;
  /**
   * 62i: the `error` was a local model the GPU had no room for (62b): the
   * run's view offers "Continue with Claude" (`continueOffer`).
   */
  gpuFull?: true;
  usage: AgentUsage;
  turns: number;
  toolCalls: number;
  trimmed: number;
  durationMs: number;
  model: string;
  api: LlmApi;
  /** The run this one continued. */
  continues?: string;
  /** The run's cost budget in USD (46d); absent when it had none (a model with no price). */
  maxCostUsd?: number;
  /** The run used Claude's newer web tools (46d). */
  newerWebTools?: true;
  /** The run's writes were held for review (48b). */
  hold?: true;
  /** 51b: the intent the run took, and how it was settled. */
  intent?: IntentChoice;
  /** 51b: what an intent's plan proposed, for the page and the harness. */
  outcome?: IntentOutcome;
}

/** Why there is no agent: no model is configured (the route's 400, the CLI's usage). */
export function agentUnavailableMessage(): string {
  return "No model is configured for the agent: set RECIPE_LLM_URL (a local model), or RECIPE_LLM_API=anthropic with RECIPE_LLM_API_KEY (the Claude API).";
}

/** Whether the agent can run here: a model is configured (as Ask's `askAvailable`). */
export function agentAvailable(env: NodeJS.ProcessEnv = process.env): boolean {
  return llmConfig(env) !== undefined;
}

/** A prompt the agent takes, or `validation` saying why not (the route answers 413 for length). */
export function checkAgentPrompt(prompt: unknown): string {
  if (typeof prompt !== "string" || !prompt.trim()) {
    throw new UsageError("The ask is empty: say what to find or import.");
  }
  if (prompt.length > AGENT_PROMPT_MAX) {
    throw new UsageError(
      `The ask is ${prompt.length} characters, over the ${AGENT_PROMPT_MAX}-character cap: shorten it, or paste a recipe through Import instead.`,
    );
  }
  return prompt.trim();
}

/**
 * The contexts a local agent run may ask for (44e, Ee4): 40a's largest
 * step, the default, and one more for a run whose conversation outgrows it.
 * One per run — `num_ctx` is fixed for the run, since a change reloads the
 * model (40a) — chosen by `RECIPE_AGENT_NUM_CTX`.
 */
export const AGENT_CONTEXT_STEPS: readonly number[] = [LLM_NUM_CTX, 16_384];

/** What a local agent run asks of the model (44e, Ee4/Ee5). */
export interface AgentLocalOptions {
  /** Ollama's `num_ctx` for every turn of the run. */
  numCtx: number;
  /** Ollama's `think` (off unless `RECIPE_AGENT_THINK=1`, Ea11). */
  think: boolean;
  /** A setting that was not understood and fell back to the default. */
  ignored: string[];
}

/**
 * `RECIPE_AGENT_NUM_CTX` (one of `AGENT_CONTEXT_STEPS`, default 12,288) and
 * `RECIPE_AGENT_THINK` (`1`/`true`/`on` or `0`/`false`/`off`, default off).
 * A value it does not take is ignored — the run goes on at the default and
 * its log says so — rather than refused: a typo in `.env` must not stop
 * the curator.
 */
export function agentLocalOptions(
  env: NodeJS.ProcessEnv = process.env,
): AgentLocalOptions {
  const ignored: string[] = [];
  let numCtx = LLM_NUM_CTX;
  const ctxText = env.RECIPE_AGENT_NUM_CTX?.trim();
  if (ctxText) {
    const value = Number(ctxText);
    if (AGENT_CONTEXT_STEPS.includes(value)) numCtx = value;
    else {
      ignored.push(
        `RECIPE_AGENT_NUM_CTX=${ctxText.slice(0, 20)} (takes ${AGENT_CONTEXT_STEPS.join(" or ")})`,
      );
    }
  }
  let think = false;
  const thinkText = env.RECIPE_AGENT_THINK?.trim().toLowerCase();
  if (thinkText) {
    if (["1", "true", "on", "yes"].includes(thinkText)) think = true;
    else if (!["0", "false", "off", "no"].includes(thinkText)) {
      ignored.push(
        `RECIPE_AGENT_THINK=${thinkText.slice(0, 20)} (takes 0 or 1)`,
      );
    }
  }
  return { numCtx, think, ignored };
}

/** The largest cost budget `RECIPE_AGENT_MAX_COST_USD` takes, in USD. */
export const AGENT_MAX_COST_CEILING_USD = 50;

/** A run's cost budget (46d), and a setting that was not understood. */
export interface AgentCostBudget {
  /** The cap in USD; absent for a model with no price (no estimate to check). */
  maxCostUsd?: number;
  /**
   * Why there is no cap (a model on Claude's API with no price at all), or
   * how an unlisted Claude model is priced for it (46d: the highest listed
   * rates) — said in the job's log.
   */
  unpriced?: string;
  /** A `RECIPE_AGENT_MAX_COST_USD` that was not understood (the default is used). */
  ignored?: string;
}

/**
 * The cost budget a run gets (46d): `RECIPE_AGENT_MAX_COST_USD` (a number of
 * dollars above 0, at most `AGENT_MAX_COST_CEILING_USD`), else
 * `DEFAULT_AGENT_MAX_COST_USD` ($1) — for every Claude model. One the price
 * table does not list is estimated at its highest rates (`modelPrice`), so
 * it keeps the cap, and the log says so. Only a local model has no estimate
 * and so no cap. A value it does not take falls back to the default and is
 * said in the log, as `agentLocalOptions` does.
 */
export function agentCostBudget(
  config: { api: LlmApi; model: string },
  env: NodeJS.ProcessEnv = process.env,
): AgentCostBudget {
  if (config.api !== "anthropic") return {};
  const priced = modelPrice(config.model);
  if (!priced) {
    return {
      unpriced: `${config.model} has no price in the estimate table: this run has no cost budget`,
    };
  }
  const highest =
    priced.basis === "highest"
      ? {
          unpriced: `${config.model} is not in the price table: its cost is estimated at the highest listed price`,
        }
      : {};
  const text = env.RECIPE_AGENT_MAX_COST_USD?.trim();
  if (!text) return { maxCostUsd: DEFAULT_AGENT_MAX_COST_USD, ...highest };
  const value = Number(text.replace(/^\$/, ""));
  if (
    Number.isFinite(value) &&
    value > 0 &&
    value <= AGENT_MAX_COST_CEILING_USD
  ) {
    return { maxCostUsd: value, ...highest };
  }
  return {
    maxCostUsd: DEFAULT_AGENT_MAX_COST_USD,
    ...highest,
    ignored: `RECIPE_AGENT_MAX_COST_USD=${text.slice(0, 20)} (takes dollars above 0, at most ${AGENT_MAX_COST_CEILING_USD})`,
  };
}

/**
 * **Test and measurement only** (44e, Ee6): host names the SSRF guard lets
 * through — the measurement harness's fixture server on 127.0.0.1. No spec
 * field, route or CLI argument sets it; `runAgentJob`'s caller (the `agent`
 * kind) never passes it.
 *
 * 68r (Roger's r04): with none passed, the toolsets take
 * `curatorTestAllowance()` — under `TEST_MODE` only (Playwright's server),
 * this server's own loopback origin, and there only `/uploads/`, so an e2e
 * can import a fixture page this server serves. Outside `TEST_MODE` it is `undefined`
 * and a run refuses a private address as before (`urlGuard.ts` says why
 * production never has it).
 */
export interface AgentToolsetTesting {
  allowHosts: readonly string[];
  /** 68r: those hosts only under this path (the curator's `/uploads/`). */
  allowPathPrefix?: string;
}

/** The guard options an allowance gives the bridge and `web_fetch`. */
export function toolsetGuard(testing: AgentToolsetTesting): {
  allowHosts: string[];
  allowPathPrefix?: string;
} {
  return {
    allowHosts: [...testing.allowHosts],
    ...(testing.allowPathPrefix !== undefined
      ? { allowPathPrefix: testing.allowPathPrefix }
      : {}),
  };
}

/** The toolset's allowance: the one passed, else 68r's test-mode origin. */
export function toolsetTesting(
  testing?: AgentToolsetTesting,
): AgentToolsetTesting | undefined {
  return testing ?? curatorTestAllowance();
}

/**
 * The tools a run offers its model, and Claude's server tools: E6's split
 * (above). `RECIPE_SEARCH_URL` decides a local model's `web_search`. A
 * local model gets its tools' local view (44e, `tools/local.ts`).
 */
export function agentToolset(
  ctx: CurationContext,
  api: LlmApi,
  testing?: AgentToolsetTesting,
  { hold = false }: { hold?: boolean } = {},
): { tools: ReturnType<typeof agentTools>; serverTools: ServerTool[] } {
  /* In-process, as MCP over HTTP (23e/D25): no stale hint, no close. */
  const backend = createLocalBackend({ ...ctx, inProcess: true });
  testing = toolsetTesting(testing);
  const allowed = testing ? toolsetGuard(testing) : {};
  if (api === "anthropic") {
    return {
      tools: agentTools(backend, {
        webSearch: false,
        hold,
        ...(testing ? { guard: allowed, webFetch: allowed } : {}),
      }),
      serverTools: [{ kind: "web_search", maxUses: AGENT_WEB_SEARCH_MAX_USES }],
    };
  }
  return {
    tools: agentTools(backend, {
      only: LOCAL_AGENT_TOOLS,
      local: true,
      hold,
      ...(testing ? { guard: allowed, webFetch: allowed } : {}),
    }),
    serverTools: [],
  };
}

/**
 * The recipes tools an intent's plan calls (51b): the searches, a page's
 * read, the import, the holiday's menu, the plan — and since 54c the
 * homepage strip, what's on hand and the shopping list (their reads, and
 * the writes the curator may hold: never `unfeature`, `inventory_set`,
 * `shopping_clear` or `shopping_settings_set`, E1). Their full view (not
 * the local one): the plan's code reads their answers, not a small model.
 */
export const INTENT_PLAN_TOOLS = [
  "recipe_search",
  "page_inspect",
  /* 58g (Dg5): the online plan follows a roundup's list (read only). */
  "page_inspect_list",
  "recipe_import",
  "holiday_get",
  "group_create",
  /* 55c: the plan intent's remove path reads the plan it names and takes
   * one dish off it — never `group_set_items` (54b). */
  "group_get",
  "group_remove_item",
  "featured_list",
  "feature",
  "inventory_get",
  "inventory_add",
  "inventory_remove",
  "inventory_makeable",
  "shopping_get",
  "shopping_add",
  "shopping_check",
  "shopping_remove",
] as const satisfies readonly AgentToolName[];

/**
 * 56c: the tools an intent's plan holds that the open loop is never given
 * (`AGENT_LOOP_HELD_BACK`, 54b): "Replace Christmas Baking" is one
 * `group_set_items` the replace path's code builds (`planReplace.ts`), on a
 * held run only, so it runs on a person's click and never as the run goes.
 * No model calls a plan's tools: the plan's code does.
 *
 * 65i2: and "get the pernil ready to cook"'s one `recipe_update` per recipe,
 * a patch `readyToCook` proposed (`ready.ts`) — held, never written as the
 * run goes (a run that writes as it goes says so and points at `recipes
 * ready`). The open loop has its own `recipe_update`.
 */
export const INTENT_HELD_ONLY_TOOLS = [
  "group_set_items",
  "recipe_update",
] as const satisfies readonly AgentToolName[];

/**
 * The tools an intent's plan runs (51b): `INTENT_PLAN_TOOLS` through the
 * same bridge — held when the run holds (48b) — and SearXNG's `web_search`
 * when `RECIPE_SEARCH_URL` is set, for every model (the plan calls it, not
 * Claude's server search). No `web_fetch`: no step reads a page as text.
 * A held run adds `INTENT_HELD_ONLY_TOOLS` (56c) and the two shopping-list
 * writes no model is offered (`curatorOnlyTools`), held.
 *
 * 63g (F15): with `claudeSearch` — the run's Claude API config — that
 * `web_search` is Anthropic's (`claudeSearchTool`), SearXNG behind it as
 * the fallback where SearXNG is configured.
 *
 * 65a (Roger's g03): where it is not (the Pi: Claude only, no
 * `RECIPE_SEARCH_URL`), a Claude run's plan still has Claude's search, with
 * no fallback: a failed search is a `search_failed` the plan says, never
 * the open loop in its place. With neither — a local run, or the setting
 * off, and no SearXNG — the plan has no `web_search`, as before, and an
 * online ask runs the open loop (`ONLINE_NO_SEARCH`).
 */
export function intentToolset(
  ctx: CurationContext,
  testing?: AgentToolsetTesting,
  {
    hold = false,
    claudeSearch,
  }: { hold?: boolean; claudeSearch?: LlmConfig } = {},
): ReturnType<typeof agentTools> {
  const backend = createLocalBackend({ ...ctx, inProcess: true });
  testing = toolsetTesting(testing);
  const guard = testing ? { guard: toolsetGuard(testing) } : {};
  const searchUrl = process.env.RECIPE_SEARCH_URL?.trim();
  const claude = claudeSearch
    ? claudeSearchTool({
        config: claudeSearch,
        ...(searchUrl && webSearchConfigured(searchUrl)
          ? { fallback: { searchUrl } }
          : {}),
      })
    : undefined;
  const tools = agentTools(backend, {
    only: INTENT_PLAN_TOOLS,
    hold,
    webFetch: false,
    /* 65a: Claude's search stands in SearXNG's place, or is the only one. */
    ...(claude ? { webSearch: false as const } : {}),
    ...guard,
  });
  if (claude) tools.push(claude);
  if (!hold) return tools;
  return [
    ...recipeAgentTools(backend, {
      only: INTENT_HELD_ONLY_TOOLS,
      hold: true,
      ...guard,
    }),
    ...curatorOnlyTools(ctx, { hold: true }),
    ...tools,
  ];
}

/** The system prompt a run's model gets (E4): Claude's condensed skill (53d), or the local one. */
export function agentSystemPrompt(
  api: LlmApi,
  { now, search, hold = false }: { now: Date; search: boolean; hold?: boolean },
): string {
  return api === "anthropic"
    ? claudeSystemPrompt({ now, search, hold })
    : localSystemPrompt({ now, search, hold });
}

/** Whether a toolset gives its model a web search (Claude's server one, or SearXNG's). */
export function toolsetSearches({
  tools,
  serverTools,
}: {
  tools: { name: string }[];
  serverTools: ServerTool[];
}): boolean {
  return (
    serverTools.some((tool) => tool.kind === "web_search") ||
    tools.some((tool) => tool.name === "web_search")
  );
}

/**
 * 62i: a pick-up's history — the stopped run's conversation, less its ask
 * when nothing answered it (the GPU refused the first call), so the ask
 * the pick-up sends again is in it once.
 */
export function withoutUnansweredAsk(
  history: AgentMessage[],
  prompt: string,
): AgentMessage[] {
  const last = history.at(-1);
  return last?.role === "user" && last.text.trim() === prompt.trim()
    ? history.slice(0, -1)
    : history;
}

/** Run one agent job. Never throws for the model's failure: the result says how it ended. */
export async function runAgentJob(
  spec: AgentJobSpec,
  {
    ctx,
    job,
    dir,
    testing,
    standIn,
    autoApprove,
    renameTaken,
    claudeSearch,
    usualWeek: usualWeekGiven,
  }: {
    ctx: CurationContext;
    job: JobContext;
    dir: string;
    /**
     * 54a: whether a curator import whose slug is taken is held, and
     * applied, at `<slug>-<site>` without asking (53b's Db12/Db13). Unset:
     * the editor's setting decides (Settings › Tools › Advanced, "Rename
     * taken slugs automatically", off by default).
     */
    renameTaken?: boolean;
    /**
     * 63g: whether a plan on the Claude API searches with Claude's web
     * search (SearXNG otherwise). Unset: the editor's setting decides
     * (Settings › Tools › Advanced, on by default).
     */
    claudeSearch?: boolean;
    /**
     * Your usual week for this run. Unset: the saved one (Settings › My
     * days); the case runner gives each case its own, or none, so a case
     * scores the same whatever is saved.
     */
    usualWeek?: UsualWeek;
    /**
     * 53b (w02): whether a held online run may approve its preferred
     * sources' imports itself. Unset: the editor's setting decides
     * (Settings › Preferred sources, on by default); the case runner passes
     * `false`, since its scorers count held imports.
     */
    autoApprove?: boolean;
    /**
     * The measurement harness's fixture host (Ee6), never the editor's:
     * the `agent` kind's handler passes `{ctx, job, dir}` and nothing more.
     */
    testing?: AgentToolsetTesting;
    /**
     * **Tests only** (D11): a scripted model — the loop's
     * (`RunAgentOptions.model`) and an intent plan's schema-bound calls
     * (`chat`, `chatJson`'s shape). The `agent` kind's handler never passes
     * it.
     */
    standIn?: {
      model?: RunAgentOptions["model"];
      chat?: IntentChat;
      /** The online plan's preferred sites, in place of the saved setting. */
      preferredSites?: readonly string[];
      /**
       * 58e2: My days in place of the saved setting — absent, none saved
       * (a test never reads the editor's settings for it).
       */
      myDays?: MyDays;
      /** Your usual week in place of the saved setting; absent, none. */
      usualWeek?: UsualWeek;
      /**
       * 65i2: `readyToCook`'s stand-ins (its model steps) for the ready
       * intent, in place of the run's own model calls for those steps.
       */
      ready?: ReadyOptions;
    };
  },
): Promise<AgentJobResult> {
  /* 68s (f02): no model — the panel's week of dinners, picked in code. */
  if (spec.picker) {
    const { runPickerJob } = await import("./pickerRun");
    return runPickerJob(spec, {
      ctx,
      job,
      dir,
      usualWeek:
        usualWeekGiven ??
        (standIn ? (standIn.usualWeek ?? {}) : await readUsualWeek()),
    });
  }
  if (!llmConfig()) throw new UsageError(agentUnavailableMessage());
  /* 48b (Db5): the model the ask picked, else the editor's own. */
  const { config } = curatorModelFor(spec.model);
  const prompt = checkAgentPrompt(spec.prompt);
  const jobId = job.jobId;
  const writer = transcriptWriter(dir, jobId);
  const hold = spec.hold === true;

  let history: AgentMessage[] = [];
  /* 48b (Db4): what the person decided on held writes since, for the model. */
  let reviewed: string | undefined;
  /* 57d: the conversation so far, for a follow-up's new search. */
  let earlierRecords: TranscriptRecord[] = [];
  if (spec.continues) {
    const earlier = await readTranscriptText(dir, spec.continues);
    if (earlier === undefined) {
      throw new UsageError(
        `Run ${spec.continues} has no transcript to continue: ask again instead.`,
      );
    }
    const records = transcriptRecords(earlier);
    earlierRecords = records;
    /* 52a: the earlier run's page text as stubs — the first turn need not
     * re-send every page it read. */
    const carried = stubCarried(historyOf(records));
    history = spec.pickUp
      ? withoutUnansweredAsk(carried.messages, prompt)
      : carried.messages;
    if (carried.stubbed > 0) {
      job.log.info(
        "agent.carry",
        `carried ${carried.stubbed} page results from ${spec.continues} as stubs (${carried.chars} characters)`,
        { stubbed: carried.stubbed, chars: carried.chars },
      );
    }
    const held = heldCalls(records);
    if (held.length > 0) {
      reviewed = decisionsNote(
        held,
        await readDecisions(dir, held).catch(() => new Map()),
      );
    }
    /* Ec3: the conversation so far, whole, before this run's own lines. */
    writer.copy(earlier);
  }

  const local = config.api === "anthropic" ? undefined : agentLocalOptions();
  const cost = agentCostBudget(config);
  const chat = standIn?.chat ?? chatJson;

  /* 51b (D1): the intent — as asked, or guessed (the rules, then one small
   * call) — before the run's start record, which names it. */
  let before = emptyUsage();
  let beforeTurns = 0;
  let beforeMs = 0;
  /* 62i: the run this one's ask follows up — for a pick-up, the one the
   * stopped run followed (none for a first ask), so it runs as that did. */
  const follows = spec.pickUp ? spec.pickUp.follows : spec.continues;
  /* 57d (Dd1): a follow-up to an online run searches again — unless it
   * asked for the open loop (`any`). */
  /* "Put them on my list": the plan or the recipes the conversation gave
   * last, on the shopping list. */
  const listed =
    follows !== undefined &&
    (spec.intent === undefined ||
      spec.intent === "auto" ||
      spec.intent === "shopping") &&
    listFollowAsk(prompt);
  const chain =
    follows &&
    !listed &&
    (spec.intent === undefined ||
      spec.intent === "auto" ||
      spec.intent === "online")
      ? await onlineChain(dir, follows)
      : undefined;
  /* 58e2: a follow-up to a whole-day plan plans it again — when it asks
   * for the plan, carries its chips, or reads as a change to it (review
   * 1); anything else goes on as before, to the open loop. `runs.ts`
   * decides it the same way for the page. */
  const planChained =
    follows &&
    !listed &&
    !chain &&
    (spec.intent === undefined ||
      spec.intent === "auto" ||
      spec.intent === "plan")
      ? await planChain(dir, follows)
      : undefined;
  const planFollow =
    planChained &&
    followsPlanAsk(prompt, planChained.outcome.days, {
      ...(spec.intent ? { intent: spec.intent } : {}),
      wishes: spec.wishes !== undefined,
    })
      ? planChained
      : undefined;
  const intent = await settleIntent(spec.intent, prompt, {
    config,
    job,
    chat,
    ...(local ? { numCtx: local.numCtx } : {}),
    followUp: follows !== undefined,
    followsOnline: chain !== undefined,
    followsPlan: planFollow !== undefined,
    onUsage: ({ promptTokens = 0, outputTokens = 0, durationMs }) => {
      const priced =
        config.api === "anthropic"
          ? claudeCostEstimate(config.model, {
              inputTokens: promptTokens,
              outputTokens,
              cacheReadTokens: 0,
              cacheWriteTokens: 0,
              webSearchRequests: 0,
            })
          : undefined;
      before = addUsage(before, {
        ...emptyUsage(),
        inputTokens: promptTokens,
        outputTokens,
        ...(priced !== undefined ? { costEstimateUsd: priced } : {}),
      });
      beforeTurns += 1;
      beforeMs = durationMs;
    },
  });
  let planned: PlannedIntent | undefined =
    intent && PLANNED_INTENTS.has(intent.id)
      ? (intent.id as PlannedIntent)
      : undefined;
  /* 63g (F15): a plan on the Claude API — picked, or Auto's choice —
   * searches with Claude, unless Settings › Tools › Advanced says SearXNG. */
  const searchesWithClaude =
    planned !== undefined &&
    config.api === "anthropic" &&
    (claudeSearch ?? (await readClaudeSearch()));
  const planTools = planned
    ? intentToolset(ctx, testing, {
        hold,
        ...(searchesWithClaude ? { claudeSearch: config } : {}),
      })
    : undefined;
  if (planTools?.some((tool) => tool.name === WEB_SEARCH_TOOL)) {
    /* 65a (g03): with no SearXNG (the Pi), Claude's search has no fallback. */
    const fallback = webSearchConfigured();
    job.log.info(
      "agent.search",
      searchesWithClaude
        ? `web search: Claude's (${claudeSearchModel()}), ${fallback ? "SearXNG as the fallback" : "no fallback (no SearXNG here)"}`
        : "web search: SearXNG",
      {
        backend: searchesWithClaude ? "claude" : "searxng",
        ...(searchesWithClaude && !fallback ? { fallback: false } : {}),
      },
    );
  }
  if (
    intent &&
    planned === "online" &&
    /* 57a: an ask of several lines runs as parts; an online line with no
     * web search holds nothing and says so (56b's answer), never the loop. */
    !intent.asks &&
    !planTools?.some((tool) => tool.name === WEB_SEARCH_TOOL)
  ) {
    /* No web search for the plan here — a local run, or Claude's search
     * switched off, with no SearXNG: the loop, with Claude's own search on
     * a Claude run. (65a: a Claude run with the switch on has Claude's.) */
    intent.fellBack = ONLINE_NO_SEARCH;
    planned = undefined;
  }

  const { tools, serverTools } = planned
    ? { tools: planTools!, serverTools: [] }
    : agentToolset(ctx, config.api, testing, { hold });
  const search = toolsetSearches({ tools, serverTools });
  const system = [
    agentSystemPrompt(config.api, { now: new Date(), search, hold }),
    ...(intent?.id === "organize" ? ["", ORGANIZE_NOTE] : []),
    ...(reviewed ? ["", reviewed] : []),
  ].join("\n");
  /* 46d: Claude's newer server tools, per run, on a model that takes them;
   * a local model has no server tools at all. */
  const newerTaken = takesNewerWebTools(config.model);
  const newerWebTools =
    spec.newerWebTools === true && serverTools.length > 0 && newerTaken;

  const preferredSites = planned
    ? (standIn?.preferredSites ?? (await readPreferredSources()))
    : [];
  /* 58e2: Settings › My days, when saved, for a whole-day plan. */
  const myDays = planned
    ? standIn
      ? standIn.myDays
      : await readMyDays().then((read) =>
          read.saved ? read.myDays : undefined,
        )
    : undefined;
  /* Your usual week, for a whole-day plan. */
  const usualWeek = planned
    ? (usualWeekGiven ?? (standIn ? standIn.usualWeek : await readUsualWeek()))
    : undefined;
  /* 58d (Dd4): the wishes given, checked again (the spec is read back from
   * the store); only an online search takes them — and (58e1, De7) a plan. */
  let wishes: Wish[] | undefined;
  if (spec.wishes !== undefined) {
    const checked = checkWishes(spec.wishes);
    if (!checked.ok) {
      job.log.warn("agent.wishes", `ignored the wishes: ${checked.error}`);
    } else if (planned !== "online" && planned !== "plan") {
      job.log.warn(
        "agent.wishes",
        "ignored the wishes: only a search online or a plan takes them",
      );
    } else {
      wishes = checked.wishes;
    }
  }
  /* The recipes to compare, checked again as the wishes are. */
  const compared =
    spec.compare !== undefined && planned === "compare"
      ? checkCompare(spec.compare)
      : undefined;
  if (compared && !compared.ok) throw new UsageError(compared.error);
  /* 53b (w02): only a held run, and only with the switch on — 57d (Dd7):
   * a follow-up's new search too, exactly as a first one. 57b (Db3): any
   * plan's intent, since an ask of several lines or a compound ask may
   * hold an online part whatever its first part guessed ("I bought eggs /
   * 3 new pulled pork recipes" runs as the pantry's); only the online
   * plan ever calls it, standalone or as a part, on its own picks. Read
   * before the start record, which says so for the page (Db8). */
  const approves =
    planned !== undefined &&
    hold &&
    preferredSites.length > 0 &&
    (autoApprove ?? (await readPreferredSourcesAutoImport()));

  writer.write({
    type: "start",
    job: jobId ?? "",
    ...(spec.continues ? { continues: spec.continues } : {}),
    ...(spec.pickUp ? { pickUp: true as const } : {}),
    model: config.model,
    api: config.api,
    tools: tools.map((tool) => tool.name),
    ...(serverTools.length
      ? { serverTools: serverTools.map((tool) => tool.kind) }
      : {}),
    ...(newerWebTools ? { newerWebTools: true as const } : {}),
    ...(cost.maxCostUsd !== undefined ? { maxCostUsd: cost.maxCostUsd } : {}),
    ...(hold ? { hold: true as const } : {}),
    ...(approves ? { autoImports: true as const } : {}),
    ...(intent ? { intent } : {}),
  });
  if (beforeTurns > 0) {
    writer.write({
      type: "turn",
      job: jobId ?? "",
      turn: beforeTurns,
      usage: before,
      durationMs: beforeMs,
    });
  }
  job.log.info(
    "agent.start",
    `${config.api === "anthropic" ? "Claude API" : "local model"} ${config.model}: ${tools.length} tools${serverTools.length ? ` + server ${serverTools.map((tool) => tool.kind).join(", ")}` : ""}`,
    {
      model: config.model,
      api: config.api,
      tools: tools.length,
      ...(local ? { numCtx: local.numCtx, think: local.think } : {}),
      ...(spec.continues ? { continues: spec.continues } : {}),
      ...(spec.pickUp ? { pickUp: true } : {}),
      ...(newerWebTools ? { newerWebTools: true } : {}),
      ...(cost.maxCostUsd !== undefined ? { maxCostUsd: cost.maxCostUsd } : {}),
      ...(hold ? { hold: true } : {}),
      ...(intent
        ? {
            intent: intent.id,
            intentBy: intent.by,
            ...(planned ? { plan: true } : {}),
          }
        : {}),
    },
  );
  if (intent?.fellBack) job.log.warn("intent", intent.fellBack);
  for (const setting of [
    ...(local?.ignored ?? []),
    ...(cost.ignored ? [cost.ignored] : []),
  ]) {
    job.log.warn("agent.setting", `ignored ${setting}: the default is used`);
  }
  if (cost.unpriced) job.log.warn("agent.setting", cost.unpriced);
  if (spec.newerWebTools === true && !newerWebTools) {
    job.log.info(
      "agent.setting",
      serverTools.length === 0
        ? "ignored newerWebTools: they are Claude's server tools, and this model has none"
        : `ignored newerWebTools: ${config.model} does not take them (dynamic filtering needs Claude 4.6 or later, not Haiku); the basic web search is used`,
    );
  }

  const loop = () =>
    runAgent({
      ...(standIn?.model ? { model: standIn.model } : {}),
      system,
      prompt,
      history,
      tools,
      serverTools,
      budgets: {
        ...(spec.maxTurns ? { maxTurns: spec.maxTurns } : {}),
        ...(cost.maxCostUsd !== undefined
          ? { maxCostUsd: cost.maxCostUsd }
          : {}),
      },
      ...(newerWebTools ? { newerWebTools: true } : {}),
      config,
      ...(local ? { numCtx: local.numCtx, think: local.think } : {}),
      job,
      onEvent: (event) => {
        if (event.type === "message") {
          writer.write({
            type: "message",
            job: jobId ?? "",
            message: event.message,
          });
        } else if (event.type === "turn.end") {
          /* 48b (Db6): each turn's usage as it ends, for the live budget. */
          writer.write({
            type: "turn",
            job: jobId ?? "",
            turn: beforeTurns + event.turn,
            usage: event.usage,
            durationMs: event.durationMs,
          });
        }
      },
    });
  /* 51b: an intent's plan, in code, writing the same records. */
  const plan = async () => {
    const { runIntentPlan } = await import("./intents");
    const renames = renameTaken ?? (await readRenameTakenSlugs());
    /* 57d (Dd5): the pages the conversation was shown — the online runs'
     * picks, and any import a loop follow-up of it held (review 5: only
     * the runs the chain walked, not a loop's from before the online ask). */
    const followUp =
      chain && planned === "online"
        ? {
            ...chain,
            shown: mergeShown(
              chain.shown,
              heldImportsIn(
                earlierRecords,
                chain.jobs ? new Set(chain.jobs) : undefined,
              ),
            ),
          }
        : undefined;
    /* What "them" is, in a follow-up for the shopping list. */
    const gave =
      listed && planned === "shopping"
        ? await thingsBefore(dir, follows!)
        : undefined;
    const ran = await runIntentPlan(planned!, {
      ctx,
      prompt,
      config,
      job,
      tools,
      hold,
      chat,
      preferredSites,
      renameTaken: renames,
      ...(followUp ? { followUp } : {}),
      /* 58e2: the whole-day plan a follow-up plans again. */
      ...(planFollow && planned === "plan" ? { planFollowUp: planFollow } : {}),
      ...(gave ? { before: gave } : {}),
      ...(myDays ? { myDays } : {}),
      ...(usualWeek ? { usualWeek } : {}),
      ...(wishes ? { wishes } : {}),
      ...(compared?.ok ? { compare: compared.slugs } : {}),
      /* 65i2, tests only: readyToCook's stand-ins. */
      ...(standIn?.ready ? { readyStandIn: standIn.ready } : {}),
      /* 57b (Db9): a follow-up that is no new search of its conversation
       * (it asked `online` of one that never searched: one ask, or its
       * lines as parts) still leaves out every page the conversation
       * holds. */
      ...(!followUp && earlierRecords.length > 0
        ? { leaveOut: heldImportsIn(earlierRecords) }
        : {}),
      /* 57d (Dd6): the plan's call ids count on from the conversation's. */
      ...(earlierRecords.length > 0
        ? { callsBefore: planCallsIn(earlierRecords) }
        : {}),
      ...(approves
        ? {
            autoApprove: async (proposed) => {
              const { autoApproveImports } = await import("./autoApprove");
              return autoApproveImports({
                ctx,
                dir,
                jobId,
                job,
                sites: preferredSites,
                proposed,
                renameTaken: renames,
                ...(testing ? { testing } : {}),
              });
            },
          }
        : {}),
      ...(local ? { numCtx: local.numCtx, think: local.think } : {}),
      ...(cost.maxCostUsd !== undefined
        ? {
            maxCostUsd: Math.max(
              0,
              cost.maxCostUsd - (before.costEstimateUsd ?? 0),
            ),
          }
        : {}),
      onMessage: (message) =>
        writer.write({ type: "message", job: jobId ?? "", message }),
      onTurn: (turn, usage, durationMs) =>
        writer.write({
          type: "turn",
          job: jobId ?? "",
          turn: beforeTurns + turn,
          usage,
          durationMs,
        }),
    });
    return { ...ran, trimmed: 0 };
  };
  const work: () => Promise<
    Pick<
      AgentResult,
      | "text"
      | "stopReason"
      | "error"
      | "gpuFull"
      | "usage"
      | "turns"
      | "toolCalls"
      | "trimmed"
      | "durationMs"
    > & { outcome?: IntentOutcome }
  > = planned ? plan : loop;
  /* 51a (Da2): an import a tool starts asks for this run's `num_ctx`.
   * 58h (Dh2): a run on the Claude API never loads a local model — its
   * imports (held dry runs, the preferred-source approvals) read with its
   * Claude, or with none. */
  const ran = local
    ? await withAgentModel({ model: config.model, numCtx: local.numCtx }, work)
    : await withClaudeRun(config, work);
  const outcome = ran.outcome;
  const result = {
    ...ran,
    usage: addUsage(before, ran.usage),
    turns: beforeTurns + ran.turns,
  };

  /* 46d: a budget's stop is said in the job's own log, not only its result. */
  if (result.stopReason.startsWith("budget:") && result.error) {
    job.log.warn("agent.budget", result.error, {
      stopReason: result.stopReason,
      ...(result.usage.costEstimateUsd !== undefined
        ? { costEstimateUsd: result.usage.costEstimateUsd }
        : {}),
    });
  }

  /* 62i: a full GPU's stop is said in the job's log too, with the way on. */
  const gpuFull = result.gpuFull === true && config.api !== "anthropic";
  if (gpuFull) {
    job.log.warn(
      "agent.gpu-full",
      curatorModels().claude
        ? `stopped: GPU full — continue with Claude? (Continue with Claude on /curator, or recipes agent --run ${jobId ?? "<id>"} --claude)`
        : `stopped: GPU full — there is no Claude API key here (${CURATOR_CLAUDE_KEY_ENV}) to continue with: ask again when the GPU is free`,
      { gpuFull: true },
    );
  }

  writer.write({
    type: "end",
    job: jobId ?? "",
    stop: result.stopReason,
    ...(result.error ? { error: result.error } : {}),
    ...(gpuFull ? { gpuFull: true as const } : {}),
    usage: result.usage,
    ...(result.usage.costEstimateUsd !== undefined
      ? { costEstimate: result.usage.costEstimateUsd }
      : {}),
    ...(cost.maxCostUsd !== undefined ? { maxCostUsd: cost.maxCostUsd } : {}),
    model: config.model,
    api: config.api,
    turns: result.turns,
    toolCalls: result.toolCalls,
    trimmed: result.trimmed,
    durationMs: result.durationMs,
  });

  return {
    text: result.text,
    stopReason: result.stopReason,
    ...(result.error ? { error: result.error } : {}),
    ...(gpuFull ? { gpuFull: true as const } : {}),
    usage: result.usage,
    turns: result.turns,
    toolCalls: result.toolCalls,
    trimmed: result.trimmed,
    durationMs: result.durationMs,
    model: config.model,
    api: config.api,
    ...(spec.continues ? { continues: spec.continues } : {}),
    ...(cost.maxCostUsd !== undefined ? { maxCostUsd: cost.maxCostUsd } : {}),
    ...(newerWebTools ? { newerWebTools: true as const } : {}),
    ...(hold ? { hold: true as const } : {}),
    ...(intent ? { intent } : {}),
    ...(outcome ? { outcome } : {}),
  };
}
