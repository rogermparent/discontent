/**
 * One model registry (61a): what this editor can read with, and which of it
 * an AI task gets — `modelFor(task, choice)` for `auto | local | claude`.
 *
 * Roger (2026-12-04): "Seems like I can't pick a model / ai to use for
 * recipe import when I could benefit from outsourcing to claude when the
 * system is overloaded." His answers: a picker per import (Local /
 * Claude) and a default **Auto** that goes to Claude when the GPU is busy
 * — the transcription lane holding it, the model landing on the CPU, or
 * the GPU queue's wait passing about 30 s.
 *
 * ## The models (`aiModels`)
 *
 * - **local**: the environment's model (`RECIPE_LLM_*`, D1 of epic 36),
 *   unless that is the Claude API — the Pi, where there is no local model.
 * - **claude**: the editor's own model when it is the Claude API
 *   (`RECIPE_LLM_API=anthropic`), else the Claude API beside a local model
 *   (`RECIPE_LLM_CLAUDE_API_KEY`, 47i's key; `claudeApiConfig`).
 *
 * Each entry says whether it is there and, when not, why — what the form
 * and Settings show beside a disabled option. The environment stays the
 * source of *which* local model.
 *
 * ## Auto (`modelFor`)
 *
 * - On the Pi (Claude only), Auto is Claude.
 * - With no local model, Claude when it is set up, else none.
 * - Otherwise the GPU is looked at, in code and with no model call
 *   (`gpuBusy`): busy and Claude set up → Claude; busy and no Claude key →
 *   the local model, and the reason says so; free → the local model.
 *
 * Auto never pauses or waits on the transcription lane (D2): it routes
 * around it. Nothing here starts, stops or signals any process.
 *
 * A curator run on the Claude API (58h, Dh2) is the exception to all of
 * it: its imports read with the run's Claude, or with none — never a local
 * model, whatever the choice.
 *
 * ## Tasks
 *
 * 61a's task is `import` (every kind: a page, pasted text, a video, a
 * photo). 61b moved the other AI tasks onto this registry (`AiTask`): fill
 * gaps, step uses, Edit with AI, grams, Add nutrition, look for
 * alternatives, the shopping list's Tidy and asks, and Ask. Each keeps its
 * own local model (`modelsForTask`, 61b Db3) and reads Settings' "AI model
 * for other tasks" when its request doesn't say (`taskModel.ts`).
 */
import {
  laneState,
  readLane,
  runningProcessNames,
  thisMachine,
  type LaneState,
} from "./gpuLane";
import { UsageError } from "../curation/errors";
import { jobContext, type JobRun, type JobTier } from "../jobs/context";
import { holdsHere, queueSnapshot, type QueueSnapshot } from "../jobs/queue";
import {
  importConfigIn,
  localModelBarred,
  type ChosenModel,
} from "./agentContext";
import {
  CLAUDE_BESIDE_KEY_ENV,
  claudeApiConfig,
  claudeRequested,
  llmConfig,
  llmUnconfiguredMessage,
  readOllamaLoaded,
  readVram,
  sameOllamaModel,
  type LlmConfig,
  type LoadedModel,
  type VramReading,
} from "./client";
import {
  AUTO_BUSY_WAIT_MS,
  MODEL_CHOICE_WORDS,
  type ModelChoice,
} from "./modelChoice";

export { AUTO_BUSY_WAIT_MS } from "./modelChoice";

/** What an AI task is (61a: imports; 61b the others). */
export type AiTask =
  | "import"
  /** Fill gaps from the source (45b): the page re-read and the estimate. */
  | "fill"
  /** What each step uses (47g): the edit box's "Suggest step uses". */
  | "uses"
  /** Edit with AI (47i). */
  | "edit"
  /** Add grams' "Ask the model for the rest" (51f). */
  | "grams"
  /** Add nutrition's "Ask the model for the missing" (58b). */
  | "nutrition"
  /** Look for alternatives with the model (46f). */
  | "alternatives"
  /** The shopping list's "Tidy with the model" (50b). */
  | "tidy"
  /** The shopping list's asks about merges (49b). */
  | "shopping"
  /** Ask (43q): a question becomes a page. */
  | "ask";

