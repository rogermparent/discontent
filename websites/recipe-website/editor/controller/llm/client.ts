/**
 * The model client (epic 36, D1/D2): one schema-constrained chat call to
 * Ollama, an OpenAI-compatible server (llama.cpp, LM Studio, vLLM) or — 38g —
 * the Claude API (`RECIPE_LLM_API=anthropic`, the Messages API).
 *
 * Plain `fetch` and no SDK — the CLI runs under `tsx` as CommonJS and an
 * ESM-only package would not load (26-T1). Next-free and settings-free on
 * purpose: the configuration is the environment (`RECIPE_LLM_*`, D1), which
 * the editor reads from `editor/.env` and the CLI and stdio MCP load through
 * `EDITOR_ENV_KEYS` (36b). Nothing set means the feature is off — how a
 * machine with no model stays off without checking which host it is on.
 *
 * **The Claude API (38g).** On only with `RECIPE_LLM_API=anthropic` **and**
 * `RECIPE_LLM_API_KEY` (an explicit key: a shell's `ANTHROPIC_API_KEY` is
 * never read); `RECIPE_LLM_URL` defaults to `https://api.anthropic.com`. A
 * hosted API takes none of the GPU machinery — no `gpu` slot, no placement
 * check, no unload or reload (Dg3). JSON answers use the API's structured
 * outputs (`output_config.format`, Dg2); 429/529/5xx get one retry after
 * `retry-after` (Dg5). The key never leaves this module but in a request
 * header: not in a message, a step, a status or a test route (Dg6).
 */
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { jobContext, type JobRun } from "../jobs/context";
import type { JobLog, StepHandle } from "../jobs/log";
import { withResource } from "../jobs/queue";
import { addClaudeUsage } from "../jobs/claudeUsage";
import { chosenModel, localModelBarred } from "./agentContext";
import { claudeCostEstimate } from "./cost";
import { laneHolds, readLane, thisMachine, type LaneState } from "./gpuLane";

/** 58h (Dh2): why a local model call inside a Claude run was refused. */
export const CLAUDE_RUN_NO_LOCAL_MODEL =
  "a curator run on the Claude API never loads a local model";

export type LlmApi = "ollama" | "openai" | "anthropic";

export interface LlmConfig {
  /** Base URL, e.g. `http://localhost:11434`. */
  url: string;
  model: string;
  api: LlmApi;
  /**
   * `RECIPE_LLM_API_KEY` (38g): the Claude API's `x-api-key`, and an
   * OpenAI-style server's `Authorization: Bearer` when set (Dg1). Never
   * shown: `publicLlmConfig` is the config as it may be shown.
   */
  apiKey?: string;
}

export const DEFAULT_LLM_MODEL = "qwen3:8b";

/** The Claude API's default model (38g); `RECIPE_LLM_MODEL` overrides it. */
export const DEFAULT_CLAUDE_MODEL = "claude-sonnet-5";

/** The cheaper Claude model the docs name (38g). */
export const CHEAPER_CLAUDE_MODEL = "claude-haiku-4-5";

/** `RECIPE_LLM_URL`'s default under `RECIPE_LLM_API=anthropic`. */
export const ANTHROPIC_DEFAULT_URL = "https://api.anthropic.com";

/** The Messages API version every request names. */
export const ANTHROPIC_VERSION = "2023-06-01";

/**
 * `max_tokens` of a Claude API call (38g, Dg4): a long recipe's JSON is a
 * few thousand tokens and a four-page card's transcription less; the rest is
 * room for the adaptive thinking `claude-sonnet-5` runs by default, which
 * counts against the same limit. Hitting it is a failure, never half a JSON.
 */
export const ANTHROPIC_MAX_TOKENS = 16_000;

/**
 * How long a Claude API call may take (38g, Dg11): longer than a local
 * model's 180 s, since a long page at Sonnet's adaptive thinking can run
 * past it, and there is no model load to wait out. A caller's `timeoutMs`
 * still wins.
 */
export const ANTHROPIC_TIMEOUT_MS = 300_000;

/**
 * The effort an import's call asks for (Dg11): copying a recipe out of a
 * page, or a card's words out of a photo, is not a reasoning task — `low`
 * thinks less, answers sooner, and costs less. Sent only to
 * `EFFORT_MODELS`.
 */
export const ANTHROPIC_EFFORT = "low";

/**
 * The models that take `output_config.effort` (Dg11), as
 * platform.claude.com/docs/en/build-with-claude/effort listed them on
 * 2026-10-16. Any other model — `claude-haiku-4-5`, which answers a 400,
 * or one not yet listed — gets no effort at all: its own default.
 */
export const EFFORT_MODELS: ReadonlySet<string> = new Set([
  "claude-fable-5-1",
  "claude-mythos-5-1",
  "claude-fable-5",
  "claude-mythos-5",
  "claude-mythos-preview",
  "claude-opus-5-5",
  "claude-opus-5",
  "claude-opus-4-8",
  "claude-opus-4-7",
  "claude-opus-4-6",
  "claude-opus-4-5-20251101",
  "claude-sonnet-5-5",
  "claude-sonnet-5",
  "claude-sonnet-4-6",
  "claude-haiku-5-5",
]);

/** Whether `model` takes `output_config.effort` (an exact id; unknown is no). */
export function takesEffort(model: string): boolean {
  return EFFORT_MODELS.has(model);
}

/**
 * The models that take Claude's newer web tools (46d: `web_search_20260209`,
 * dynamic filtering). platform.claude.com/docs/en/agents-and-tools/
 * tool-use/web-search-tool, read 2026-10-28: "Dynamic filtering is available
 * with Claude 4.6 and later models and Claude Mythos Preview" — the page's
 * model list names Opus 5.5, 5, 4.8, 4.7 and 4.6, Sonnet 5.5, 5 and 4.6,
 * Fable and Mythos 5 and 5.1, and Mythos Preview among them. The Haiku
 * models are left out on purpose (Haiku 4.5 predates 4.6; the page does not
 * say Haiku 5.5 filters): a run there keeps the basic tools and its log says
 * why. Keyed without a date suffix; unknown is no.
 */
export const NEWER_WEB_TOOLS_MODELS: ReadonlySet<string> = new Set([
  "claude-fable-5-1",
  "claude-mythos-5-1",
  "claude-fable-5",
  "claude-mythos-5",
  "claude-mythos-preview",
  "claude-opus-5-5",
  "claude-opus-5",
  "claude-opus-4-8",
  "claude-opus-4-7",
  "claude-opus-4-6",
  "claude-sonnet-5-5",
  "claude-sonnet-5",
  "claude-sonnet-4-6",
]);

/** Whether `model` takes the newer web tools (`NEWER_WEB_TOOLS_MODELS`; a date suffix is dropped). */
export function takesNewerWebTools(model: string): boolean {
  return NEWER_WEB_TOOLS_MODELS.has(
    model
      .trim()
      .toLowerCase()
      .replace(/-\d{8}$/, ""),
  );
}

/** The key's variable: explicit, so a shell's `ANTHROPIC_API_KEY` is never used by accident. */
export const LLM_API_KEY_ENV = "RECIPE_LLM_API_KEY";

/**
 * Context window asked of Ollama: fits 8 GB of VRAM with qwen3:8b (D6) —
 * the largest step of `LLM_CONTEXT_STEPS`, and what a call that names no
 * `numCtx` gets.
 */
export const LLM_NUM_CTX = 12_288;

/**
 * The contexts an import asks for (40a, Da1): the smallest step that holds
 * its prompt and answer (`contextStep`). Few, fixed steps, because Ollama
 * reloads the model whenever `num_ctx` changes — a context per page size
 * would cost a load (4–9 s) per import. `ollama ps` lists qwen3:8b at
 * 5.6 GB with 4 096, 6.2 GB with 8 192 and 7.2 GB with 12 288 (40a's GPU
 * check): the two smaller steps run 100% on the 8.57 GB (8 GiB) RX 6600
 * beside the desktop. The largest spilled 10% to the CPU beside its
 * ~0.8 GB (39-Ta6) though 7.2 + 0.8 < 8.57: an empirical limit — Ollama
 * keeps headroom for its compute buffers beyond the size it lists.
 */
export const LLM_CONTEXT_STEPS: readonly number[] = [4_096, 8_192, LLM_NUM_CTX];

/**
 * ASCII characters per token for the context estimate (40a, Da1):
 * conservative — English prose runs ~4 to qwen's tokenizer, a recipe's
 * numbers, fractions and units fewer — so a text is counted as more tokens
 * than it is, and a context chosen from it is never too small.
 */
export const CHARS_PER_TOKEN = 3;

/**
 * A text's tokens, over-counted: its ASCII characters at `CHARS_PER_TOKEN`
 * and every other code point as a token of its own — Chinese or Japanese
 * runs ~1–1.5 characters a token in qwen, and a "½" or an "—" in English
 * costs little counted so (40a review).
 */
export function estimateTokens(text: string): number {
  let ascii = 0;
  let other = 0;
  for (const char of text) {
    if (char.charCodeAt(0) < 0x80) ascii += 1;
    else other += 1;
  }
  return Math.ceil(ascii / CHARS_PER_TOKEN) + other;
}

/**
 * The smallest `LLM_CONTEXT_STEPS` step that holds `tokens` (prompt plus
 * answer); `LLM_NUM_CTX` when none does — a longer input is cut to fit by
 * `capText` before it gets here.
 */
export function contextStep(tokens: number): number {
  return LLM_CONTEXT_STEPS.find((step) => step >= tokens) ?? LLM_NUM_CTX;
}

/** How long a call may take, model load included (D6). */
export const LLM_TIMEOUT_MS = 180_000;

/** How long Ollama keeps the model loaded after a call. */
export const LLM_KEEP_ALIVE = "10m";

/** `""` is unset, as `envValue` in `cli/backend/resolve.ts` reads it (T27). */
function envValue(env: NodeJS.ProcessEnv, name: string): string | undefined {
  const raw = env[name]?.trim();
  return raw ? raw : undefined;
}

interface LlmGlobal {
  __discontentLlmUrlOverride?: string;
  __discontentAgentModelOverride?: string;
  __discontentClaudeUrlOverride?: string;
}

/**
 * Test-only (62i), as `setAgentModelOverride` is: under `TEST_MODE`,
 * `/settings/test-llm?url=…&claude=1` sets up the Claude API beside the
 * local stand-in — at the stand-in's own loopback URL (`assertSecureClaude`
 * lets loopback `http:` through under TEST_MODE only) with a made-up key —
 * as `RECIPE_LLM_CLAUDE_API_KEY` would, so a spec sees "Continue with
 * Claude" and its run reaches the stand-in, never the real API. The suite
 * pins the key empty (48-close). `undefined` clears it.
 */
export function setClaudeUrlOverride(url: string | undefined): void {
  (globalThis as LlmGlobal).__discontentClaudeUrlOverride = url || undefined;
}

/** The stand-in Claude above, read only under `TEST_MODE` (`claudeApiConfig`). */
function claudeOverride(env: NodeJS.ProcessEnv): LlmConfig | undefined {
  const url = env.TEST_MODE
    ? (globalThis as LlmGlobal).__discontentClaudeUrlOverride
    : undefined;
  return url
    ? {
        url,
        model: DEFAULT_CLAUDE_MODEL,
        api: "anthropic",
        apiKey: "sk-ant-stand-in-not-a-real-key",
      }
    : undefined;
}

/**
 * Test-only (51d), as `setLlmUrlOverride` is for the URL: under
 * `TEST_MODE`, `/settings/test-llm?url=…&agent=<model>` gives this server
 * process a curator model of its own (as `RECIPE_AGENT_MODEL` does), so a
 * spec sees `/curator`'s picker with two local models. `undefined` clears
 * it.
 */
export function setAgentModelOverride(model: string | undefined): void {
  (globalThis as LlmGlobal).__discontentAgentModelOverride = model || undefined;
}

/** The override above, read only under `TEST_MODE` (`curatorModels`). */
export function agentModelOverride(
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  return env.TEST_MODE
    ? (globalThis as LlmGlobal).__discontentAgentModelOverride
    : undefined;
}

/**
 * Test-only (36e), as `setEditorRoleOverride` is for the role: under
 * `TEST_MODE`, `/settings/test-llm?url=…` points this server process at a
 * stand-in model for one Playwright spec — the suite pins `RECIPE_LLM_URL`
 * empty (T18), and a several-recipe import only exists with a model. On
 * `globalThis` because a route handler and a page are separate bundles.
 * `undefined` clears it.
 */
export function setLlmUrlOverride(url: string | undefined): void {
  (globalThis as LlmGlobal).__discontentLlmUrlOverride = url || undefined;
}

function llmApi(env: NodeJS.ProcessEnv): LlmApi {
  const api = envValue(env, "RECIPE_LLM_API")?.toLowerCase();
  return api === "openai" || api === "anthropic" ? api : "ollama";
}

/**
 * The configured model, or `undefined` when the feature is off: no
 * `RECIPE_LLM_URL` — or, for `RECIPE_LLM_API=anthropic` (38g), no
 * `RECIPE_LLM_API_KEY`, the URL defaulting to `ANTHROPIC_DEFAULT_URL`.
 * `RECIPE_LLM_API` is `ollama` unless it says `openai` or `anthropic`.
 */
export function llmConfig(
  env: NodeJS.ProcessEnv = process.env,
): LlmConfig | undefined {
  return resolveLlm(env).config;
}

/** The config, or why there is none (`reason` only for a Claude API set up wrong). */
function resolveLlm(env: NodeJS.ProcessEnv): {
  config?: LlmConfig;
  reason?: string;
} {
  const override = env.TEST_MODE
    ? (globalThis as LlmGlobal).__discontentLlmUrlOverride
    : undefined;
  const api = llmApi(env);
  const apiKey = envValue(env, LLM_API_KEY_ENV);
  if (api === "anthropic") {
    if (!apiKey) return { reason: CLAUDE_NO_KEY_MESSAGE };
    const url = claudeBaseUrl(
      override ?? envValue(env, "RECIPE_LLM_URL") ?? ANTHROPIC_DEFAULT_URL,
    );
    /* Dg12: the key goes only over TLS — never in clear to a leftover
     * Ollama address. Loopback HTTP only for TEST_MODE's stand-in. */
    if (!secureClaudeUrl(url, !!env.TEST_MODE)) {
      return { reason: claudeInsecureMessage(url) };
    }
    return {
      config: {
        url,
        model: envValue(env, "RECIPE_LLM_MODEL") ?? DEFAULT_CLAUDE_MODEL,
        api,
        apiKey,
      },
    };
  }
  const url = override ?? envValue(env, "RECIPE_LLM_URL");
  if (!url) return {};
  return {
    config: {
      url: url.replace(/\/+$/, ""),
      model: envValue(env, "RECIPE_LLM_MODEL") ?? DEFAULT_LLM_MODEL,
      api,
      ...(api === "openai" && apiKey ? { apiKey } : {}),
    },
  };
}

/**
 * The key that sets up the Claude API beside a local model (47i's, read by
 * Edit with AI, the curator, Tidy — and since 61a the imports' `model`).
 */
export const CLAUDE_BESIDE_KEY_ENV = "RECIPE_LLM_CLAUDE_API_KEY";
/** Its model (47i's, default `DEFAULT_CLAUDE_MODEL`). */
export const CLAUDE_BESIDE_MODEL_ENV = "RECIPE_LLM_CLAUDE_MODEL";

/**
 * 61b: the model a task reads with when its caller names none — the job's
 * chosen model (`model.choose`, `withTaskModel`) inside one, else the
 * environment's (`llmConfig`), as before 61b. Fill's estimate and uses and
 * the alternatives' look default to it.
 */
export function taskLlmConfig(
  env: NodeJS.ProcessEnv = process.env,
): LlmConfig | undefined {
  const chosen = chosenModel();
  return chosen ? chosen.config : llmConfig(env);
}

/**
 * The Claude API this editor can ask (61a): the editor's own model when it
 * is Claude (`RECIPE_LLM_API=anthropic`, the Pi), else the one
 * `RECIPE_LLM_CLAUDE_API_KEY` sets up beside a local model — or none. The
 * one Claude config: Edit with AI, the curator, Tidy and the imports all
 * take theirs from here (61b).
 */
export function claudeApiConfig(
  env: NodeJS.ProcessEnv = process.env,
): LlmConfig | undefined {
  if (llmApi(env) === "anthropic") return resolveLlm(env).config;
  const standIn = claudeOverride(env);
  if (standIn) return standIn;
  const key = envValue(env, CLAUDE_BESIDE_KEY_ENV);
  if (!key) return undefined;
  return {
    url: ANTHROPIC_DEFAULT_URL,
    model: envValue(env, CLAUDE_BESIDE_MODEL_ENV) ?? DEFAULT_CLAUDE_MODEL,
    api: "anthropic",
    apiKey: key,
  };
}

