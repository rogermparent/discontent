// @vitest-environment node
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  dinnerCalls,
  mealDishes,
  type DinnerMeal,
} from "recipe-website-common/util/dinnerCalls";
import {
  MINUTE,
  layOut,
  type ClockDish,
} from "recipe-website-common/util/dinnerClock";
import { readClockSteps } from "recipe-website-common/util/dinnerSteps";
import {
  AGAIN_MS,
  DinnerPushes,
  LATE_MS,
  MEALS_PER_DEVICE_MAX,
  OVER_MS,
  parseAnswer,
  parseMeal,
} from "../websites/recipe-website/editor/controller/push/dinners";
import type { PushMessage } from "../websites/recipe-website/editor/controller/push/send";
import type { PushDevice } from "../websites/recipe-website/editor/controller/push/store";

/*
 * "Start Rice Pilaf now": the editor's side of "Eat at". What is said and
 * when, what "Started" and "10 min late" do to the rest, and what a request
 * may hold. The layout itself is `dinnerClock.test.ts`'s.
 */

const at = (hours: number, minutes = 0) =>
  new Date(2026, 11, 26, hours, minutes).getTime();
const clockOf = (ms: number) =>
  `${new Date(ms).getHours()}:${String(new Date(ms).getMinutes()).padStart(2, "0")}`;

const dish = (
  key: string,
  steps: string[],
  rest: Partial<ClockDish> = {},
): ClockDish => {
  const clock = readClockSteps({
    instructions: steps.map((text) => ({ text })),
  });
  return {
    key,
    name: key,
    steps: clock.steps,
    ...(clock.preheats ? { preheats: true } : {}),
    ...rest,
  };
};

/* Rice at 5:35, and its rest; the ham from 4:00, its oven before that. */
const RICE = dish("Rice Pilaf", [
  "Simmer the rice for 45 minutes.",
  "Let it stand for 10 minutes.",
]);
const HAM = dish("Maple Ham", [
  "Preheat the oven to 325°F.",
  "Bake for 2 hours.",
  "Let the ham rest for 30 minutes.",
]);

const meal = (dishes: ClockDish[], over: Partial<DinnerMeal> = {}) => ({
  about: "boxing-day",
  url: "/group/boxing-day?mode=cook",
  at: 18 * 60 + 30,
  eat: at(18, 30),
  dishes: mealDishes(dishes),
  started: {},
  ...over,
});

const PHONE = {
  id: "phone",
  kinds: { timers: true, imports: true, curator: true },
} as PushDevice;

let settings: string;
let now: number;
let armed: { fn: () => void; at: number } | undefined;
let sent: PushMessage[];
let devices: PushDevice[];

let current: DinnerPushes;
const pushes = () =>
  (current = new DinnerPushes({
    file: path.join(settings, "push", "dinners.json"),
    now: () => now,
    devices: async () => devices,
    send: async (_device, message) => {
      sent.push(message);
      return { sent: 1, gone: 0, failed: 0 };
    },
    setTimer: (fn, ms) => (armed = { fn, at: now + ms }),
    clearTimer: () => (armed = undefined),
  }));

/** Let the clock run as it is armed, until `end`. */
async function runTo(end: number) {
  while (armed && armed.at <= end) {
    const { fn } = armed;
    now = armed.at;
    armed = undefined;
    fn();
    /* In turn after it: nothing is due twice. */
    await current.start();
  }
  now = end;
}
const said = () => sent.map(({ title }) => title);

beforeEach(() => {
  settings = mkdtempSync(path.join(tmpdir(), "dinner-pushes-"));
  now = at(14);
  armed = undefined;
  sent = [];
  devices = [PHONE];
});
afterEach(() => rmSync(settings, { recursive: true, force: true }));