/** What a task does, for "Claude can't …" (61b). */
export const AI_TASK_DOING: Readonly<Record<AiTask, string>> = {
  import: "read this import",
  fill: "fill this recipe's gaps",
  uses: "read what each step uses",
  edit: "answer this request",
  grams: "weigh these lines",
  nutrition: "read these nutrients",
  alternatives: "look for alternatives",
  tidy: "tidy this list",
  shopping: "answer about this list",
  ask: "answer this question",
};

/**
 * 47i's own local model for the small edit tasks (`RECIPE_LLM_EDIT_MODEL`
 * on `RECIPE_LLM_URL`'s server, default `RECIPE_LLM_MODEL`): Edit with AI,
 * step uses, grams, nutrition and the shopping list's asks (61b Db3).
 */
export const EDIT_MODEL_ENV = "RECIPE_LLM_EDIT_MODEL";

/** The tasks whose local model is 47i's edit model (Db3). */
export const EDIT_MODEL_TASKS: ReadonlySet<AiTask> = new Set<AiTask>([
  "edit",
  "uses",
  "grams",
  "nutrition",
  "shopping",
]);

export type AiModelId = "local" | "claude";

/** One model this editor may read with, as the form and Settings show it. */
export interface AiModel {
  id: AiModelId;
  /** "Local (qwen3:8b)", "Claude (claude-sonnet-5)". */
  label: string;
  /** The model's own name, when it is set up. */
  model?: string;
  available: boolean;
  /** Why it is not available (shown beside the disabled option). */
  why?: string;
}

/** Every model, with its config — server-side only (the key is in it). */
export interface AiModels {
  local: AiModel & { config?: LlmConfig };
  claude: AiModel & { config?: LlmConfig };
  /** The editor's own model is the Claude API (the Pi): Auto is Claude. */
  claudeOnly: boolean;
}

/** `aiModels` as a browser may see it: no config, no key. */
export interface PublicAiModels {
  local: AiModel;
  claude: AiModel;
  claudeOnly: boolean;
}

/** Why there is no Claude here (the form's and Settings' words). */
export const NO_CLAUDE_WHY = `no Claude API key in this editor (${CLAUDE_BESIDE_KEY_ENV} in editor/.env)`;

/**
 * 61b review (Db10): why Claude is not asked for a caller that may not
 * spend it — a read-scoped API token on `/api/ask`, `/fill` or `/edit`.
 */
export const READ_ONLY_CLAUDE_WHY =
  "a read-only API token can't spend the Claude API";

/** Why there is no local model on a Claude-only editor (the Pi). */
export const CLAUDE_ONLY_WHY =
  "this editor reads with the Claude API only (RECIPE_LLM_API=anthropic)";

/** The models this editor has (see the module note). Never throws. */
export function aiModels(env: NodeJS.ProcessEnv = process.env): AiModels {
  const claudeOnly = claudeRequested(env);
  const base = llmConfig(env);
  const local: AiModels["local"] =
    !claudeOnly && base
      ? {
          id: "local",
          label: `Local (${base.model})`,
          model: base.model,
          available: true,
          config: base,
        }
      : {
          id: "local",
          label: "Local",
          available: false,
          why: claudeOnly ? CLAUDE_ONLY_WHY : llmUnconfiguredMessage(env),
        };
  const claudeConfig = claudeApiConfig(env);
  const claude: AiModels["claude"] = claudeConfig
    ? {
        id: "claude",
        label: `Claude (${claudeConfig.model})`,
        model: claudeConfig.model,
        available: true,
        config: claudeConfig,
      }
    : {
        id: "claude",
        label: "Claude",
        available: false,
        why: claudeOnly ? llmUnconfiguredMessage(env) : NO_CLAUDE_WHY,
      };
  return { local, claude, claudeOnly };
}

