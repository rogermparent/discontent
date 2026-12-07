/**
 * The curator's model and context, visible to the imports it starts (51a,
 * Da2). An import a tool runs from an agent run reads the page with the
 * local model; when that is the agent's own model, asking Ollama for a
 * different `num_ctx` than the run's reloads it (measured once at 14 s, epic
 * 51's context). So the agent run sets its model and `num_ctx` here, around
 * the loop, and an import on the same model asks for the run's — never
 * smaller than its own need, since a run's context is the largest step.
 * Nothing sets it outside an agent run, so an import in the editor, the CLI
 * or a test sizes its context as before.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import type { JobRun } from "../jobs/context";
import type { GpuFit, LlmConfig } from "./client";

interface AgentModel {
  model: string;
  numCtx: number;
}

/*
 * 51b review 6: the stores live on `globalThis`, as the queue's holds do
 * (`queue.ts`): Next bundles a module once per route, so a module-level
 * store set by the agent's job would be a different store from the one an
 * import's code reads in another bundle.
 */
interface AgentContextGlobal {
  __discontentAgentModel?: AsyncLocalStorage<AgentModel>;
  __discontentNotesLearningHeld?: AsyncLocalStorage<NotesHold>;
  __discontentClaudeRun?: AsyncLocalStorage<ClaudeRun>;
  __discontentChosenModel?: AsyncLocalStorage<ChosenModel>;
}

/**
 * 61a: the model a job's imports read with, as `modelFor` chose it at the
 * job's start (`model.choose`): the local model, the Claude API, or none.
 */
export interface ChosenModel {
  use: "local" | "claude" | "none";
  /** The config read with; none for `none`. */
  config?: LlmConfig;
  /** 61b: why — for a task that says "nothing was asked" with `none`. */
  reason?: string;
  /**
   * 62b: Auto chose the local model — what to do if the GPU turns out to
   * have no room for it at the load (`GpuFullError`): read with `claude`,
   * or, with none, fail saying `noClaudeWhy`. Unset for Local (the refusal
   * stands) and for a Claude or no-model decision.
   */
  gpuFull?: {
    claude?: LlmConfig;
    noClaudeWhy?: string;
    /** The task, for the second `model.choose` step. */
    task?: string;
    /** The job whose log the switch is written to, when the call has none. */
    job?: JobRun;
    /**
     * Aborted at the switch (62b review): the job's calls waiting on the
     * `gpu` line stop waiting and read with Claude.
     */
    onSwitch?: AbortController;
  };
  /**
   * 62b: set when the GPU had no room and Auto switched to Claude — `use`
   * and `config` are Claude's from then on, for the rest of the job.
   */
  switched?: { from: string; reason: string; fit: GpuFit };
}

/** 58h (Dh2): a run on the Claude API, and the Claude its imports may ask. */
interface ClaudeRun {
  /** The Claude API config an import reads with; none: the model is off. */
  config?: LlmConfig;
}

function contextGlobal(): AgentContextGlobal {
  return globalThis as AgentContextGlobal;
}

function modelStore(): AsyncLocalStorage<AgentModel> {
  return (contextGlobal().__discontentAgentModel ??= new AsyncLocalStorage());
}

/** One held dry run's notes: whether a learning was held back in it. */
interface NotesHold {
  heldBack: boolean;
}

function notesStore(): AsyncLocalStorage<NotesHold> {
  return (contextGlobal().__discontentNotesLearningHeld ??=
    new AsyncLocalStorage());
}

/** Run `work` as an agent run on `model` at `numCtx` (a local model's). */
export function withAgentModel<T>(agent: AgentModel, work: () => T): T {
  return modelStore().run(agent, work);
}

/**
 * The `num_ctx` an import on `config` should ask for inside an agent run on
 * the same model; nothing for another model or outside a run.
 */
export function agentNumCtxFor(config: {
  model: string;
  api: string;
}): number | undefined {
  const agent = modelStore().getStore();
  if (!agent || config.api === "anthropic") return undefined;
  return agent.model === config.model ? agent.numCtx : undefined;
}

/**
 * 51b (Db4): a curator plan's held dry run reads a page without teaching
 * the site's notes selector. Learning asks the edit model (`RECIPE_LLM_MODEL`,
 * qwen3:8b beside a qwen3.5:9b curator: a model swap on an 8 GB card, 51a's
 * baseline e run 1) and stores the selector in the settings, a write during
 * a dry run. The held dry run's preview never shows notes; the import the
 * person approves runs outside this and learns as ever.
 *
 * Run `work` with notes learning held back (a plan's held dry run).
 */
export function withoutNotesLearning<T>(work: () => T): T {
  return notesStore().run({ heldBack: false }, work);
}

/** Whether an import here must not ask a model to learn a notes selector. */
export function notesLearningHeld(): boolean {
  return notesStore().getStore() !== undefined;
}

/**
 * Say that this dry run held a notes learning back (51b review 7): the page
 * has a Notes heading the import would have asked a model to read, so the
 * import the person approves may carry notes the preview didn't.
 */
export function markNotesHeldBack(): void {
  const hold = notesStore().getStore();
  if (hold) hold.heldBack = true;
}

/** Whether this held dry run held a notes learning back. */
export function notesHeldBack(): boolean {
  return notesStore().getStore()?.heldBack === true;
}

function claudeRunStore(): AsyncLocalStorage<ClaudeRun> {
  return (contextGlobal().__discontentClaudeRun ??= new AsyncLocalStorage());
}

/**
 * 58h (Dh2): run `work` as a curator run on the Claude API. Everything it
 * starts — a held import's dry run, the preferred-source approvals at its
 * end, a Save of its held import later (`review.ts`) — never loads a local
 * model: a Claude run is chosen to stay off the GPU, and the GPU may be
 * someone else's (58h's snacks run loaded qwen3:8b on the CPU at 1 tok/s
 * while a transcription held the card). An import reads with `claude` (the
 * run's own Claude API config) where the page needs a model, or with none
 * (`llm: "off"`'s path: the JSON-LD and the parsers) when there is none.
 */
export function withClaudeRun<T>(
  claude: LlmConfig | undefined,
  work: () => T,
): T {
  const config = claude?.api === "anthropic" ? claude : undefined;
  return claudeRunStore().run(config ? { config } : {}, work);
}

/** Whether this is a Claude run's work (58h, Dh2): no local model at all. */
export function localModelBarred(): boolean {
  return claudeRunStore().getStore() !== undefined;
}

/**
 * The model an import may read with (58h, Dh2): `config` as given outside
 * a Claude run, or when it is the Claude API itself; inside one, a local
 * (Ollama or OpenAI-style) config is swapped for the run's Claude, or none.
 */
export function importConfigIn(
  config: LlmConfig | undefined,
): LlmConfig | undefined {
  const run = claudeRunStore().getStore();
  if (!run || config?.api === "anthropic") return config;
  return run.config;
}

function chosenModelStore(): AsyncLocalStorage<ChosenModel> {
  return (contextGlobal().__discontentChosenModel ??= new AsyncLocalStorage());
}

/**
 * 61a: run `work` — one job's import — reading with `chosen` (the job's
 * `model.choose` step): `importLlmConfig` and `visionConfig` answer it
 * instead of the environment's model. A Claude run's rule (58h) still
 * holds over it: `importConfigIn` never lets a local model through there.
 */
export function withChosenModel<T>(chosen: ChosenModel, work: () => T): T {
  return chosenModelStore().run(chosen, work);
}

/** The model this job's imports were given (61a), or none outside such a job. */
export function chosenModel(): ChosenModel | undefined {
  return chosenModelStore().getStore();
}
