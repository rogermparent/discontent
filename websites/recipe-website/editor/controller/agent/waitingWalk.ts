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