/** The registry without configs: what a page hands the browser. */
export function publicAiModels(models: AiModels = aiModels()): PublicAiModels {
  const strip = ({ config: _config, ...entry }: AiModels["local"]): AiModel => {
    void _config;
    return entry;
  };
  return {
    local: strip(models.local),
    claude: strip(models.claude),
    claudeOnly: models.claudeOnly,
  };
}

/**
 * The models `task` reads with (61b Db3): the registry, its local entry
 * swapped for the task's own local model — `local` when the caller names
 * one (Tidy's picked model), else the edit model for `EDIT_MODEL_TASKS`,
 * else the environment's. The Claude entry is the registry's, always.
 */
export function modelsForTask(
  task: AiTask,
  {
    env = process.env,
    local,
    models = aiModels(env),
  }: { env?: NodeJS.ProcessEnv; local?: LlmConfig; models?: AiModels } = {},
): AiModels {
  const base = models.local.config;
  if (!models.local.available || !base) return models;
  const edit = EDIT_MODEL_TASKS.has(task)
    ? env[EDIT_MODEL_ENV]?.trim()
    : undefined;
  const config = local ?? (edit ? { ...base, model: edit } : base);
  if (config === base) return models;
  return {
    ...models,
    local: {
      ...models.local,
      label: `Local (${config.model})`,
      model: config.model,
      config,
    },
  };
}

/* ------------------------------------------------------------------ */
/* Is the GPU busy? (Auto's question, answered in code)                */
/* ------------------------------------------------------------------ */

/**
 * VRAM held by something other than Ollama's own loaded models that makes
 * the GPU busy: `drive.sh gpu`'s 2048 MiB (53f) — the card is 8 GB and the
 * import model wants ~5.6–7.2 GB of it (40a).
 */
export const AUTO_OTHER_VRAM_BYTES = 2048 * 1024 * 1024;

/**
 * How long one model call is reckoned to hold the `gpu` slot, for the wait
 * estimate: a page's reading is ~5–45 s (the MCP tools' words), a photo's
 * transcription longer.
 */
export const AUTO_GPU_CALL_MS = 30_000;

/** The least a call still holding the slot is reckoned to need. */
export const AUTO_HOLDER_LEFT_MIN_MS = 5_000;

export {
  DEFAULT_GPU_BUSY_PROCESSES,
  GPU_BUSY_PROCESSES_ENV,
  PROC_DIR,
  gpuBusyProcesses,
  runningProcessNames,
} from "./gpuLane";

export type BusyCause = "transcription" | "vram" | "cpu" | "queue";

/** Why the GPU is busy, in a few words for the job step. */
export interface GpuBusy {
  cause: BusyCause;
  /** "GPU busy: the transcription lane is running (parakeet-cli)". */
  words: string;
  /** The numbers behind it, for the step's data. */
  data?: Record<string, unknown>;
}

/** One model Ollama has loaded (`/api/ps`); 62b moved it to the client. */
export type { LoadedModel } from "./client";

/** What `gpuBusy` looks at — each injectable, so a test needs no GPU. */
export interface BusyProbes {
  /** Names (`comm`) of this machine's running processes, stopped ones left out. */
  processes(): Promise<string[]>;
  /**
   * 63e: the lane as `/proc` reads it — comm and command line
   * (`laneState`); `processes` is matched by comm as well.
   */
  lane?(): Promise<LaneState>;
  vram(): Promise<VramReading | undefined>;
  /**
   * Ollama's loaded models, or undefined when it does not answer — or when
   * `signal` (the caller's: a dropped request, 61b review) aborts first.
   */
  loaded(
    config: LlmConfig,
    signal?: AbortSignal,
  ): Promise<LoadedModel[] | undefined>;
  gpuQueue(): Promise<QueueSnapshot | undefined>;
  /** This async context holds the `gpu` slot already (a re-entrant call). */
  holdsGpu(): boolean;
  now(): number;
}