/**
 * The Claude API's base URL: no trailing slash, and no trailing `/v1` —
 * the client adds `/v1/messages` itself, so `…/v1` would ask `/v1/v1/…`.
 */
export function claudeBaseUrl(url: string): string {
  return url.replace(/\/+$/, "").replace(/\/v1$/, "");
}

const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);

/** `https:`, or loopback `http:` under TEST_MODE (the stand-in model). */
function secureClaudeUrl(url: string, testMode: boolean): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "https:") return true;
    return (
      testMode && parsed.protocol === "http:" && LOOPBACK.has(parsed.hostname)
    );
  } catch {
    return false;
  }
}

/**
 * Dg12, for a config not built by `llmConfig`: never the key in clear —
 * throws `unconfigured` for a Claude URL that is not `https:` (or TEST_MODE's
 * loopback stand-in). `chat()` and `chatTools` (44a) call it first.
 */
export function assertSecureClaude(config: LlmConfig): void {
  if (!secureClaudeUrl(claudeBaseUrl(config.url), !!process.env.TEST_MODE)) {
    throw new LlmError("unconfigured", claudeInsecureMessage(config.url));
  }
}

function claudeInsecureMessage(url: string): string {
  return `the Claude API is off: RECIPE_LLM_URL (${displayUrl(url)}) is not an https:// address, and the API key is never sent in clear — unset it for https://api.anthropic.com`;
}

/**
 * Whether the environment asks for the Claude API (`RECIPE_LLM_API=
 * anthropic`), set up right or not: the status line shows even then, with
 * `llmUnconfiguredMessage`'s reason (Dg8).
 */
export function claudeRequested(env: NodeJS.ProcessEnv = process.env): boolean {
  return llmApi(env) === "anthropic";
}

/** The config as it may be shown (a test route, a log): never the key, only that one is set. */
export function publicLlmConfig(
  config: LlmConfig,
): Omit<LlmConfig, "apiKey"> & { apiKey?: "set" } {
  const { apiKey, ...shown } = config;
  return { ...shown, ...(apiKey ? { apiKey: "set" as const } : {}) };
}

/** `RECIPE_LLM_API=anthropic` with no key: off, and the Settings line says so. */
export const CLAUDE_NO_KEY_MESSAGE = `the Claude API is off: RECIPE_LLM_API=anthropic needs ${LLM_API_KEY_ENV}`;

/** A call's failure with nothing configured: why, for this environment. */
export function llmUnconfiguredMessage(
  env: NodeJS.ProcessEnv = process.env,
): string {
  return resolveLlm(env).reason ?? LLM_UNCONFIGURED_MESSAGE;
}

/**
 * Who answered, for a message (38g): "the local model at <url>", or "the
 * Claude API (claude-sonnet-5)" — "at <url>" added only when it is not the
 * default. The URL is always `displayUrl`'s.
 */
export function modelLabel(config: LlmConfig): string {
  if (config.api === "anthropic") {
    const url = claudeBaseUrl(config.url);
    return `the Claude API (${config.model})${url === ANTHROPIC_DEFAULT_URL ? "" : ` at ${displayUrl(url)}`}`;
  }
  return `the local model at ${displayUrl(config.url)}`;
}

/**
 * A request's headers: the key as its API takes it, when there is one.
 * Shared with `chatTools` (44a), which sends the same headers.
 */
export function requestHeaders(
  config: LlmConfig,
  { json = true }: { json?: boolean } = {},
): Record<string, string> {
  const headers: Record<string, string> = json
    ? { "content-type": "application/json" }
    : {};
  if (config.api === "anthropic") {
    if (config.apiKey) headers["x-api-key"] = config.apiKey;
    headers["anthropic-version"] = ANTHROPIC_VERSION;
  } else if (config.api === "openai" && config.apiKey) {
    headers.authorization = `Bearer ${config.apiKey}`;
  }
  return headers;
}

/** A server's words with the key taken out, should it ever echo it (Dg6). */
function withoutKey(text: string, config: LlmConfig): string {
  return config.apiKey ? text.split(config.apiKey).join("[redacted]") : text;
}

/**
 * The model server's URL as it is safe to show: no `user:password@`, no
 * query (an API key in `?key=`), no fragment. Error messages and the
 * Settings page use it; requests use the URL as configured (36b review).
 */
export function displayUrl(url: string): string {
  try {
    const parsed = new URL(url);
    parsed.username = "";
    parsed.password = "";
    parsed.search = "";
    parsed.hash = "";
    return parsed.toString().replace(/\/+$/, "");
  } catch {
    return url
      .replace(/^([a-z][a-z0-9+.-]*:\/\/)[^@/]*@/i, "$1")
      .split(/[?#]/)[0];
  }
}

/** How long the Settings page waits for the model server (36b). */
export const LLM_STATUS_TIMEOUT_MS = 2_000;

export interface LlmStatus {
  /** The server answered its model list. */
  reachable: boolean;
  /** The configured model is in that list; unknown when it has none. */
  modelAvailable?: boolean;
  /** Why it is not reachable. */
  error?: string;
  /** The server refused the API key (38g): a 401. */
  keyRefused?: boolean;
  /** The key was accepted but may not use this (38g): a 403, `permission_error`. */
  forbidden?: boolean;
  /**
   * Ollama only (39a, 38-Te6): the configured model's digest in that list —
   * what a re-pull under the same name changes. A kept transcription is
   * keyed by it.
   */
  digest?: string;
}

/** A 403's words (Dg13): the key is good, its permissions are not enough. */
export const KEY_FORBIDDEN_TEXT =
  "the API key lacks permission for this model or resource";

/**
 * Is the model server up, and does it have the model? One `GET` of its model
 * list — Ollama's `/api/tags`, OpenAI's `/v1/models` — with a short timeout:
 * the Settings page's "Local model" line (36b). The Claude API (38g) is asked
 * for the one model, `/v1/models/{model}`, with the key: 200 is the model
 * there, 404 no such model *at that URL* (a wrong model or a wrong
 * `RECIPE_LLM_URL` — Dg13 says both), 401 a refused key, 403 a key without
 * the permission. Never throws.
 */
export async function llmStatus(
  config: LlmConfig,
  timeoutMs = LLM_STATUS_TIMEOUT_MS,
): Promise<LlmStatus> {
  const url =
    config.api === "anthropic"
      ? claudeBaseUrl(config.url)
      : config.url.replace(/\/+$/, "");
  if (
    config.api === "anthropic" &&
    !secureClaudeUrl(url, !!process.env.TEST_MODE)
  ) {
    return { reachable: false, error: claudeInsecureMessage(url) };
  }
  const listUrl =
    config.api === "anthropic"
      ? `${url}/v1/models/${encodeURIComponent(config.model)}`
      : config.api === "ollama"
        ? `${url}/api/tags`
        : /\/v1$/.test(url)
          ? `${url}/models`
          : `${url}/v1/models`;
  try {
    const response = await fetch(listUrl, {
      headers: requestHeaders(config, { json: false }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.status === 401) {
      return {
        reachable: false,
        keyRefused: true,
        error: "the API key was refused (401)",
      };
    }
    if (response.status === 403) {
      return {
        reachable: false,
        forbidden: true,
        error: `${KEY_FORBIDDEN_TEXT} (403)`,
      };
    }
    if (config.api === "anthropic") {
      if (response.status === 404) {
        return { reachable: true, modelAvailable: false };
      }
      return response.ok
        ? { reachable: true, modelAvailable: true }
        : { reachable: false, error: `answered ${response.status}` };
    }
    if (!response.ok) {
      return { reachable: false, error: `answered ${response.status}` };
    }
    const body = (await response.json().catch(() => undefined)) as
      | {
          models?: { name?: string; model?: string; digest?: unknown }[];
          data?: { id?: string }[];
        }
      | undefined;
    const names =
      config.api === "ollama"
        ? body?.models?.flatMap((entry) => [entry.name, entry.model])
        : body?.data?.map((entry) => entry.id);
    const listed = names?.filter((name): name is string => !!name);
    const digest =
      config.api === "ollama" ? ollamaDigest(body?.models, config.model) : "";
    return {
      reachable: true,
      ...(listed ? { modelAvailable: listed.includes(config.model) } : {}),
      ...(digest ? { digest } : {}),
    };
  } catch (error) {
    return {
      reachable: false,
      error:
        isTimeout(error) || (error as Error)?.name === "AbortError"
          ? `no answer within ${Math.round(timeoutMs / 1000)} s`
          : withoutKey((error as Error)?.message ?? String(error), config),
    };
  }
}

/**
 * 50b: every model Ollama has installed (`/api/tags`), or `undefined` when
 * it is not Ollama or does not answer within the status timeout — the tidy
 * picker's "Not installed here".
 */
export async function ollamaModels(
  config: LlmConfig,
  timeoutMs = LLM_STATUS_TIMEOUT_MS,
): Promise<string[] | undefined> {
  if (config.api !== "ollama") return undefined;
  try {
    const response = await fetch(`${config.url.replace(/\/+$/, "")}/api/tags`, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) return undefined;
    const body = (await response.json()) as {
      models?: { name?: string; model?: string }[];
    };
    return (body.models ?? []).flatMap((entry) =>
      [entry.name, entry.model].filter((name): name is string => !!name),
    );
  } catch {
    return undefined;
  }
}

/**
 * A model's digest in Ollama's `/api/tags` list (39a): the entry named
 * `model` (or `model:latest`, as Ollama lists an untagged pull).
 */
export function ollamaDigest(
  models: { name?: string; model?: string; digest?: unknown }[] | undefined,
  model: string,
): string | undefined {
  const names = new Set([
    model,
    model.includes(":") ? model : `${model}:latest`,
  ]);
  const entry = models?.find(
    (candidate) =>
      names.has(candidate.name ?? "") || names.has(candidate.model ?? ""),
  );
  return typeof entry?.digest === "string" && entry.digest
    ? entry.digest
    : undefined;
}

export type LlmErrorKind =
  | "unconfigured"
  | "unreachable"
  | "timeout"
  | "http"
  | "bad_json"
  /** The server answered, and the answer is a failure (38e): an `error`, or no answer. */
  | "model"
  /**
   * 62b: the GPU had no room for the model, read before it loaded
   * (`checkGpuFit`): nothing was asked — a `GpuFullError`. 63e: also the
   * transcription lane running (nothing loaded), and a load that did not
   * land wholly on the GPU (unloaded again, nothing asked).
   */
  | "gpu_full";

/** Every failure of a model call, by kind; the message is for people. */
export class LlmError extends Error {
  /** A timeout's placement reading, when one was taken (D6, 37b). */
  gpu?: number;
  /**
   * The model's runner failed (38-Te5): an `error` from the server, or an
   * empty `done: false` answer. Ollama keeps such a runner broken until the
   * model is unloaded, so `chat()` unloads it before this is reported.
   */
  runnerFailed?: boolean;
  /** An HTTP failure's `retry-after`, as `retryDelayMs` reads it (44a's local retry). */
  retryAfterMs?: number;

  constructor(
    readonly kind: LlmErrorKind,
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "LlmError";
  }
}

/**
 * 62b: a local model the GPU has no room for, refused before it loaded
 * (`checkGpuFit`, in `onGpuLine`) — never a load spilled onto the CPU at
 * ~1 tok/s, nor a wait for the call's timeout. Under Auto, `chat()` reads
 * with Claude instead where the job's choice allows it
 * (`ChosenModel.gpuFull`); under Local the message says why: "GPU has
 * 1.2 GB free, qwen3.5:9b needs ~7.8 GB".
 *
 * 63e: the same refusal for two more readings (`fit.lane`, `fit.spill`):
 * the transcription lane is running — nothing is loaded beside it, whatever
 * the free VRAM says — and a load that passed the check but did not land
 * wholly on the GPU, which is unloaded again before anything is asked.
 */
export class GpuFullError extends LlmError {
  constructor(
    readonly fit: GpuFit,
    message: string = gpuFullMessage(fit),
  ) {
    super("gpu_full", message);
    this.name = "GpuFullError";
  }
}

export const LLM_UNCONFIGURED_MESSAGE =
  "no local model configured (RECIPE_LLM_URL)";

/** A picture sent with the user's message (38e): its bytes and media type. */
export interface ChatImage {
  bytes: Buffer;
  /** `image/jpeg` or `image/png`: the `data:` URL's type (OpenAI), the `media_type` (Claude). */
  type: string;
}

export interface ChatJsonRequest {
  system: string;
  user: string;
  /** The JSON Schema the answer must match (Ollama `format`, OpenAI `response_format`, Claude `output_config.format`). */
  schema: Record<string, unknown>;
  /** The schema's name, for the OpenAI shape. */
  schemaName?: string;
  /**
   * Pictures for a vision model (38e), in order: Ollama's `images` (base64)
   * on the user message, or OpenAI-style `image_url` parts (`data:` URLs).
   */
  images?: ChatImage[];
  /**
   * Unload the model once it has answered (38e): `POST /api/generate
   * {model, keep_alive: 0}` — an `llm.unload` step — after the placement
   * reading, still holding the `gpu` slot, so the next call's model never
   * shares the GPU with this one. Ollama only.
   */
  unload?: boolean;
  /**
   * Unload the model when this call fails (38e): a transcription's vision
   * model is not wanted after a failed page, cancelled or not. A runner
   * failure (`LlmError.runnerFailed`) unloads whatever this says.
   */
  unloadOnError?: boolean;
  /** Defaults to `llmConfig()`. */
  config?: LlmConfig;
  timeoutMs?: number;
  /**
   * Ollama's `num_ctx`; `LLM_NUM_CTX` when unset. An import picks one from
   * its text (`extractionContext`, 40a). Not sent to an OpenAI-style server
   * or the Claude API, which take none.
   */
  numCtx?: number;
  /**
   * Let a thinking model (qwen3) think before it answers — Ollama's `think`
   * (47i measured it for "Edit with AI"). Off unless asked, as every call
   * since epic 36 has been. Not sent to an OpenAI-style server or Claude.
   */
  think?: boolean;
  /** The caller's abort; default the job's. */
  signal?: AbortSignal;
  /**
   * The job this call runs in (epic 37): its signal (when `signal` is not
   * given) and, from 37b, its tier for the `gpu` queue.
   */
  job?: JobRun;
  /**
   * The job step this call runs in (epic 37): the call hands it its token
   * counts and rates, and — with Ollama, in a job — the model's GPU share
   * (`checkPlacement`, D6).
   */
  step?: StepHandle;
  /**
   * 61a review: the caller counts this call itself — a curator run's own
   * plan, judge and classify calls land in the run's `usage` — so a Claude
   * call leaves the job's `meta.claude` total alone, and the run's cost is
   * never counted twice. An import inside the run passes nothing and counts
   * on `meta.claude` as any import does.
   */
  countedByRun?: boolean;
}

/**
 * A call whose answer is free text (38e, `chatText`): no schema. A
 * transcription is text, and JSON mode would have the model escape every
 * line of it inside one string.
 */
export type ChatTextRequest = Omit<ChatJsonRequest, "schema" | "schemaName">;

/** Either kind of call, as the transport sees it. */
type ChatRequest = ChatTextRequest &
  Partial<Pick<ChatJsonRequest, "schema" | "schemaName">>;

export interface ChatJsonResult {
  /** The parsed answer: still unchecked against the schema. */
  data: unknown;
  model: string;
  /** The API that answered (39a): a warning names the Claude API by it. */
  api?: LlmApi;
  /** Wall time of the call. */
  durationMs: number;
  /** Token counts, when the server reports them. */
  promptTokens?: number;
  outputTokens?: number;
  /** Ollama only: time spent loading the model, a cold start. */
  loadMs?: number;
  /** Ollama only: time spent reading the prompt, and writing the answer. */
  promptEvalMs?: number;
  evalMs?: number;
  /**
   * 63e: why the server stopped writing, where it says — Ollama's
   * `done_reason`, an OpenAI-style `finish_reason`. `length` is an answer
   * cut at the context or token limit.
   */
  doneReason?: string;
}

/** The chat endpoint of a local style: Ollama's `/api/chat`, else `/v1/chat/completions`. */
export function endpoint(config: LlmConfig): string {
  const url = config.url.replace(/\/+$/, "");
  if (config.api === "ollama") return `${url}/api/chat`;
  return /\/v1$/.test(url)
    ? `${url}/chat/completions`
    : `${url}/v1/chat/completions`;
}

/**
 * A request as the server takes it. `schema` undefined is `chatText`'s
 * free answer (38e): no `format` / `response_format` at all.
 */
/**
 * 50b (Tb1): Node's `fetch` stops waiting for a response's headers after
 * 300 s (undici's `headersTimeout`) and says only "fetch failed". A call
 * allowed longer than this asks Ollama to stream, so the headers come at
 * once; the chunks are put back together as one answer (`joinStream`).
 */
export const STREAM_AFTER_MS = 240_000;

function streams(request: ChatRequest, config: LlmConfig): boolean {
  return (
    config.api === "ollama" &&
    (request.timeoutMs ?? LLM_TIMEOUT_MS) > STREAM_AFTER_MS
  );
}

/**
 * Ollama's streamed chat (NDJSON) as the one body a non-streamed call
 * answers: the last chunk's counts, and every chunk's content and
 * thinking joined.
 */
export function joinStream(text: string): Record<string, unknown> {
  let content = "";
  let thinking = "";
  let last: Record<string, unknown> = {};
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    const chunk = JSON.parse(line) as Record<string, unknown>;
    const message = chunk.message as
      { content?: unknown; thinking?: unknown } | undefined;
    if (typeof message?.content === "string") content += message.content;
    if (typeof message?.thinking === "string") thinking += message.thinking;
    last = chunk;
  }
  return {
    ...last,
    message: {
      role: "assistant",
      content,
      ...(thinking ? { thinking } : {}),
    },
  };
}

function requestBody(request: ChatRequest, config: LlmConfig) {
  const images = request.images ?? [];
  if (config.api === "ollama") {
    return {
      model: config.model,
      messages: [
        { role: "system", content: request.system },
        {
          role: "user",
          content: request.user,
          ...(images.length > 0
            ? { images: images.map((image) => image.bytes.toString("base64")) }
            : {}),
        },
      ],
      ...(request.schema ? { format: request.schema } : {}),
      stream: streams(request, config),
      think: request.think === true,
      keep_alive: LLM_KEEP_ALIVE,
      options: { num_ctx: sentNumCtx(request), temperature: 0 },
    };
  }
  return {
    model: config.model,
    messages: [
      { role: "system", content: request.system },
      {
        role: "user",
        content:
          images.length > 0
            ? [
                { type: "text", text: request.user },
                ...images.map((image) => ({
                  type: "image_url",
                  image_url: {
                    url: `data:${image.type};base64,${image.bytes.toString("base64")}`,
                  },
                })),
              ]
            : request.user,
      },
    ],
    temperature: 0,
    ...(request.schema
      ? {
          response_format: {
            type: "json_schema",
            json_schema: {
              name: request.schemaName ?? "answer",
              schema: request.schema,
            },
          },
        }
      : {}),
  };
}

/** How much of an answer that is not JSON its error quotes. */
export const JSON_EXCERPT_CHARS = 120;

/**
 * The answer's text as JSON. A thinking model served without `think: false`
 * may lead with a `<think>…</think>` block, and some servers wrap the object
 * in a code fence: both are stripped first.
 */
export function parseJsonAnswer(
  content: string,
  /** Who answered, for the message (`modelLabel`'s noun). */
  who = "the local model",
): unknown {
  const text = content
    .replace(/^\s*<think>[\s\S]*?<\/think>/, "")
    .trim()
    .replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/, "$1");
  try {
    return JSON.parse(text);
  } catch {
    throw new LlmError(
      "bad_json",
      `${who}'s answer is not JSON: ${text.slice(0, JSON_EXCERPT_CHARS)}${
        text.length > JSON_EXCERPT_CHARS
          ? `… (the first ${JSON_EXCERPT_CHARS} of ${text.length} characters)`
          : ""
      }`,
    );
  }
}

function nanosToMs(value: unknown): number | undefined {
  return typeof value === "number" ? Math.round(value / 1e6) : undefined;
}

function count(value: unknown): number | undefined {
  return typeof value === "number" ? value : undefined;
}

/** What the response says, by API shape (token counts and Ollama's timings shared with `chatTools`). */
export function readResponse(
  body: Record<string, unknown>,
  api: LlmApi,
): Omit<ChatJsonResult, "durationMs" | "model"> & { content: unknown } {
  if (api === "ollama") {
    const message = body.message as { content?: unknown } | undefined;
    return {
      content: message?.content,
      promptTokens: count(body.prompt_eval_count),
      outputTokens: count(body.eval_count),
      loadMs: nanosToMs(body.load_duration),
      promptEvalMs: nanosToMs(body.prompt_eval_duration),
      evalMs: nanosToMs(body.eval_duration),
      ...(typeof body.done_reason === "string"
        ? { doneReason: body.done_reason }
        : {}),
      data: undefined,
    };
  }
  const choices = body.choices as
    { message?: { content?: unknown }; finish_reason?: unknown }[] | undefined;
  const usage = body.usage as
    { prompt_tokens?: unknown; completion_tokens?: unknown } | undefined;
  return {
    content: choices?.[0]?.message?.content,
    promptTokens: count(usage?.prompt_tokens),
    outputTokens: count(usage?.completion_tokens),
    ...(typeof choices?.[0]?.finish_reason === "string"
      ? { doneReason: choices[0].finish_reason }
      : {}),
    data: undefined,
  };
}

function isTimeout(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === "TimeoutError" ||
      (error.name === "AbortError" &&
        (error.cause as Error | undefined)?.name === "TimeoutError"))
  );
}

