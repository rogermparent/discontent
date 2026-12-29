"use client";

/**
 * This device's timers: in its own storage, so they go on when the app is
 * closed, and the same as every other device's as soon as the app answers. What
 * is done to one shows at once and is sent then; until it has been, only this
 * page knows of it (`lost`).
 */
import { useMemo, useSyncExternalStore } from "react";
import {
  changeTo,
  extended,
  heard,
  isForgotten,
  onClock,
  paused,
  resumed,
  started,
  takenAway,
  withChange,
  type Timer,
  type TimerChange,
} from "../timer";

export const TIMERS_ADDRESS = "/api/timers";
const KEY = "timers";
/** What was answered on an alert while the app couldn't be asked. */
const ANSWERS = "timer-answers";
const REACH_MS = 8_000;

interface Kept {
  timers: readonly Timer[];
  /** Done here, and not sent yet. */
  waiting: readonly TimerChange[];
  /** The last try to send them failed. */
  away?: boolean;
  /** What a browser asks for alerts with; the server says. */
  key?: string;
}

const NONE = JSON.stringify({ timers: [], waiting: [] } satisfies Kept);
const listeners = new Set<() => void>();
/** Where storage is blocked, they last as long as the page. */
let fallback = NONE;

function text(): string {
  try {
    return localStorage.getItem(KEY) ?? NONE;
  } catch {
    return fallback;
  }
}

function parsed(from: string): Kept {
  try {
    const { timers, waiting, away, key } = JSON.parse(from) as Partial<Kept>;
    return {
      timers: Array.isArray(timers) ? timers : [],
      waiting: Array.isArray(waiting) ? waiting : [],
      ...(away ? { away } : {}),
      ...(key ? { key } : {}),
    };
  } catch {
    return { timers: [], waiting: [] };
  }
}

const read = () => parsed(text());

function write(kept: Kept) {
  const now = Date.now();
  const next = JSON.stringify({
    ...kept,
    timers: kept.timers.filter((timer) => !isForgotten(timer, now)),
  });
  if (next === text()) return;
  fallback = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    /* `fallback` has them. */
  }
  listeners.forEach((changed) => changed());
}

/** A change made here, or on this device's alert. */
function take(change: TimerChange, sent = false) {
  const kept = read();
  const timers = withChange(kept.timers, change);
  write({
    ...kept,
    timers,
    waiting: sent
      ? kept.waiting
      : [...kept.waiting.filter(({ id }) => id !== change.id), change],
  });
}

/** Take what the service worker couldn't send, to send it from here. */
async function takeAnswers() {
  if (typeof caches === "undefined" || !(await caches.has(ANSWERS))) return;
  const cache = await caches.open(ANSWERS);
  for (const request of await cache.keys()) {
    const answer = await cache.match(request);
    await cache.delete(request);
    if (answer) take((await answer.json()) as TimerChange);
  }
}

let running: Promise<void> | undefined;
let again = false;

/** Send what was done here, and get every timer back. */
export function syncTimers(): Promise<void> {
  again = true;
  running ??= (async () => {
    try {
      while (again) {
        again = false;
        await exchange();
      }
    } finally {
      running = undefined;
    }
  })();
  return running;
}

async function exchange() {
  await takeAnswers().catch(() => {});
  const { waiting: sent } = read();
  const answer = await fetch(TIMERS_ADDRESS, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ sentAt: Date.now(), changes: sent }),
    signal: AbortSignal.timeout(REACH_MS),
    /* The app may be closed the moment after a timer was started. */
    keepalive: true,
  })
    .then(async (response) =>
      response.ok
        ? ((await response.json()) as {
            now: number;
            timers: Timer[];
            key: string;
          })
        : undefined,
    )
    .catch(() => undefined);
  const { timers: here, waiting } = read();
  if (!answer) {
    write({ ...read(), away: true });
    return;
  }
  const still = waiting.filter(
    ({ id, at }) => !sent.some((one) => one.id === id && one.at === at),
  );
  const ahead = Date.now() - answer.now;
  const theirs = answer.timers.map(
    (timer) =>
      /* The same one, and not a few ms off for the time the answer took. */
      here.find(({ id, at }) => id === timer.id && at === timer.at) ??
      onClock(timer, ahead),
  );
  write({
    timers: still.reduce<readonly Timer[]>(withChange, theirs),
    waiting: still,
    key: answer.key,
  });
}

function make(change: TimerChange) {
  take(change);
  void syncTimers();
}

const find = (id: string) => read().timers.find((timer) => timer.id === id);
const change = (id: string, to: (timer: Timer, now: number) => Timer) => {
  const timer = find(id);
  if (timer) make(changeTo(to(timer, Date.now())));
};

export function startTimer(
  what: Pick<Timer, "id" | "label" | "url">,
  seconds: number,
) {
  make(changeTo(started(what, seconds, Date.now(), find(what.id))));
}
export const pauseTimer = (id: string) => change(id, paused);
export const resumeTimer = (id: string) => change(id, resumed);
export const addTime = (id: string, ms: number) =>
  change(id, (timer, now) => extended(timer, ms, now));
export const quietTimer = (id: string) => change(id, heard);
export function dropTimer(id: string) {
  const timer = find(id);
  if (timer) make(takenAway(timer, Date.now()));
}

/** Everything about one thing: its timer, and each named under it ("id-..."). */
export function dropTimersOf(id: string) {
  for (const timer of read().timers) {
    if (timer.id === id || timer.id.startsWith(`${id}-`)) dropTimer(timer.id);
  }
}

/** Somebody else's now: this device has none of them any more. */
export function forgetTimers() {
  write({ timers: [], waiting: [] });
}

function subscribe(changed: () => void) {
  listeners.add(changed);
  window.addEventListener("storage", changed);
  return () => {
    listeners.delete(changed);
    window.removeEventListener("storage", changed);
  };
}

export interface HomeTimersHere extends Kept {
  /** Counting on nobody but this page: the app couldn't be told of them. */
  lost: readonly Timer[];
}

export function useTimers(): HomeTimersHere {
  const found = useSyncExternalStore(subscribe, text, () => NONE);
  return useMemo(() => {
    const kept = parsed(found);
    const lost = kept.away
      ? kept.timers.filter(
          ({ id, endsAt }) =>
            endsAt !== undefined && kept.waiting.some((one) => one.id === id),
        )
      : [];
    return { ...kept, lost };
  }, [found]);
}

/** What the service worker says of an alert that was answered on it. */
export function hearAnswer(data: unknown): void {
  const said = data as { type?: string; change?: TimerChange } | undefined;
  if (said?.type !== "timers") return;
  /* It has sent it itself, or kept it for `takeAnswers`. */
  if (said.change) take(said.change, true);
  void syncTimers();
}
