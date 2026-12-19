/**
 * 69n: kitchen timers that ring on the phone from another app. Starting a
 * timer in the cook view (42c2) on a device with Timers on tells the editor
 * `{endsAt, label, url}`; at `endsAt` the editor sends that device a push.
 * Pause, cancel or clear takes it back; resume says it again.
 *
 * The schedule is a file (`<settings>/push/timers.json`), so it survives a
 * restart: at start the editor sends what came due while it was down —
 * unless it is more than `LATE_MS` late, which is dropped (a timer ten
 * minutes gone has done its harm) — and arms a clock for the next.
 *
 * `TimerClock` takes its file, clock and sender as arguments, so the tests
 * run it without a real push or a real wait; the editor's one clock is
 * `timerClock()`, started from `src/instrumentation.ts`.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { PushMessage, SendResult } from "./send";
import {
  deviceByEndpoint,
  pushDirectory,
  readDevices,
  writePrivateJson,
  type PushDevice,
} from "./store";

/** A timer that rings later than this after its end is dropped, unsent. */
export const LATE_MS = 10 * 60 * 1000;
/** No timer ends further out than this (a day's braise, with room). */
export const TIMER_MAX_MS = 48 * 60 * 60 * 1000;
/** At most this many timers wait per device. */
export const TIMERS_PER_DEVICE_MAX = 30;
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
  endsAt: number;
}

export interface TimerRequest {
  timer: string;
  url: string;
  label: string;
  recipe?: string;
  endsAt: number;
}

export type ScheduleAnswer =
  | { scheduled: true }
  | { scheduled: false; reason: "unknown-device" | "timers-off" };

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

/** A URL's path alone: `/recipe/x?cook=1` and `/recipe/x` are one page. */
function pagePath(url: string): string {
  return url.split(/[?#]/)[0];
}

/** "Timer done: Step 5 · 25 minutes" — and how late, when it is. */
export function timerMessage(timer: ScheduledTimer, now: number): PushMessage {
  const late = now - timer.endsAt;
  const lateWords =
    late >= 60_000
      ? `${Math.round(late / 60_000)} min late: the editor was restarting.`
      : undefined;
  return {
    kind: "timers",
    title: `Timer done: ${timer.label}`,
    body: [timer.recipe, lateWords].filter(Boolean).join(" · ") || undefined,
    url: timer.url,
    tag: `timer:${pagePath(timer.url)}:${timer.timer}`,
    timer: timer.timer,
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

export class TimerClock {
  private timers: ScheduledTimer[] = [];
  private loaded: Promise<void> | undefined;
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

  private async load(): Promise<void> {
    this.loaded ??= (async () => {
      try {
        const text = await readFile(
          /*turbopackIgnore: true*/ this.options.file,
          "utf8",
        );
        const parsed = JSON.parse(text) as { timers?: unknown };
        this.timers = Array.isArray(parsed.timers)
          ? parsed.timers.filter(isScheduledTimer)
          : [];
      } catch {
        this.timers = [];
      }
    })();
    return this.loaded;
  }

  private async save(): Promise<void> {
    await writePrivateJson(this.options.file, { v: 1, timers: this.timers });
  }

  /** What waits, soonest first (a copy). */
  async list(): Promise<ScheduledTimer[]> {
    await this.load();
    return [...this.timers].sort((a, b) => a.endsAt - b.endsAt);
  }

  /**
   * Start: send what came due while the editor was down (dropping what is
   * over `LATE_MS` late) and arm the clock for the next.
   */
  start(): Promise<void> {
    return this.inTurn(() => this.ring());
  }

  /** Put a timer in (replacing the same one) for `device`. */
  schedule(device: PushDevice, request: TimerRequest): Promise<ScheduleAnswer> {
    return this.inTurn(async () => {
      if (!device.kinds.timers) {
        return { scheduled: false as const, reason: "timers-off" as const };
      }
      await this.load();
      const entry: ScheduledTimer = {
        device: device.id,
        timer: request.timer,
        url: request.url,
        label: request.label,
        ...(request.recipe ? { recipe: request.recipe } : {}),
        endsAt: request.endsAt,
      };
      const others = this.timers.filter((timer) => !sameTimer(timer, entry));
      const mine = others
        .filter((timer) => timer.device === device.id)
        .sort((a, b) => a.endsAt - b.endsAt);
      /* Past the cap, the furthest out go (a device with 30 is stuck). */
      const over = new Set(mine.slice(TIMERS_PER_DEVICE_MAX - 1));
      this.timers = [...others.filter((timer) => !over.has(timer)), entry];
      await this.save();
      await this.ring();
      return { scheduled: true as const };
    });
  }

  /** Take a timer back: paused, cancelled, cleared. True when one was there. */
  cancel(device: string, timer: string, url: string): Promise<boolean> {
    return this.inTurn(async () => {
      await this.load();
      const before = this.timers.length;
      this.timers = this.timers.filter(
        (entry) => !sameTimer(entry, { device, timer, url }),
      );
      if (this.timers.length === before) return false;
      await this.save();
      this.arm();
      return true;
    });
  }

  /** Every timer of devices no longer stored goes too. */
  private async prune(): Promise<void> {
    const known = new Set((await this.options.devices()).map(({ id }) => id));
    this.timers = this.timers.filter((timer) => known.has(timer.device));
  }

  /** Send what is due, drop what is too late, save, and arm for the next. */
  private async ring(): Promise<void> {
    await this.load();
    const now = this.now();
    const due = this.timers.filter((timer) => timer.endsAt <= now);
    if (due.length > 0) {
      this.timers = this.timers.filter((timer) => timer.endsAt > now);
      const devices = new Map(
        (await this.options.devices()).map((device) => [device.id, device]),
      );
      for (const timer of due) {
        const device = devices.get(timer.device);
        if (!device || !device.kinds.timers) continue;
        if (now - timer.endsAt > LATE_MS) continue;
        try {
          await this.options.send(device, timerMessage(timer, now));
        } catch {
          /* `sendPush` never throws; a test's sender might. */
        }
      }
      await this.prune();
      await this.save().catch((error) => {
        console.warn(`[push] could not save the timers: ${String(error)}`);
      });
    }
    this.arm();
  }

  /** The clock, for the soonest timer (or none). */
  private arm(): void {
    if (this.handle !== undefined) this.clearTimer(this.handle);
    this.handle = undefined;
    if (this.timers.length === 0) return;
    const soonest = Math.min(...this.timers.map((timer) => timer.endsAt));
    const wait = Math.min(Math.max(0, soonest - this.now()), ARM_MAX_MS);
    this.handle = this.setTimer(() => {
      this.handle = undefined;
      void this.inTurn(() => this.ring()).catch(() => undefined);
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
    (timer.recipe === undefined || typeof timer.recipe === "string")
  );
}

/**
 * A timer as the page sends it, checked: an id and a label of sane length,
 * a path on this editor, and an end between a minute ago and `TIMER_MAX_MS`
 * from now.
 */
export function parseTimerRequest(
  value: unknown,
  now: number = Date.now(),
): TimerRequest | undefined {
  if (!value || typeof value !== "object") return undefined;
  const { timer, url, label, recipe, endsAt } = value as Record<
    string,
    unknown
  >;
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
    typeof endsAt !== "number" ||
    !Number.isFinite(endsAt) ||
    endsAt < now - 60_000 ||
    endsAt > now + TIMER_MAX_MS
  ) {
    return undefined;
  }
  return {
    timer,
    url,
    label,
    ...(recipe ? { recipe } : {}),
    endsAt,
  };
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
