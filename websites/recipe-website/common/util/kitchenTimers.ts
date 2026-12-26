/**
 * The recipe page's kitchen timers (42c2), as pure state: a list of timers
 * and what each action makes of it. The page's `TimersProvider` holds the
 * list and the clock; everything here takes `now` (ms since the epoch) and
 * answers a new list, so it is testable without a DOM or a fake timer.
 *
 * A running timer stores **when it ends**, not how long it has left: the
 * remaining time is always `endsAt - now`, so a tab the browser throttled or
 * put to sleep reads right the moment it wakes, however few intervals fired
 * meanwhile. A paused timer stores what was left instead.
 */

export type KitchenTimerStatus = "running" | "paused" | "done";

export interface KitchenTimer {
  /** One per timer button: the step number and the time's place in it. */
  id: string;
  /** What the tray calls it: "Step 5 · 25 minutes", or the cook's own words. */
  label: string;
  /** The words the step used: "45 to 50 minutes". */
  text: string;
  /** How long it runs, in seconds. */
  seconds: number;
  status: KitchenTimerStatus;
  /** While running: when it ends. */
  endsAt?: number;
  /** While paused: what was left, in ms. */
  remainingMs?: number;
  /** While paused or done: since when (70c). */
  since?: number;
  /** Done, and its alarm goes on until it is stopped (`RING_MS` at most). */
  ringing?: boolean;
  /** 70c: the recipe it was started from, where every page shares a list. */
  recipe?: string;
  /** …and that recipe's page. */
  page?: string;
  /**
   * Whether an alert comes outside the app: "set", the editor has it;
   * "lost", it couldn't be told, so only this page rings. Absent: this device
   * gets none, or the editor hasn't answered yet.
   */
  alert?: TimerAlert;
}

export type TimerAlert = "set" | "lost";

export interface KitchenTimerStart {
  id: string;
  label: string;
  text: string;
  seconds: number;
  recipe?: string;
  page?: string;
}

/**
 * Start a timer, or start it again from the top: a timer already in the list
 * under this id is replaced in place (its row keeps its spot in the tray);
 * a new one joins the end.
 */
export function startTimer(
  timers: readonly KitchenTimer[],
  start: KitchenTimerStart,
  now: number,
): KitchenTimer[] {
  const timer: KitchenTimer = {
    ...start,
    status: "running",
    endsAt: now + start.seconds * 1000,
  };
  return timers.some(({ id }) => id === start.id)
    ? timers.map((existing) => (existing.id === start.id ? timer : existing))
    : [...timers, timer];
}

/** Time left on a timer, in ms: 0 once done, never negative. */
export function remainingMs(timer: KitchenTimer, now: number): number {
  if (timer.status === "done") return 0;
  if (timer.status === "paused") return Math.max(0, timer.remainingMs ?? 0);
  return Math.max(0, (timer.endsAt ?? now) - now);
}

/** Pause a running timer, keeping what is left. Anything else is unchanged. */
export function pauseTimer(
  timers: readonly KitchenTimer[],
  id: string,
  now: number,
): KitchenTimer[] {
  return timers.map((timer) =>
    timer.id === id && timer.status === "running"
      ? {
          ...timer,
          status: "paused",
          remainingMs: remainingMs(timer, now),
          endsAt: undefined,
          since: now,
        }
      : timer,
  );
}

/** Resume a paused timer from what it had left. */
export function resumeTimer(
  timers: readonly KitchenTimer[],
  id: string,
  now: number,
): KitchenTimer[] {
  return timers.map((timer) =>
    timer.id === id && timer.status === "paused"
      ? {
          ...timer,
          status: "running",
          endsAt: now + (timer.remainingMs ?? 0),
          remainingMs: undefined,
          since: undefined,
        }
      : timer,
  );
}

/** The longest a timer runs: a day (the editor takes a push two days out). */
export const TIMER_LONGEST_MS = 24 * 60 * 60_000;

/**
 * Give a timer `ms` more: a running or paused one from what it has left, a
 * finished one from now, its alarm stopped.
 */
export function extendTimer(
  timers: readonly KitchenTimer[],
  id: string,
  ms: number,
  now: number,
): KitchenTimer[] {
  return timers.map((timer): KitchenTimer => {
    if (timer.id !== id) return timer;
    const left = Math.min(remainingMs(timer, now) + ms, TIMER_LONGEST_MS);
    return timer.status === "paused"
      ? { ...timer, remainingMs: left }
      : {
          ...timer,
          status: "running",
          endsAt: now + left,
          remainingMs: undefined,
          since: undefined,
          ringing: undefined,
        };
  });
}

