/**
 * Which model answered an AI task, and why (61b) — the editor's
 * `model.choose` step as a result carries it, so a surface with no model
 * control of its own can still say "Read with Claude — GPU busy: …".
 *
 * Types and one pure function, no imports: the edit page's boxes and the
 * shopping page (this package) read it in the browser.
 */
export interface ModelUsed {
  /** The model that answered: the local model, Claude, or none. */
  use: "local" | "claude" | "none";
  /** Its name ("qwen3:8b", "claude-sonnet-5"). */
  model?: string;
  /** Auto, Local or Claude — what was asked for. */
  choice: "auto" | "local" | "claude";
  /** The request named it, or Settings' default did. */
  from: "request" | "settings";
  /** `modelFor`'s reason code ("gpu-free", "gpu-busy", "chosen", …). */
  why: string;
  /** One sentence: "GPU busy: the transcription lane is running — reading with Claude". */
  reason: string;
}

/** Whether `value` is a `ModelUsed` (a result read back from a job). */
export function isModelUsed(value: unknown): value is ModelUsed {
  if (!value || typeof value !== "object") return false;
  const used = value as Partial<ModelUsed>;
  return (
    (used.use === "local" || used.use === "claude" || used.use === "none") &&
    typeof used.reason === "string"
  );
}

/**
 * The result line's words: "Read with Claude (claude-sonnet-5) — GPU busy:
 * the transcription lane is running (parakeet-cli)". The reason's own
 * "— reading with Claude" / "— reading locally" tail is the first half
 * already, so it is left off.
 */
export function modelUsedWords(used: ModelUsed): string {
  if (used.use === "none") return `No model read it — ${used.reason}`;
  const who =
    used.use === "claude"
      ? `Claude${used.model ? ` (${used.model})` : ""}`
      : `the local model${used.model ? ` (${used.model})` : ""}`;
  const why = used.reason.replace(/\s*—\s*reading (with Claude|locally)$/, "");
  return `Read with ${who} — ${why}`;
}
