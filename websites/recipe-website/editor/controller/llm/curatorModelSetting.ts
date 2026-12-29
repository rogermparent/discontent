/**
 * Settings › Tools › "Who answers the curator" (2026-12-26, Roger: "I'd like
 * the "pick Claude or qwen" step to be more persistent background
 * configuration than a per job selection"): the model `/curator`'s asks run
 * on, and whether a Claude run takes the newer web tools. Kept in this
 * editor's `settings.json`, so every device that opens it follows.
 *
 * - **Only the page's own asks read it.** `recipes agent`, `POST /api/agent`
 *   with no `model`, and a follow-up (its conversation's model) are as they
 *   were, so nothing that runs by itself starts to cost.
 * - **Read** answers nothing for a missing key or a bad value: `whoAnswers`
 *   then takes Claude where it is set up, else the editor's own model. A
 *   saved model that has since gone is answered as saved, and the page says
 *   so: never another one in its place.
 */
import { readSettingsChecked, updateSettings } from "../../src/settings";
import type { CuratorSetup } from "../agent/curator";
import type { CuratorModelId } from "../agent/job";
import { ValidationError } from "../curation/errors";

export interface CuratorModelSetting {
  model: CuratorModelId;
  /** Claude's newer web tools (46d); on unless saved exactly `false`. */
  newerWebTools: boolean;
}

const IDS: readonly CuratorModelId[] = ["claude", "local", "import"];

const isId = (value: unknown): value is CuratorModelId =>
  (IDS as readonly unknown[]).includes(value);

/** What was saved, or nothing. Never throws. */
export async function readCuratorModelSetting(): Promise<
  CuratorModelSetting | undefined
> {
  try {
    const { curatorModel, curatorNewerWebTools } = await readSettingsChecked();
    return isId(curatorModel)
      ? { model: curatorModel, newerWebTools: curatorNewerWebTools !== false }
      : undefined;
  } catch {
    return undefined;
  }
}

/** Save it under the settings lock: a model this editor has. */
export async function writeCuratorModelSetting(
  value: { model: unknown; newerWebTools: unknown },
  setup: CuratorSetup | undefined,
): Promise<CuratorModelSetting> {
  const { model, newerWebTools } = value;
  if (!isId(model) || typeof newerWebTools !== "boolean") {
    throw new ValidationError(
      "Who answers the curator is a model (claude, local, import), with the newer web tools on or off.",
    );
  }
  if (!setup?.models?.some((option) => option.id === model)) {
    throw new ValidationError(
      `${model === "claude" ? "Claude" : "That model"} is not set up on this editor, so it can't answer the curator.`,
    );
  }
  await updateSettings((current) => ({
    ...current,
    curatorModel: model,
    curatorNewerWebTools: newerWebTools,
  }));
  return { model, newerWebTools };
}
