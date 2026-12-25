/**
 * A schedule of pushes in a file, and the one clock armed for its soonest:
 * what kitchen timers (`timers.ts`) and "Eat at" (`dinners.ts`) share.
 *
 * The file survives a restart: at start what came due while the editor was
 * down goes out, as each says how late is too late. Every change re-reads the
 * file under its lock (`withPushLock`), and what is due is taken out first and
 * sent afterwards, all at once, outside the queue of changes: a slow push
 * service never holds up the next change.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { PushMessage, SendResult } from "./send";
import { withPushLock, writePrivateJson, type PushDevice } from "./store";

/** The clock is never armed further out than this (a moved system clock catches up). */
const ARM_MAX_MS = 60 * 60 * 1000;

export interface PushClockOptions {
  file: string;
  now?: () => number;
  /** Send one message to its device (the editor: `sendPush`). */
  send: (device: PushDevice, message: PushMessage) => Promise<SendResult>;
  /** The devices as stored now (the editor: `readDevices`). */
  devices: () => Promise<PushDevice[]>;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

/** A message taken out of the schedule, with the device it goes to. */
export interface DuePush {
  device: PushDevice;
  message: PushMessage;
}

export abstract class PushClock<T> {
  /** The schedule as last read or written (for arming the clock). */
  private entries: T[] = [];
  private handle: unknown;
  private queue: Promise<unknown> = Promise.resolve();
  protected readonly now: () => number;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (handle: unknown) => void;

  constructor(
    protected readonly options: PushClockOptions,
    /** The list's key in the file, and the lock's name. */
    private readonly name: string,
    private readonly isEntry: (value: unknown) => value is T,
  ) {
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

  /** When an entry next has something to do. */
  protected abstract dueAt(entry: T): number;

  /** Take what is due out of the schedule, arm the clock, answer what to send. */
  protected abstract takeDue(): Promise<DuePush[]>;

  /** One change at a time, in order. */
  protected inTurn<R>(task: () => Promise<R>): Promise<R> {
    const run = this.queue.then(task);
    this.queue = run.catch(() => undefined);
    return run;
  }

  protected async read(): Promise<T[]> {
    try {
      const text = await readFile(
        /*turbopackIgnore: true*/ this.options.file,
        "utf8",
      );
      const parsed = (JSON.parse(text) as Record<string, unknown>)[this.name];
      return Array.isArray(parsed) ? parsed.filter(this.isEntry) : [];
    } catch {
      return [];
    }
  }

  /**
   * Read the schedule under its lock, let `change` edit it (answering
   * whether it did), and write it back when it did.
   */
  protected async change<R>(
    change: (entries: T[]) => { entries?: T[]; result: R },
  ): Promise<R> {
    const { file } = this.options;
    return withPushLock(path.dirname(file), this.name, async () => {
      const before = await this.read();
      const { entries, result } = change(before);
      this.entries = entries ?? before;
      if (entries) {
        await writePrivateJson(file, { v: 1, [this.name]: entries }).catch(
          (error) => {
            console.warn(
              `[push] could not save the ${this.name}: ${String(error)}`,
            );
          },
        );
      }
      return result;
    });
  }

  /** Send what came due while the editor was down, and arm the clock. */
  async start(): Promise<void> {
    await this.send(await this.inTurn(() => this.takeDue()));
  }

  /** Send these, all at once; never throws. */
  protected async send(due: readonly DuePush[]): Promise<void> {
    await Promise.allSettled(
      due.map(({ device, message }) => this.options.send(device, message)),
    );
  }

  /** The clock, for the soonest entry (or none). */
  protected arm(): void {
    this.stop();
    if (this.entries.length === 0) return;
    const soonest = Math.min(...this.entries.map((entry) => this.dueAt(entry)));
    const wait = Math.min(Math.max(0, soonest - this.now()), ARM_MAX_MS);
    this.handle = this.setTimer(() => {
      this.handle = undefined;
      void this.start().catch(() => undefined);
    }, wait);
  }

  /** Stop the clock. */
  stop(): void {
    if (this.handle !== undefined) this.clearTimer(this.handle);
    this.handle = undefined;
  }
}