/** Take a timer out of the list — cancelled, or a finished one dismissed. */
export function removeTimer(
  timers: readonly KitchenTimer[],
  id: string,
): KitchenTimer[] {
  return timers.filter((timer) => timer.id !== id);
}

/**
 * How long after its end a timer's alarm goes on when nobody stops it. The
 * row still says Done after that; an empty kitchen just goes quiet.
 */
export const RING_MS = 10 * 60_000;

/**
 * Mark every running timer whose end has passed as done. Answers the new list
 * and the timers that finished on this call, so the caller rings once per
 * timer however late the check comes. The same list (by identity) when
 * nothing finished, so a React state update can skip the render.
 *
 * With `keepRinging`, one that ended less than `RING_MS` ago is also marked
 * `ringing`: its alarm goes on until `quietTimers` or it is taken out.
 */
export function finishDue(
  timers: readonly KitchenTimer[],
  now: number,
  keepRinging = false,
): { timers: readonly KitchenTimer[]; finished: KitchenTimer[] } {
  const finished = timers.filter(
    (timer) => timer.status === "running" && (timer.endsAt ?? 0) <= now,
  );
  if (finished.length === 0) return { timers, finished };
  const ids = new Set(finished.map(({ id }) => id));
  return {
    timers: timers.map((timer) =>
      ids.has(timer.id)
        ? {
            ...timer,
            status: "done",
            endsAt: undefined,
            remainingMs: 0,
            since: timer.endsAt,
            ...(keepRinging && now - (timer.endsAt ?? 0) < RING_MS
              ? { ringing: true }
              : {}),
          }
        : timer,
    ),
    finished: finished.map((timer) => ({ ...timer, status: "done" })),
  };
}

/** Whether any timer's alarm is going. */
export function anyRinging(timers: readonly KitchenTimer[]): boolean {
  return timers.some((timer) => timer.ringing === true);
}

/**
 * Stop the alarms `which` picks (all by default); the timers stay, Done. The
 * same list when none was ringing.
 */
export function quietTimers(
  timers: readonly KitchenTimer[],
  which: (timer: KitchenTimer) => boolean = () => true,
): readonly KitchenTimer[] {
  if (!timers.some((timer) => timer.ringing && which(timer))) return timers;
  return timers.map((timer) =>
    timer.ringing && which(timer) ? { ...timer, ringing: undefined } : timer,
  );
}

/** Stop the alarms that have gone on for `RING_MS`. */
export function quietOverdue(
  timers: readonly KitchenTimer[],
  now: number,
): readonly KitchenTimer[] {
  return quietTimers(timers, ({ since }) => now - (since ?? 0) >= RING_MS);
}

/**
 * One run of a timer, by when it ends: the same id started again, or
 * resumed, is another run, so a stop meant for the last one never silences
 * it. Undefined while paused.
 */
export function timerRun(timer: KitchenTimer): string | undefined {
  const end =
    timer.status === "running"
      ? timer.endsAt
      : timer.status === "done"
        ? timer.since
        : undefined;
  return end === undefined ? undefined : String(end);
}

/** A timer answered on its notification. */
export interface HeardTimer {
  /** Its `timerKey`. */
  id: string;
  /** The run it was (`timerRun`): a later one is not this one. */
  run: string;
  /**
   * The runs before it, each given more time on its notification: a page that
   * slept through those still has one of them.
   */
  was?: readonly string[];
  /** "Stop": taken out. */
  gone: boolean;
  /** "+5 min": the run it goes on as, so when that ends. */
  next?: string;
}

/**
 * A run of a timer that was answered on its notification: Done and quiet,
 * taken out (`gone`), or running on (`next`). The page may not have marked it
 * done yet, having slept through its end. The same list when it isn't here.
 */
export function heardTimers(
  timers: readonly KitchenTimer[],
  { id, run, was = [], gone, next }: HeardTimer,
): readonly KitchenTimer[] {
  const answered = (timer: KitchenTimer) => {
    const mine = timer.id === id ? timerRun(timer) : undefined;
    return mine !== undefined && (mine === run || was.includes(mine));
  };
  if (!timers.some(answered)) return timers;
  if (gone) return timers.filter((timer) => !answered(timer));
  if (next !== undefined) {
    return timers.map((timer): KitchenTimer =>
      answered(timer)
        ? {
            ...timer,
            status: "running",
            endsAt: Number(next),
            /* The editor moved it first. */
            alert: "set",
            remainingMs: undefined,
            since: undefined,
            ringing: undefined,
          }
        : timer,
    );
  }
  return timers.map((timer) =>
    answered(timer)
      ? {
          ...timer,
          status: "done",
          endsAt: undefined,
          remainingMs: 0,
          since: Number(run),
          ringing: undefined,
        }
      : timer,
  );
}