export const DEFAULT_BUSY_PROBES: BusyProbes = {
  processes: () => runningProcessNames(),
  lane: () => laneState(),
  vram: () => readVram(),
  /* Ollama's `/api/ps`, or undefined (not Ollama, down, slow). */
  loaded: readOllamaLoaded,
  gpuQueue: () => queueSnapshot("gpu").catch(() => undefined),
  holdsGpu: () => holdsHere("gpu"),
  now: () => Date.now(),
};

/** The model is on this machine: only then is its GPU ours to read. */
function onThisMachine(config: LlmConfig): boolean {
  return thisMachine(config.url);
}

function gigabytes(bytes: number): string {
  return `${(bytes / 1e9).toFixed(1)} GB`;
}

/**
 * The `gpu` slot's estimated wait for a new call in `tier`: what is left of
 * the holder's call (at least `AUTO_HOLDER_LEFT_MIN_MS`), and a whole call
 * for each waiter ahead — every `interactive` one, and for a `batch` call
 * the `batch` ones too.
 */
export function estimatedGpuWaitMs(
  snapshot: Pick<QueueSnapshot, "holder" | "waiters">,
  tier: JobTier,
  now: number,
): number {
  let wait = 0;
  if (snapshot.holder) {
    wait += Math.max(
      AUTO_HOLDER_LEFT_MIN_MS,
      AUTO_GPU_CALL_MS - Math.max(0, now - snapshot.holder.since),
    );
  }
  const ahead = snapshot.waiters.filter(
    (waiter) => tier === "batch" || waiter.tier === "interactive",
  );
  return wait + ahead.length * AUTO_GPU_CALL_MS;
}

/**
 * Is the GPU busy for `config`'s model? In this order, in code, with no
 * model call — and never throwing (a probe that fails says "not busy"):
 *
 * 1. **transcription** — a transcription process is running
 *    (`gpuBusyProcesses`);
 * 2. **vram** — something besides Ollama's own loaded models holds
 *    `AUTO_OTHER_VRAM_BYTES` or more (`drive.sh gpu`'s rule);
 * 3. **cpu** — Ollama has the model loaded, not wholly on the GPU (`/api/ps`
 *    `size_vram` < `size`: the placement check's reading, 37b);
 * 4. **queue** — the `gpu` slot's estimated wait passes `AUTO_BUSY_WAIT_MS`
 *    (`estimatedGpuWaitMs`; not when this context holds the slot already).
 *
 * 1–3 only for a model on this machine (a loopback URL): another host's
 * GPU is not this machine's to read, as the placement check's VRAM reading
 * (40a) is not. The queue is this machine's whatever the model's host.
 */
