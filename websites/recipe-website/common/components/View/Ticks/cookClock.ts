/**
 * How long a cooking took, by its own ticks: from when the cook view was
 * opened, or the first tick, to the last one. Kept beside the ticks and for as
 * long (`state/kinds.ts`, `cookClock`), and only ever offered: "Made it" shows
 * the time, and the cook says whether it is the one to remember.
 */
import { appState } from "../../../state/appState";
import {
  cookClock,
  type CookClock,
  type CookProgress,
} from "../../../state/kinds";

const MINUTE = 60_000;

/** Longer than this between two ticks is away from it, unless the recipe
 * itself takes longer: a braise, a rise. */
const AWAY_MINUTES = 90;

/** Ticks kept; the longest recipes have fewer lines and steps. */
const MOST_TICKS = 300;

const NO_CLOCK: CookClock = { ticks: [] };

const ticks = ({ done, gathered }: CookProgress) =>
  done.length + gathered.length;

/** The cook view opened: the start, for as long as nothing is ticked. */
export function markOpened(about: string, now: number = Date.now()): void {
  const clock = appState().get(cookClock, about) ?? NO_CLOCK;
  if (clock.ticks.length > 0) return;
  appState().set(cookClock, about, { ...clock, opened: now });
}

/** A change of what is ticked: a new tick is a moment of the cooking, and
 * every step unticked is it starting over. */
export function markTicks(
  about: string,
  before: CookProgress,
  after: CookProgress,
  now: number = Date.now(),
): void {
  if (before.done.length > 0 && after.done.length === 0) {
    appState().set(cookClock, about, undefined);
    return;
  }
  if (ticks(after) <= ticks(before)) return;
  const clock = appState().get(cookClock, about) ?? NO_CLOCK;
  appState().set(cookClock, about, {
    ...clock,
    ticks: [...clock.ticks, now].slice(-MOST_TICKS),
  });
}

/**
 * The clock once another screen's ticks are here ("Carry on here",
 * `util/kitchenLink.ts`). Two screens side by side tick together, so a tick
 * that comes in is a moment here too. A dish taken over part way is not:
 * when it was begun stayed on the other screen.
 */
export function clockCarried(
  clock: CookClock | undefined,
  before: CookProgress,
  after: CookProgress,
  now: number,
): CookClock | undefined {
  if (before.done.length > 0 && after.done.length === 0) return undefined;
  if (ticks(after) <= ticks(before)) return clock;
  const kept = clock ?? NO_CLOCK;
  if (kept.ticks.length === 0) return { ...kept, ticks: [now], partial: true };
  return { ...kept, ticks: [...kept.ticks, now].slice(-MOST_TICKS) };
}

/**
 * The minutes it took, or undefined where the ticks can't say: under five, or
 * fewer than half of the steps ticked, or begun on another screen. `says`: the recipe's own time.
 */
export function clockMinutes(
  clock: CookClock | undefined,
  done: number,
  { steps, says = 0 }: { steps: number; says?: number },
): number | undefined {
  if (!clock || clock.partial || steps === 0 || done === 0 || done * 2 < steps)
    return undefined;
  const away = Math.max(AWAY_MINUTES, says) * MINUTE;
  const moments = [...(clock.opened ? [clock.opened] : []), ...clock.ticks];
  let total = 0;
  for (let i = 1; i < moments.length; i++) {
    const gap = moments[i] - moments[i - 1];
    if (gap > 0 && gap <= away) total += gap;
  }
  const minutes = Math.round(total / MINUTE);
  if (minutes < 5) return undefined;
  return minutes < 30 ? minutes : Math.round(minutes / 5) * 5;
}
