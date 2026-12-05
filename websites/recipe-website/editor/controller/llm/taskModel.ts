/**
 * The other AI tasks on the model registry (61b): which model fill gaps,
 * step uses, Edit with AI, grams, Add nutrition, look for alternatives,
 * the shopping list's Tidy and asks, and Ask read with.
 *
 * - **The choice** is the request's (`model`: Auto, Local or Claude —
 *   strict, as an import's, Da3), else Settings › Tools › "AI model for
 *   other tasks" (`taskModel`), else Auto.
 * - **The models** are the registry's, each task with its own local model
 *   (`modelsForTask`, Db3): 47i's edit model for the edit tasks, Tidy's
 *   picked one, the environment's for the rest.
 * - **Auto** is `modelFor`'s: the local model while the GPU is free and
 *   Claude when it is busy — 47i's "local first, Claude as the fallback"
 *   (Roger, 2026-11-17) with the GPU free. Step uses read with Claude first
 *   where it is set up (47g Dg2, Db4), and a local model only when
 *   `RECIPE_LLM_USES` opts it in or the choice is Local.
 * - **Once per job** (Da1, Db2): a task that runs as a job decides at its
 *   start, as one `model.choose` step (`withTaskModel` in `kinds.ts`); Ask,
 *   which is no job, decides per request with no step (Db6).
 *
 * Nothing here starts, stops or signals another process (D2).
 */
import type { ModelUsed } from "recipe-website-common/util/modelUsed";
import type { JobRun } from "../jobs/context";
import { localModelBarred } from "./agentContext";
import {
  AI_TASK_DOING,
  chooseModel,
  modelFor,
  modelsForTask,
  type AiModels,
  type AiTask,
  type BusyProbes,
  type ModelDecision,
} from "./aiModels";
import type { LlmConfig } from "./client";
import { MODEL_CHOICE_WORDS, type ModelChoice } from "./modelChoice";
import { readerLabel } from "./readerLabel";
import { usesModelAsked } from "./suggestUses";

/** What a task asks for. */
export interface TaskModelAsk {
  task: AiTask;
  /** The request's choice (strict); unset: Settings' default. */
  choice?: ModelChoice;
  /** Tidy's picked local model, in place of the task's own (Db3). */
  local?: LlmConfig;
  /** The models, when the caller has them (tests, Tidy's list). */
  models?: AiModels;
}

/** Why the local model is not asked what each step uses (47g Dg2). */
export const USES_LOCAL_WHY =
  "what each step uses is asked of a local model only with RECIPE_LLM_USES=1 — 47g measured it no better than the automatic guess";

/**
 * Decide the model `ask.task` reads with: one `model.choose` step when
 * `job` is given, else none. Undefined when nothing was named and this
 * editor has no model at all (CI, a bare checkout): the task runs as it
 * did before 61b and says "no model is set up" itself (Da5). A `UsageError`
 * for a named choice that is not set up here (Da3).
 */
export async function decideTaskModel(
  ask: TaskModelAsk,
  {
    job,
    env = process.env,
    probes,
  }: { job?: JobRun; env?: NodeJS.ProcessEnv; probes?: BusyProbes } = {},
): Promise<ModelDecision | undefined> {
  let models =
    ask.models ??
    modelsForTask(ask.task, {
      env,
      ...(ask.local ? { local: ask.local } : {}),
    });
  if (
    (!ask.choice || ask.choice === "auto") &&
    !models.local.available &&
    !models.claude.available &&
    !localModelBarred()
  ) {
    return undefined;
  }
  const choice = ask.choice ?? (await taskModelDefault());
  if (ask.task === "uses" && choice === "auto") {
    models = usesGated(models, env);
  }
  const options = {
    explicit: ask.choice !== undefined,
    models,
    env,
    ...(ask.task === "uses" ? { claudeFirst: true } : {}),
    ...(probes ? { probes } : {}),
  };
  const decision = await (job
    ? chooseModel(ask.task, choice, { ...options, job })
    : modelFor(ask.task, choice, options));
  /* Step uses with no Claude and a local model nobody opted in: say why. */
  return decision.use === "none" &&
    ask.task === "uses" &&
    models.local.why === USES_LOCAL_WHY
    ? { ...decision, reason: USES_LOCAL_WHY }
    : decision;
}

/**
 * Step uses under Auto (47g Dg2, Db4): the local model is not asked unless
 * `RECIPE_LLM_USES` opts it in — Claude is, where it is set up.
 */
function usesGated(models: AiModels, env: NodeJS.ProcessEnv): AiModels {
  if (!models.local.available || usesModelAsked(models.local.config, env)) {
    return models;
  }
  return {
    ...models,
    local: { ...models.local, available: false, why: USES_LOCAL_WHY },
  };
}

/** Settings' "AI model for other tasks", or Auto. */
async function taskModelDefault(): Promise<ModelChoice> {
  const { readTaskModelSetting } = await import("./importModelSetting");
  return readTaskModelSetting();
}

/**
 * Before a job starts (the edit page's actions, the routes, the CLI): why
 * `choice` can't answer `task` here, or undefined when it can. A named
 * Local or Claude must be set up (Da3); Auto or Settings' default needs
 * some model. The job's `model.choose` step makes the real decision.
 */
export function taskModelProblem(
  task: AiTask,
  choice: ModelChoice | undefined,
  models: AiModels = modelsForTask(task),
): string | undefined {
  if (choice === "local" || choice === "claude") {
    const entry = choice === "claude" ? models.claude : models.local;
    return entry.available
      ? undefined
      : `${MODEL_CHOICE_WORDS[choice]} can't ${AI_TASK_DOING[task]}: ${entry.why ?? "it is not set up here"}`;
  }
  const gated =
    task === "uses" && choice !== "local"
      ? usesGated(models, process.env)
      : models;
  if (gated.local.available || gated.claude.available) return undefined;
  return models.local.available
    ? (gated.local.why ?? "no model is set up in this editor")
    : "no model is set up in this editor (RECIPE_LLM_URL, or the Claude API)";
}

/**
 * Who a task will be asked of, said before its job decides: the model
 * itself for a named choice, or both for Auto ("local model qwen3:8b, or
 * the Claude API when the GPU is busy").
 */
export function taskModelLabel(
  task: AiTask,
  choice: ModelChoice | undefined,
  models: AiModels = modelsForTask(task),
): string {
  const local = models.local.available ? models.local.config : undefined;
  const claude = models.claude.available ? models.claude.config : undefined;
  if (choice === "claude" && claude) return readerLabel(claude);
  if (choice === "local" && local) return readerLabel(local);
  if (local && claude) {
    return task === "uses"
      ? readerLabel(claude)
      : `${readerLabel(local)}, or ${readerLabel(claude)} when the GPU is busy`;
  }
  const only = local ?? claude;
  return only ? readerLabel(only) : "no model";
}

/** A decision as a result carries it (`ModelUsed`): no config, no key. */
export function modelUsedOf(decision: ModelDecision): ModelUsed {
  return {
    use: decision.use,
    ...(decision.config ? { model: decision.config.model } : {}),
    choice: decision.choice,
    from: decision.from,
    why: decision.why,
    reason: decision.reason,
  };
}