/**
 * One chat call whose answer must match `schema`, parsed.
 *
 * Throws `LlmError`: `unconfigured` (no `RECIPE_LLM_URL`), `unreachable` (no
 * server answered), `timeout` (`LLM_TIMEOUT_MS`, model load included),
 * `http` (a non-2xx answer — a model that isn't pulled is a 404), `bad_json`.
 *
 * **The `gpu` queue (37b, D4).** Every call holds the machine's one `gpu`
 * slot, in its job's tier (`interactive` outside a job), so the editor, the
 * CLI and the MCP server never ask the model at once; a wait is a
 * `queue.wait` step, and the caller's signal ends it. A call made while its
 * caller already holds `gpu` passes through (`withResource`).
 *
 * **D6's reload (36-T58, automated).** When this call's grant ran the
 * acquire hook and the model is still partly on the CPU afterwards — the
 * placement check, after the answer or after a timeout — Ollama is told to
 * unload it (`POST /api/generate {model, keep_alive: 0}`, an `llm.reload`
 * step) and the call is made once more, now that the GPU is free. Once:
 * never a loop. The first reading is not surfaced; the retry's is.
 */
export async function chatJson(
  request: ChatJsonRequest,
): Promise<ChatJsonResult> {
  /* 62b: `used` is who answered — Claude when Auto's local model found
   * the GPU full (`chat()`), else the request's config. */
  const { content, used, ...result } = await chat(request);
  let data: unknown;
  try {
    data = parseJsonAnswer(
      content,
      used.api === "anthropic" ? modelLabel(used) : undefined,
    );
  } catch (error) {
    /* 63e: an answer the server cut at its limit is not "not JSON" — say
     * what happened, with the numbers there are. */
    if (used.api !== "anthropic" && result.doneReason === "length") {
      throw new LlmError(
        "model",
        `the local model ${used.model}'s answer was cut off at its limit (done_reason: length) after ${answerNumbers(result, content)} — the JSON never finished${
          used.api === "ollama" ? `; num_ctx was ${sentNumCtx(request)}` : ""
        }`,
      );
    }
    throw error;
  }
  return { ...result, api: used.api, data };
}

/** "184 tokens, 560 characters in 146 s": what an answer came to. */
function answerNumbers(
  stats: { outputTokens?: number; durationMs: number },
  content: string,
): string {
  return `${stats.outputTokens !== undefined ? `${stats.outputTokens} tokens, ` : ""}${content.length} characters in ${Math.round(stats.durationMs / 1000)} s`;
}

/** What `chatText` answers: `chatJson`'s numbers, and the answer as text. */
export interface ChatTextResult extends Omit<ChatJsonResult, "data"> {
  /** The answer, a leading `<think>` block and outer whitespace removed. */
  text: string;
}

/**
 * `chatJson` without a schema (38e, De2): the answer is free text — a
 * vision model's transcription of a photo. The same transport, `gpu` slot,
 * D6 reload and placement check; `images` and `unload` as `chatJson` takes
 * them. Throws `LlmError` as `chatJson` does (`bad_json` only for a reply
 * that is not a JSON object, or carries no message).
 */
export async function chatText(
  request: ChatTextRequest,
): Promise<ChatTextResult> {
  const { content, used, ...result } = await chat(request);
  return {
    ...result,
    api: used.api,
    text: content.replace(/^\s*<think>[\s\S]*?<\/think>/, "").trim(),
  };
}

/**
 * One call, either kind: the queue, D6's reload, and `unload`. Answers
 * `used`, the config that answered (62b: Claude, when Auto's local model
 * found the GPU full).
 */
async function chat(
  request: ChatRequest,
): Promise<
  Omit<ChatJsonResult, "data"> & { content: string; used: LlmConfig }
> {
  const config = request.config ?? llmConfig();
  if (!config) throw new LlmError("unconfigured", llmUnconfiguredMessage());
  const job = jobContext(request.job);
  const signal = request.signal ?? job.signal;
  /* 38g (Dg3): a hosted API holds no `gpu` slot, and has no placement to
   * read nor a model to unload or reload. */
  if (config.api === "anthropic") {
    assertSecureClaude(config);
    return { ...(await callClaude(request, config, signal)), used: config };
  }
  /* 62b: this job's Auto already found the GPU full and took Claude —
   * every later local call of it reads with Claude, not one check each. */
  const instead = gpuFullClaude();
  if (instead) {
    assertSecureClaude(instead);
    return { ...(await callClaude(request, instead, signal)), used: instead };
  }
  try {
    return {
      ...(await onGpuLine(
        config,
        {
          job,
          signal,
          step: request.step,
          unload: request.unload,
          unloadOnError: request.unloadOnError,
          numCtx: config.api === "ollama" ? sentNumCtx(request) : undefined,
        },
        (surface, guarded) =>
          callModel(request, config, guarded ?? signal, surface),
      )),
      used: config,
    };
  } catch (error) {
    if (!(error instanceof GpuFullError)) throw error;
    /* 62b: Auto switched the job to Claude on the GPU line (`switchToClaude`,
     * still holding the slot) — this call, and the job's calls that were
     * waiting beside it, read with Claude. Local, or Auto with no Claude,
     * keeps the refusal. */
    const claude = gpuFullClaude();
    if (!claude) throw error;
    assertSecureClaude(claude);
    return { ...(await callClaude(request, claude, signal)), used: claude };
  }
}

/** 62b: the Claude this job's Auto switched to when the GPU was full, if it did. */
export function gpuFullClaude(): LlmConfig | undefined {
  const chosen = chosenModel();
  return chosen?.switched && chosen.use === "claude"
    ? chosen.config
    : undefined;
}

/** 62b: the reading that switched this job to Claude, if it switched. */
function switchedFit(): GpuFit | undefined {
  const chosen = chosenModel();
  return chosen?.switched && chosen.use === "claude"
    ? chosen.switched.fit
    : undefined;
}

/**
 * 62b review: aborted when this job's Auto switches to Claude, so the
 * job's other calls stop waiting on the `gpu` line at once. Only for an
 * Auto choice of the local model with a Claude to switch to.
 */
function switchWaitSignal(): AbortSignal | undefined {
  const chosen = chosenModel();
  if (chosen?.use !== "local" || !chosen.gpuFull?.claude) return undefined;
  return (chosen.gpuFull.onSwitch ??= new AbortController()).signal;
}

/**
 * 62b: the GPU had no room for Auto's local model (`error`), so the job
 * re-decides — once, while the refused call still holds the `gpu` slot —
 * to Claude: its `ChosenModel` becomes Claude (every later call and
 * `importLlmConfig` read with it), its calls waiting on the line stop
 * waiting, a second `model.choose` step says why, and the job's result
 * says so too. Answers the error to throw: `error` itself where the choice
 * was not Auto's local model (Local, or no job choice) and where the job
 * switched (`chat()` then reads with Claude), or one ending "…, and there
 * is no Claude API key here to read with instead" where Auto has no Claude.
 */
export async function switchToClaude(
  error: GpuFullError,
  run?: JobRun,
): Promise<GpuFullError> {
  const chosen = chosenModel();
  /* A concurrent call of the same job switched first. */
  if (chosen?.switched) return error;
  const auto = chosen?.use === "local" ? chosen.gpuFull : undefined;
  if (!chosen || !auto) return error;
  if (!auto.claude) {
    return new GpuFullError(
      error.fit,
      `${error.message}, and ${auto.noClaudeWhy ?? "there is no Claude API key here"} to read with instead`,
    );
  }
  const claude = auto.claude;
  const reason = cappedReason(`${error.message} — reading with Claude`);
  chosen.use = "claude";
  chosen.config = claude;
  chosen.reason = reason;
  chosen.switched = { from: error.fit.model, reason, fit: error.fit };
  auto.onSwitch?.abort(
    new Error("the job switched to Claude: the GPU has no room"),
  );
  const { log } = jobContext(run ?? auto.job);
  await log.step(
    "model.choose",
    {
      ...(auto.task ? { task: auto.task } : {}),
      choice: "auto",
      again: true,
    },
    async (step) => {
      step.set({
        use: "claude",
        model: claude.model,
        why: "gpu-full",
        reason,
        free: error.fit.freeBytes,
        needed: error.fit.neededBytes,
        others: error.fit.othersBytes,
        /* 63e: which reading it was, beside 62b's numbers. */
        ...(error.fit.lane ? { lane: error.fit.lane } : {}),
        ...(error.fit.spill ? { gpu: error.fit.spill.gpuPercent } : {}),
      });
    },
  );
  log.surface(
    `${error.message} — read with Claude (${claude.model}) instead`,
    GPU_FULL_WARNING_KIND,
  );
  return error;
}

/** The kind 62b's switch to Claude is surfaced under: one per job. */
export const GPU_FULL_WARNING_KIND = "llm.gpu-full";

/** The step log keeps strings to 200 characters (37-D2): stay under. */
function cappedReason(text: string): string {
  return text.length > 190 ? `${text.slice(0, 189)}…` : text;
}

/**
 * A local model call on the machine's `gpu` line (37b), with D6's reload
 * and 38e's unload — `chat()`'s machinery, shared with `chatTools` (44a).
 * `call` makes one request; `surface` is whether its placement reading is
 * the one to surface (false when a reload may follow). It answers the
 * request's result and, in a job, the model's GPU share.
 */