describe("what is said, and when", () => {
  it("says each line of the list at its time, once", async () => {
    const clock = pushes();
    expect(await clock.keep(PHONE, meal([HAM, RICE]), now)).toBe(true);
    const calls = dinnerCalls(meal([HAM, RICE]), now);
    expect(calls.map((call) => `${clockOf(call.at)} ${call.title}`)).toEqual([
      "15:45 Turn the oven on to 325°F",
      "16:00 Start Maple Ham now",
      "17:35 Start Rice Pilaf now",
      "18:00 Maple Ham: step 3 now",
      "18:20 Rice Pilaf: step 2 now",
    ]);

    await runTo(at(15, 44));
    expect(said()).toEqual([]);
    await runTo(at(16));
    expect(said()).toEqual([
      "Turn the oven on to 325°F",
      "Start Maple Ham now",
    ]);
    await runTo(at(23));
    expect(said()).toEqual(calls.map(({ title }) => title));
    expect(sent[2]).toEqual({
      kind: "dinner",
      title: "Start Rice Pilaf now",
      body: "Simmer the rice for 45 minutes.",
      url: "/group/boxing-day?mode=cook",
      tag: "dinner:boxing-day:Rice Pilaf/1",
      dinner: {
        about: "boxing-day",
        key: "Rice Pilaf/1",
        steps: ["Rice Pilaf/1"],
        eat: at(18, 30),
        what: "Rice Pilaf",
      },
    });
  });

  it("goes by the device's clock, not the server's", async () => {
    const clock = pushes();
    now = at(14) + 7 * MINUTE;
    await clock.keep(PHONE, meal([RICE]), at(14));
    await runTo(at(17, 41));
    expect(said()).toEqual([]);
    await runTo(at(17, 42));
    expect(said()).toEqual(["Start Rice Pilaf now"]);
  });

  it("says nothing of what was past when the time was set", async () => {
    const clock = pushes();
    now = at(17, 50);
    await clock.keep(PHONE, meal([RICE]), now);
    await runTo(at(23));
    expect(said()).toEqual(["Rice Pilaf: step 2 now"]);
  });

  it("outlives a restart, and drops what is over ten minutes late", async () => {
    await pushes().keep(PHONE, meal([RICE]), now);
    now = at(17, 36);
    await pushes().start();
    expect(said()).toEqual(["Start Rice Pilaf now"]);
    now = at(18, 20) + LATE_MS + 1;
    await pushes().start();
    expect(said()).toHaveLength(1);
  });

  it("forgets a meal once it is long over, or cleared", async () => {
    const clock = pushes();
    await clock.keep(PHONE, meal([RICE]), now);
    await runTo(at(18, 30) + OVER_MS);
    expect(await clock.list()).toEqual([]);
    expect(armed).toBeUndefined();

    now = at(14);
    await clock.keep(PHONE, meal([RICE]), now);
    expect(await clock.forget("tablet", "boxing-day")).toBe(false);
    expect(await clock.forget("phone", "boxing-day")).toBe(true);
    expect(await clock.list()).toEqual([]);
  });

  it("keeps nothing for a device with Timers off, or one that is gone", async () => {
    const clock = pushes();
    await clock.keep(PHONE, meal([RICE]), now);
    const quiet = { ...PHONE, kinds: { ...PHONE.kinds, timers: false } };
    expect(await clock.keep(quiet, meal([RICE]), now)).toBe(false);
    expect(await clock.list()).toEqual([]);

    await clock.keep(PHONE, meal([RICE]), now);
    devices = [quiet];
    await runTo(at(17, 40));
    expect(sent).toEqual([]);
    devices = [];
    await runTo(at(18, 20));
    expect(await clock.list()).toEqual([]);
    expect(sent).toEqual([]);
  });

  it("keeps so many meals a device, the furthest out dropped", async () => {
    const clock = pushes();
    for (let day = 0; day <= MEALS_PER_DEVICE_MAX; day++) {
      await clock.keep(
        PHONE,
        meal([RICE], {
          about: `day-${day}`,
          eat: at(18, 30) + (MEALS_PER_DEVICE_MAX - day) * 24 * 60 * MINUTE,
        }),
        now,
      );
    }
    const kept = (await clock.list()).map(({ about }) => about);
    expect(kept).toHaveLength(MEALS_PER_DEVICE_MAX);
    expect(kept).not.toContain("day-0");
  });
});