export async function gpuBusy(
  config: LlmConfig,
  {
    probes = DEFAULT_BUSY_PROBES,
    tier = "interactive",
    env = process.env,
    signal,
  }: {
    probes?: BusyProbes;
    tier?: JobTier;
    env?: NodeJS.ProcessEnv;
    /** The caller's abort: the `/api/ps` read stops with it (61b review). */
    signal?: AbortSignal;
  } = {},
): Promise<GpuBusy | undefined> {
  const here = onThisMachine(config);
  if (here) {
    const lane = (await readLane(probes, env)).running;
    if (lane) {
      return {
        cause: "transcription",
        words: `GPU busy: the transcription lane is running (${lane})`,
        data: { process: lane },
      };
    }
  }
  const loaded = here
    ? await probes.loaded(config, signal).catch(() => undefined)
    : undefined;
  /* 61a review (Da2: a failed probe is not busy): when Ollama's `/api/ps`
   * does not answer, what it holds is unknown — its own model would count
   * as another program's VRAM — so the VRAM rule is not asked at all. */
  const ollamaUnread = config.api === "ollama" && loaded === undefined;
  if (here && !ollamaUnread) {
    const vram = await probes.vram().catch(() => undefined);
    if (vram) {
      const ollamaHeld = (loaded ?? []).reduce(
        (sum, model) =>
          sum + (typeof model.size_vram === "number" ? model.size_vram : 0),
        0,
      );
      const others = Math.max(0, vram.usedBytes - ollamaHeld);
      if (others >= AUTO_OTHER_VRAM_BYTES) {
        return {
          cause: "vram",
          words: `GPU busy: another program holds ~${gigabytes(others)} of VRAM`,
          data: {
            others,
            vramUsed: vram.usedBytes,
            vramTotal: vram.totalBytes,
          },
        };
      }
    }
  }
  const entry = loaded?.find(
    (model) =>
      sameOllamaModel(model.name, config.model) ||
      sameOllamaModel(model.model, config.model),
  );
  if (
    entry &&
    typeof entry.size === "number" &&
    entry.size > 0 &&
    typeof entry.size_vram === "number" &&
    entry.size_vram < entry.size
  ) {
    const gpu = Math.floor((entry.size_vram / entry.size) * 100);
    return {
      cause: "cpu",
      words: `GPU busy: ${config.model} sits ${gpu}% on the GPU, the rest on the CPU`,
      data: { gpu },
    };
  }
  if (!probes.holdsGpu()) {
    const snapshot = await probes.gpuQueue().catch(() => undefined);
    if (snapshot) {
      const waitMs = estimatedGpuWaitMs(snapshot, tier, probes.now());
      if (waitMs > AUTO_BUSY_WAIT_MS) {
        const waiting = snapshot.waiters.length;
        return {
          cause: "queue",
          words: `GPU busy: the queue's wait is about ${Math.round(waitMs / 1000)} s (${snapshot.holder ? "a call holds it" : "no holder"}, ${waiting} waiting)`,
          data: { waitMs, waiting, held: !!snapshot.holder },
        };
      }
    }
  }
  return undefined;
}

/* ------------------------------------------------------------------ */
/* modelFor                                                            */
/* ------------------------------------------------------------------ */

/** Why the decision went the way it did (the step's `why`). */
export type DecisionWhy =
  /** A curator run on the Claude API (58h). */
  | "claude-run"
  /** The choice named it, and it is there. */
  | "chosen"
  /** Settings named one that is not there: Auto's rule instead. */
  | "fallback"
  /** Auto on a Claude-only editor (the Pi). */
  | "claude-only"
  /** Auto with no local model: Claude. */
  | "no-local"
  /** Auto, the GPU free. */
  | "gpu-free"
  /** Auto, the GPU busy: Claude. */
  | "gpu-busy"
  /** Auto, the GPU busy and no Claude: the local model anyway. */
  | "busy-no-claude"
  /** Auto on a task read with Claude first where it is set up (61b Db4: step uses). */
  | "claude-first"
  /**
   * 65d (Roger on 61's b02): Auto for the other AI tasks read with the
   * model last picked explicitly (`ModelForOptions.prefer`).
   */
  | "last-pick"
  /** 65d: Auto for the other AI tasks with no pick yet: Claude, a key being set up. */
  | "claude-default"
  /**
   * 62b: Auto chose the local model, and at the load the GPU had no room
   * for it — Claude read instead (the second `model.choose` step).
   */
  | "gpu-full"
  /** No model at all. */
  | "none";

/** What `modelFor` answers: which model, and why (one job step). */
export interface ModelDecision {
  task: AiTask;
  choice: ModelChoice;
  /** Where the choice came from: the request, or Settings' default. */
  from: "request" | "settings";
  use: AiModelId | "none";
  config?: LlmConfig;
  why: DecisionWhy;
  /** One sentence, under `LOG_TEXT_MAX_CHARS` (200). */
  reason: string;
  busy?: GpuBusy;
  /**
   * 62b: Auto's local model, should the GPU have no room for it at the
   * load: the Claude to read with instead, or why there is none. Only on
   * Auto's local decisions (`gpu-free`, `busy-no-claude`).
   */
  gpuFull?: { claude?: LlmConfig; noClaudeWhy?: string };
}

