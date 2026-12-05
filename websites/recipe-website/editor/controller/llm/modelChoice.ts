/**
 * Which model reads an import (61a) — names only.
 *
 * Its own module with no imports, as `mode.ts` is for `llm`: the CLI's
 * option parsing, the zod bodies, the MCP `inputSchema`s and the form can
 * name the choices without loading the model client or the GPU probes at
 * startup (35q). What each choice *does* is decided in `aiModels.ts`
 * (`modelFor`) and nowhere else.
 *
 * `llm` (`auto | force | off`) says **whether** a model reads; `model`
 * (`auto | local | claude`) says **which** one does when it does.
 */
export const MODEL_CHOICES = ["auto", "local", "claude"] as const;

export type ModelChoice = (typeof MODEL_CHOICES)[number];

/** What an import reads with when neither the request nor Settings say. */
export const DEFAULT_MODEL_CHOICE: ModelChoice = "auto";

export function isModelChoice(value: unknown): value is ModelChoice {
  return (
    typeof value === "string" &&
    (MODEL_CHOICES as readonly string[]).includes(value)
  );
}

/** Each choice as the form, Settings and the CLI's help say it. */
export const MODEL_CHOICE_WORDS: Readonly<Record<ModelChoice, string>> = {
  auto: "Auto",
  local: "Local",
  claude: "Claude",
};

/**
 * Auto's wait rule (61a, Roger 2026-12-04: "the GPU queue wait passing
 * about 30 s"): an estimated wait for the `gpu` slot longer than this sends
 * an Auto import to Claude.
 */
export const AUTO_BUSY_WAIT_MS = 30_000;

/**
 * 61b review: where a page's model control starts, resolved on the server —
 * `choice` (Settings' default) while its model can be picked here, else
 * Auto. A Settings Claude whose key has gone would otherwise show as Auto
 * (the control's `usableChoice`) and still be posted as Claude.
 */
export function startingChoice(
  choice: ModelChoice,
  models: {
    local: { available: boolean };
    claude: { available: boolean };
  },
): ModelChoice {
  return choice === "auto" || models[choice].available ? choice : "auto";
}