describe("the buttons", () => {
  const rice = { about: "boxing-day", key: "Rice Pilaf/1", eat: at(18, 30) };

  it("10 min late moves everything not started, shortens nothing, and asks again", async () => {
    const clock = pushes();
    await clock.keep(PHONE, meal([HAM, RICE]), now);
    await runTo(at(16));
    await clock.answer("phone", {
      about: "boxing-day",
      eat: at(18, 30),
      did: "started",
      steps: ["Maple Ham/2"],
    });
    await runTo(at(17, 36));
    const before = layOut(meal([HAM, RICE]).dishes, at(18, 30), {
      "Maple Ham/2": at(16),
    });
    const after = await clock.answer("phone", { ...rice, did: "late" });
    expect(after).toMatchObject({
      about: "boxing-day",
      at: 18 * 60 + 40,
      eat: at(18, 40),
      next: at(17, 45),
    });
    /* Every step as long as it was, ten minutes later. */
    expect(
      layOut(meal([HAM, RICE]).dishes, after!.eat, {
        "Maple Ham/2": at(16),
      }).map(({ start, end }) => [start, end]),
    ).toEqual(
      before.map(({ start, end }) => [start + 10 * MINUTE, end + 10 * MINUTE]),
    );
    sent = [];
    await runTo(at(23));
    expect(said()).toEqual([
      "Start Rice Pilaf now",
      "Maple Ham: step 3 now",
      "Rice Pilaf: step 2 now",
    ]);
  });

  it("10 min late counts from when it was due, and only once a tap", async () => {
    const clock = pushes();
    await clock.keep(PHONE, meal([RICE]), now);
    await runTo(at(17, 52));
    const late = { ...rice, did: "late" as const };
    /* Seventeen minutes late already: ten more would be past too. */
    expect(await clock.answer("phone", late)).toMatchObject({
      eat: at(18, 50),
      next: at(17, 55),
    });
    expect(await clock.answer("phone", late)).toMatchObject({
      eat: at(18, 50),
    });
  });

  it("Started ticks it when it was started, and moves nothing", async () => {
    const clock = pushes();
    await clock.keep(PHONE, meal([RICE]), now);
    await runTo(at(17, 36));
    const answer = await clock.answer("phone", {
      ...rice,
      did: "started",
      steps: ["Rice Pilaf/1"],
    });
    expect(answer).toEqual({
      about: "boxing-day",
      at: 18 * 60 + 30,
      eat: at(18, 30),
      started: { "Rice Pilaf/1": { at: at(17, 36), due: at(17, 35) } },
    });
    await runTo(at(23));
    expect(said()).toEqual(["Start Rice Pilaf now", "Rice Pilaf: step 2 now"]);
  });

  it("a late start says how far behind, and moves dinner only when asked", async () => {
    const clock = pushes();
    await clock.keep(PHONE, meal([RICE]), now);
    await runTo(at(17, 50));
    const started = {
      ...rice,
      did: "started" as const,
      steps: ["Rice Pilaf/1"],
    };
    expect(await clock.answer("phone", started)).toMatchObject({
      eat: at(18, 30),
      late: { minutes: 15, eat: at(18, 45) },
    });
    expect(await clock.answer("phone", { ...rice, did: "move" })).toMatchObject(
      { at: 18 * 60 + 45, eat: at(18, 45) },
    );
    /* The same tap again finds it moved. */
    expect(await clock.answer("phone", { ...rice, did: "move" })).toMatchObject(
      { eat: at(18, 45) },
    );
    await runTo(at(18, 34));
    expect(said()).toEqual(["Start Rice Pilaf now"]);
    await runTo(at(18, 35));
    expect(said()).toHaveLength(2);
  });

  it("Started on time puts it back to when it was due", async () => {
    const clock = pushes();
    await clock.keep(PHONE, meal([RICE]), now);
    await runTo(at(17, 50));
    const steps = ["Rice Pilaf/1"];
    await clock.answer("phone", { ...rice, did: "started", steps });
    const answer = await clock.answer("phone", {
      ...rice,
      did: "on-time",
      steps,
    });
    expect(answer!.started["Rice Pilaf/1"].at).toBe(at(17, 35));
    expect(answer!.late).toBeUndefined();
  });

  it("answers nothing for a meal no longer kept", async () => {
    expect(
      await pushes().answer("phone", { ...rice, did: "late" }),
    ).toBeUndefined();
  });

  it("the page's own change is kept, and a line is said again only when it moves on", async () => {
    const clock = pushes();
    await clock.keep(PHONE, meal([RICE]), now);
    await runTo(at(17, 36));
    await clock.keep(
      PHONE,
      meal([RICE], { eat: at(18, 30) + AGAIN_MS - MINUTE }),
      now,
    );
    await runTo(at(17, 45));
    expect(said()).toEqual(["Start Rice Pilaf now"]);
    await clock.keep(PHONE, meal([RICE], { eat: at(19) }), now);
    await runTo(at(18, 5));
    expect(said()).toEqual(["Start Rice Pilaf now", "Start Rice Pilaf now"]);
  });
});