export async function onGpuLine<T>(
  config: LlmConfig,
  {
    job,
    signal,
    step,
    unload,
    unloadOnError,
    numCtx,
    fitProbes,
  }: {
    job: ReturnType<typeof jobContext>;
    signal: AbortSignal | undefined;
    step?: StepHandle;
    unload?: boolean;
    unloadOnError?: boolean;
    /** The context the call asks for: the size a load of it was last seen at (62b). */
    numCtx?: number;
    /** 62b's probes, for a test; default the card and Ollama's own answers. */
    fitProbes?: GpuFitProbes;
  },
  /**
   * One request. `guarded` (63e) is the signal to make it under: the
   * caller's, and the lane watch's — it aborts when the transcription lane
   * starts mid-call.
   */
  call: (
    surface: boolean,
    guarded?: AbortSignal,
  ) => Promise<{ result: T; gpu?: number }>,
): Promise<T> {
  /* 58h (Dh2): a curator run on the Claude API never loads a local model —
   * the imports it starts read with its Claude or with none
   * (`importConfigIn`); this refuses any other path before the queue. */
  if (config.api !== "anthropic" && localModelBarred()) {
    throw new LlmError("unconfigured", CLAUDE_RUN_NO_LOCAL_MODEL);
  }
  /* 40a (Da5): Ollama behind its `/v1` runs none of the native machinery. */
  if (config.api === "openai" && step?.log.live) {
    await warnOllamaBehindV1(config, step.log, signal);
  }
  /* 62b review: this job's Auto already switched to Claude — no wait on
   * the line at all; `chat()` reads with Claude. */
  const already = switchedFit();
  if (already) throw new GpuFullError(already);
  /* …and a switch while this call waits ends its wait. */
  const switchWait = switchWaitSignal();
  const waitSignal =
    switchWait && signal
      ? AbortSignal.any([signal, switchWait])
      : (switchWait ?? signal);
  let granted = false;
  try {
    return await withResource(
      "gpu",
      { ...job, ...(waitSignal ? { signal: waitSignal } : {}) },
      async (grant) => {
        granted = true;
        /* 62b review: the job switched while this call waited its turn —
         * no look, no load. */
        const switched = switchedFit();
        if (switched) throw new GpuFullError(switched);
        /*
         * 62b: before the first call loads anything, does the model fit? Read
         * here, holding `gpu`, so no call of ours loads beside it between the
         * look and the load. A refusal asks nothing, so nothing is unloaded;
         * under Auto the job switches to Claude before the slot is let go.
         */
        const probes = fitProbes ?? DEFAULT_FIT_PROBES;
        const here = config.api !== "anthropic" && thisMachine(config.url);
        const ollamaHere = here && config.api === "ollama";
        /* 63e review: nothing of ours is left loaded beside the lane —
         * refused before, seen during or after the load, or mid-call. */
        const refuseForLane = async (laneFit: GpuFit): Promise<never> => {
          if (ollamaHere) {
            await unloadOurs(config, {
              log: job.log,
              step,
              reason: "the lane is running",
              probes,
            });
          }
          throw await switchToClaude(new GpuFullError(laneFit), job);
        };
        /*
         * 65d (Roger's e61-a04, "pause transcription as before"): the grant
         * has already run a configured GPU acquire hook (`gpuGranted`, at
         * the first grant of a spell) — so the lane look below sees what the
         * hook left. A lane it paused is stopped and lets the call through;
         * one still running is refused. With no hook, the guard stands.
         * `gpuSpill.test.ts` pins both orders.
         */
        const fit = await checkGpuFit(config, {
          ...(numCtx !== undefined ? { numCtx } : {}),
          ...(fitProbes ? { probes: fitProbes } : {}),
          signal,
        });
        noteGpuFit(job.log, config, fit);
        if (fit.verdict === "lane") await refuseForLane(fit.fit);
        /* 63e review: a model of ours sitting partly on the CPU beside
         * another program is not used as it is, nor left there. */
        if (fit.verdict !== "skip" && fit.unloadFirst) {
          await unloadConfirmed(config, {
            log: job.log,
            step,
            reason: "spilled",
            probes,
          });
        }
        if (fit.verdict === "full") {
          throw await switchToClaude(new GpuFullError(fit.fit), job);
        }
        /*
         * 63e: the look and the load are not one moment — another program
         * can take VRAM in between (F11: 7.5 GB free at the look, 91% on
         * the GPU after it, 2.4 tok/s, then the driver gave out). So the
         * model is loaded first, with nothing asked, and where it landed is
         * read: not wholly on the GPU means it is unloaded again and the
         * call is refused as a full GPU is — Auto reads with Claude, Local
         * says the numbers. Db2's desktop case still runs as it did.
         */
        if (
          (fit.verdict === "fits" || fit.verdict === "desktop") &&
          numCtx !== undefined
        ) {
          /* Review: a spill is remembered a while, so a job of many calls
           * does not load, spill and unload once per call. */
          const recent = recentSpill(config.model, numCtx);
          if (recent) {
            job.log.warn("llm.gpu-check", gpuFullMessage(recent));
            throw await switchToClaude(new GpuFullError(recent), job);
          }
          let spilled: GpuFit | undefined;
          try {
            spilled = await loadThenPlace(config, fit, {
              numCtx,
              signal,
              log: job.log,
              probes,
            });
          } catch (error) {
            /* Review: a cancel (or anything else) during the load never
             * leaves a half-placed model behind. */
            await unloadConfirmed(config, {
              log: job.log,
              step,
              reason: signal?.aborted ? "cancelled" : "failed",
              probes,
            });
            throw error;
          }
          if (spilled) {
            rememberSpill(config.model, numCtx, spilled);
            await unloadConfirmed(config, {
              log: job.log,
              step,
              reason: "spilled",
              probes,
            });
            throw await switchToClaude(new GpuFullError(spilled), job);
          }
        }
        /* Review: the load took a while (F11: 35 s) — the lane again. */
        if (here) {
          const lane = await readLane(probes);
          if (lane.running) {
            await refuseForLane({
              ...(fit.verdict === "skip" ? unreadFit(config, numCtx) : fit.fit),
              lane: lane.running,
            });
          }
        }
        /* …and for as long as the call runs: on sight it is aborted. */
        const watched = (surface: boolean) =>
          here
            ? underLaneWatch(signal, probes, (guarded) =>
                call(surface, guarded),
              )
            : call(surface, signal);
        const reloadable =
          grant.hookRan && config.api === "ollama" && !!step?.log.live;
        /* Why the model is unloaded at the end, if it is. */
        let unloadReason: string | undefined = unload ? "done" : undefined;
        try {
          let reading: number;
          try {
            const first = await watched(!reloadable);
            if (!reloadable || first.gpu === undefined || first.gpu >= 100) {
              return first.result;
            }
            reading = first.gpu;
          } catch (error) {
            if (
              !reloadable ||
              !(error instanceof LlmError) ||
              error.kind !== "timeout" ||
              error.gpu === undefined ||
              error.gpu >= 100
            ) {
              throw error;
            }
            reading = error.gpu;
          }
          await reloadModel(config, step!, reading, signal);
          return (await watched(true)).result;
        } catch (error) {
          if (error instanceof LaneSeen) {
            job.log.warn(
              "llm.gpu-check",
              `the transcription lane started (${error.lane}) while ${config.model} was answering — the call was stopped`,
              { lane: error.lane },
            );
            return await refuseForLane({
              ...unreadFit(config, numCtx),
              lane: error.lane,
              during: true,
            });
          }
          if (error instanceof LlmError && error.runnerFailed) {
            unloadReason = "runner failed";
          } else if (unload || unloadOnError) {
            unloadReason = signal?.aborted ? "cancelled" : "failed";
          }
          throw error;
        } finally {
          /*
           * 38e: still holding `gpu`, so no other call's model loads beside
           * it — after a cancel too (the unload has its own timeout), and
           * after a runner failure, which Ollama keeps broken until the model
           * is unloaded (38-Te5). Ollama only: an OpenAI-style server is never
           * unloaded (38-Te7).
           */
          if (unloadReason && config.api === "ollama") {
            await unloadModel(config, step, unloadReason);
          }
          /* 63e review: the model stays loaded for `LLM_KEEP_ALIVE` with
           * nobody looking — watch the lane for as long as it does. */
          if (ollamaHere && laneWatchOn()) watchLoadedModels(config);
        }
      },
    );
  } catch (error) {
    /* 62b review: the wait ended because the job switched to Claude, not
     * because it was cancelled. */
    const switched = switchedFit();
    if (!granted && switched && switchWait?.aborted && !signal?.aborted) {
      throw new GpuFullError(switched);
    }
    throw error;
  }
}

/** How long `unload`'s request may take. */
export const UNLOAD_TIMEOUT_MS = 30_000;

/**
 * Unload a model now (38e): `POST /api/generate {model, keep_alive: 0}`,
 * the request `ollama stop` makes. An `llm.unload` step in a job; a failure
 * is the step's, never the call's — the next model's load evicts it anyway,
 * only later.
 */
export async function unloadModel(
  config: LlmConfig,
  step?: StepHandle,
  /** Why (the step's `reason`): "done", "failed", "cancelled", "runner failed". */
  reason?: string,
  /** 63e: the log to write the step to when the call has no step of its own. */
  onLog?: JobLog,
): Promise<void> {
  const run = async (unload?: StepHandle) => {
    try {
      const response = await fetch(`${config.url}/api/generate`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ model: config.model, keep_alive: 0 }),
        signal: AbortSignal.timeout(UNLOAD_TIMEOUT_MS),
      });
      unload?.set({ status: response.status });
      if (!response.ok)
        unload?.fail(`/api/generate answered ${response.status}`);
    } catch (error) {
      unload?.fail(
        `could not unload the model: ${(error as Error)?.message ?? error}`,
      );
    }
  };
  const log = step?.log ?? onLog;
  if (!log) return run();
  await log.step(
    "llm.unload",
    { model: config.model, ...(reason ? { reason } : {}) },
    run,
  );
}

/** The kind an unload that did not take is surfaced under. */
export const UNLOAD_WARNING_KIND = "llm.unload";

/** Whether `/api/ps`'s list names `model`. */
function lists(loaded: LoadedModel[] | undefined, model: string): boolean {
  return !!loaded?.some(
    (entry) =>
      sameOllamaModel(entry.name, model) || sameOllamaModel(entry.model, model),
  );
}

/**
 * 63e review: unload `config`'s model and read `/api/ps` again — true when
 * it is gone (or was never listed), false when Ollama still lists it,
 * which is said in the log and the job's result. Never throws.
 */
export async function unloadConfirmed(
  config: LlmConfig,
  {
    log,
    step,
    reason,
    probes = DEFAULT_FIT_PROBES,
  }: {
    log?: JobLog;
    step?: StepHandle;
    reason?: string;
    probes?: GpuFitProbes;
  } = {},
): Promise<boolean> {
  if (config.api !== "ollama") return true;
  await unloadModel(config, step, reason, log);
  const after = await probes.loaded(config).catch(() => undefined);
  if (!lists(after, config.model)) return true;
  const told = step?.log ?? log;
  told?.warn(
    "llm.unload",
    `${config.model} is still loaded after the unload request — run "ollama stop ${config.model}"`,
    { model: config.model },
  );
  told?.surface(
    `local model ${config.model} could not be unloaded — run "ollama stop ${config.model}" so it is not left on the GPU`,
    UNLOAD_WARNING_KIND,
  );
  return false;
}

/**
 * 63e review: unload every model this machine's Ollama has loaded — ours,
 * whichever job loaded them — because the transcription lane holds the
 * GPU. Answers the names unloaded. Never throws.
 */
export async function unloadOurs(
  config: LlmConfig,
  {
    log,
    step,
    reason,
    probes = DEFAULT_FIT_PROBES,
  }: {
    log?: JobLog;
    step?: StepHandle;
    reason?: string;
    probes?: GpuFitProbes;
  } = {},
): Promise<string[]> {
  if (config.api !== "ollama") return [];
  const loaded = await probes.loaded(config).catch(() => undefined);
  const names = [
    ...new Set(
      (loaded ?? [])
        .map((entry) => entry.name ?? entry.model)
        .filter((name): name is string => !!name),
    ),
  ];
  for (const name of names) {
    await unloadConfirmed(
      { ...config, model: name },
      { log, step, reason, probes },
    );
  }
  return names;
}

/* ------------------------------------------------------------------ */
/* The lane, while a model of ours is loaded (63e review)               */
/* ------------------------------------------------------------------ */

/** How often the lane is looked for while a call runs, or a model stays loaded. */
export const LANE_POLL_MS = 3_000;

/** `RECIPE_GPU_LANE_POLL_MS`, else `LANE_POLL_MS` (the tests make it short). */
function lanePollMs(): number {
  const set = Number(process.env.RECIPE_GPU_LANE_POLL_MS);
  return Number.isFinite(set) && set > 0 ? set : LANE_POLL_MS;
}

/** The lane was seen running while a call was in flight (`underLaneWatch`). */
class LaneSeen extends Error {
  constructor(readonly lane: string) {
    super(`the transcription lane started (${lane})`);
    this.name = "LaneSeen";
  }
}

/**
 * Run `work` — one request — looking for the lane every `lanePollMs()`:
 * on sight the request is aborted and `LaneSeen` thrown, for the caller to
 * unload and refuse. The caller's own abort is rethrown as it is.
 */
async function underLaneWatch<T>(
  signal: AbortSignal | undefined,
  probes: GpuFitProbes,
  work: (guarded: AbortSignal) => Promise<T>,
): Promise<T> {
  const stop = new AbortController();
  let seen: string | undefined;
  let looking = false;
  const timer = setInterval(() => {
    if (looking || seen) return;
    looking = true;
    void readLane(probes)
      .then((lane) => {
        if (lane.running && !seen) {
          seen = lane.running;
          stop.abort(new LaneSeen(seen));
        }
      })
      .finally(() => {
        looking = false;
      });
  }, lanePollMs());
  timer.unref?.();
  try {
    return await work(
      signal ? AbortSignal.any([signal, stop.signal]) : stop.signal,
    );
  } catch (error) {
    if (seen && !signal?.aborted) throw new LaneSeen(seen);
    throw error;
  } finally {
    clearInterval(timer);
  }
}

/** `RECIPE_GPU_LANE_WATCH=0` turns the after-call watcher off (the unit tests do). */
function laneWatchOn(): boolean {
  return process.env.RECIPE_GPU_LANE_WATCH !== "0";
}

interface LaneWatchGlobal {
  __discontentLaneWatch?: Map<string, () => void>;
}

function laneWatches(): Map<string, () => void> {
  return ((globalThis as LaneWatchGlobal).__discontentLaneWatch ??= new Map());
}

/**
 * 63e review (F11): a model stays loaded for `LLM_KEEP_ALIVE` after its
 * call — ~6 GB that nothing looks at. While this machine's Ollama lists a
 * model, look for the lane every `intervalMs`; when it holds the GPU
 * (running, or paused: it keeps its VRAM) unload every listed model, and
 * stop once nothing is listed (or `/api/ps` stops answering). One watch
 * per server; the timer is unref'd, so a CLI one-shot ends with its call.
 * Answers a function that stops it. Never starts, stops or signals
 * another process.
 */
export function watchLoadedModels(
  config: LlmConfig,
  {
    intervalMs = lanePollMs(),
    probes = DEFAULT_FIT_PROBES,
    onUnload,
  }: {
    intervalMs?: number;
    probes?: GpuFitProbes;
    /** Told what was unloaded, and for which lane process (a test; the console otherwise). */
    onUnload?: (names: string[], lane: string) => void;
  } = {},
): () => void {
  if (config.api !== "ollama") return () => {};
  const key = config.url;
  const running = laneWatches().get(key);
  if (running) return running;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  const stop = () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    if (laneWatches().get(key) === stop) laneWatches().delete(key);
  };
  const tick = async () => {
    if (stopped) return;
    try {
      const loaded = await probes.loaded(config).catch(() => undefined);
      if (!loaded || loaded.length === 0) return stop();
      const holder = laneHolds(await readLane(probes));
      if (holder) {
        const names = await unloadOurs(config, {
          reason: "the lane is running",
          probes,
        });
        if (onUnload) onUnload(names, holder);
        else if (names.length > 0) {
          console.warn(
            `[llm] the transcription lane holds the GPU (${holder}) — unloaded ${names.join(", ")}`,
          );
        }
      }
    } catch {
      /* A watch never fails anything: look again. */
    }
    if (!stopped) {
      timer = setTimeout(() => void tick(), intervalMs);
      timer.unref?.();
    }
  };
  laneWatches().set(key, stop);
  timer = setTimeout(() => void tick(), intervalMs);
  timer.unref?.();
  return stop;
}

/* ------------------------------------------------------------------ */
/* A spill, remembered a while (63e review)                             */
/* ------------------------------------------------------------------ */

/** How long a load that spilled is not tried again at the same context. */
export const SPILL_REFUSAL_MS = 60_000;

interface SpillGlobal {
  __discontentSpills?: Map<string, { at: number; fit: GpuFit }>;
}

function spills(): Map<string, { at: number; fit: GpuFit }> {
  return ((globalThis as SpillGlobal).__discontentSpills ??= new Map());
}

function rememberSpill(model: string, numCtx: number, fit: GpuFit): void {
  spills().set(`${ollamaModelKey(model)}@${numCtx}`, { at: Date.now(), fit });
}

/** The spill of `model` at `numCtx` in the last `SPILL_REFUSAL_MS`, with how long ago. */
function recentSpill(model: string, numCtx: number): GpuFit | undefined {
  const key = `${ollamaModelKey(model)}@${numCtx}`;
  const seen = spills().get(key);
  if (!seen) return undefined;
  const ago = Date.now() - seen.at;
  if (ago >= SPILL_REFUSAL_MS) {
    spills().delete(key);
    return undefined;
  }
  return { ...seen.fit, agoMs: ago };
}

