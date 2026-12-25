/**
 * "Eat at" on a meal plan says when to start each dish: "Start Rice Pilaf
 * now", at its time, with the app closed. The plan page
 * (`src/pwa/DinnerPush.tsx`) hands over the whole meal once its time is set on
 * a device that gets notifications, with Timers on. This keeps it in
 * `<settings>/push/dinners.json` and lays it out with the dinner clock's own
 * rules (`dinnerCalls.ts`), so what is said is what the list shows.
 *
 * The notification's buttons come back as an `answer`: a step started, dinner
 * ten minutes later, dinner moved to the earliest it can be. Each is
 * worked out here, once however often it is sent, and answered with the meal
 * as it now stands, which the service worker keeps for the page.
 *
 * Everything in a meal is by the device's clock; `ahead` is how far this
 * server's runs in front of it.
 *
 * Each line is said once. It is said again only when its time moves on by
 * `AGAIN_MS` or more. Lines already past when the page hands the meal over are
 * not said: the list is on the screen.
 */
import path from "node:path";
import {
  callLate,
  dinnerCalls,
  mealLateness,
  moveMeal,
  startedOnTime,
  stepsStarted,
  type DinnerCall,
  type DinnerMeal,
  type StartedSteps,
} from "recipe-website-common/util/dinnerCalls";
import { MINUTE, type ClockDish } from "recipe-website-common/util/dinnerClock";
import type {
  ClockPart,
  ClockStep,
  OvenHeat,
} from "recipe-website-common/util/dinnerSteps";
import { PushClock, type DuePush, type PushClockOptions } from "./pushClock";
import type { PushMessage } from "./send";
import { pushDirectory, readDevices, type PushDevice } from "./store";

/** A line said later than this after its time is dropped. */
export const LATE_MS = 10 * MINUTE;
/** A line that moves on by this much is said again. */
export const AGAIN_MS = 5 * MINUTE;
/** A meal is kept this long after it is eaten: dinner can run late. */
export const OVER_MS = 6 * 60 * MINUTE;
/** No meal is further out than this. */
const FAR_MS = 60 * 24 * 60 * MINUTE;
export const MEALS_PER_DEVICE_MAX = 10;

export interface ScheduledDinner extends DinnerMeal {
  device: string;
  ahead: number;
  /** The lines said, and the time each was said for. */
  said: Record<string, number>;
}

/** What a button on the notification says. `eat` is the time it was sent with. */
export type DinnerAnswer = { about: string; eat: number } & (
  | { did: "started" | "on-time"; steps: string[] }
  | { did: "late"; key: string }
  | { did: "move" }
);

/** The meal after an answer: what the page keeps of it. */
export interface AnsweredDinner {
  about: string;
  at: number;
  eat: number;
  started: StartedSteps;
  /** "started": dinner is this far behind, and its earliest time. */
  late?: { minutes: number; eat: number };
  /** "late": when the same line is now. */
  next?: number;
}

const isSaid = ({ said }: ScheduledDinner, { key, at }: DinnerCall) =>
  said[key] !== undefined && at < said[key] + AGAIN_MS;

function say(dinner: ScheduledDinner, calls: readonly DinnerCall[]) {
  return {
    ...dinner,
    said: {
      ...dinner.said,
      ...Object.fromEntries(calls.map(({ key, at }) => [key, at])),
    },
  };
}

/** The lines whose time has come and that weren't said. */
function dueCalls(dinner: ScheduledDinner, now: number): DinnerCall[] {
  return dinnerCalls(dinner, now).filter(
    (call) => call.at <= now && !isSaid(dinner, call),
  );
}

/** A push holds 4 KB, and a lock screen a few lines. */
const TEXT_MAX = 240;

function clip(text: string): string {
  return text.length > TEXT_MAX
    ? `${text.slice(0, TEXT_MAX - 1).trimEnd()}…`
    : text;
}

export function dinnerTag(about: string, key: string): string {
  return `dinner:${about}:${key}`;
}

