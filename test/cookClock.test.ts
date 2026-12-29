// How long a cooking took, by its ticks: what counts, and what is left out.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clockMinutes,
  markOpened,
} from "recipe-website-common/components/View/Ticks/cookClock";
import {
  changeProgress,
  toggled,
} from "recipe-website-common/components/View/Ticks/cookProgress";
import { appState } from "recipe-website-common/state/appState";
import { cookClock, cookProgress } from "recipe-website-common/state/kinds";

const MINUTE = 60_000;
const START = Date.UTC(2026, 11, 25, 17);
const at = (minutes: number) => vi.setSystemTime(START + minutes * MINUTE);
const tick = (list: "done" | "gathered", name: string) =>
  changeProgress("pie", (kept) => toggled(kept, list, name));
const took = (says?: number, steps = 3) =>
  clockMinutes(
    appState().get(cookClock, "pie"),
    appState().get(cookProgress, "pie")?.done.length ?? 0,
    { steps, ...(says ? { says } : {}) },
  );

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ now: START });
});
afterEach(() => vi.useRealTimers());

describe("how long it took", () => {
  it("runs from the cook view's opening to the last tick", () => {
    markOpened("pie");
    at(12);
    tick("done", "mix");
    at(40);
    tick("done", "roll");
    at(81);
    tick("done", "bake");
    at(200);
    expect(took()).toBe(80);
  });

  it("runs from the first tick on the page alone, ingredients too", () => {
    tick("gathered", "flour");
    at(10);
    tick("done", "mix");
    at(22);
    tick("done", "bake");
    expect(took()).toBe(22);
  });

  it("leaves out the time away, unless the recipe itself is that long", () => {
    tick("done", "mix");
    at(20);
    tick("done", "knead");
    at(20 + 150);
    tick("done", "bake");
    expect(took(60)).toBe(20);
    expect(took(180)).toBe(170);
  });

  it("starts at the last look before the first tick", () => {
    markOpened("pie");
    at(60);
    markOpened("pie");
    at(70);
    tick("done", "mix");
    markOpened("pie");
    at(90);
    tick("done", "bake");
    expect(took()).toBe(30);
  });

  it("starts over when every step is unticked", () => {
    tick("done", "mix");
    at(30);
    tick("done", "bake");
    changeProgress("pie", (kept) => ({ ...kept, done: [] }));
    expect(appState().get(cookClock, "pie")).toBeUndefined();
    at(60);
    tick("done", "mix");
    at(70);
    tick("done", "bake");
    expect(took()).toBe(10);
  });

  it("says nothing it can't know", () => {
    expect(took()).toBeUndefined();
    markOpened("pie");
    at(30);
    tick("gathered", "flour");
    expect(took()).toBeUndefined();
    tick("done", "mix");
    /* One step of three isn't the dish. */
    expect(took()).toBeUndefined();
    expect(took(undefined, 2)).toBe(30);
  });

  it("says nothing of a few minutes", () => {
    tick("done", "mix");
    at(3);
    tick("done", "bake");
    expect(took()).toBeUndefined();
  });

  it("goes with the ticks, 12 hours after the last", () => {
    tick("done", "mix");
    at(13 * 60);
    expect(appState().get(cookClock, "pie")).toBeUndefined();
  });

  it("reads what another version wrote, or nothing", () => {
    const kept = (value: unknown) => {
      localStorage.setItem(
        "app-state:v1:cook-clock:pie",
        JSON.stringify({ value, until: null }),
      );
      return appState().get(cookClock, "pie");
    };
    expect(kept("junk")).toBeUndefined();
    expect(kept({ opened: "x", ticks: [1, "2"] })).toEqual({ ticks: [1] });
  });
});
