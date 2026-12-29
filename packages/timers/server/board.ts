/**
 * Every timer of the home, on the server: it takes in what each device did,
 * says how they all stand, and has the phones told when one ends. They are in a
 * file, so a restart loses none.
 *
 * One that rings is told again every `RING_EVERY_MS` until somebody hears it:
 * between two of these the phone alerts by itself, but only a push wakes one
 * that is locked.
 */
import path from "node:path";
import { z } from "zod";
import {
  isForgotten,
  LONGEST_SECONDS,
  onClock,
  RING_MS,
  timerState,
  withChange,
  type Timer,
  type TimerChange,
} from "../timer";
import { inTurn, readJson, writePrivateJson } from "./files";

export const RING_EVERY_MS = 30_000;
const TIMERS_MAX = 100;
/** A moved clock is caught up with after this at the latest. */
const LOOK_MS = 60 * 60_000;

const time = z.number().min(0).max(Number.MAX_SAFE_INTEGER);
const id = z.string().regex(/^[\w-]{1,100}$/);
export const TimerSchema: z.ZodType<Timer> = z.object({
  id,
  label: z.string().min(1).max(200),
  /* A path here, and no address of somewhere else. */
  url: z
    .string()
    .max(300)
    .regex(/^\/(?![/\\])/),
  seconds: z.number().min(0).max(LONGEST_SECONDS),
  at: time,
  endsAt: time.optional(),
  leftMs: z
    .number()
    .min(0)
    .max(LONGEST_SECONDS * 1000)
    .optional(),
  heard: z.literal(true).optional(),
});
export const ChangeSchema: z.ZodType<TimerChange> = z.object({
  id,
  at: time,
  timer: TimerSchema.nullable(),
  was: time.optional(),
});
const Kept = z.object({
  timers: z.array(TimerSchema),
  /** When each that was taken away was: a change from before comes too late. */
  gone: z.record(z.string(), z.number()),
});

/** What a phone is told. */
export interface TimerNews {
  timer: Timer;
  /** The server's clock, which `endsAt` is on. */
  now: number;
}

export interface BoardOptions {
  folder: string;
  tell: (news: TimerNews, seconds: number) => Promise<void>;
  now?: () => number;
  /** Run this after so many ms; answers how to call it off. */
  after?: (ms: number, run: () => void) => () => void;
}

const afterMs = (ms: number, run: () => void) => {
  const timeout = setTimeout(run, ms);
  timeout.unref();
  return () => clearTimeout(timeout);
};

export class TimerBoard {
  private readonly turn = inTurn();
  private readonly file: string;
  private readonly now: () => number;
  private kept?: { timers: readonly Timer[]; gone: Record<string, number> };
  /** When each that rings was last told of, by id and `at`. */
  private told = new Map<string, number>();
  private callOff?: () => void;

  constructor(private readonly options: BoardOptions) {
    this.file = path.join(options.folder, "timers.json");
    this.now = options.now ?? Date.now;
  }

  /** The timers as they stand, on this clock. */
  read(): Promise<readonly Timer[]> {
    return this.turn(async () => (await this.load()).timers);
  }

  /** Take these in, from a device whose clock said `sentAt` just now. */
  change(
    changes: readonly TimerChange[],
    sentAt: number,
  ): Promise<readonly Timer[]> {
    return this.turn(async () => {
      const kept = await this.load();
      const now = this.now();
      let { timers } = kept;
      const gone = { ...kept.gone };
      for (const change of changes) {
        const { id, at, timer, was } = change;
        if (gone[id] >= at || (was !== undefined && gone[id])) continue;
        const next = withChange(timers, {
          ...change,
          timer: timer && onClock(timer, now - sentAt),
        });
        if (next === timers && timer) continue;
        timers = next;
        if (timer) delete gone[id];
        else if (!timers.some((one) => one.id === id)) gone[id] = at;
      }
      await this.keep({ timers: timers.slice(-TIMERS_MAX), gone });
      this.look();
      return this.kept!.timers;
    });
  }

  /** Go on where the last run left off. */
  async start(): Promise<void> {
    await this.turn(() => this.load());
    this.look();
  }

  stop() {
    this.callOff?.();
  }

  private async load() {
    this.kept ??= Kept.safeParse(await readJson(this.file)).data ?? {
      timers: [],
      gone: {},
    };
    return this.kept;
  }

  private async keep(next: NonNullable<TimerBoard["kept"]>) {
    const now = this.now();
    const day = 24 * 60 * 60_000;
    const before = JSON.stringify(this.kept);
    this.kept = {
      timers: next.timers.filter((timer) => !isForgotten(timer, now)),
      gone: Object.fromEntries(
        Object.entries(next.gone).filter(([, at]) => now - at < day),
      ),
    };
    if (JSON.stringify(this.kept) !== before) {
      await writePrivateJson(this.file, this.kept);
    }
  }

  /** Tell of what rings now, and look again when the next one is due. */
  private look() {
    this.callOff?.();
    const now = this.now();
    let next = now + LOOK_MS;
    const told = new Map<string, number>();
    for (const timer of this.kept?.timers ?? []) {
      const state = timerState(timer, now);
      if (state === "counting") next = Math.min(next, timer.endsAt!);
      if (state !== "ringing") continue;
      const key = `${timer.id} ${timer.at}`;
      let last = this.told.get(key);
      if (last === undefined || now - last >= RING_EVERY_MS) {
        last = now;
        const seconds = Math.ceil((timer.endsAt! + RING_MS - now) / 1000);
        this.options
          .tell({ timer, now }, seconds)
          .catch((error) => console.warn("[timers]", error));
      }
      told.set(key, last);
      next = Math.min(next, last + RING_EVERY_MS);
    }
    this.told = told;
    if (this.kept?.timers.length) {
      this.callOff = (this.options.after ?? afterMs)(
        Math.max(0, next - now),
        () => this.look(),
      );
    }
  }
}