/** The notification for one line. */
export function dinnerMessage(
  { about, url, eat }: DinnerMeal,
  { key, steps, what, title, text }: DinnerCall,
): PushMessage {
  return {
    kind: "dinner",
    title,
    ...(text ? { body: clip(text) } : {}),
    url,
    tag: dinnerTag(about, key),
    dinner: { about, key, steps, eat, what },
  };
}

export class DinnerPushes extends PushClock<ScheduledDinner> {
  constructor(options: PushClockOptions) {
    super(options, "dinners", isScheduledDinner);
  }

  protected dueAt(dinner: ScheduledDinner): number {
    const now = this.now() - dinner.ahead;
    const next = dinnerCalls(dinner, now)
      .filter((call) => !isSaid(dinner, call))
      .map(({ at }) => at);
    return Math.min(dinner.eat + OVER_MS, ...next) + dinner.ahead;
  }

  /** What is kept (a copy). */
  list(): Promise<ScheduledDinner[]> {
    return this.read();
  }

  /** Keep a meal, in place of what was kept of it. False: Timers is off. */
  async keep(
    device: PushDevice,
    meal: DinnerMeal,
    deviceNow: number,
  ): Promise<boolean> {
    if (!device.kinds.timers) {
      await this.forget(device.id, meal.about);
      return false;
    }
    const due = await this.inTurn(async () => {
      /* What came due a moment ago, by the times before this. */
      const due = await this.takeDue();
      await this.change((dinners) => {
        const mine = (one: ScheduledDinner) => one.device === device.id;
        const before = dinners.find(
          (one) => mine(one) && one.about === meal.about,
        );
        /* Another day's meal of the same plan starts over. */
        const same =
          before && Math.abs(before.eat - meal.eat) < 12 * 60 * MINUTE;
        const kept: ScheduledDinner = {
          ...meal,
          device: device.id,
          ahead: this.now() - deviceNow,
          said: same ? before.said : {},
        };
        const others = dinners.filter((one) => one !== before);
        const over = others
          .filter(mine)
          .sort((a, b) => a.eat - b.eat)
          .slice(MEALS_PER_DEVICE_MAX - 1);
        return {
          entries: [
            ...others.filter((one) => !over.includes(one)),
            say(kept, dueCalls(kept, deviceNow)),
          ],
          result: undefined,
        };
      });
      this.arm();
      return due;
    });
    void this.send(due);
    return true;
  }

  /** The time was cleared, or its alerts turned off. */
  forget(device: string, about: string): Promise<boolean> {
    return this.inTurn(async () => {
      const gone = await this.change((dinners) => {
        const kept = dinners.filter(
          (one) => one.device !== device || one.about !== about,
        );
        return kept.length === dinners.length
          ? { result: false }
          : { entries: kept, result: true };
      });
      this.arm();
      return gone;
    });
  }

  /** A button on the notification; undefined when the meal isn't kept. */
  answer(
    device: string,
    answer: DinnerAnswer,
  ): Promise<AnsweredDinner | undefined> {
    return this.inTurn(async () => {
      const result = await this.change<AnsweredDinner | undefined>(
        (dinners) => {
          const dinner = dinners.find(
            (one) => one.device === device && one.about === answer.about,
          );
          if (!dinner) return { result: undefined };
          const now = this.now() - dinner.ahead;
          const after = answered(dinner, answer, now);
          const { about, at, eat, started } = after;
          const late =
            answer.did === "started" ? mealLateness(after, now) : undefined;
          const next =
            answer.did === "late"
              ? dinnerCalls(after, now).find(({ key }) => key === answer.key)
              : undefined;
          return {
            entries: dinners.map((one) => (one === dinner ? after : one)),
            result: {
              about,
              at,
              eat,
              started,
              ...(late && late.minutes > 0
                ? { late: { minutes: late.minutes, eat: late.eat } }
                : {}),
              ...(next ? { next: next.at } : {}),
            },
          };
        },
      );
      this.arm();
      return result;
    });
  }

