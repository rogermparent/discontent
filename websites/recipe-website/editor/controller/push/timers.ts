/**
 * 69n: kitchen timers that ring on the phone from another app. Starting a
 * timer in the cook view (42c2) on a device with Timers on tells the editor
 * `{remainingMs, label, url}`; that long from now, by the editor's own
 * clock, it sends that device a push. Pause, cancel or clear takes it back;
 * resume says it again.
 *
 * The schedule is a file (`<settings>/push/timers.json`), so it survives a
 * restart: at start the editor sends what came due while it was down —
 * unless it is more than `LATE_MS` late, which is dropped (a timer ten
 * minutes gone has done its harm) — and arms a clock for the next. Every
 * change re-reads the file under its lock (`withPushLock`), and what is due
 * is taken out first and sent afterwards, all at once
 * (`Promise.allSettled`), outside the queue of changes: a slow push service
 * never holds up a pause or the next timer.
 *
 * With `keepRinging` (the page's default) a due timer stays in the schedule
 * and goes out again every `RING_EVERY_MS` until the page or the phone's
 * notification takes it back, `RING_MS` at most. The service worker alerts
 * again in between (`public/sw-push.js`); these pushes are what still wakes a
 * locked phone.
 *
 * The notification's "+5 min" comes from the service worker as a request that
 * names the run it is for (`from`): `extend` puts the next run in its place,
 * once. The schedule keeps which runs a timer took over from (`was`), so the
 * same tap sent again, its answer lost on the way, adds nothing twice.
 *
 * `TimerClock` takes its file, clock and sender as arguments, so the tests
 * run it without a real push or a real wait; the editor's one clock is
 * `timerClock()`, started from `src/instrumentation.ts`.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { RING_MS } from "recipe-website-common/util/kitchenTimers";
import type { PushMessage, SendResult } from "./send";
import {
  deviceByEndpoint,
  pushDirectory,
  readDevices,
  withPushLock,
  writePrivateJson,
  type PushDevice,
} from "./store";

/** A timer that rings later than this after its end is dropped, unsent. */
export const LATE_MS = 10 * 60 * 1000;
/** A ringing timer goes out again this often. */
export const RING_EVERY_MS = 30 * 1000;
/** No timer ends further out than this (a day's braise, with room). */
export const TIMER_MAX_MS = 48 * 60 * 60 * 1000;
/** At most this many timers wait per device. */
export const TIMERS_PER_DEVICE_MAX = 30;
/** Of the runs a timer took over from on its notification, the newest kept. */
export const WAS_MAX = 20;
/** The clock is never armed further out than this (a moved system clock catches up). */
const ARM_MAX_MS = 60 * 60 * 1000;

export interface ScheduledTimer {
  /** The device's id (`store.ts`). */
  device: string;
  /** The timer's own id on the page (`step-5-0`). */
  timer: string;
  /** Where a tap goes: the recipe's cook view, `/recipe/<slug>?cook=1`. */
  url: string;
  /** "Step 5 · 25 minutes". */
  label: string;
  /** The recipe's name, when the page said. */
  recipe?: string;
  /** Which run of the timer, as the page named it. */
  run?: string;
  /** The runs it took over from by "+5 min" on the notification, oldest first. */
  was?: string[];
  /** Alert until it is stopped, not once. */
  keepRinging?: boolean;
  endsAt: number;
  /** It has rung: when it does again. */
  againAt?: number;
}

/** A timer as the editor schedules it: the end by its own clock. */
export interface TimerRequest {
  timer: string;
  url: string;
  label: string;
  recipe?: string;
  run?: string;
  was?: string[];
  keepRinging?: boolean;
  endsAt: number;
}

/** A timer given more time on its notification: `run` in place of `from`. */
export interface ExtendRequest extends TimerRequest {
  run: string;
  from: string;
}

export type ScheduleAnswer =
  | {
      scheduled: true;
      /** `extend`: the run that waits now. */
      run?: string;
    }
  | {
      scheduled: false;
      /** `moved`: the timer has gone on to another run since. */
      reason: "unknown-device" | "timers-off" | "moved";
    };

/** A timer's place in the schedule: one per device, page and timer. */
function sameTimer(
  a: Pick<ScheduledTimer, "device" | "timer" | "url">,
  b: Pick<ScheduledTimer, "device" | "timer" | "url">,
): boolean {
  return (
    a.device === b.device &&
    a.timer === b.timer &&
    pagePath(a.url) === pagePath(b.url)
  );
}

/** When a timer next goes out. */
function dueAt(timer: ScheduledTimer): number {
  return timer.againAt ?? timer.endsAt;
}

