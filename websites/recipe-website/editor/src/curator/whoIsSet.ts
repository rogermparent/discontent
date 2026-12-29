import type {
  CuratorModelOption,
  CuratorSetup,
} from "recipe-editor/controller/agent/curator";
import type { CuratorModelSetting } from "recipe-editor/controller/llm/curatorModelSetting";

/** Settings › Tools, at the card. */
export const WHO_ANSWERS_HREF = "/settings/tools#who-answers";

export interface WhoAnswersNow {
  /** The model the page's asks run on; none when `problem` says why. */
  option?: CuratorModelOption;
  newerWebTools: boolean;
  /** The saved model isn't here: nothing is asked of another in its place. */
  problem?: string;
}

/**
 * Who answers `/curator`'s asks: the setting (`curatorModelSetting.ts`), or
 * with nothing saved, Claude where it is set up, with its newer web tools,
 * else the editor's own model.
 */
export function whoAnswers(
  setup: CuratorSetup,
  saved?: CuratorModelSetting,
): WhoAnswersNow {
  const models = setup.models ?? [];
  if (saved) {
    const option = models.find(({ id }) => id === saved.model);
    if (!option && models.length > 0) {
      return {
        newerWebTools: false,
        problem:
          saved.model === "claude"
            ? "The curator is set to Claude, and Claude isn't set up on this editor. Nothing else was asked instead."
            : "The curator is set to a model this editor no longer has. Nothing else was asked instead.",
      };
    }
    return {
      ...(option ? { option } : {}),
      newerWebTools:
        (option ? option.newerWebTools : setup.newerWebTools) &&
        saved.newerWebTools,
    };
  }
  const option = models.find(({ id }) => id === "claude") ?? models[0];
  return {
    ...(option ? { option } : {}),
    newerWebTools: option ? option.newerWebTools : setup.newerWebTools,
  };
}
