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
 * - **Auto** (65d, Roger on 61's b02: "Track the last model explicitly
 *   used and have auto default to that one and fall back to the other.
 *   Default to Claude when a key is present otherwise") reads with the
 *   model last picked explicitly (`lastTaskModel` in Settings, recorded
 *   here), else Claude where a key is set up — falling back to the other
 *   when it can't: no Claude (or a read token, Db10), or the local model
 *   busy, beside the lane or refused at the load (62b, 63e). With Local
 *   picked last it is 61b's rule: the local model while the GPU is free,
 *   Claude when it is busy. Step uses read with Claude first where it is
 *   set up (47g Dg2, Db4) unless Local was picked last, and a local model
 *   only when `RECIPE_LLM_USES` opts it in or the choice is Local.
 *   Imports' Auto (61a) is unchanged.
 * - **Once per job** (Da1, Db2): a task that runs as a job decides at its
 *   start, as one `model.choose` step (`withTaskModel` in `kinds.ts`); Ask,
 *   which is no job, decides per request with no step (Db6).
 *
 * Nothing here starts, stops or signals another process (D2).
 */
import type { ModelUsed } from "recipe-website-common/util/modelUsed";
import type { JobRun } from "../jobs/context";
import { ForbiddenError } from "../curation/errors";
import { localModelBarred } from "./agentContext";
import {
  AI_TASK_DOING,
  READ_ONLY_CLAUDE_WHY,
  chooseModel,
  modelFor,
  modelsForTask,
  type AiModels,
  type AiTask,
  type AutoPreference,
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
  /**
   * 61b review (Db10): the caller may not spend the Claude API — a
   * read-scoped API token. Auto and Settings' default read locally (or
   * with no model); a named Claude is refused before this (403).
   */
  noClaude?: boolean;
  /**
   * 65d review: a named choice that is not the person's pick now — a Tidy
   * card asked again on its run's own model. Read as named, never
   * remembered as the last pick.
   */
  notAPick?: true;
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
    signal,
  }: {
    job?: JobRun;
    env?: NodeJS.ProcessEnv;
    probes?: BusyProbes;
    /** The caller's abort, for Auto's `/api/ps` read (Ask's request, Db6). */
    signal?: AbortSignal;
  } = {},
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
  /* Db10: barred after the check above, so a Claude-only editor (the Pi)
   * answers "no model" for a read token rather than running as before 61b
   * — which would read with its own model, Claude. */
  if (ask.noClaude) models = withoutClaude(models);
  const choice = ask.choice ?? (await taskModelDefault());
  if (ask.task === "uses" && choice === "auto") {
    models = usesGated(models, env);
  }
  /* 65d (Roger on 61's b02): Auto tries the model picked last, else Claude. */
  const prefer =
    choice === "auto" && !localModelBarred()
      ? await autoPreference()
      : undefined;
  const options = {
    explicit: ask.choice !== undefined,
    models,
    env,
    ...(ask.task === "uses" ? { claudeFirst: true } : {}),
    ...(prefer ? { prefer } : {}),
    ...(probes ? { probes } : {}),
    ...(signal ? { signal } : {}),
  };
  const decision = await (job
    ? chooseModel(ask.task, choice, { ...options, job })
    : modelFor(ask.task, choice, options));
  /* 65d: an explicit Local or Claude is the person's pick — remembered, so
   * Auto reads with it next. Not a read token's (it may not write here),
   * and not inside a curator run on Claude (its model is the run's). */
  if (
    (ask.choice === "local" || ask.choice === "claude") &&
    decision.use === ask.choice &&
    !ask.noClaude &&
    !ask.notAPick &&
    !localModelBarred()
  ) {
    const { recordLastTaskPick } = await import("./importModelSetting");
    await recordLastTaskPick(ask.choice);
  }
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

/**
 * Db10 (61b review): a route's model rule by the caller's scope, as
 * `/grams` and `/nutrition` have it — spending the Claude API needs a
 * write token. A read token that names Claude is refused (403); one that
 * names Auto or nothing gets `noClaude` — Auto and Settings' default read
 * locally (or with no model), never with Claude. A session or a write
 * token: nothing.
 */
export function claudeScopeRule(
  scope: "read" | "write" | undefined,
  choice: ModelChoice | undefined,
): { noClaude?: true } {
  if (scope !== "read") return {};
  if (choice === "claude") {
    throw new ForbiddenError(
      "This API token is read-only, and asking the Claude API spends money. Use a write token, or ask with auto or local.",
    );
  }
  return { noClaude: true };
}

/** The models with Claude off for a caller that may not spend it (Db10). */
export function withoutClaude(models: AiModels): AiModels {
  if (!models.claude.available) return models;
  const { config: _config, ...claude } = models.claude;
  void _config;
  return {
    ...models,
    claude: { ...claude, available: false, why: READ_ONLY_CLAUDE_WHY },
  };
}

/**
 * 65d (Roger on 61's b02): what the other AI tasks' Auto tries first — the
 * model last picked explicitly, else Claude (which `modelFor` passes over
 * where it is not set up, for the local model).
 */
export async function autoPreference(): Promise<AutoPreference> {
  const { readLastTaskPick } = await import("./importModelSetting");
  const pick = await readLastTaskPick();
  return pick
    ? { use: pick.choice, why: "last-pick" }
    : { use: "claude", why: "claude-default" };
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
 *
 * `settings` is Settings' default when `choice` is unset: step uses under
 * a Settings Local ask the local model, as the job does (61b review, Db4)
 * — only Auto keeps the `RECIPE_LLM_USES` gate.
 */
export function taskModelProblem(
  task: AiTask,
  choice: ModelChoice | undefined,
  models: AiModels = modelsForTask(task),
  settings?: ModelChoice,
): string | undefined {
  if (choice === "local" || choice === "claude") {
    const entry = choice === "claude" ? models.claude : models.local;
    return entry.available
      ? undefined
      : `${MODEL_CHOICE_WORDS[choice]} can't ${AI_TASK_DOING[task]}: ${entry.why ?? "it is not set up here"}`;
  }
  const gated =
    task === "uses" && (choice ?? settings ?? "auto") === "auto"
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
  /** 65d: Auto's first try (`autoPreference`); none: as before 65d, local first. */
  prefer?: AutoPreference,
): string {
  const local = models.local.available ? models.local.config : undefined;
  const claude = models.claude.available ? models.claude.config : undefined;
  if (choice === "claude" && claude) return readerLabel(claude);
  if (choice === "local" && local) return readerLabel(local);
  if (local && claude) {
    if (task === "uses" && prefer?.use !== "local") return readerLabel(claude);
    if (prefer?.use === "claude") {
      return `${readerLabel(claude)}${prefer.why === "last-pick" ? " (your last pick)" : ""}, or ${readerLabel(local)} when it can't`;
    }
    return `${readerLabel(local)}${prefer?.why === "last-pick" ? " (your last pick)" : ""}, or ${readerLabel(claude)} when the GPU is busy`;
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

/** `taskModelLabel` with Auto's first try read now (65d): for a page's "asking …" line. */
export async function taskModelLabelNow(
  task: AiTask,
  choice: ModelChoice | undefined,
  models: AiModels = modelsForTask(task),
): Promise<string> {
  const prefer =
    choice === undefined || choice === "auto"
      ? await autoPreference()
      : undefined;
  return taskModelLabel(task, choice, models, prefer);
}