/** One request to the model server, and — in a job — where the model sat. */
async function callModel(
  request: ChatRequest,
  config: LlmConfig,
  callerSignal: AbortSignal | undefined,
  surface: boolean,
): Promise<{
  result: Omit<ChatJsonResult, "data"> & { content: string };
  gpu?: number;
}> {
  const started = Date.now();
  const numCtx = sentNumCtx(request);
  const body = await postLocal(
    config,
    JSON.stringify(requestBody(request, config)),
    {
      timeoutMs: request.timeoutMs ?? LLM_TIMEOUT_MS,
      signal: callerSignal,
      step: request.step,
      numCtx,
      surface,
    },
  );
  const { content, data: _unparsed, ...stats } = readResponse(body, config.api);
  void _unparsed;
  const durationMs = Date.now() - started;
  const gpu = await recordLocalCall(
    config,
    request.step,
    { ...stats, durationMs, model: config.model },
    { numCtx, surface },
  );
  if (typeof content !== "string") {
    throw new LlmError(
      "bad_json",
      "the local model's response carries no message content",
    );
  }
  return {
    result: {
      ...stats,
      content,
      model: config.model,
      durationMs,
    },
    ...(gpu !== undefined ? { gpu } : {}),
  };
}

/**
 * A local call's numbers on its step (epic 37, 40a) — the token counts,
 * the context asked for, the full-context warning — and, for Ollama in a
 * job, where the model sat (`checkPlacement`). Shared with `chatTools`.
 */
export async function recordLocalCall(
  config: LlmConfig,
  step: StepHandle | undefined,
  stats: Omit<ChatJsonResult, "data">,
  { numCtx, surface }: { numCtx: number; surface: boolean },
): Promise<number | undefined> {
  if (!step) return undefined;
  step.set({
    ...callStats(stats),
    /* 40a: the context this call asked for, beside its numbers. */
    ...(config.api === "ollama" ? { numCtx } : {}),
  });
  if (config.api !== "ollama") return undefined;
  warnFullContext(step.log, config, stats, numCtx);
  return step.log.live
    ? checkPlacement(config, step, { surface, numCtx })
    : undefined;
}

/**
 * One request to a local model server (Ollama or OpenAI-style): the parsed
 * body, or an `LlmError` — `http` (Ollama's runner failure marked, 38-Te5),
 * `timeout` (with the placement reading in a job, 36-T58), `bad_json`,
 * `unreachable`, or a failure answered as a body. The caller's own abort is
 * rethrown as it is. Shared with `chatTools` (44a).
 */
export async function postLocal(
  config: LlmConfig,
  payload: string,
  options: PostLocalOptions & {
    /**
     * 44a: one retry after a 429/529/5xx, as Dg5's for Claude — for an
     * OpenAI-style server only (a hosted one rate-limits; llama.cpp answers
     * 503 while it loads). Never for Ollama, whose 5xx is a runner failure
     * to unload (38-Te5), not a reason to ask again. `chatJson` passes none.
     */
    retry?: boolean;
  },
): Promise<Record<string, unknown>> {
  try {
    return await postLocalOnce(config, payload, options);
  } catch (error) {
    if (
      !options.retry ||
      config.api === "ollama" ||
      options.signal?.aborted ||
      !(error instanceof LlmError) ||
      error.kind !== "http" ||
      error.status === undefined ||
      !retryable(error.status)
    ) {
      throw error;
    }
    const waitMs = error.retryAfterMs ?? CLAUDE_RETRY_DEFAULT_MS;
    options.step?.log.info(
      "llm.retry",
      `${modelLabel(config)} answered ${error.status} — asking once more in ${Math.round(waitMs / 1000)} s`,
      { status: error.status, waitMs },
    );
    await pause(waitMs, options.signal);
    return postLocalOnce(config, payload, options);
  }
}

interface PostLocalOptions {
  timeoutMs: number;
  signal: AbortSignal | undefined;
  step?: StepHandle;
  numCtx: number;
  surface: boolean;
}

async function postLocalOnce(
  config: LlmConfig,
  payload: string,
  { timeoutMs, signal: callerSignal, step, numCtx, surface }: PostLocalOptions,
): Promise<Record<string, unknown>> {
  const started = Date.now();
  const timeout = AbortSignal.timeout(timeoutMs);
  const signal = callerSignal
    ? AbortSignal.any([callerSignal, timeout])
    : timeout;
  const placed = !!step?.log.live && config.api === "ollama";

  let response: Response;
  let body: Record<string, unknown>;
  try {
    response = await fetch(endpoint(config), {
      method: "POST",
      headers: requestHeaders(config),
      body: payload,
      signal,
    });
    if (!response.ok) {
      const raw = await response.text().catch(() => "");
      const said = serverError(raw);
      const detail = said ?? raw;
      const failed = new LlmError(
        "http",
        `${modelLabel(config)} answered ${response.status}${detail ? `: ${capped(withoutKey(detail, config))}` : ""}`,
        response.status,
      );
      failed.retryAfterMs = retryDelayMs(response.headers.get("retry-after"));
      /* Ollama answers 500 `{"error": …}` when the model's runner died
       * (38-Te5); a proxy's own 5xx page is not that. */
      if (config.api === "ollama" && response.status >= 500 && said) {
        failed.runnerFailed = true;
      }
      throw failed;
    }
    const parsed: unknown = /ndjson/i.test(
      response.headers.get("content-type") ?? "",
    )
      ? joinStream(await response.text())
      : await response.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new LlmError(
        "bad_json",
        `${modelLabel(config)} sent a response that is not a JSON object`,
      );
    }
    body = parsed as Record<string, unknown>;
  } catch (error) {
    if (error instanceof LlmError) throw error;
    /* The caller's own abort is theirs to report, not our timeout. */
    if (callerSignal?.aborted) throw error;
    if (isTimeout(error) || timeout.aborted) {
      /* A timeout is when a CPU-resident model shows (36-T58): say so. */
      const gpu = placed
        ? await checkPlacement(config, step!, { surface, numCtx })
        : undefined;
      const timedOut = new LlmError(
        "timeout",
        `${modelLabel(config)} did not answer within ${Math.round(timeoutMs / 1000)} s`,
      );
      if (gpu !== undefined) timedOut.gpu = gpu;
      throw timedOut;
    }
    if (error instanceof SyntaxError) {
      throw new LlmError(
        "bad_json",
        `${modelLabel(config)} sent a response that is not JSON`,
      );
    }
    throw new LlmError(
      "unreachable",
      `${modelLabel(config)} is unreachable: ${withoutKey(String((error as Error)?.message ?? error), config)}`,
    );
  }

  /* 38-Te5: a failure answered as a body — never "the model read nothing". */
  const failure = answeredFailure(body, config);
  if (failure) throw failure;
  /* 63e: Ollama answers 200 with what was written so far when its runner
   * stops mid-answer — say that, and where the model sat, not "not JSON". */
  const written = stoppedMidAnswer(body, config);
  if (written !== undefined) {
    const gpu = placed
      ? await checkPlacement(config, step!, { surface, numCtx })
      : undefined;
    throw stoppedError(config, body, {
      written,
      ms: Date.now() - started,
      gpu,
    });
  }
  return body;
}

/**
 * 63e (F11): an Ollama answer that is `done: false` with text in it — the
 * characters written, else undefined. Its non-streamed handler answers 200
 * with the text so far when the runner's stream ends early (F11: the
 * Vulkan device was lost 184 tokens in, with VRAM oversubscribed), and a
 * streamed answer cut short ends the same way (`joinStream`'s last chunk).
 * A finished answer is always `done: true`.
 */
function stoppedMidAnswer(
  body: Record<string, unknown>,
  config: LlmConfig,
): number | undefined {
  if (config.api !== "ollama" || body.done !== false) return undefined;
  const content = (body.message as { content?: unknown } | undefined)?.content;
  return typeof content === "string" && content.trim()
    ? content.length
    : undefined;
}

/** The failure for `stoppedMidAnswer`: a runner failure, so the model is unloaded. */
function stoppedError(
  config: LlmConfig,
  body: Record<string, unknown>,
  { written, ms, gpu }: { written: number; ms: number; gpu?: number },
): LlmError {
  const tokens = count(body.eval_count);
  const failed = new LlmError(
    "model",
    /* Under the step log's 200 characters (37-D2), so no URL here. */
    `the local model ${config.model} stopped mid-answer after ${Math.round(ms / 1000)} s (${tokens !== undefined ? `${tokens} tokens, ` : ""}${written} characters; done: false)${
      gpu !== undefined && gpu < 100
        ? ` while running ${gpu}% on the GPU, the rest on the CPU`
        : ""
    } — its runner likely failed; unloading the model`,
  );
  failed.runnerFailed = true;
  if (gpu !== undefined) failed.gpu = gpu;
  return failed;
}

/** The share of `num_ctx` a call may fill before it is a warning (40a). */
export const CONTEXT_FULL_SHARE = 0.95;

/** The kind the full-context warning is surfaced under: one per job. */
export const CONTEXT_FULL_WARNING_KIND = "llm.context";

/**
 * A call whose prompt and answer filled `CONTEXT_FULL_SHARE` of its
 * context (40a review): Ollama may have dropped the start of the prompt,
 * or cut the answer — the estimate (`extractionContext`) undercounted.
 */
function warnFullContext(
  log: JobLog,
  config: LlmConfig,
  stats: { promptTokens?: number; outputTokens?: number },
  numCtx: number,
): void {
  if (stats.promptTokens === undefined) return;
  const used = stats.promptTokens + (stats.outputTokens ?? 0);
  if (used < CONTEXT_FULL_SHARE * numCtx) return;
  log.warn(
    "llm.context",
    `${used} of num_ctx ${numCtx} tokens used — the text may have been cut`,
    { used, numCtx },
  );
  log.surface(
    `local model ${config.model} used ${used} of its ${numCtx}-token context — the start of the text or the end of the answer may have been cut; check the reading`,
    CONTEXT_FULL_WARNING_KIND,
  );
}

/** The `num_ctx` an Ollama request carries. */
function sentNumCtx(request: ChatRequest): number {
  return request.numCtx ?? LLM_NUM_CTX;
}

/* ------------------------------------------------------------------ */
/* The Claude API (38g)                                                */
/* ------------------------------------------------------------------ */

/** Keywords structured outputs do not take (Dg2); none of ours uses them. */
const CLAUDE_UNSUPPORTED_SCHEMA_KEYS = [
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "exclusiveMaximum",
  "multipleOf",
  "minLength",
  "maxLength",
  "maxItems",
];

/**
 * A schema as structured outputs take it (Dg2): every object closed
 * (`additionalProperties: false`, which the API requires), the numeric and
 * length constraints it does not take dropped — the answer is checked by
 * its reader anyway (`chatJson`'s data is "still unchecked"). The root
 * must be an object: all three of ours are (`LLM_RECIPE_SCHEMA`,
 * `LLM_LIST_SCHEMA`, `LLM_ONE_DISH_SCHEMA`), so a schema that is not is a
 * programming error, not a reason to wrap.
 */
export function claudeSchema(
  schema: Record<string, unknown>,
): Record<string, unknown> {
  if (schema.type !== "object") {
    throw new Error(
      "the Claude API's structured outputs need a schema whose root is an object",
    );
  }
  const close = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(close);
    if (!node || typeof node !== "object") return node;
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(node)) {
      if (CLAUDE_UNSUPPORTED_SCHEMA_KEYS.includes(key)) continue;
      if (key === "minItems" && typeof value === "number" && value > 1) {
        continue;
      }
      out[key] =
        key === "properties" || key === "$defs" || key === "definitions"
          ? Object.fromEntries(
              Object.entries(value as Record<string, unknown>).map(
                ([name, entry]) => [name, close(entry)],
              ),
            )
          : key === "items" || key === "anyOf" || key === "allOf"
            ? close(value)
            : value;
    }
    if (out.type === "object") out.additionalProperties = false;
    return out;
  };
  return close(schema) as Record<string, unknown>;
}

/**
 * A Messages API request: a top-level `system`, the pictures as base64
 * `image` blocks before the text, `max_tokens`, and — for `chatJson` —
 * structured outputs (`output_config.format`, Dg2). No `temperature`
 * (`claude-sonnet-5` refuses sampling parameters with a 400, Tg1) and no
 * `thinking` (each model's own default). `output_config.effort` only for a
 * model that takes it (`takesEffort`, Dg11).
 */
export function claudeRequestBody(request: ChatRequest, config: LlmConfig) {
  const images = request.images ?? [];
  const outputConfig = {
    ...(takesEffort(config.model) ? { effort: ANTHROPIC_EFFORT } : {}),
    ...(request.schema
      ? {
          format: {
            type: "json_schema",
            schema: claudeSchema(request.schema),
          },
        }
      : {}),
  };
  return {
    model: config.model,
    max_tokens: ANTHROPIC_MAX_TOKENS,
    system: request.system,
    messages: [
      {
        role: "user",
        content: [
          ...images.map((image) => ({
            type: "image",
            source: {
              type: "base64",
              media_type: image.type,
              data: image.bytes.toString("base64"),
            },
          })),
          { type: "text", text: request.user },
        ],
      },
    ],
    ...(Object.keys(outputConfig).length > 0
      ? { output_config: outputConfig }
      : {}),
  };
}

/** The longest `retry-after` the one retry waits (Dg5). */
export const CLAUDE_RETRY_MAX_MS = 30_000;

/** The wait when a retryable answer names none. */
export const CLAUDE_RETRY_DEFAULT_MS = 5_000;

/** 429 (rate limit), 529 (overloaded) and any other 5xx: worth one retry. */
function retryable(status: number): boolean {
  return status === 429 || status >= 500;
}

/** `retry-after` (seconds, or an HTTP date) as milliseconds, capped. */
export function retryDelayMs(header: string | null, now = Date.now()): number {
  if (!header?.trim()) return CLAUDE_RETRY_DEFAULT_MS;
  const seconds = Number(header);
  const ms = Number.isFinite(seconds)
    ? seconds * 1000
    : Date.parse(header) - now;
  if (!Number.isFinite(ms)) return CLAUDE_RETRY_DEFAULT_MS;
  return Math.min(CLAUDE_RETRY_MAX_MS, Math.max(0, Math.round(ms)));
}

/** Wait `ms`, or reject with the signal's reason when it aborts first. */
function pause(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", stop);
      resolve();
    }, ms);
    const stop = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    signal?.addEventListener("abort", stop, { once: true });
  });
}

/**
 * One Claude API call (38g): `POST {url}/v1/messages`, no `gpu` slot (Dg3).
 * A 429/529/5xx is asked once more after its `retry-after` (≤ 30 s, else
 * 5 s), an `llm.retry` note in the step (Dg5). A 401 is the key refused, a
 * 403 a key without the permission (Dg13) — never the key; it may take
 * `ANTHROPIC_TIMEOUT_MS` (Dg11); `stop_reason: "max_tokens"` is an answer cut off and
 * `"refusal"` one declined, both `model` failures; an `{type: "error"}`
 * body is surfaced by its message, capped. The text is the concatenated
 * `text` blocks; `usage` goes to the step as the other styles' counts do.
 */
async function callClaude(
  request: ChatRequest,
  config: LlmConfig,
  callerSignal: AbortSignal | undefined,
): Promise<Omit<ChatJsonResult, "data"> & { content: string }> {
  const who = modelLabel(config);
  const started = Date.now();
  const body = await postClaude(
    config,
    JSON.stringify(claudeRequestBody(request, config)),
    {
      timeoutMs: request.timeoutMs ?? ANTHROPIC_TIMEOUT_MS,
      signal: callerSignal,
      step: request.step,
    },
  );
  const usage = body.usage as
    { input_tokens?: unknown; output_tokens?: unknown } | undefined;
  const stats = {
    promptTokens: count(usage?.input_tokens),
    outputTokens: count(usage?.output_tokens),
  };
  const durationMs = Date.now() - started;
  /* 61a: what the call cost, estimated, on its step and its job's total. */
  const costEstimateUsd = claudeCostEstimate(config.model, {
    inputTokens: stats.promptTokens ?? 0,
    outputTokens: stats.outputTokens ?? 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    webSearchRequests: 0,
  });
  request.step?.set({
    ...callStats({ ...stats, durationMs, model: config.model }),
    ...(costEstimateUsd !== undefined ? { costEstimateUsd } : {}),
  });
  const log = request.step?.log ?? jobContext(request.job).log;
  if (!request.countedByRun) {
    addClaudeUsage(log, {
      ...(stats.promptTokens !== undefined
        ? { inputTokens: stats.promptTokens }
        : {}),
      ...(stats.outputTokens !== undefined
        ? { outputTokens: stats.outputTokens }
        : {}),
      ...(costEstimateUsd !== undefined ? { costEstimateUsd } : {}),
    });
  }
  const stop = body.stop_reason;
  if (stop === "max_tokens") {
    throw new LlmError(
      "model",
      `${who}'s answer was cut off: it reached max_tokens (${ANTHROPIC_MAX_TOKENS}) before it finished`,
    );
  }
  if (stop === "refusal") {
    throw new LlmError("model", `${who} declined to answer (a refusal)`);
  }
  const blocks = Array.isArray(body.content)
    ? (body.content as { type?: unknown; text?: unknown }[])
    : [];
  const content = blocks
    .filter((block) => block?.type === "text" && typeof block.text === "string")
    .map((block) => block.text as string)
    .join("");
  if (!content.trim()) {
    throw new LlmError(
      "bad_json",
      `${who}'s response carries no text${typeof stop === "string" ? ` (stop_reason: ${stop})` : ""}`,
    );
  }
  return { ...stats, content, model: config.model, durationMs };
}

