/**
 * A timer that every device of a home has, as each of them and the server see
 * it. It says when it ends and not how long is left, so a device that slept
 * through some of it is right the moment it wakes. Pure, and safe anywhere.
 */
export interface Timer {
  /** What it is for: a todo's id, or "id-..." for one of several it has. */
  id: string;
  /** What it is called when it rings. */
  label: string;
  /** Where a tap on its alert goes: a path in the app. */
  url: string;
  /** Its whole length. */
  seconds: number;
  /**
   * When it was last changed, on the clock of whoever did. Of two changes the
   * later one stands, and what is answered on an alert names the timer as it
   * was then by this.
   */
  at: number;
  /** While it counts, and once it is over: when it ends, or did. */
  endsAt?: number;
  /** While it is paused: what is left, in ms. */
  leftMs?: number;
  /** Somebody heard it, so it doesn't ring any more. */
  heard?: true;
}

/** What one device did to one timer. */
export interface TimerChange {
  id: string;
  at: number;
  /** As it is now; null once it is taken away. */
  timer: Timer | null;
  /**
   * Only if the timer is still as it was at this `at`: what an alert says may
   * have been overtaken on another device since.
   */
  was?: number;
}

/** It rings this long when nobody comes. */
export const RING_MS = 10 * 60_000;
export const LONGEST_SECONDS = 24 * 60 * 60;
/** What "+5 min" adds. */
export const MORE_MS = 5 * 60_000;
/** One that is over is shown this long, and then forgotten. */
const KEPT_MS = 12 * 60 * 60_000;

export type TimerState = "counting" | "paused" | "ringing" | "over";

export function timerState(timer: Timer, now: number): TimerState {
  if (timer.endsAt === undefined) return "paused";
  if (timer.endsAt > now) return "counting";
  return timer.heard || now - timer.endsAt >= RING_MS ? "over" : "ringing";
}

export function msLeft(timer: Timer, now: number): number {
  return Math.max(0, timer.leftMs ?? (timer.endsAt ?? now) - now);
}

export const isForgotten = (timer: Timer, now: number) =>
  now - (timer.endsAt ?? timer.at) >= KEPT_MS;

/** The next `at`: later than what it changes, whosever clock that was. */
const later = (timer: Timer | undefined, now: number) =>
  Math.max(now, (timer?.at ?? 0) + 1);

type Named = Pick<Timer, "id" | "label" | "url">;

export function started(
  { id, label, url }: Named,
  seconds: number,
  now: number,
  before?: Timer,
): Timer {
  const length = Math.min(seconds, LONGEST_SECONDS);
  return {
    id,
    label,
    url,
    seconds: length,
    at: later(before, now),
    endsAt: now + length * 1000,
  };
}

export function paused(timer: Timer, now: number): Timer {
  const { endsAt: _endsAt, heard: _heard, ...rest } = timer;
  return { ...rest, leftMs: msLeft(timer, now), at: later(timer, now) };
}

export function resumed(timer: Timer, now: number): Timer {
  const { leftMs: _leftMs, ...rest } = timer;
  return { ...rest, endsAt: now + msLeft(timer, now), at: later(timer, now) };
}

/** More time: from what is left, or from now once it is over. */
export function extended(timer: Timer, ms: number, now: number): Timer {
  const { heard: _heard, ...rest } = timer;
  const left = Math.min(msLeft(timer, now) + ms, LONGEST_SECONDS * 1000);
  return {
    ...rest,
    at: later(timer, now),
    ...(timer.leftMs === undefined ? { endsAt: now + left } : { leftMs: left }),
  };
}

export const heard = (timer: Timer, now: number): Timer => ({
  ...timer,
  heard: true,
  at: later(timer, now),
});

export const changeTo = (timer: Timer): TimerChange => ({
  id: timer.id,
  at: timer.at,
  timer,
});

export const takenAway = (timer: Timer, now: number): TimerChange => ({
  id: timer.id,
  at: later(timer, now),
  timer: null,
});

/** The timers after a change; the same ones where it came too late. */
export function withChange(
  timers: readonly Timer[],
  { id, at, timer, was }: TimerChange,
): readonly Timer[] {
  const now = timers.find((one) => one.id === id);
  if (now && (now.at >= at || (was !== undefined && now.at !== was))) {
    return timers;
  }
  if (!timer) return now ? timers.filter((one) => one !== now) : timers;
  return now
    ? timers.map((one) => (one === now ? timer : one))
    : [...timers, timer];
}

/** A timer on another clock, which is `ms` ahead of this one. */
export function onClock(timer: Timer, ms: number): Timer {
  return timer.endsAt === undefined
    ? timer
    : { ...timer, endsAt: timer.endsAt + ms };
}