  protected async takeDue(): Promise<DuePush[]> {
    const devices = new Map(
      (await this.options.devices()).map((device) => [device.id, device]),
    );
    const due = await this.change((dinners) => {
      const out: DuePush[] = [];
      let changed = false;
      const entries = dinners.flatMap((dinner) => {
        const device = devices.get(dinner.device);
        const now = this.now() - dinner.ahead;
        if (!device || now >= dinner.eat + OVER_MS) {
          changed = true;
          return [];
        }
        const calls = dueCalls(dinner, now);
        if (calls.length === 0) return [dinner];
        changed = true;
        for (const call of calls) {
          if (!device.kinds.timers || now - call.at > LATE_MS) continue;
          out.push({ device, message: dinnerMessage(dinner, call) });
        }
        return [say(dinner, calls)];
      });
      return { ...(changed ? { entries } : {}), result: out };
    });
    this.arm();
    return due;
  }
}

/** The meal after an answer: itself where the answer was given before. */
function answered(
  dinner: ScheduledDinner,
  answer: DinnerAnswer,
  now: number,
): ScheduledDinner {
  switch (answer.did) {
    case "started":
      return stepsStarted(dinner, answer.steps, now);
    case "on-time":
      return startedOnTime(dinner, answer.steps);
    case "late": {
      /* Dinner has moved since this was shown: the tap was sent twice, or
       * another line's button moved them all. */
      if (dinner.eat !== answer.eat) return dinner;
      const call = dinnerCalls(dinner, now).find(
        ({ key }) => key === answer.key,
      );
      return call ? callLate(dinner, call, now) : dinner;
    }
    case "move":
      return dinner.eat === answer.eat
        ? moveMeal(dinner, mealLateness(dinner, now).minutes)
        : dinner;
  }
}

// --- what a request may hold ------------------------------------------------------

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

const isText = (value: unknown, max: number): value is string =>
  typeof value === "string" && value.length <= max;

const isWithin = (value: unknown, low: number, high: number): value is number =>
  typeof value === "number" && value >= low && value <= high;

const isTime = (value: unknown): value is number => isWithin(value, 0, 1e14);

/** Every one read, `max` at most; undefined when one can't be. */
function every<T>(
  value: unknown,
  max: number,
  read: (one: unknown) => T | undefined,
): T[] | undefined {
  if (!Array.isArray(value) || value.length > max) return undefined;
  const out = value.map(read);
  return out.every((one) => one !== undefined) ? (out as T[]) : undefined;
}

/** A week: no step is longer. */
const MINUTES_MAX = 7 * 24 * 60;
const KEY_MAX = 300;

function readHeat(value: unknown): OvenHeat | undefined {
  if (value === "broil") return value;
  return isObject(value) &&
    isWithin(value.degrees, 0, 1000) &&
    (value.unit === "F" || value.unit === "C")
    ? { degrees: value.degrees, unit: value.unit }
    : undefined;
}

function readPart(value: unknown): ClockPart | undefined {
  if (!isObject(value)) return undefined;
  const { kind, min, max, about } = value;
  if (
    (kind !== "hands" &&
      kind !== "oven" &&
      kind !== "stove" &&
      kind !== "wait") ||
    !isWithin(min, 0, MINUTES_MAX) ||
    (max !== undefined && !isWithin(max, 0, MINUTES_MAX))
  ) {
    return undefined;
  }
  const heat = readHeat(value.heat);
  return {
    kind,
    min,
    ...(max === undefined ? {} : { max }),
    ...(about ? { about: true } : {}),
    ...(heat ? { heat } : {}),
  };
}

function readStep(value: unknown): ClockStep | undefined {
  if (!isObject(value)) return undefined;
  const { step, text, during, until, guess } = value;
  const parts = every(value.parts, 30, readPart);
  if (!isWithin(step, 0, 1000) || !isText(text, 400) || !parts) {
    return undefined;
  }
  if (
    guess !== undefined &&
    !(
      isObject(guess) &&
      isWithin(guess.before, 0, MINUTES_MAX) &&
      isWithin(guess.after, 0, MINUTES_MAX)
    )
  ) {
    return undefined;
  }
  return {
    step,
    text,
    parts,
    ...(guess
      ? {
          guess: {
            before: guess.before as number,
            after: guess.after as number,
          },
        }
      : {}),
    ...(during ? { during: true } : {}),
    ...(isText(until, 40) ? { until } : {}),
  };
}

