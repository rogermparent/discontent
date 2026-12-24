/**
 * Everything the app's stored state holds (`appState.ts`), in one place.
 * What is still kept elsewhere, and should come here: `docs/app-state.md`.
 */
import { HALF_DAY_MS } from "../context/PageKeeper";
import { defineState } from "./appState";

/** The scale a reader set on a recipe, by slug. */
export interface RecipeScale {
  /** As typed: "2", "1/2"; empty is 1×. */
  input: string;
  /** The `?scale=` link it was set over, or null on the plain page. */
  over: string | null;
}

/** 12 hours, as the cook view's ticks (D5): last week's double batch should
 * not meet today's cook. */
export const recipeScale = defineState<RecipeScale>({
  name: "recipe-scale",
  forMs: HALF_DAY_MS,
  personal: true,
  read(value) {
    const { input, over } = (value ?? {}) as Partial<RecipeScale>;
    return typeof input === "string" &&
      (over === null || typeof over === "string")
      ? { input, over }
      : undefined;
  },
});

/** The cook view's step, ticks and layout in the installed app (D5), as
 * `cookProgress.ts` writes them. */
export const cookView = defineState<string>({
  name: "cook-view",
  forMs: HALF_DAY_MS,
  personal: true,
  read: (value) => (typeof value === "string" ? value : undefined),
});

/** "Show grams" on every recipe (51f): this device's. */
export const showGrams = defineState<boolean>({
  name: "show-grams",
  read: (value) => (typeof value === "boolean" ? value : undefined),
  before(storage) {
    const value = storage.getItem("recipe-show-grams");
    return value === null ? undefined : value === "1";
  },
});

/**
 * What of a plan's make-ahead work has been started, by plan slug
 * (`PrepTask.key`, which carries the day it is eaten): the plan page's and the
 * homepage's ticks are the same ones. A month outlasts any plan's run-up.
 */
export const planStarted = defineState<string[]>({
  name: "plan-started",
  forMs: 31 * 24 * 60 * 60_000,
  personal: true,
  read: (value) =>
    Array.isArray(value) && value.every((key) => typeof key === "string")
      ? value
      : undefined,
});

/** A meal on the clock ("Eat at", `dinnerClock.ts`). */
export interface DinnerPlan {
  /** Minutes past midnight of the day it is eaten; past 1440 when it slid. */
  at: number;
  /** By row: minutes after the meal starts (negative: before), or left out. */
  shifts?: Record<string, number | "out">;
  /** Rows whose make-ahead waits are done on the day after all. */
  today?: string[];
  /** By `stepKey`: when it was started, and when it was due (ms). */
  started?: Record<string, { at: number; due: number }>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** By plan slug, `~` and the meal where the plan has several. */
export const dinnerPlan = defineState<DinnerPlan>({
  name: "dinner-clock",
  forMs: 31 * 24 * 60 * 60_000,
  personal: true,
  read(value) {
    const { at, shifts, today, started } = (value ?? {}) as Partial<DinnerPlan>;
    return typeof at === "number" &&
      Number.isFinite(at) &&
      (shifts === undefined ||
        (isRecord(shifts) &&
          Object.values(shifts).every(
            (each) => typeof each === "number" || each === "out",
          ))) &&
      (today === undefined || Array.isArray(today)) &&
      (started === undefined ||
        (isRecord(started) &&
          Object.values(started).every(
            (each) =>
              isRecord(each) &&
              typeof each.at === "number" &&
              typeof each.due === "number",
          )))
      ? {
          at,
          ...(shifts ? { shifts } : {}),
          ...(today ? { today } : {}),
          ...(started ? { started } : {}),
        }
      : undefined;
  },
});

/** A form's unsaved work (70d), as `draftKeeper.ts` writes it. */
export interface Draft {
  /** When it was last typed in. */
  at: number;
  /** The open form that writes it; empty when it was put aside. */
  by: string;
  /** What to call it: the name typed so far. */
  title: string;
  /** The version of the item it was made over; null for a new one. */
  over: string | null;
  /** Files picked in the form, by name: they are not kept. */
  files: string[];
  /** What the form holds, in the form's own shape. */
  held: unknown;
}

/** D6: seven days from the last change. */
export const DRAFT_MS = 7 * 24 * 60 * 60_000;

export const draft = defineState<Draft>({
  name: "draft",
  forMs: DRAFT_MS,
  personal: true,
  read(value) {
    const { at, by, title, over, files, held } = (value ??
      {}) as Partial<Draft>;
    return typeof at === "number" &&
      typeof by === "string" &&
      typeof title === "string" &&
      (over === null || typeof over === "string") &&
      Array.isArray(files) &&
      files.every((name) => typeof name === "string") &&
      typeof held === "object" &&
      held !== null
      ? { at, by, title, over, files, held }
      : undefined;
  },
});