/** A URL's path alone: `/recipe/x?cook=1` and `/recipe/x` are one page. */
function pagePath(url: string): string {
  return url.split(/[?#]/)[0];
}

/** "Timer done: Step 5 · 25 minutes" — and how long ago, when it is. */
export function timerMessage(timer: ScheduledTimer, now: number): PushMessage {
  const late = now - timer.endsAt;
  const lateWords =
    late >= 60_000
      ? timer.againAt !== undefined
        ? `${Math.floor(late / 60_000)} min ago`
        : `${Math.round(late / 60_000)} min late: the editor was restarting.`
      : undefined;
  return {
    kind: "timers",
    title: `Timer done: ${timer.label}`,
    body: [timer.recipe, lateWords].filter(Boolean).join(" · ") || undefined,
    url: timer.url,
    tag: `timer:${pagePath(timer.url)}:${timer.timer}`,
    timer: timer.timer,
    ...(timer.run
      ? {
          run: timer.run,
          ...(timer.was ? { was: timer.was } : {}),
          /* What "+5 min" sends back: the schedule may not have it by then. */
          label: timer.label,
          ...(timer.recipe ? { recipe: timer.recipe } : {}),
        }
      : {}),
    ...(timer.keepRinging ? { keepRinging: true } : {}),
  };
}

export interface TimerClockOptions {
  file: string;
  now?: () => number;
  /** Send one timer's message to its device (the editor: `sendPush`). */
  send: (device: PushDevice, message: PushMessage) => Promise<SendResult>;
  /** The devices as stored now (the editor: `readDevices`). */
  devices: () => Promise<PushDevice[]>;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

/** A due timer, taken out of the schedule, with the device it goes to. */
interface DueTimer {
  device: PushDevice;
  timer: ScheduledTimer;
}

export class TimerClock {
  /** The schedule as last read or written (for arming the clock). */
  private timers: ScheduledTimer[] = [];
  private handle: unknown;
  private queue: Promise<unknown> = Promise.resolve();
  private readonly now: () => number;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (handle: unknown) => void;

  constructor(private readonly options: TimerClockOptions) {
    this.now = options.now ?? Date.now;
    this.setTimer =
      options.setTimer ??
      ((fn, ms) => {
        const handle = setTimeout(fn, ms);
        handle.unref?.();
        return handle;
      });
    this.clearTimer =
      options.clearTimer ??
      ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));
  }

  /** One change at a time, in order. */
  private inTurn<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async read(): Promise<ScheduledTimer[]> {
    try {
      const text = await readFile(
        /*turbopackIgnore: true*/ this.options.file,
        "utf8",
      );
      const parsed = JSON.parse(text) as { timers?: unknown };
      return Array.isArray(parsed.timers)
        ? parsed.timers.filter(isScheduledTimer)
        : [];
    } catch {
      return [];
    }
  }

  /**
   * Read the schedule under its lock, let `change` edit it (answering
   * whether it did), and write it back when it did.
   */
  private async change<T>(
    change: (timers: ScheduledTimer[]) => {
      timers?: ScheduledTimer[];
      result: T;
    },
  ): Promise<T> {
    return withPushLock(path.dirname(this.options.file), "timers", async () => {
      const before = await this.read();
      const { timers, result } = change(before);
      this.timers = timers ?? before;
      if (timers) {
        await writePrivateJson(this.options.file, { v: 1, timers }).catch(
          (error) => {
            console.warn(`[push] could not save the timers: ${String(error)}`);
          },
        );
      }
      return result;
    });
  }

  /** What waits, soonest first (a copy). */
  async list(): Promise<ScheduledTimer[]> {
    const timers = await this.read();
    return [...timers].sort((a, b) => a.endsAt - b.endsAt);
  }

  /**
   * Start: send what came due while the editor was down (dropping what is
   * over `LATE_MS` late) and arm the clock for the next.
   */
  async start(): Promise<void> {
    await this.send(await this.inTurn(() => this.takeDue()));
  }

  /** Put a timer in (replacing the same one) for `device`. */
  async schedule(
    device: PushDevice,
    request: TimerRequest,
  ): Promise<ScheduleAnswer> {
    return this.put(device, request);
  }

  /**
   * "+5 min" on a timer's notification: `request.run` in place of
   * `request.from`. A request already done answers the run that waits;
   * one for a timer that has gone on since (started again, or given more
   * time on the page) changes nothing. A timer that rang once is no longer
   * in the schedule, so one that isn't there is put in.
   */
  extend(device: PushDevice, request: ExtendRequest): Promise<ScheduleAnswer> {
    const { from, ...timer } = request;
    const was = [
      ...(request.was ?? []).filter((run) => run !== from),
      from,
    ].slice(-WAS_MAX);
    return this.put(device, { ...timer, was }, (waiting) => {
      if (waiting?.was?.includes(from)) {
        return {
          scheduled: true,
          ...(waiting.run ? { run: waiting.run } : {}),
        };
      }
      return waiting && waiting.run !== from
        ? { scheduled: false, reason: "moved" }
        : undefined;
    });
  }

  /** Put a timer in, unless `settled` answers for the one already waiting. */
  private async put(
    device: PushDevice,
    request: TimerRequest,
    settled?: (
      waiting: ScheduledTimer | undefined,
    ) => ScheduleAnswer | undefined,
  ): Promise<ScheduleAnswer> {
    if (!device.kinds.timers) {
      return { scheduled: false, reason: "timers-off" };
    }
    const { answer, due } = await this.inTurn(async () => {
      const answer = await this.change((timers) => {
        const entry: ScheduledTimer = {
          device: device.id,
          timer: request.timer,
          url: request.url,
          label: request.label,
          ...(request.recipe ? { recipe: request.recipe } : {}),
          ...(request.run ? { run: request.run } : {}),
          ...(request.was ? { was: request.was } : {}),
          ...(request.keepRinging ? { keepRinging: true } : {}),
          endsAt: request.endsAt,
        };
        const already = settled?.(
          timers.find((timer) => sameTimer(timer, entry)),
        );
        if (already) return { result: already };
        const others = timers.filter((timer) => !sameTimer(timer, entry));
        const mine = others
          .filter((timer) => timer.device === device.id)
          .sort((a, b) => a.endsAt - b.endsAt);
        /* Past the cap, the furthest out go (a device with 30 is stuck). */
        const over = new Set(mine.slice(TIMERS_PER_DEVICE_MAX - 1));
        return {
          timers: [...others.filter((timer) => !over.has(timer)), entry],
          result: {
            scheduled: true,
            ...(settled && request.run ? { run: request.run } : {}),
          } as ScheduleAnswer,
        };
      });
      return { answer, due: await this.takeDue() };
    });
    void this.send(due);
    return answer;
  }

  /**
   * Take a timer back: paused, cancelled, cleared, stopped. With `run`, only
   * that run of it. True when one was there.
   */
  cancel(
    device: string,
    timer: string,
    url: string,
    run?: string,
  ): Promise<boolean> {
    return this.inTurn(async () => {
      const cancelled = await this.change((timers) => {
        const kept = timers.filter(
          (entry) =>
            !sameTimer(entry, { device, timer, url }) ||
            (run !== undefined && entry.run !== undefined && entry.run !== run),
        );
        return kept.length === timers.length
          ? { result: false }
          : { timers: kept, result: true };
      });
      this.arm();
      return cancelled;
    });
  }

  /** Whether this run of a timer still waits, or rings. */
  async has(
    device: string,
    timer: string,
    url: string,
    run: string,
  ): Promise<boolean> {
    return (await this.read()).some(
      (entry) => sameTimer(entry, { device, timer, url }) && entry.run === run,
    );
  }

  /**
   * Take what is due out of the schedule (and every timer of a device no
   * longer stored), putting back one that keeps ringing for its next time, arm the clock for the next, and answer what to send:
   * due, its device's Timers on, and not over `LATE_MS` late.
   */
  private async takeDue(): Promise<DueTimer[]> {
    const devices = new Map(
      (await this.options.devices()).map((device) => [device.id, device]),
    );
    const now = this.now();
    const due = await this.change((timers) => {
      const known = timers.filter((timer) => devices.has(timer.device));
      const ending = known.filter((timer) => dueAt(timer) <= now);
      if (ending.length === 0 && known.length === timers.length) {
        return { result: [] as ScheduledTimer[] };
      }
      return {
        timers: known.flatMap((timer): ScheduledTimer[] => {
          if (dueAt(timer) > now) return [timer];
          const againAt = now + RING_EVERY_MS;
          return timer.keepRinging &&
            devices.get(timer.device)?.kinds.timers &&
            againAt - timer.endsAt < RING_MS
            ? [{ ...timer, againAt }]
            : [];
        }),
        result: ending,
      };
    });
    this.arm();
    return due.flatMap((timer): DueTimer[] => {
      const device = devices.get(timer.device);
      if (!device || !device.kinds.timers) return [];
      if (now - timer.endsAt > LATE_MS) return [];
      return [{ device, timer }];
    });
  }

  /** Send these, all at once; never throws. */
  private async send(due: readonly DueTimer[]): Promise<void> {
    if (due.length === 0) return;
    const now = this.now();
    await Promise.allSettled(
      due.map(({ device, timer }) =>
        this.options.send(device, timerMessage(timer, now)),
      ),
    );
  }

  /** The clock, for the soonest timer (or none). */
  private arm(): void {
    if (this.handle !== undefined) this.clearTimer(this.handle);
    this.handle = undefined;
    if (this.timers.length === 0) return;
    const soonest = Math.min(...this.timers.map(dueAt));
    const wait = Math.min(Math.max(0, soonest - this.now()), ARM_MAX_MS);
    this.handle = this.setTimer(() => {
      this.handle = undefined;
      void this.inTurn(() => this.takeDue())
        .then((due) => this.send(due))
        .catch(() => undefined);
    }, wait);
  }

  /** Stop the clock (tests). */
  stop(): void {
    if (this.handle !== undefined) this.clearTimer(this.handle);
    this.handle = undefined;
  }
}

function isScheduledTimer(value: unknown): value is ScheduledTimer {
  if (!value || typeof value !== "object") return false;
  const timer = value as Record<string, unknown>;
  return (
    typeof timer.device === "string" &&
    typeof timer.timer === "string" &&
    typeof timer.url === "string" &&
    typeof timer.label === "string" &&
    typeof timer.endsAt === "number" &&
    (timer.recipe === undefined || typeof timer.recipe === "string") &&
    (timer.run === undefined || typeof timer.run === "string") &&
    (timer.was === undefined || isRuns(timer.was)) &&
    (timer.againAt === undefined || typeof timer.againAt === "number")
  );
}

const RUN = /^[\w.:-]{1,40}$/;

function isRuns(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length <= WAS_MAX &&
    value.every((run) => typeof run === "string" && RUN.test(run))
  );
}