/**
 * The model a job's work reads with (`withChosenModel`), from its
 * decision: 62b's `gpuFull` too, so a full GPU at the load re-decides to
 * Claude (`switchToClaude`). The object is the job's: a switch changes it,
 * and `modelUsedAfter` reads it back.
 */
export function chosenOf(decision: ModelDecision, job?: JobRun): ChosenModel {
  return {
    use: decision.use,
    ...(decision.config ? { config: decision.config } : {}),
    reason: decision.reason,
    ...(decision.gpuFull
      ? {
          gpuFull: {
            ...decision.gpuFull,
            task: decision.task,
            ...(job ? { job } : {}),
          },
        }
      : {}),
  };
}

/** The decision as it stands after the work: Claude's, when 62b switched. */
export function decisionAfter(
  decision: ModelDecision,
  chosen: ChosenModel,
): ModelDecision {
  if (!chosen.switched || chosen.use !== "claude" || !chosen.config) {
    return decision;
  }
  const { gpuFull: _gpuFull, ...rest } = decision;
  void _gpuFull;
  return {
    ...rest,
    use: "claude",
    config: chosen.config,
    why: "gpu-full",
    reason: chosen.switched.reason,
  };
}

export interface ModelForOptions {
  /** The choice came from the request (strict) rather than Settings. */
  explicit?: boolean;
  /** The task needs a model that reads pictures (a photo import). */
  vision?: boolean;
  /** The local vision model, when `vision` (default `RECIPE_LLM_VISION_MODEL`'s). */
  localVision?: () => LlmConfig | undefined;
  /**
   * 61b (Db4): Auto reads with Claude wherever it is set up, with no look
   * at the GPU — step uses, where 47g measured the local model no better
   * than the automatic guess (Dg2).
   */
  claudeFirst?: boolean;
  /**
   * 65d (Roger on 61's b02): Auto for the other AI tasks tries this model
   * first — the last one picked explicitly (`last-pick`), or Claude when
   * nothing has been picked (`claude-default`) — and falls back to the
   * other when it can't read: Claude not set up (or barred, Db10); the
   * local model not set up, the GPU busy, or (at the load) the lane or a
   * full GPU (62b, 63e). Imports pass none: their Auto is unchanged.
   */
  prefer?: AutoPreference;
  models?: AiModels;
  probes?: BusyProbes;
  tier?: JobTier;
  env?: NodeJS.ProcessEnv;
  /**
   * The caller's abort, for Auto's `/api/ps` read (61b review): Ask's
   * dropped request stops waiting on it.
   */
  signal?: AbortSignal;
}

/** 65d: what Auto tries first for one of the other AI tasks, and why. */
export interface AutoPreference {
  use: AiModelId;
  /** The model last picked explicitly, or no pick yet (Claude). */
  why: "last-pick" | "claude-default";
}

/** Who is used, in a few words: "Claude (claude-sonnet-5)", "the local model (qwen3:8b)". */
export function usedWords(decision: Pick<ModelDecision, "use" | "config">) {
  if (decision.use === "none" || !decision.config) return "no model";
  return decision.use === "claude"
    ? `Claude (${decision.config.model})`
    : `the local model (${decision.config.model})`;
}

/**
 * The model `task` reads with, for `choice` (see the module note). An
 * explicit choice (`explicit`, from the request) of a model that is not
 * there is a `UsageError` saying why; a choice from Settings that is not
 * there falls back to Auto's rule, and the reason says so.
 */
