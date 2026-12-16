/**
 * Settings › Tools › "AI model for imports" (61a): the default `model` an
 * import reads with when its request names none — Auto, Local or Claude —
 * stored in the editor's settings (`importModel`), never the content
 * repository.
 *
 * - **Read** (`readImportModelSetting`): anything that is not one of the
 *   three — a missing key, a bad value, a file that cannot be read — is
 *   Auto. A stored choice whose model has gone (Claude after its key was
 *   removed) is still answered as stored: `modelFor` falls back to Auto's
 *   rule for a Settings choice and its reason says so.
 * - **Write** (`writeImportModelSetting`): validated on the server — one of
 *   the three, and Local or Claude only when that model is set up here.
 *
 * 61b: "AI model for other tasks" (`taskModel`) beside it, read and
 * written the same way — the default for fill gaps, step uses, Edit with
 * AI, grams, Add nutrition, look for alternatives, the shopping list's
 * Tidy and asks, and Ask (`taskModel.ts`).
 */
import { readSettingsChecked, updateSettings } from "../../src/settings";
import { ValidationError } from "../curation/errors";
import { aiModels, type AiModels } from "./aiModels";
import {
  DEFAULT_MODEL_CHOICE,
  MODEL_CHOICES,
  MODEL_CHOICE_WORDS,
  isModelChoice,
  type ModelChoice,
} from "./modelChoice";

/** The two defaults' keys in the editor's settings (61a, 61b). */
export type ModelSettingKey = "importModel" | "taskModel";

/** What each default is called, for its refusal. */
const SETTING_WORDS: Record<ModelSettingKey, string> = {
  importModel: "The AI model for imports",
  taskModel: "The AI model for other tasks",
};

async function readModelSetting(key: ModelSettingKey): Promise<ModelChoice> {
  try {
    const value = (await readSettingsChecked())[key];
    return isModelChoice(value) ? value : DEFAULT_MODEL_CHOICE;
  } catch {
    return DEFAULT_MODEL_CHOICE;
  }
}

/** The saved default, or Auto. Never throws. */
export async function readImportModelSetting(): Promise<ModelChoice> {
  return readModelSetting("importModel");
}

/** 61b: the saved default for the other AI tasks, or Auto. Never throws. */
export async function readTaskModelSetting(): Promise<ModelChoice> {
  return readModelSetting("taskModel");
}

/** Why `value` can't be the default here, or undefined when it can. */
export function importModelProblem(
  value: unknown,
  models: AiModels = aiModels(),
  key: ModelSettingKey = "importModel",
): string | undefined {
  if (!isModelChoice(value)) {
    return `${SETTING_WORDS[key]} is ${MODEL_CHOICES.map((choice) => MODEL_CHOICE_WORDS[choice]).join(", ")} (${MODEL_CHOICES.join(", ")}).`;
  }
  if (value === "auto") return undefined;
  const entry = value === "claude" ? models.claude : models.local;
  return entry.available
    ? undefined
    : `${MODEL_CHOICE_WORDS[value]} can't be the default: ${entry.why ?? "it is not set up here"}.`;
}

/** Save the default under the settings lock; answers what was saved. */
export async function writeImportModelSetting(
  value: unknown,
  models: AiModels = aiModels(),
): Promise<ModelChoice> {
  const problem = importModelProblem(value, models);
  if (problem) throw new ValidationError(problem);
  const choice = value as ModelChoice;
  await updateSettings((current) => ({ ...current, importModel: choice }));
  return choice;
}

/** 61b: why `value` can't be the other tasks' default, or undefined. */
export function taskModelProblem(
  value: unknown,
  models: AiModels = aiModels(),
): string | undefined {
  return importModelProblem(value, models, "taskModel");
}

/** 61b: save the other tasks' default under the settings lock, checked as imports' is. */
export async function writeTaskModelSetting(
  value: unknown,
  models: AiModels = aiModels(),
): Promise<ModelChoice> {
  const problem = taskModelProblem(value, models);
  if (problem) throw new ValidationError(problem);
  const choice = value as ModelChoice;
  await updateSettings((current) => ({ ...current, taskModel: choice }));
  return choice;
}

/**
 * 65d (Roger on 61's b02): the model last picked explicitly for the other
 * AI tasks, and when — what their Auto reads with first (`taskModel.ts`).
 */
export interface LastTaskPick {
  choice: "local" | "claude";
  /** ISO 8601: when the pick last changed. */
  at?: string;
}

/** The last explicit pick for the other AI tasks, or none. Never throws. */
export async function readLastTaskPick(): Promise<LastTaskPick | undefined> {
  try {
    const stored = (await readSettingsChecked()).lastTaskModel;
    const choice = stored?.choice;
    if (choice !== "local" && choice !== "claude") return undefined;
    return {
      choice,
      ...(typeof stored?.at === "string" ? { at: stored.at } : {}),
    };
  } catch {
    return undefined;
  }
}

/**
 * Remember `choice` as the last explicit pick, under the settings lock —
 * written only when it changes. Answers whether it was written; a failure
 * is warned and never fails the task that picked.
 */
export async function recordLastTaskPick(
  choice: "local" | "claude",
): Promise<boolean> {
  let wrote = false;
  try {
    await updateSettings((current) => {
      if (current.lastTaskModel?.choice === choice) return undefined;
      wrote = true;
      return {
        ...current,
        lastTaskModel: { choice, at: new Date().toISOString() },
      };
    });
  } catch (error) {
    console.warn(
      `[ai] could not remember ${MODEL_CHOICE_WORDS[choice]} as the last pick: ${error instanceof Error ? error.message : String(error)}`,
    );
    return false;
  }
  return wrote;
}