describe("the meal as it is handed over", () => {
  it("lays out as the page's own does, the day before's steps left off", () => {
    const rolls = dish("Rolls", [
      "Knead the dough.",
      "Cover and chill for at least 2 hours or up to 3 days.",
      "Shape the rolls.",
      "Bake at 375°F for 20 to 25 minutes.",
    ]);
    const dishes = [HAM, RICE, rolls];
    const times = (each: ClockDish[]) =>
      layOut(each, at(18, 30)).map(({ key, start, end, about }) => ({
        key,
        start,
        end,
        about,
      }));
    expect(times(mealDishes(dishes))).toEqual(times(dishes));
    expect(mealDishes(dishes)[2].steps.map(({ step }) => step)).toEqual([3, 4]);
  });

  it("reads back whole, and refuses what isn't one", () => {
    const sentMeal = JSON.parse(JSON.stringify(meal([HAM, RICE])));
    expect(parseMeal({ now, meal: sentMeal })).toEqual({ now, meal: sentMeal });
    const refused = (over: object) =>
      expect(parseMeal({ now, meal: { ...sentMeal, ...over } })).toBe(
        undefined,
      );
    refused({ url: "//elsewhere.example" });
    refused({ url: "https://elsewhere.example" });
    refused({ dishes: [] });
    refused({ dishes: [{ key: "a", name: "a", steps: [{ step: 1 }] }] });
    refused({ eat: now + 61 * 24 * 60 * MINUTE });
    refused({ eat: now - OVER_MS - 1 });
    refused({ started: { a: { at: "x", due: 1 } } });
    expect(parseMeal({ meal: sentMeal })).toBeUndefined();
    expect(parseMeal(null)).toBeUndefined();
  });

  it("reads an answer, and refuses one it doesn't know", () => {
    const about = "boxing-day";
    const eat = at(18, 30);
    /* The worker sends the same fields for every button. */
    const body = { endpoint: "x", about, eat, key: "a/1", steps: ["a/1"] };
    expect(parseAnswer({ ...body, did: "started" })).toEqual({
      about,
      eat,
      did: "started",
      steps: ["a/1"],
    });
    expect(parseAnswer({ ...body, did: "late" })).toEqual({
      about,
      eat,
      did: "late",
      key: "a/1",
    });
    expect(parseAnswer({ ...body, did: "move" })).toEqual({
      about,
      eat,
      did: "move",
    });
    expect(parseAnswer({ ...body, did: "cancel" })).toBeUndefined();
    expect(parseAnswer({ ...body, did: "late", eat: "x" })).toBeUndefined();
  });
});