/**
 * What came of telling the editor about one run of a timer. The same list
 * when that run is over, or it says so already.
 */
export function alertTimer(
  timers: readonly KitchenTimer[],
  id: string,
  run: string,
  alert: TimerAlert | undefined,
): readonly KitchenTimer[] {
  const told = (timer: KitchenTimer) =>
    timer.id === id && timerRun(timer) === run && timer.alert !== alert;
  return timers.some(told)
    ? timers.map((timer) => (told(timer) ? { ...timer, alert } : timer))
    : timers;
}

/**
 * Timers as another screen left them (`kitchenLink.ts`): each put in, in place
 * of the one here, or taken out.
 */
export function sharedTimers(
  timers: readonly KitchenTimer[],
  changes: readonly { id: string; timer?: KitchenTimer }[],
): readonly KitchenTimer[] {
  return changes.reduce<readonly KitchenTimer[]>((list, { id, timer }) => {
    if (!timer) return removeTimer(list, id);
    return list.some((one) => one.id === id)
      ? list.map((one) => (one.id === id ? timer : one))
      : [...list, timer];
  }, timers);
}

/** The timers counting that only the open app will ring. */
export function lostTimers(timers: readonly KitchenTimer[]): KitchenTimer[] {
  return timers.filter(
    ({ status, alert }) => status === "running" && alert === "lost",
  );
}

/** Whether any timer still needs the clock to tick. */
export function anyRunning(timers: readonly KitchenTimer[]): boolean {
  return timers.some((timer) => timer.status === "running");
}

/**
 * The id of a step's nth time: the same on the page and in the cook view.
 * `step` is its page number, or inside an option of a set of alternatives
 * (45e, G4) the option's key and number (`bagels-6`), so two options' sixth
 * steps never share a timer.
 */
export function stepTimerId(step: number | string, index: number): string {
  return `step-${step}-${index}`;
}

/** 70c: a timer's id among every page's: its step's, with its page. */
export function timerKey(page: string | undefined, id: string): string {
  return page ? `${page}#${id}` : id;
}

/** A timer's id on its own page: what `timerKey` was given. */
export function timerOnPage(timer: { id: string; page?: string }): string {
  return timer.page && timer.id.startsWith(`${timer.page}#`)
    ? timer.id.slice(timer.page.length + 1)
    : timer.id;
}

/**
 * The page of a timer that no recipe's step started ("Gravy"): the home
 * page, which is where its notification goes. Never the page it was started
 * on, which would make it that recipe's.
 */
export const OWN_TIMER_PAGE = "/";
/** What a timer with no name is called, and the longest a name is. */
export const OWN_TIMER_NAME = "Timer";
export const OWN_TIMER_NAME_MAX = 60;

/** A timer for anything, named by the cook, any number at once. */
export function ownTimer(
  name: string,
  minutes: number,
  now: number,
): KitchenTimerStart {
  return {
    id: timerKey(
      OWN_TIMER_PAGE,
      `own-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    ),
    label:
      name.trim().replace(/\s+/g, " ").slice(0, OWN_TIMER_NAME_MAX) ||
      OWN_TIMER_NAME,
    text: `${minutes} ${minutes === 1 ? "minute" : "minutes"}`,
    seconds: minutes * 60,
    page: OWN_TIMER_PAGE,
  };
}

/** How long after it ended, or was paused, a timer is still wanted (D5). */
const WANTED_MS = 12 * 60 * 60_000;

/**
 * 70c: the timers a closed app kept, as they stand now: another version may
 * have written them, and one that ended (or was paused) over 12 hours ago
 * is yesterday's.
 */
export function keptTimers(kept: unknown, now: number): KitchenTimer[] {
  if (!Array.isArray(kept)) return [];
  return (kept as Partial<KitchenTimer>[]).filter(
    (timer): timer is KitchenTimer => {
      if (
        typeof timer?.id !== "string" ||
        typeof timer.label !== "string" ||
        typeof timer.text !== "string" ||
        typeof timer.seconds !== "number"
      ) {
        return false;
      }
      const { status } = timer;
      if (status !== "running" && status !== "paused" && status !== "done") {
        return false;
      }
      const from = status === "running" ? timer.endsAt : timer.since;
      return typeof from === "number" && now - from < WANTED_MS;
    },
  );
}
