import type { Move } from "./types";

/**
 * The position that puts a todo one place on, or first; undefined when it is
 * there already. It is halfway between its new neighbours, so no other todo
 * has to change.
 */
export function placeAfterMove(
  ordered: readonly { id: string; position: number }[],
  todo: string,
  move: Move,
): number | undefined {
  const from = ordered.findIndex(({ id }) => id === todo);
  const to = move === "top" ? 0 : move === "up" ? from - 1 : from + 1;
  if (from < 0 || to < 0 || to >= ordered.length || to === from) {
    return undefined;
  }
  const rest = ordered.filter(({ id }) => id !== todo);
  const [before, after] = [rest[to - 1], rest[to]];
  if (!before) return after.position - 1;
  if (!after) return before.position + 1;
  return (before.position + after.position) / 2;
}
