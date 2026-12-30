import type { CuratorReviewCall } from "recipe-editor/controller/agent/review";

/**
 * 62k: a queued Import's state line — "Queued — waiting for the GPU — next
 * in line" or "Importing…" — and that it goes on without the page.
 */
export function queuedWords(
  call: Pick<CuratorReviewCall, "importing" | "waitingFor">,
): string {
  const where = call.importing
    ? "Importing…"
    : call.waitingFor
      ? `Queued — ${call.waitingFor}.`
      : "Queued.";
  return `${where} It goes on if you leave this page.`;
}