/**
 * A timer as the page sends it, checked: an id and a label of sane length,
 * a path on this editor, and `remainingMs` up to `TIMER_MAX_MS` — its end
 * worked out here, by this server's clock (a phone's may be off).
 */
export function parseTimerRequest(
  value: unknown,
  now: number = Date.now(),
): TimerRequest | undefined {
  if (!value || typeof value !== "object") return undefined;
  const { timer, url, label, recipe, run, keepRinging, remainingMs } =
    value as Record<string, unknown>;
  if (typeof timer !== "string" || !/^[\w.:-]{1,80}$/.test(timer)) {
    return undefined;
  }
  if (
    typeof url !== "string" ||
    url.length > 500 ||
    !url.startsWith("/") ||
    url.startsWith("//")
  ) {
    return undefined;
  }
  if (typeof label !== "string" || label.length === 0 || label.length > 120) {
    return undefined;
  }
  if (
    recipe !== undefined &&
    (typeof recipe !== "string" || recipe.length > 200)
  ) {
    return undefined;
  }
  if (
    (run !== undefined && (typeof run !== "string" || !RUN.test(run))) ||
    (keepRinging !== undefined && typeof keepRinging !== "boolean")
  ) {
    return undefined;
  }
  if (
    typeof remainingMs !== "number" ||
    !Number.isFinite(remainingMs) ||
    remainingMs < 0 ||
    remainingMs > TIMER_MAX_MS
  ) {
    return undefined;
  }
  return {
    timer,
    url,
    label,
    ...(recipe ? { recipe } : {}),
    ...(run ? { run } : {}),
    ...(keepRinging ? { keepRinging } : {}),
    endsAt: now + Math.round(remainingMs),
  };
}

