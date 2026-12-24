import type { Axis } from "./areas";

/** Within this of the press, on either axis, nothing moves (Chromium's). */
export const STILL_PX = 15;

/** The most it goes, in pixels a millisecond: a long page in a second. */
const FASTEST = 12;
/** And for a reader who asked for less motion: still readable as it goes. */
const FASTEST_REDUCED = 0.8;

/**
 * Pixels a millisecond, for a pointer `distance` from the press. The curve
 * and its numbers are Chromium's own (`autoscroll_controller.cc`), so it
 * feels as it does where the browser has it: slow enough to read by near the
 * press, about 200 px a second at 100 px away and 2,000 at 300.
 */
export function speedAt(distance: number, reduced = false): number {
  const away = Math.abs(distance);
  if (away <= STILL_PX) return 0;
  return (
    Math.sign(distance) *
    Math.min(8e-6 * away ** 2.2, reduced ? FASTEST_REDUCED : FASTEST)
  );
}

/**
 * Where both directions have something to move, a hand going one way drifts
 * a little the other: under this share of the larger distance, the smaller
 * one is that drift, and a row stays put as the page goes by.
 */
const DRIFT = 0.4;

export function withoutDrift(
  away: Record<Axis, number>,
  moves: Record<Axis, boolean>,
): Record<Axis, number> {
  if (!moves.x || !moves.y) return away;
  const [x, y] = [Math.abs(away.x), Math.abs(away.y)];
  if (x < y * DRIFT) return { x: 0, y: away.y };
  if (y < x * DRIFT) return { x: away.x, y: 0 };
  return away;
}