function readDish(value: unknown): ClockDish | undefined {
  if (!isObject(value)) return undefined;
  const { key, name, preheats, shift } = value;
  const steps = every(value.steps, 100, readStep);
  if (!isText(key, KEY_MAX) || !isText(name, 200) || !steps) return undefined;
  if (shift !== undefined && !isWithin(shift, -MINUTES_MAX, MINUTES_MAX)) {
    return undefined;
  }
  return {
    key,
    name,
    steps,
    ...(preheats ? { preheats: true } : {}),
    ...(shift ? { shift } : {}),
  };
}

function readStarted(value: unknown): StartedSteps | undefined {
  if (!isObject(value)) return undefined;
  const entries = Object.entries(value);
  if (entries.length > 1000) return undefined;
  const out: StartedSteps = {};
  for (const [key, one] of entries) {
    if (key.length > KEY_MAX || !isObject(one)) return undefined;
    const { at, due } = one;
    if (!isTime(at) || !isTime(due)) return undefined;
    out[key] = { at, due };
  }
  return out;
}

function readMeal(value: unknown): DinnerMeal | undefined {
  if (!isObject(value)) return undefined;
  const { about, url, at, eat } = value;
  const dishes = every(value.dishes, 60, readDish);
  const started = readStarted(value.started);
  if (
    !isText(about, KEY_MAX) ||
    !isText(url, 500) ||
    !/^\/(?!\/)/.test(url) ||
    !isWithin(at, 0, MINUTES_MAX) ||
    !isTime(eat) ||
    !dishes ||
    !started
  ) {
    return undefined;
  }
  return { about, url, at, eat, dishes, started };
}

/** A meal as the page hands it over, checked, and the page's own clock. */
export function parseMeal(
  value: unknown,
): { meal: DinnerMeal; now: number } | undefined {
  if (!isObject(value) || !isTime(value.now)) return undefined;
  const meal = readMeal(value.meal);
  return meal &&
    isWithin(meal.eat - value.now, -OVER_MS, FAR_MS) &&
    meal.dishes.length > 0
    ? { meal, now: value.now }
    : undefined;
}

export function parseAnswer(value: unknown): DinnerAnswer | undefined {
  if (!isObject(value)) return undefined;
  const { about, eat, did, key } = value;
  if (!isText(about, KEY_MAX) || !isTime(eat)) return undefined;
  if (did === "started" || did === "on-time") {
    const steps = every(value.steps, 100, (one) =>
      isText(one, KEY_MAX) ? one : undefined,
    );
    return steps && { about, eat, did, steps };
  }
  if (did === "late") {
    return isText(key, KEY_MAX) ? { about, eat, did, key } : undefined;
  }
  return did === "move" ? { about, eat, did } : undefined;
}

function isScheduledDinner(value: unknown): value is ScheduledDinner {
  return (
    isObject(value) &&
    typeof value.device === "string" &&
    Number.isFinite(value.ahead) &&
    isObject(value.said) &&
    Object.values(value.said).every(isTime) &&
    readMeal(value) !== undefined
  );
}

interface PushesGlobal {
  __discontentDinnerPushes?: DinnerPushes;
}

/** The editor's one (lazily made; `start()` from instrumentation). */
export function dinnerPushes(): DinnerPushes {
  const global = globalThis as PushesGlobal;
  global.__discontentDinnerPushes ??= new DinnerPushes({
    file: path.join(pushDirectory(), "dinners.json"),
    devices: () => readDevices(),
    send: async (device, message) => {
      const { sendPush } = await import("./send");
      return sendPush([device], message);
    },
  });
  return global.__discontentDinnerPushes;
}

/** Stop and forget it (the test server's `?off=1`). */
export function resetDinnerPushes(): void {
  const global = globalThis as PushesGlobal;
  global.__discontentDinnerPushes?.stop();
  global.__discontentDinnerPushes = undefined;
}