/** "+5 min" as the service worker sends it: a timer, and the run it is for. */
export function parseExtendRequest(
  value: unknown,
  now: number = Date.now(),
): ExtendRequest | undefined {
  const timer = parseTimerRequest(value, now);
  if (!timer?.run) return undefined;
  const { from, was } = value as Record<string, unknown>;
  if (typeof from !== "string" || !RUN.test(from) || from === timer.run) {
    return undefined;
  }
  if (was !== undefined && !isRuns(was)) return undefined;
  return { ...timer, run: timer.run, from, ...(was ? { was } : {}) };
}

interface ClockGlobal {
  __discontentTimerClock?: TimerClock;
}

/** The editor's one timer clock (lazily made; `start()` from instrumentation). */
export function timerClock(): TimerClock {
  const global = globalThis as ClockGlobal;
  if (!global.__discontentTimerClock) {
    global.__discontentTimerClock = new TimerClock({
      file: path.join(pushDirectory(), "timers.json"),
      devices: () => readDevices(),
      send: async (device, message) => {
        const { sendPush } = await import("./send");
        return sendPush([device], message);
      },
    });
  }
  return global.__discontentTimerClock;
}

/** Stop and forget the editor's clock (the test server's `?off=1`). */
export function resetTimerClock(): void {
  const global = globalThis as ClockGlobal;
  global.__discontentTimerClock?.stop();
  global.__discontentTimerClock = undefined;
}

/** `user`'s device at `endpoint`, for a timer request; undefined when not theirs. */
export function timerDevice(
  user: string,
  endpoint: string,
): Promise<PushDevice | undefined> {
  return deviceByEndpoint(user, endpoint);
}