/**
 * One Messages API request (38g), shared with `chatTools` (44a): `POST
 * {url}/v1/messages` with Dg5's one retry after a 429/529/5xx (an
 * `llm.retry` note), Dg13's 401/403 wording, the key never in a message
 * (Dg6). Answers the parsed body; an `{type: "error"}` body is a `model`
 * failure. `timeoutMs` is per attempt. The caller's abort is rethrown as is.
 */
export async function postClaude(
  config: LlmConfig,
  payload: string,
  {
    timeoutMs,
    signal: callerSignal,
    step,
  }: {
    timeoutMs: number;
    signal: AbortSignal | undefined;
    step?: StepHandle;
  },
): Promise<Record<string, unknown>> {
  const who = modelLabel(config);
  const url = `${claudeBaseUrl(config.url)}/v1/messages`;
  let body: Record<string, unknown> | undefined;
  for (let attempt = 1; !body; attempt++) {
    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = callerSignal
      ? AbortSignal.any([callerSignal, timeout])
      : timeout;
    let response: Response;
    try {
      response = await fetch(url, {
        method: "POST",
        headers: requestHeaders(config),
        body: payload,
        signal,
      });
      if (!response.ok) {
        const raw = await response.text().catch(() => "");
        const said = serverError(raw);
        if (attempt === 1 && retryable(response.status)) {
          const waitMs = retryDelayMs(response.headers.get("retry-after"));
          step?.log.info(
            "llm.retry",
            `${who} answered ${response.status} — asking once more in ${Math.round(waitMs / 1000)} s`,
            { status: response.status, waitMs },
          );
          await pause(waitMs, callerSignal);
          continue;
        }
        const words = said ? ` — ${capped(withoutKey(said, config))}` : "";
        if (response.status === 401) {
          throw new LlmError(
            "http",
            `${who} refused the API key (${LLM_API_KEY_ENV}): 401${words}`,
            401,
          );
        }
        if (response.status === 403) {
          throw new LlmError(
            "http",
            `${who}: ${KEY_FORBIDDEN_TEXT} (${LLM_API_KEY_ENV}): 403${words}`,
            403,
          );
        }
        const detail = said ?? raw;
        throw new LlmError(
          "http",
          `${who} answered ${response.status}${detail ? `: ${capped(withoutKey(detail, config))}` : ""}`,
          response.status,
        );
      }
      const parsed: unknown = await response.json();
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new LlmError(
          "bad_json",
          `${who} sent a response that is not a JSON object`,
        );
      }
      body = parsed as Record<string, unknown>;
    } catch (error) {
      if (error instanceof LlmError) throw error;
      if (callerSignal?.aborted) throw error;
      if (isTimeout(error) || timeout.aborted) {
        throw new LlmError(
          "timeout",
          `${who} did not answer within ${Math.round(timeoutMs / 1000)} s`,
        );
      }
      if (error instanceof SyntaxError) {
        throw new LlmError(
          "bad_json",
          `${who} sent a response that is not JSON`,
        );
      }
      throw new LlmError(
        "unreachable",
        `${who} is unreachable: ${withoutKey(String((error as Error)?.message ?? error), config)}`,
      );
    }
  }

  if (body.type === "error") {
    const said = errorText(body.error) ?? JSON.stringify(body.error ?? body);
    throw new LlmError(
      "model",
      `${who} failed: ${capped(withoutKey(said, config))}`,
    );
  }
  return body;
}

/** A server's text in a message: capped, as 37-D2 caps an excerpt. */
export const SERVER_ERROR_CHARS = 200;

function capped(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > SERVER_ERROR_CHARS
    ? `${flat.slice(0, SERVER_ERROR_CHARS)}…`
    : flat;
}

/** `{"error": "…"}`'s text (Ollama's and OpenAI's shapes), if the body is one. */
function serverError(raw: string): string | undefined {
  try {
    return errorText((JSON.parse(raw) as { error?: unknown }).error);
  } catch {
    return undefined;
  }
}

function errorText(error: unknown): string | undefined {
  if (typeof error === "string" && error.trim()) return error;
  if (error && typeof error === "object") {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return message;
  }
  return undefined;
}

/**
 * A 2xx answer that is a failure (38-Te5): an `error` in the body, or —
 * Ollama, after its runner crashed — `done: false` with an empty message,
 * which every later request gets at once until the model is unloaded. Both
 * are `runnerFailed`, so `chat()` unloads the model before reporting.
 */
function answeredFailure(
  body: Record<string, unknown>,
  config: LlmConfig,
): LlmError | undefined {
  const where = `the local model ${config.model} at ${displayUrl(config.url)}`;
  const error = errorText(body.error);
  if (error) {
    const failed = new LlmError("model", `${where} failed: ${capped(error)}`);
    failed.runnerFailed = config.api === "ollama";
    return failed;
  }
  if (config.api !== "ollama" || body.done !== false) return undefined;
  const content = (body.message as { content?: unknown } | undefined)?.content;
  if (typeof content === "string" && content.trim()) return undefined;
  const failed = new LlmError(
    "model",
    `${where} stopped without an answer (done: false, an empty message) — its runner has likely crashed: ${capped(JSON.stringify(body))}`,
  );
  failed.runnerFailed = true;
  return failed;
}

/** How long `ollama stop`'s request may take. */
export const RELOAD_TIMEOUT_MS = 30_000;

/**
 * D6's fix for a model loaded while another program held VRAM: unload it
 * (`ollama stop`'s request), so the next call loads it onto the GPU the
 * acquire hook just freed. An `llm.reload` step; a failure is noted there
 * and the call is still retried once.
 */
async function reloadModel(
  config: LlmConfig,
  step: StepHandle,
  gpu: number,
  signal: AbortSignal | undefined,
): Promise<void> {
  const { log } = step;
  step.set({ reloaded: true, firstGpu: gpu });
  await log.step("llm.reload", { model: config.model, gpu }, async (reload) => {
    const timeout = AbortSignal.timeout(RELOAD_TIMEOUT_MS);
    try {
      const response = await fetch(`${config.url}/api/generate`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ model: config.model, keep_alive: 0 }),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
      reload.set({ status: response.status });
      if (!response.ok) {
        reload.fail(`/api/generate answered ${response.status}`);
      }
    } catch (error) {
      if (signal?.aborted) throw error;
      reload.fail(
        `could not stop the model: ${(error as Error)?.message ?? error}`,
      );
    }
  });
  log.info(
    "llm.reload",
    `${gpu}% GPU after the acquire hook — stopped ${config.model}; asking once more`,
  );
}

/**
 * A call's numbers as step data (epic 37, D3): the token counts, the load,
 * and the rate the answer was written at — Ollama's own eval time when it
 * reports one, else the wall time less the load.
 */
export function callStats(
  stats: Omit<ChatJsonResult, "data">,
): Record<string, unknown> {
  const writing =
    stats.evalMs ?? Math.max(1, stats.durationMs - (stats.loadMs ?? 0));
  return {
    model: stats.model,
    ...(stats.promptTokens !== undefined
      ? { promptTokens: stats.promptTokens }
      : {}),
    ...(stats.outputTokens !== undefined
      ? {
          outputTokens: stats.outputTokens,
          tokPerSec: Math.round((stats.outputTokens / writing) * 10_000) / 10,
        }
      : {}),
    ...(stats.promptTokens !== undefined && stats.promptEvalMs
      ? {
          promptTokPerSec: Math.round(
            (stats.promptTokens / stats.promptEvalMs) * 1000,
          ),
        }
      : {}),
    ...(stats.loadMs !== undefined ? { loadMs: stats.loadMs } : {}),
  };
}

/** How long the placement check waits for Ollama's `/api/ps`. */
export const PLACEMENT_TIMEOUT_MS = 2_000;

/** The kind D6's placement warning is surfaced under: one per job, the latest. */
export const PLACEMENT_WARNING_KIND = "llm.placement";

/**
 * Whether `/api/ps`'s `name` is the configured model, the way Ollama
 * resolves a name: no tag means `:latest` (`qwen3` is `qwen3:latest`).
 */
export function sameOllamaModel(listed: string | undefined, wanted: string) {
  if (!listed) return false;
  return ollamaModelKey(listed) === ollamaModelKey(wanted);
}

/** A model's name as Ollama resolves it: `qwen3` is `qwen3:latest`, any case. */
export function ollamaModelKey(name: string): string {
  /* The tag is after the last `/` (a registry host may carry a port). */
  return (
    name.slice(name.lastIndexOf("/") + 1).includes(":")
      ? name
      : `${name}:latest`
  ).toLowerCase();
}

/* ------------------------------------------------------------------ */
/* Placement: where the model sits, and why (D6, 40a)                   */
/* ------------------------------------------------------------------ */

/** Where amdgpu's VRAM counters live: `card*` `/device/mem_info_vram_{used,total}`. */
export const DRM_DIR = "/sys/class/drm";

/**
 * VRAM others may hold and still count as "the desktop" (40a, Da2): Sway
 * holds ~0.8 GB at idle after a reboot (39-Ta6); a browser or a second
 * output adds a little. More than this is another program.
 */
export const DESKTOP_VRAM_BYTES = 1_200_000_000;

/** The GPU's VRAM, in bytes, as the driver counts it. */
export interface VramReading {
  usedBytes: number;
  totalBytes: number;
}

/**
 * The card with the most VRAM — the discrete one Ollama runs on beside an
 * integrated GPU's small carve-out — from the amdgpu counters under `dir`
 * (default `RECIPE_DRM_DIR`, else `DRM_DIR`; the tests point it at a temp
 * dir). `undefined` when there is no such counter (another vendor, a
 * container without `/sys`): the placement wording is then the old one.
 */
export async function readVram(
  dir: string = process.env.RECIPE_DRM_DIR || DRM_DIR,
): Promise<VramReading | undefined> {
  let names: string[];
  try {
    /* `dir` may come from the environment: without the ignore comment
       Turbopack (Next 16.4) traces the whole project from it
       (packages/cms/fs/getContentDirectory.ts says why). */
    names = (await readdir(/*turbopackIgnore: true*/ dir)).filter((name) =>
      /^card\d+$/.test(name),
    );
  } catch {
    return undefined;
  }
  let best: VramReading | undefined;
  for (const name of names) {
    try {
      const [used, total] = await Promise.all(
        ["mem_info_vram_used", "mem_info_vram_total"].map((file) =>
          readFile(path.join(dir, name, "device", file), "utf8"),
        ),
      );
      const usedBytes = Number(used.trim());
      const totalBytes = Number(total.trim());
      if (
        !Number.isFinite(usedBytes) ||
        !Number.isFinite(totalBytes) ||
        totalBytes <= 0
      ) {
        continue;
      }
      if (!best || totalBytes > best.totalBytes) {
        best = { usedBytes, totalBytes };
      }
    } catch {
      /* No counters on this card (a display-only node): the next one. */
    }
  }
  return best;
}

/**
 * Room a model needs beyond its own `size` to load wholly on the GPU
 * (40a, Da2): Ollama's estimate and the driver's counters disagree — in
 * 39-Ta6's numbers 0.57 GB was left over and qwen3:8b still spilled 10%.
 *
 * 63e: left as it is. Ollama's own loader keeps a 1024 MiB free target (its
 * log on F11's load: "cannot meet free memory target of 1024 MiB, need to
 * reduce device memory by 29 MiB" — 36 of 37 layers on the GPU, the 91%),
 * so this is 74 MB under it; F11's check would have passed with either
 * (7.48 GB free against 7.19 or 7.27). What failed was the moment between
 * the look and the load, which `loadThenPlace` now reads.
 */
export const RELOAD_HEADROOM_BYTES = 1_000_000_000;

/* ------------------------------------------------------------------ */
/* Before a load: does the model fit? (62b)                             */
/* ------------------------------------------------------------------ */

/** One model Ollama has loaded (`/api/ps`). */
export interface LoadedModel {
  name?: string;
  model?: string;
  size?: number;
  size_vram?: number;
  /** The context it was loaded at, where Ollama says (newer versions). */
  context_length?: number;
}

/**
 * Ollama's `/api/ps` on `config`'s server, or undefined when it does not
 * answer in `PLACEMENT_TIMEOUT_MS`, answers a failure, is not Ollama, or
 * `signal` (the caller's) aborts first. Never throws. Auto's look
 * (`gpuBusy`) and the fit check (`checkGpuFit`) both read it.
 */
