"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { DinnerPlan } from "../../state/kinds";
import { mealDishes, type DinnerMeal } from "../../util/dinnerCalls";
import { MINUTE, type ClockDish } from "../../util/dinnerClock";

/**
 * What the editor made of a meal: it says when to start each step ("set"), the
 * device gets no notifications ("off"), or it couldn't be reached ("lost").
 */
export type DinnerAlertState = "set" | "off" | "lost";

/**
 * Tells the editor of a meal whose time is set here, or with no meal that it is
 * no more (`editor/src/pwa/DinnerPush.tsx`). None on the public site, signed
 * out, or on an editor that sends no notifications.
 */
export type KeepDinner = (
  about: string,
  meal: DinnerMeal | undefined,
  onState: (state: DinnerAlertState) => void,
) => void;

export const DinnerAlertsContext = createContext<KeepDinner | null>(null);

export interface DinnerAlerts {
  on: boolean;
  /** None until the editor has answered. */
  state?: DinnerAlertState;
  turn: (on: boolean) => void;
}

const HALF_DAY = 12 * 60 * MINUTE;

/** Whether `plan`'s alerts are for the meal eaten at `eat`, late or not. */
export function alertsOn(plan: DinnerPlan | undefined, eat: number): boolean {
  return (
    typeof plan?.alerts === "number" && Math.abs(plan.alerts - eat) < HALF_DAY
  );
}

/** The meal on the clock kept with the editor, for as long as it says alerts. */
export function useDinnerAlerts(
  about: string,
  url: string,
  plan: DinnerPlan | undefined,
  timed:
    (Pick<DinnerMeal, "eat" | "started"> & { dishes: ClockDish[] }) | undefined,
  set: (plan: DinnerPlan) => void,
): DinnerAlerts | undefined {
  const keep = useContext(DinnerAlertsContext);
  const [state, setState] = useState<DinnerAlertState>();
  const on = timed !== undefined && alertsOn(plan, timed.eat);
  /* As text, so that the same meal worked out again is the same. */
  const meal = useMemo(
    () =>
      keep && on && plan && timed && timed.dishes.length > 0
        ? JSON.stringify({
            about,
            url,
            at: plan.at,
            eat: timed.eat,
            dishes: mealDishes(timed.dishes),
            started: timed.started,
          } satisfies DinnerMeal)
        : undefined,
    [keep, on, about, url, plan, timed],
  );
  /* Not before the browser's clock is known: a set time looks unset then. */
  const known = !plan || timed !== undefined;
  const kept = useRef<string>(undefined);
  useEffect(() => {
    if (!keep || !known || (!meal && kept.current !== about)) return;
    kept.current = meal ? about : undefined;
    let current = true;
    keep(about, meal ? (JSON.parse(meal) as DinnerMeal) : undefined, (next) => {
      if (current) setState(next);
    });
    return () => {
      current = false;
    };
  }, [keep, known, about, meal]);
  if (!keep || !plan || !timed) return undefined;
  return {
    on,
    ...(on && state ? { state } : {}),
    turn: (next) => set({ ...plan, alerts: next ? timed.eat : "off" }),
  };
}