export async function modelFor(
  task: AiTask,
  choice: ModelChoice,
  options: ModelForOptions = {},
): Promise<ModelDecision> {
  const from = options.explicit ? "request" : "settings";
  const base = { task, choice, from } as const;
  /* 58h (Dh2): a Claude run's imports read with its Claude, or none. */
  if (localModelBarred()) {
    const config = importConfigIn(undefined);
    return config
      ? {
          ...base,
          use: "claude",
          config,
          why: "claude-run",
          reason:
            "a curator run on the Claude API reads its imports with Claude (58h)",
        }
      : {
          ...base,
          use: "none",
          why: "claude-run",
          reason:
            "a curator run on the Claude API never asks a local model, and no Claude API is set up for its imports",
        };
  }
  const models = options.models ?? aiModels(options.env);
  const local = localEntry(models, options);
  const { claude } = models;
  if (choice === "claude" || choice === "local") {
    const entry = choice === "claude" ? claude : local;
    if (entry.available && entry.config) {
      return {
        ...base,
        use: entry.id,
        config: entry.config,
        why: "chosen",
        reason: `${MODEL_CHOICE_WORDS[choice]} was chosen`,
      };
    }
    const why = entry.why ?? "it is not set up here";
    if (options.explicit) {
      throw new UsageError(
        `${MODEL_CHOICE_WORDS[choice]} can't ${AI_TASK_DOING[task]}: ${why}.`,
      );
    }
    const auto = await autoDecision(base, local, claude, models, options);
    return {
      ...auto,
      why: "fallback",
      reason: capped(
        `Settings say ${MODEL_CHOICE_WORDS[choice]}, but ${why} — ${auto.reason}`,
      ),
    };
  }
  return autoDecision(base, local, claude, models, options);
}

/** The local entry, for a photo task only when there is a local vision model. */
function localEntry(
  models: AiModels,
  options: ModelForOptions,
): AiModels["local"] {
  if (!options.vision || !models.local.available) return models.local;
  const vision = options.localVision?.();
  if (vision) return models.local;
  return {
    id: "local",
    label: models.local.label,
    available: false,
    why: "no local vision model (RECIPE_LLM_VISION_MODEL)",
  };
}

async function autoDecision(
  base: Pick<ModelDecision, "task" | "choice" | "from">,
  local: AiModels["local"],
  claude: AiModels["claude"],
  models: AiModels,
  options: ModelForOptions,
): Promise<ModelDecision> {
  if (!local.available || !local.config) {
    /* Db4: a Claude-first task (step uses) whose local model is gated off
     * reads with Claude because it is Claude first, not for want of one. */
    if (
      options.claudeFirst &&
      !models.claudeOnly &&
      claude.available &&
      claude.config
    ) {
      return {
        ...base,
        use: "claude",
        config: claude.config,
        why: "claude-first",
        reason: "this task reads with Claude where it is set up (47g)",
      };
    }
    if (claude.available && claude.config) {
      return {
        ...base,
        use: "claude",
        config: claude.config,
        why: models.claudeOnly ? "claude-only" : "no-local",
        reason: models.claudeOnly
          ? "this editor reads with the Claude API only"
          : `no local model here (${local.why ?? "not set up"}) — reading with Claude`,
      };
    }
    return {
      ...base,
      use: "none",
      why: "none",
      reason:
        claude.why === READ_ONLY_CLAUDE_WHY
          ? `no local model here, and ${READ_ONLY_CLAUDE_WHY}`
          : "no model is set up in this editor",
    };
  }
  const prefer = options.prefer;
  /* Step uses stay Claude first (47g Db4) unless Local was picked last. */
  if (
    options.claudeFirst &&
    prefer?.use !== "local" &&
    claude.available &&
    claude.config
  ) {
    return {
      ...base,
      use: "claude",
      config: claude.config,
      why: "claude-first",
      reason: "this task reads with Claude where it is set up (47g)",
    };
  }
  /* 65d: Claude first — picked last, or nothing picked yet. */
  if (prefer?.use === "claude" && claude.available && claude.config) {
    return {
      ...base,
      use: "claude",
      config: claude.config,
      why: prefer.why,
      reason:
        prefer.why === "last-pick"
          ? "your last pick was Claude"
          : "nothing picked yet, and Claude is set up here",
    };
  }
  /* 65d: what the reason says of the pick when Auto's own rule decides. */
  const picked =
    prefer?.why !== "last-pick"
      ? (reason: string) => reason
      : prefer.use === "local"
        ? (reason: string) => `your last pick was Local; ${reason}`
        : (reason: string) =>
            `your last pick was Claude, but ${claude.why ?? "it is not set up here"}; ${reason}`;
  const decided = await localOrBusy(
    base,
    local.config,
    claude,
    options,
    prefer?.why === "last-pick" && prefer.use === "local",
  );
  return { ...decided, reason: capped(picked(decided.reason)) };
}