export async function readOllamaLoaded(
  config: LlmConfig,
  signal?: AbortSignal,
): Promise<LoadedModel[] | undefined> {
  if (config.api !== "ollama") return undefined;
  try {
    const timeout = AbortSignal.timeout(PLACEMENT_TIMEOUT_MS);
    const response = await fetch(`${config.url}/api/ps`, {
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (!response.ok) return undefined;
    const body = (await response.json()) as { models?: LoadedModel[] };
    return Array.isArray(body.models) ? body.models : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The model's size on disk from Ollama's `/api/tags` (its weights), or
 * undefined when it does not answer or does not list the model. Never
 * throws. 62b's estimate for a model not yet seen loaded (Db1).
 */
export async function readOllamaWeights(
  config: LlmConfig,
  signal?: AbortSignal,
): Promise<number | undefined> {
  if (config.api !== "ollama") return undefined;
  try {
    const timeout = AbortSignal.timeout(PLACEMENT_TIMEOUT_MS);
    const response = await fetch(`${config.url}/api/tags`, {
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (!response.ok) return undefined;
    const body = (await response.json()) as {
      models?: { name?: string; model?: string; size?: number }[];
    };
    const entry = body.models?.find(
      (model) =>
        sameOllamaModel(model.name, config.model) ||
        sameOllamaModel(model.model, config.model),
    );
    return typeof entry?.size === "number" && entry.size > 0
      ? entry.size
      : undefined;
  } catch {
    return undefined;
  }
}

/*
 * 62b (Db1): the size each model was last seen loaded at (`/api/ps`'s
 * `size`: weights, KV cache and graph at that context), by context where
 * it is known. On `globalThis`, as the queue's holds are: Next bundles a
 * module once per route. Per process, so a fresh one starts empty and
 * reads `/api/tags`' weights until it has seen a load.
 */
interface ModelSizes {
  latest: number;
  byCtx: Map<number, number>;
}

interface ModelSizesGlobal {
  __discontentModelSizes?: Map<string, ModelSizes>;
}

function modelSizes(): Map<string, ModelSizes> {
  return ((globalThis as ModelSizesGlobal).__discontentModelSizes ??=
    new Map());
}

/** Remember that `model` loaded at `size` bytes (at `numCtx`, when known). */
export function recordModelSize(
  model: string | undefined,
  size: number | undefined,
  numCtx?: number,
): void {
  if (!model || typeof size !== "number" || !(size > 0)) return;
  const key = ollamaModelKey(model);
  const sizes = modelSizes().get(key) ?? { latest: size, byCtx: new Map() };
  sizes.latest = size;
  if (typeof numCtx === "number" && numCtx > 0) sizes.byCtx.set(numCtx, size);
  modelSizes().set(key, sizes);
}

/**
 * The size `model` was last seen loaded at, never a larger context's (62b
 * review: a 12 288 load's 7.2 GB would refuse a 4 096 load of ~5.6 GB that
 * fits): at `numCtx` when seen at it, else at the nearest context below
 * it, else undefined — the caller reads the weights. With no `numCtx`, the
 * smallest context seen (the latest, when none was known). Too small only
 * lets a load through, as before 62b; too large would refuse one that fits.
 */
export function recordedModelSize(
  model: string,
  numCtx?: number,
): number | undefined {
  const sizes = modelSizes().get(ollamaModelKey(model));
  if (!sizes) return undefined;
  const seen = [...sizes.byCtx.keys()].sort((a, b) => a - b);
  if (numCtx === undefined) {
    return seen.length > 0 ? sizes.byCtx.get(seen[0]) : sizes.latest;
  }
  const below = seen.filter((ctx) => ctx <= numCtx);
  return below.length > 0
    ? sizes.byCtx.get(below[below.length - 1])
    : undefined;
}

/** Test-only: forget every recorded size. */
export function resetModelSizes(): void {
  modelSizes().clear();
  spills().clear();
}

/** What the fit check reads — each injectable, so a test needs no GPU. */
export interface GpuFitProbes {
  vram(): Promise<VramReading | undefined>;
  loaded(
    config: LlmConfig,
    signal?: AbortSignal,
  ): Promise<LoadedModel[] | undefined>;
  weights(config: LlmConfig, signal?: AbortSignal): Promise<number | undefined>;
  /**
   * 63e: running processes' comms, for the transcription lane — a test's
   * probe; with neither this nor `lane`, `/proc` (or `RECIPE_PROC_DIR`) is
   * read (`laneState`: comm and command line).
   */
  processes?(): Promise<string[]>;
  /** 63e review: the whole lane reading (running, paused, unreadable). */
  lane?(): Promise<LaneState>;
  /**
   * 63e: load the model at `numCtx` with nothing asked (`preloadModel`);
   * false when the load could not be made.
   */
  preload?(
    config: LlmConfig,
    numCtx: number,
    signal?: AbortSignal,
  ): Promise<boolean | "timeout">;
}

export const DEFAULT_FIT_PROBES: GpuFitProbes = {
  vram: () => readVram(),
  loaded: readOllamaLoaded,
  weights: readOllamaWeights,
  preload: preloadModel,
};

/** The numbers behind a fit verdict. */
export interface GpuFit {
  model: string;
  /** VRAM the model may have: the card's total less what others hold. */
  freeBytes: number;
  /** The model's expected size and `RELOAD_HEADROOM_BYTES`. */
  neededBytes: number;
  /** The model's expected size. */
  sizeBytes: number;
  /** Where the size came from: a load seen before, or `/api/tags`' weights. */
  sizeFrom: "loaded" | "weights";
  /** VRAM held by everything but Ollama's own loaded models. */
  othersBytes: number;
  vramUsed: number;
  vramTotal: number;
  numCtx?: number;
  /**
   * 63e: the transcription lane's process that is running — the refusal is
   * for it, whatever the numbers say (they are 0 where nothing was read:
   * no counters, an unread `/api/ps`, no size known).
   */
  lane?: string;
  /**
   * 63e: the model was loaded and did not land wholly on the GPU
   * (`loadThenPlace`); `othersBytes` and `freeBytes` are then the reading
   * after the load.
   */
  spill?: { gpuPercent: number; sizeBytes: number; sizeVramBytes: number };
  /**
   * 63e review: the model was loaded and where it landed is not known —
   * why ("did not finish loading within 180 s", "its placement could not
   * be read"). Unloaded and refused, as a spill is.
   */
  unplaced?: string;
  /** 63e review: the lane was seen while the call was in flight. */
  during?: boolean;
  /** 63e review: a spill remembered from this long ago (`SPILL_REFUSAL_MS`): not loaded again yet. */
  agoMs?: number;
}

/** Why no check was made — each lets the call load as before 62b. */
export type GpuFitSkip =
  /** An OpenAI-style server: no `/api/ps` to read. */
  | "not-ollama"
  /** A model on another host: this card says nothing about it. */
  | "remote"
  /** No amdgpu counters (the Pi, CI, another vendor). */
  | "no-vram"
  /** Ollama has the model loaded already: no load to check. */
  | "loaded"
  /** `/api/ps` did not answer (Da2 of 61a: a failed probe refuses nothing). */
  | "ps-unread"
  /** No load of it seen and `/api/tags` did not say its size. */
  | "size-unknown";

/** What every verdict may carry beside its own. */
interface GpuFitNotes {
  /**
   * 63e review: `/api/ps` lists this model partly on the CPU, and not as
   * Db2's desktop case — unload it before anything else.
   */
  unloadFirst?: boolean;
  /** 63e review: `/proc` could not be read — the lane is unknown, not absent. */
  laneUnreadable?: boolean;
}

export type GpuFitCheck =
  | { verdict: "skip"; why: GpuFitSkip; laneUnreadable?: boolean }
  | ({ verdict: "fits"; fit: GpuFit } & GpuFitNotes)
  /** It would not fit, but only the desktop holds VRAM (Db2): it loads. */
  | ({ verdict: "desktop"; fit: GpuFit } & GpuFitNotes)
  | ({ verdict: "full"; fit: GpuFit } & GpuFitNotes)
  /** 63e: the transcription lane is running (`fit.lane`): no call, no load. */
  | ({ verdict: "lane"; fit: GpuFit } & GpuFitNotes);

/**
 * 62b: would `config`'s model load wholly on the GPU now? Read before a
 * load, in code, never throwing, never starting, stopping or signalling
 * another process (D5):
 *
 * - **No check** (`skip`) for an OpenAI-style server, a model on another
 *   host, no VRAM counters, a model Ollama has loaded already (`/api/ps`
 *   lists it), an `/api/ps` that does not answer, or no size known.
 * - **Free** VRAM is the card's total less what everything but Ollama's own
 *   loaded models holds (Db3): Ollama evicts an idle model of its own to
 *   load another, and the `gpu` line keeps its calls one at a time — so a
 *   resident qwen3.5:9b does not stop qwen3:8b, as `gpuBusy` reads it.
 * - **Needed** is the model's expected size (Db1: the size it was last seen
 *   loaded at, by context; else `/api/tags`' weights) and
 *   `RELOAD_HEADROOM_BYTES`, the margin 40a's reload judges by.
 * - Needed more than free is `full` — unless the others are no more than
 *   `DESKTOP_VRAM_BYTES` (Db2): then it is `desktop`, and loads, as before.
 */
export async function checkGpuFit(
  config: LlmConfig,
  {
    numCtx,
    probes = DEFAULT_FIT_PROBES,
    signal,
    env = process.env,
  }: {
    numCtx?: number;
    probes?: GpuFitProbes;
    signal?: AbortSignal;
    env?: NodeJS.ProcessEnv;
  } = {},
): Promise<GpuFitCheck> {
  const here = thisMachine(config.url);
  /* 63e: the lane first, for any model on this machine — Ollama or not,
   * loaded already or not. The numbers below are for its message. */
  const state: LaneState = here ? await readLane(probes, env) : {};
  const lane = state.running;
  const notes = state.unreadable ? { laneUnreadable: true as const } : {};
  const skip = (why: GpuFitSkip): GpuFitCheck => ({
    verdict: "skip",
    why,
    ...notes,
  });
  const refused = (fit?: GpuFit): GpuFitCheck => ({
    verdict: "lane",
    fit: { ...(fit ?? unreadFit(config, numCtx)), lane },
  });
  if (config.api !== "ollama") return lane ? refused() : skip("not-ollama");
  if (!here) return skip("remote");
  const vram = await probes.vram().catch(() => undefined);
  if (!vram) return lane ? refused() : skip("no-vram");
  const loaded = await probes.loaded(config, signal).catch(() => undefined);
  if (!loaded) return lane ? refused() : skip("ps-unread");
  for (const entry of loaded) {
    /* 63e: a load that sits partly on the CPU lists a larger `size` (F11:
     * 6.6 GB at 91%, 6.2 GB whole) — never the size to judge a fit by. */
    if (whollyOnGpu(entry)) {
      recordModelSize(
        entry.name ?? entry.model,
        entry.size,
        entry.context_length,
      );
    }
  }
  /*
   * 63e review: "already loaded" is this model at this context, wholly on
   * the GPU — then there is no load to check. Another context reloads a
   * runner of another size, so it is checked as a load is (the entry's own
   * VRAM counts as room, as every Ollama model's does). An entry partly on
   * the CPU is used as it is only in Db2's case (the desktop alone); else
   * it is unloaded first and the load checked.
   */
  const mine = loaded.find(
    (entry) =>
      sameOllamaModel(entry.name, config.model) ||
      sameOllamaModel(entry.model, config.model),
  );
  let unloadFirst = false;
  if (mine && !lane) {
    const sameCtx =
      numCtx === undefined ||
      mine.context_length === undefined ||
      mine.context_length === numCtx;
    if (whollyOnGpu(mine) || typeof mine.size_vram !== "number" || !mine.size) {
      if (sameCtx) return skip("loaded");
    } else {
      const cause = placementCause(
        { size: mine.size, sizeVram: mine.size_vram },
        vram,
        numCtx,
      );
      if (sameCtx && (!cause || cause.kind === "desktop")) {
        return skip("loaded");
      }
      unloadFirst = true;
    }
  }
  const ollamaHeld = loaded.reduce(
    (sum, entry) =>
      sum + (typeof entry.size_vram === "number" ? entry.size_vram : 0),
    0,
  );
  const othersBytes = Math.max(0, vram.usedBytes - ollamaHeld);
  const recorded = recordedModelSize(config.model, numCtx);
  const weights =
    recorded === undefined
      ? await probes.weights(config, signal).catch(() => undefined)
      : undefined;
  /* Review: failing both, a whole entry of this model says its own size. */
  const sizeBytes =
    recorded ?? weights ?? (mine && whollyOnGpu(mine) ? mine.size : undefined);
  if (sizeBytes === undefined) {
    if (lane) {
      return refused({
        ...unreadFit(config, numCtx),
        freeBytes: Math.max(0, vram.totalBytes - othersBytes),
        othersBytes,
        vramUsed: vram.usedBytes,
        vramTotal: vram.totalBytes,
      });
    }
    /* An entry at this context is still the loaded one; nothing to judge by. */
    return skip(mine ? "loaded" : "size-unknown");
  }
  const fit: GpuFit = {
    model: config.model,
    freeBytes: Math.max(0, vram.totalBytes - othersBytes),
    neededBytes: sizeBytes + RELOAD_HEADROOM_BYTES,
    sizeBytes,
    sizeFrom: recorded !== undefined ? "loaded" : "weights",
    othersBytes,
    vramUsed: vram.usedBytes,
    vramTotal: vram.totalBytes,
    ...(numCtx !== undefined ? { numCtx } : {}),
  };
  if (lane) return refused(fit);
  const more = { ...notes, ...(unloadFirst ? { unloadFirst } : {}) };
  if (fit.freeBytes >= fit.neededBytes)
    return { verdict: "fits", fit, ...more };
  if (othersBytes <= DESKTOP_VRAM_BYTES) {
    return { verdict: "desktop", fit, ...more };
  }
  return { verdict: "full", fit, ...more };
}

/** A fit with nothing read (63e): the lane's refusal where there are no numbers. */
function unreadFit(config: LlmConfig, numCtx: number | undefined): GpuFit {
  return {
    model: config.model,
    freeBytes: 0,
    neededBytes: 0,
    sizeBytes: 0,
    sizeFrom: "weights",
    othersBytes: 0,
    vramUsed: 0,
    vramTotal: 0,
    ...(numCtx !== undefined ? { numCtx } : {}),
  };
}

/** `/api/ps` lists the model wholly in VRAM. */
function whollyOnGpu(entry: LoadedModel): boolean {
  return (
    typeof entry.size === "number" &&
    typeof entry.size_vram === "number" &&
    entry.size_vram >= entry.size
  );
}

/** How long a load with nothing asked may take: a call's own limit (D6). */
export const PRELOAD_TIMEOUT_MS = LLM_TIMEOUT_MS;

/** How long before `/api/ps` is asked once more where a fresh load landed. */
export const PLACEMENT_RETRY_MS = 500;

/**
 * 63e: load `config`'s model at `numCtx` with nothing asked — Ollama's
 * `POST /api/generate` with no prompt, the request the call would load it
 * with (the same `num_ctx` and `keep_alive`, so the call that follows
 * reuses the runner). True when it answered 2xx; `"timeout"` when it did
 * not answer in `timeoutMs` (the model may be half loaded: the caller
 * unloads and refuses); false for any other failure — the call then loads
 * it itself and reports what it finds, as before 63e. The caller's abort is
 * rethrown.
 */
export async function preloadModel(
  config: LlmConfig,
  numCtx: number,
  signal?: AbortSignal,
  timeoutMs: number = PRELOAD_TIMEOUT_MS,
): Promise<boolean | "timeout"> {
  const timeout = AbortSignal.timeout(timeoutMs);
  try {
    const response = await fetch(`${config.url}/api/generate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: config.model,
        stream: false,
        keep_alive: LLM_KEEP_ALIVE,
        options: { num_ctx: numCtx },
      }),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    await response.text().catch(() => "");
    return response.ok;
  } catch (error) {
    if (signal?.aborted) throw error;
    return isTimeout(error) || timeout.aborted ? "timeout" : false;
  }
}

/**
 * 63e (F11): the check passed, so load the model — nothing asked yet — and
 * read where it landed (`/api/ps`). Answers the fit to refuse with when it
 * did not land wholly on the GPU, else undefined:
 *
 * - wholly on the GPU: the call goes ahead (and the size is recorded);
 * - partly, after a `fits` verdict: another program took VRAM between the
 *   look and the load, or the estimate was short — refused;
 * - partly, after a `desktop` verdict (62b's Db2: only the desktop held
 *   VRAM, and the model runs mostly on the GPU beside it): it runs, as
 *   before — unless another program holds VRAM now (`placementCause`'s
 *   `other`), which is refused;
 * - the load did not finish in time, or `/api/ps` does not say where the
 *   model is (asked twice): refused as unplaced (review) — a model that
 *   may sit anywhere is not run;
 * - the load request failed outright: nothing is refused, and the call
 *   reports what it finds.
 *
 * An `llm.load` step on the job's log. The caller unloads a refused model,
 * and unloads when this throws (a cancel). Never starts, stops or signals
 * another process (62-D5).
 */
async function loadThenPlace(
  config: LlmConfig,
  check: Extract<GpuFitCheck, { verdict: "fits" | "desktop" }>,
  {
    numCtx,
    signal,
    log,
    probes = DEFAULT_FIT_PROBES,
  }: {
    numCtx: number;
    signal: AbortSignal | undefined;
    log: JobLog;
    probes?: GpuFitProbes;
  },
): Promise<GpuFit | undefined> {
  return log.step(
    "llm.load",
    { model: config.model, numCtx },
    async (load): Promise<GpuFit | undefined> => {
      const unplaced = (why: string): GpuFit => {
        const fit = { ...check.fit, unplaced: why };
        load.fail(gpuFullMessage(fit));
        return fit;
      };
      const made = await (probes.preload ?? preloadModel)(
        config,
        numCtx,
        signal,
      );
      if (made === "timeout") {
        return unplaced(
          `did not finish loading within ${Math.round(PRELOAD_TIMEOUT_MS / 1000)} s`,
        );
      }
      if (!made) {
        load.fail(
          `could not load ${config.model} ahead of the call — it loads with the call, its placement unchecked`,
        );
        return undefined;
      }
      const placed = async () => {
        const loaded = await probes
          .loaded(config, signal)
          .catch(() => undefined);
        const found = loaded?.find(
          (model) =>
            sameOllamaModel(model.name, config.model) ||
            sameOllamaModel(model.model, config.model),
        );
        return found && found.size && typeof found.size_vram === "number"
          ? { size: found.size, sizeVram: found.size_vram }
          : undefined;
      };
      let entry = await placed();
      if (!entry) {
        await pause(PLACEMENT_RETRY_MS, signal);
        entry = await placed();
      }
      if (signal?.aborted) throw signal.reason;
      if (!entry) {
        return unplaced("was loaded, but /api/ps does not say where");
      }
      const gpu = Math.floor((entry.sizeVram / entry.size) * 100);
      load.set({ gpu, size: entry.size, sizeVram: entry.sizeVram });
      if (entry.sizeVram >= entry.size) {
        recordModelSize(config.model, entry.size, numCtx);
        return undefined;
      }
      const vram = await probes.vram().catch(() => undefined);
      const cause = placementCause(entry, vram, numCtx);
      if (cause) load.set({ others: cause.othersBytes, cause: cause.kind });
      if (check.verdict === "desktop" && cause?.kind !== "other") {
        return undefined;
      }
      const othersBytes = cause?.othersBytes ?? check.fit.othersBytes;
      const spilled: GpuFit = {
        ...check.fit,
        othersBytes,
        freeBytes: vram
          ? Math.max(0, vram.totalBytes - othersBytes)
          : check.fit.freeBytes,
        ...(vram
          ? { vramUsed: vram.usedBytes, vramTotal: vram.totalBytes }
          : {}),
        spill: {
          gpuPercent: gpu,
          sizeBytes: entry.size,
          sizeVramBytes: entry.sizeVram,
        },
      };
      load.fail(gpuFullMessage(spilled));
      return spilled;
    },
  );
}

/** "GPU has 1.2 GB free (another program holds ~7.4 GB), qwen3.5:9b needs ~7.8 GB". */
export function gpuFullMessage(fit: GpuFit): string {
  if (fit.lane) {
    if (fit.during) {
      return `the transcription lane started (${fit.lane}) while ${fit.model} was answering — the call was stopped and the model unloaded`;
    }
    /* 63e: the lane is the reason; the numbers are what was read. */
    const numbers =
      fit.vramTotal > 0
        ? fit.neededBytes > 0
          ? ` — GPU has ${gigabytes(fit.freeBytes)} free (other programs hold ~${gigabytes(fit.othersBytes)}), ${fit.model} needs ~${gigabytes(fit.neededBytes)}`
          : ` — other programs hold ~${gigabytes(fit.othersBytes)} of the GPU's ${gigabytes(fit.vramTotal)}`
        : "";
    return `the transcription lane is running (${fit.lane}), so ${fit.model} is not run beside it${numbers}`;
  }
  const again =
    fit.agoMs !== undefined
      ? ` (${Math.round(fit.agoMs / 1000)} s ago; not loaded again yet)`
      : "";
  if (fit.unplaced) {
    return `${fit.model} ${fit.unplaced} — unloaded rather than run where it may be on the CPU${again}`;
  }
  if (fit.spill) {
    return `${fit.model} loaded only ${fit.spill.gpuPercent}% on the GPU (${gigabytes(fit.spill.sizeVramBytes)} of ${gigabytes(fit.spill.sizeBytes)}; another program holds ~${gigabytes(fit.othersBytes)} of VRAM now) — unloaded rather than run partly on the CPU${again}`;
  }
  return `GPU has ${gigabytes(fit.freeBytes)} free (another program holds ~${gigabytes(fit.othersBytes)}), ${fit.model} needs ~${gigabytes(fit.neededBytes)}`;
}

/** The fit check on the job's log (`llm.gpu-check`): quiet when nothing was compared. */
function noteGpuFit(log: JobLog, config: LlmConfig, check: GpuFitCheck) {
  if (check.laneUnreadable) {
    const words = `could not read the process list — whether the transcription lane is running is unknown; ${config.model} goes ahead on the VRAM numbers alone`;
    log.warn("llm.gpu-check", words);
    const told = globalThis as { __discontentLaneUnreadableTold?: boolean };
    if (!told.__discontentLaneUnreadableTold) {
      told.__discontentLaneUnreadableTold = true;
      console.warn(`[llm] ${words}`);
    }
  }
  if (check.verdict === "skip") {
    if (check.why === "ps-unread") {
      log.info(
        "llm.gpu-check",
        `could not read /api/ps — ${config.model} loads with no VRAM check`,
      );
    } else if (check.why === "size-unknown") {
      log.info(
        "llm.gpu-check",
        `no size known for ${config.model} — it loads with no VRAM check`,
      );
    }
    return;
  }
  const { fit } = check;
  const data = {
    model: fit.model,
    free: fit.freeBytes,
    needed: fit.neededBytes,
    size: fit.sizeBytes,
    sizeFrom: fit.sizeFrom,
    others: fit.othersBytes,
    vramUsed: fit.vramUsed,
    vramTotal: fit.vramTotal,
    ...(fit.numCtx !== undefined ? { numCtx: fit.numCtx } : {}),
  };
  if (check.verdict === "full" || check.verdict === "lane") {
    log.warn("llm.gpu-check", gpuFullMessage(fit), {
      ...data,
      ...(fit.lane ? { lane: fit.lane } : {}),
    });
  } else if (check.verdict === "desktop") {
    log.info(
      "llm.gpu-check",
      `${gigabytes(fit.freeBytes)} free, ${fit.model} needs ~${gigabytes(fit.neededBytes)} — only the desktop holds VRAM, so it loads`,
      data,
    );
  } else {
    log.info(
      "llm.gpu-check",
      `${gigabytes(fit.freeBytes)} free, ${fit.model} needs ~${gigabytes(fit.neededBytes)} — it fits`,
      data,
    );
  }
}

/**
 * Why a model is not wholly on the GPU (40a, Da2), from the VRAM the others
 * hold — the card's used VRAM less the model's own `size_vram`:
 * - `other`: more than `DESKTOP_VRAM_BYTES` — another program holds VRAM;
 * - `stale`: no more than that, and the card would hold the whole model
 *   beside it now with `RELOAD_HEADROOM_BYTES` to spare — it was loaded
 *   while more VRAM was held, and `ollama stop` reloads it on the GPU;
 * - `desktop`: no more than that, and it would not — it likely does not
 *   fit beside the idle desktop at this context.
 * Whether it would fit is `total − others − size`, the same whatever the
 * share it loaded at, so a reload is judged by the card, not the share.
 * Unknown is `undefined` — no reading, or a card that cannot be the
 * model's (less VRAM used, or in all, than the model's own `size_vram`:
 * an integrated GPU beside another vendor's) — and gets the old wording.
 */
export type PlacementCause = {
  kind: "desktop" | "stale" | "other";
  /** VRAM held by everything but the model. */
  othersBytes: number;
  /** VRAM free on the card now (`stale` names it). */
  freeBytes: number;
  /** The context the call asked for (the `desktop` wording names it). */
  numCtx?: number;
};

/** The cause, from `/api/ps`'s entry and a VRAM reading. */
export function placementCause(
  { size, sizeVram }: { size: number; sizeVram: number },
  vram: VramReading | undefined,
  numCtx?: number,
): PlacementCause | undefined {
  if (!vram || vram.usedBytes < sizeVram || vram.totalBytes < sizeVram) {
    return undefined;
  }
  const othersBytes = vram.usedBytes - sizeVram;
  const freeBytes = vram.totalBytes - vram.usedBytes;
  const kind =
    othersBytes > DESKTOP_VRAM_BYTES
      ? "other"
      : vram.totalBytes - othersBytes - size >= RELOAD_HEADROOM_BYTES
        ? "stale"
        : "desktop";
  return {
    kind,
    othersBytes,
    freeBytes,
    ...(numCtx !== undefined ? { numCtx } : {}),
  };
}

/** Bytes as `ollama ps` shows them: decimal GB, one place. */
function gigabytes(bytes: number): string {
  return `${(bytes / 1e9).toFixed(1)} GB`;
}

/** "likely does not fit beside the desktop's ~0.8 GB of VRAM at num_ctx 12288". */
function desktopFit(cause: PlacementCause): string {
  return `likely does not fit beside the desktop's ~${gigabytes(cause.othersBytes)} of VRAM at ${cause.numCtx !== undefined ? `num_ctx ${cause.numCtx}` : "this context"}`;
}

/**
 * D6's warning for a model that is not wholly on the GPU, as the job's
 * result shows it. 40a: with a VRAM reading it says why — loaded while
 * VRAM was held (stop it to reload), the desktop alone (stopping is
 * unlikely to help), or another program and how much it holds.
 */
export function placementWarning(
  model: string,
  gpuPercent: number,
  cause?: PlacementCause,
): string {
  if (cause?.kind === "stale") {
    return `local model ${model} ran ${gpuPercent}% on the GPU — it was loaded while VRAM was held, and ~${gigabytes(cause.freeBytes)} is free now; "ollama stop ${model}" reloads it on the GPU (until then the rest runs on the CPU, many times slower)`;
  }
  if (cause?.kind === "desktop") {
    return `local model ${model} ran ${gpuPercent}% on the GPU — it ${desktopFit(cause)}, so the rest runs on the CPU, slower; nothing else holds much VRAM, so "ollama stop" is unlikely to help`;
  }
  return `local model ${model} ran ${gpuPercent}% on the GPU — ${otherHolder(cause)}, and the rest runs on the CPU, many times slower; run "ollama stop ${model}" once it frees`;
}

/** "another program holds VRAM", with how much when it is known. */
function otherHolder(cause: PlacementCause | undefined): string {
  return cause
    ? `another program holds ~${gigabytes(cause.othersBytes)} of VRAM`
    : "another program holds VRAM";
}

/** The step's warning line: the short form of `placementWarning`. */
function placementNote(
  model: string,
  gpu: number,
  cause: PlacementCause | undefined,
): string {
  if (cause?.kind === "stale") {
    return `${gpu}% GPU — loaded while VRAM was held; ~${gigabytes(cause.freeBytes)} free now: "ollama stop ${model}" reloads it on the GPU`;
  }
  if (cause?.kind === "desktop") {
    return `${gpu}% GPU — ${model} ${desktopFit(cause)}; "ollama stop" is unlikely to help`;
  }
  return `${gpu}% GPU — ${otherHolder(cause)}; run "ollama stop ${model}" once it frees`;
}

/**
 * Where the model sits after a call (epic 37, D6): Ollama's `/api/ps`
 * lists each loaded model's `size` and `size_vram`. All of it in VRAM is
 * `gpu: 100` on the step; less is an `llm.placement` warning, surfaced in
 * the job's result too (36-T58: a model loaded while another program held
 * VRAM runs on the CPU, ~20× slower, and nothing said so). Never fails the
 * call: an unreachable `/api/ps`, or a model it does not list, is a note.
 *
 * 40a (Da2): for a model on this machine (a loopback URL), the card's VRAM
 * (`readVram`) says why (`placementCause`) — loaded while VRAM was held,
 * the idle desktop at this context (`numCtx`, the call's), or another
 * program. No reading, a card that cannot be the model's, or a model on
 * another host (a LAN address included): the wording before 40a.
 *
 * Answers the reading (undefined when there is none). `surface: false`
 * (37b): only the step's `gpu` — `chatJson` is about to reload the model
 * and ask again, and the retry's reading is the one that counts.
 */
export async function checkPlacement(
  config: LlmConfig,
  step: StepHandle,
  {
    surface = true,
    numCtx,
  }: {
    surface?: boolean;
    numCtx?: number;
  } = {},
): Promise<number | undefined> {
  const { log } = step;
  try {
    const response = await fetch(`${config.url}/api/ps`, {
      signal: AbortSignal.timeout(PLACEMENT_TIMEOUT_MS),
    });
    if (!response.ok) {
      log.info("llm.placement", `/api/ps answered ${response.status}`);
      return undefined;
    }
    const body = (await response.json()) as {
      models?: {
        name?: string;
        model?: string;
        size?: number;
        size_vram?: number;
      }[];
    };
    const entry = body.models?.find(
      (model) =>
        sameOllamaModel(model.name, config.model) ||
        sameOllamaModel(model.model, config.model),
    );
    if (!entry || !entry.size || typeof entry.size_vram !== "number") {
      log.info("llm.placement", `/api/ps does not list ${config.model}`);
      return undefined;
    }
    /* 62b (Db1): the size it loaded at, for the next load's fit check —
     * 63e: only a load wholly on the GPU (a spilled one lists more). */
    if (entry.size_vram >= entry.size) {
      recordModelSize(config.model, entry.size, numCtx);
    }
    const gpu = Math.floor((entry.size_vram / entry.size) * 100);
    step.set({ gpu });
    if (gpu < 100 && surface) {
      const reading = thisMachine(config.url) ? await readVram() : undefined;
      const cause = placementCause(
        { size: entry.size, sizeVram: entry.size_vram },
        reading,
        numCtx,
      );
      log.warn("llm.placement", placementNote(config.model, gpu, cause), {
        model: config.model,
        gpu,
        size: entry.size,
        sizeVram: entry.size_vram,
        ...(numCtx !== undefined ? { numCtx } : {}),
        ...(reading
          ? { vramUsed: reading.usedBytes, vramTotal: reading.totalBytes }
          : {}),
        ...(cause ? { others: cause.othersBytes, cause: cause.kind } : {}),
      });
      /* One result warning however many calls ran: the latest reading. */
      log.surface(
        placementWarning(config.model, gpu, cause),
        PLACEMENT_WARNING_KIND,
      );
    }
    return gpu;
  } catch (error) {
    log.info(
      "llm.placement",
      `could not read /api/ps: ${(error as Error)?.message ?? error}`,
    );
    return undefined;
  }
}

/* ------------------------------------------------------------------ */
/* Ollama behind its OpenAI-compatible /v1 (40a, Da5)                  */
/* ------------------------------------------------------------------ */

/** The kind the `/v1` warning is surfaced under: one per job. */
export const OLLAMA_V1_WARNING_KIND = "llm.api";

/**
 * How long a probe that got no answer — a timeout, a refused connection,
 * a 5xx — is remembered (40a review): a hung server costs one 2 s wait
 * per this long, not one per render or call.
 */
export const OLLAMA_PROBE_RETRY_MS = 5 * 60 * 1000;

/** The probes: an answer for the process's life, no answer until `retryAt`. */
const ollamaProbes = new Map<
  string,
  { answer: Promise<string | undefined>; retryAt?: number }
>();

/** Test-only: forget every probe's answer. */
export function resetOllamaProbes(): void {
  ollamaProbes.clear();
}

/**
 * Whether `RECIPE_LLM_API=openai` is pointed at Ollama (40a, Da5, 38-Te7):
 * one `GET <server>/api/version` (the URL less a trailing `/v1`) — Ollama's
 * version, or `undefined` for anything else. A server that answers (2xx,
 * or a 4xx: not Ollama) is remembered for the process's life; no answer (a
 * timeout, a refused connection, a 5xx) for `OLLAMA_PROBE_RETRY_MS`; a
 * probe the caller's `signal` cut short not at all. `undefined` for any
 * other API. Never throws.
 */
export function ollamaBehindOpenAi(
  config: LlmConfig,
  {
    timeoutMs = LLM_STATUS_TIMEOUT_MS,
    signal,
  }: { timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<string | undefined> {
  if (config.api !== "openai") return Promise.resolve(undefined);
  const base = ollamaBase(config.url);
  const known = ollamaProbes.get(base);
  if (known && (known.retryAt === undefined || Date.now() < known.retryAt)) {
    return known.answer;
  }
  const timeout = AbortSignal.timeout(timeoutMs);
  const probe = (async (): Promise<{ version?: string; answered: boolean }> => {
    try {
      const response = await fetch(`${base}/api/version`, {
        headers: requestHeaders(config, { json: false }),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
      if (response.status >= 500) return { answered: false };
      if (!response.ok) return { answered: true };
      const body = (await response.json().catch(() => undefined)) as
        { version?: unknown } | undefined;
      const version =
        body && typeof body.version === "string" && body.version.trim()
          ? body.version.trim()
          : undefined;
      return { answered: true, ...(version ? { version } : {}) };
    } catch {
      return { answered: false };
    }
  })();
  const entry: { answer: Promise<string | undefined>; retryAt?: number } = {
    answer: probe.then(({ version, answered }) => {
      if (!answered) {
        if (signal?.aborted && !timeout.aborted) {
          /* The caller's abort says nothing about the server. */
          if (ollamaProbes.get(base) === entry) ollamaProbes.delete(base);
        } else {
          entry.retryAt = Date.now() + OLLAMA_PROBE_RETRY_MS;
        }
      }
      return version;
    }),
  };
  ollamaProbes.set(base, entry);
  return entry.answer;
}

/** The server's root: no trailing slash, no trailing `/v1`. */
function ollamaBase(url: string): string {
  return url.replace(/\/+$/, "").replace(/\/v1$/, "");
}

/** What the Settings line and an import's warning say (38-Te7). */
export function ollamaV1Warning(version: string, url: string): string {
  return `RECIPE_LLM_API=openai, but Ollama ${version} answers at ${displayUrl(ollamaBase(url))} — through its /v1 endpoint the context size (num_ctx) is not sent, so Ollama's own default applies and may cut a long page, and the unload, the reload and the GPU placement check do not run; set RECIPE_LLM_API=ollama`;
}

/** The job logs already told (one note per job, not per call). */
const toldOllamaV1 = new WeakSet<JobLog>();

/**
 * In a job, under `RECIPE_LLM_API=openai`: when the server is Ollama, a
 * `llm.api` warning — once in the log, and in the job's result (40a, Da5).
 */
async function warnOllamaBehindV1(
  config: LlmConfig,
  log: JobLog,
  signal: AbortSignal | undefined,
): Promise<void> {
  const version = await ollamaBehindOpenAi(config, { signal });
  if (!version) return;
  if (!toldOllamaV1.has(log)) {
    toldOllamaV1.add(log);
    /* The short form: a log line is capped (37-D2); the result says it all. */
    log.warn(
      "llm.api",
      `Ollama ${version} behind /v1: no num_ctx, unload, reload or placement check — set RECIPE_LLM_API=ollama`,
      { version },
    );
  }
  log.surface(ollamaV1Warning(version, config.url), OLLAMA_V1_WARNING_KIND);
}
