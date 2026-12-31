/**
 * 65e (x04): the order one-at-a-time walks the held backlog in — every
 * waiting item oldest first (by its run's time, then its line, then the
 * order it was held), or newest run first, the list's own order. A live
 * conversation's items are left out: they can't be decided yet. Pure, so
 * the page and its tests share it.
 */
import type { WaitingItem, WaitingLine } from "./waiting";

export type WalkOrder = "oldest" | "run";

export interface WalkStep {
  line: WaitingLine;
  item: WaitingItem;
}

export function walkOrder(
  lines: readonly WaitingLine[],
  by: WalkOrder = "oldest",
): WalkStep[] {
  const open = lines.filter((line) => !line.live);
  const ordered =
    by === "oldest"
      ? [...open].sort(
          (a, b) => a.at - b.at || (a.part?.index ?? 0) - (b.part?.index ?? 0),
        )
      : open;
  return ordered.flatMap((line) => line.items.map((item) => ({ line, item })));
}

/** Sure rows start ticked only when their run is this recent. */
export const TICK_WINDOW_MS = 24 * 60 * 60_000;

/** A decision as the review takes it (`POST /api/agent/<run>/review`). */
export interface WalkDecision {
  call: string;
  apply: boolean;
  queue?: boolean;
}

/**
 * Whether a row can be ticked at all (Import, or Save as held, in bulk): an
 * import with no taken slug, or a plain change. A close call ("Import as
 * …"), a plan (its name), a replace (its Before/After) and a tagging (its
 * recipes, untags and post-check) are decided one at a time.
 */
export function tickable(line: WaitingLine, item: WaitingItem): boolean {
  if (line.live) return false;
  if (item.kind === "import") return !item.call.taken;
  /* One that waits for its plan to be saved is decided after it. */
  if (item.call.waitsFor) return false;
  return item.kind === "change";
}

/**
 * Whether a row is ticked for you when the list opens — only what is sure
 * (the canvas's rule): a new pick with nothing taken and no must missed,
 * from a run of the last day (65e review: one click never queues a week's
 * backlog).
 */
export function tickedByDefault(
  line: WaitingLine,
  item: WaitingItem,
  now = Date.now(),
): boolean {
  return (
    tickable(line, item) &&
    item.kind === "import" &&
    !(item.misses?.length ?? 0) &&
    line.at >= now - TICK_WINDOW_MS
  );
}

/** The decision a plain "Import" / "Save" of a row sends. */
export function applyDecision(item: WaitingItem): WalkDecision {
  return item.kind === "import"
    ? { call: item.call.id, apply: true, queue: true }
    : { call: item.call.id, apply: true };
}

/** A row's Skip: it, and its alternatives (56c's pair) with it. */
export function skipDecisions(item: WaitingItem): WalkDecision[] {
  return [item.call.id, ...(item.alternatives ?? [])].map((call) => ({
    call,
    apply: false,
  }));
}