/**
 * Auto's own rule with a local model here (61a): the local model while the
 * GPU is free, Claude when it is busy (the local model anyway with no
 * Claude). `lastPickLocal` (65d): the free GPU's answer is the pick's.
 */
async function localOrBusy(
  base: Pick<ModelDecision, "task" | "choice" | "from">,
  localConfig: LlmConfig,
  claude: AiModels["claude"],
  options: ModelForOptions,
  lastPickLocal: boolean,
): Promise<ModelDecision> {
  const busy = await gpuBusy(localConfig, {
    ...(options.probes ? { probes: options.probes } : {}),
    ...(options.tier ? { tier: options.tier } : {}),
    ...(options.env ? { env: options.env } : {}),
    ...(options.signal ? { signal: options.signal } : {}),
  });
  /* 62b: should the GPU have no room at the load after all, Auto reads
   * with Claude, or says why it can't. */
  const gpuFull =
    claude.available && claude.config
      ? { claude: claude.config }
      : {
          noClaudeWhy:
            claude.why === READ_ONLY_CLAUDE_WHY
              ? READ_ONLY_CLAUDE_WHY
              : "there is no Claude API key here",
        };
  if (!busy) {
    return {
      ...base,
      use: "local",
      config: localConfig,
      why: lastPickLocal ? "last-pick" : "gpu-free",
      reason: "the GPU is free — reading locally",
      gpuFull,
    };
  }
  if (claude.available && claude.config) {
    return {
      ...base,
      use: "claude",
      config: claude.config,
      why: "gpu-busy",
      reason: capped(`${busy.words} — reading with Claude`),
      busy,
    };
  }
  return {
    ...base,
    use: "local",
    config: localConfig,
    why: "busy-no-claude",
    reason: capped(
      `${busy.words}, and ${claude.why === READ_ONLY_CLAUDE_WHY ? READ_ONLY_CLAUDE_WHY : "no Claude API key here"} — reading locally`,
    ),
    busy,
    gpuFull,
  };
}

/** The step log keeps strings to 200 characters (37-D2): stay under. */
function capped(text: string): string {
  return text.length > 190 ? `${text.slice(0, 189)}…` : text;
}

/**
 * Decide, as one job step (`model.choose`): the choice, where it came
 * from, the model used and why. A `UsageError` (an explicit choice that is
 * not there) fails the step and the job.
 */
export async function chooseModel(
  task: AiTask,
  choice: ModelChoice,
  options: ModelForOptions & { job?: JobRun } = {},
): Promise<ModelDecision> {
  const { job: run, ...rest } = options;
  const job = jobContext(run);
  return job.log.step(
    "model.choose",
    { task, choice, from: options.explicit ? "request" : "settings" },
    async (step) => {
      const decision = await modelFor(task, choice, {
        tier: job.tier,
        ...rest,
      });
      step.set({
        use: decision.use,
        ...(decision.config ? { model: decision.config.model } : {}),
        why: decision.why,
        reason: decision.reason,
        ...(decision.busy
          ? { busy: decision.busy.cause, ...decision.busy.data }
          : {}),
      });
      return decision;
    },
  );
}
