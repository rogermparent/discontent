"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { dinnerPlan, type DinnerPlan } from "../../state/kinds";
import { useAppState } from "../../state/useAppState";
import {
  MINUTE,
  clashFix,
  layOut,
  lateness,
  mealMoment,
  ovenClashes,
  ovenDials,
  ovenStretches,
  type ClockDish,
  type Lateness,
  type OvenClash,
  type OvenDial,
  type PlacedStep,
} from "../../util/dinnerClock";
import { planMeals, type Meal } from "../../util/dinnerMeal";
import { dayKey, localDay } from "../../util/holidays";
import type { PlanPageData } from "../../util/planPage";
import { usePageTime } from "../Homepage/useToday";

/*
 * One clock for the page, read every quarter of a minute while something on
 * it is counting: a stable snapshot, as `useSyncExternalStore` asks. None on
 * the server and in the first render, so hydration matches.
 */
let clock: number | undefined;
const watchers = new Set<() => void>();
let ticking: number | undefined;

function tick() {
  clock = Date.now();
  for (const watcher of watchers) watcher();
}

function watchClock(watcher: () => void) {
  if (watchers.size === 0) {
    clock = Date.now();
    ticking = window.setInterval(tick, 15_000);
    document.addEventListener("visibilitychange", tick);
  }
  watchers.add(watcher);
  return () => {
    watchers.delete(watcher);
    if (watchers.size > 0) return;
    window.clearInterval(ticking);
    document.removeEventListener("visibilitychange", tick);
  };
}

function useNow(): number | undefined {
  return useSyncExternalStore(
    watchClock,
    () => (clock ??= Date.now()),
    () => undefined,
  );
}

/** A tick from another evening is not this one's. */
const STALE = 18 * 60 * MINUTE;

export interface DinnerClock {
  meals: Meal[];
  meal: Meal;
  pick: (key: string) => void;
  plan: DinnerPlan | undefined;
  set: (plan: DinnerPlan | undefined) => void;
  /** Now, in ms; 0 until the browser's clock is known. */
  now: number;
  /** The rest is worked out once a time is set. */
  timed?: {
    eat: number;
    dishes: ClockDish[];
    placed: PlacedStep[];
    started: Record<string, { at: number; due: number }>;
    /** When each was started, as the layout takes it. */
    startedAt: Record<string, number>;
    late: Lateness;
    clashes: Array<OvenClash & { fix?: { dish: ClockDish; shift: number } }>;
    dials: OvenDial[];
  };
}

/**
 * A plan's meal on the clock: what is kept (`dinnerPlan`), and everything
 * worked out from it and the time. `undefined` for a collection and a plan with
 * nothing to cook. On the server, and until the browser's clock is known, there
 * is a meal with no time set.
 */
export function useDinnerClock(data: PlanPageData): DinnerClock | undefined {
  const now = useNow();
  const loaded = usePageTime();
  const [picked, setPicked] = useState<string>();
  const meals = useMemo(
    () => (data.kind === "meal-plan" ? planMeals(data, data.rows, loaded) : []),
    [data, loaded],
  );
  const today = now === undefined ? "" : dayKey(localDay(new Date(now)));
  const meal =
    meals.find(({ key }) => key === picked) ??
    /* The one being cooked: today's or the next, else the first. */
    meals.find(({ day }) => day !== undefined && day >= today) ??
    meals[0];
  const [plan, set] = useAppState(
    dinnerPlan,
    meal?.key ? `${data.slug}~${meal.key}` : data.slug,
  );
  /* Once a minute is enough to lay a meal out again. */
  const minute =
    now === undefined ? undefined : Math.floor(now / MINUTE) * MINUTE;
  const timed = useMemo(() => {
    if (!meal || !plan || minute === undefined) return undefined;
    const eat = mealMoment(plan.at, minute, meal.day);
    const dishes = meal.dishes
      .filter(({ key }) => plan.shifts?.[key] !== "out")
      .map(({ key, dish }): ClockDish => {
        const shift = plan.shifts?.[key];
        return {
          ...dish,
          ...(typeof shift === "number" ? { shift } : {}),
          ...(plan.today?.includes(key) ? { today: true } : {}),
        };
      });
    const started = Object.fromEntries(
      Object.entries(plan.started ?? {}).filter(
        ([, { at }]) => minute - at < STALE,
      ),
    );
    const startedAt = Object.fromEntries(
      Object.entries(started).map(([key, { at }]) => [key, at]),
    );
    const placed = layOut(dishes, eat, startedAt);
    const stretches = ovenStretches(placed, dishes, startedAt).filter(
      ({ end }) => end > minute,
    );
    return {
      eat,
      dishes,
      placed,
      started,
      startedAt,
      late: lateness(dishes, eat, minute, startedAt),
      clashes: ovenClashes(stretches).map((clash) => ({
        ...clash,
        fix: clashFix(clash, dishes, eat, minute, startedAt),
      })),
      dials: ovenDials(stretches).filter(
        ({ key }) => startedAt[key] === undefined,
      ),
    };
  }, [meal, plan, minute]);
  if (!meal) return undefined;
  return { meals, meal, pick: setPicked, plan, set, now: now ?? 0, timed };
}
