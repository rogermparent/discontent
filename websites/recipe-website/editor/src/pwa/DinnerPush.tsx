"use client";

import { useCallback, useEffect, useRef, type ReactNode } from "react";
import {
  DinnerAlertsContext,
  type DinnerAlertState,
  type KeepDinner,
} from "recipe-website-common/components/GroupDetailPage/dinnerAlerts";
import { appState } from "recipe-website-common/state/appState";
import { dinnerPlan } from "recipe-website-common/state/kinds";
import type { DinnerMeal } from "recipe-website-common/util/dinnerCalls";
import {
  closeDinnerNotifications,
  heardDinner,
  takeHeardDinners,
  type HeardDinner,
} from "./dinnerNotifications";
import { currentSubscription, forgetDinner, keepDinner } from "./pushClient";

/** A time is typed a figure at a time: the editor hears the last of them. */
const SETTLE_MS = 800;
/** How soon the editor is asked again when it couldn't be reached. */
const RETRY_MS = 30_000;

/** The plan as an answer on a notification left it. True when that is news. */
function applyHeard({ about, at, eat, started }: HeardDinner): boolean {
  const plan = appState().get(dinnerPlan, about);
  if (!plan) return false;
  const next = {
    ...plan,
    at,
    started: { ...plan.started, ...started },
    ...(typeof plan.alerts === "number" ? { alerts: eat } : {}),
  };
  if (JSON.stringify(next) === JSON.stringify(plan)) return false;
  appState().set(dinnerPlan, about, next);
  return true;
}

/**
 * "Eat at" on a meal plan, said by this device when each step is to start.
 * Around every page of a signed-in editor with push set up, as `TimerPush` is:
 * the plan page hands its meal over (`useDinnerAlerts`), and the editor says
 * each step at its time (`controller/push/dinners.ts`).
 *
 * "Started" and "10 min late" on a notification are the editor's to work out;
 * the service worker passes on where that leaves the meal ("dinner-heard", or
 * kept while no page was open), and it is put in the stored plan here, whether
 * or not the plan is on the screen.
 *
 * A meal the editor couldn't be told of is handed over again every
 * `RETRY_MS`, when the network returns and when the app comes back into view.
 */
export function DinnerPush({ children }: { children: ReactNode }) {
  const waiting = useRef(
    new Map<
      string,
      {
        meal: DinnerMeal | undefined;
        onState: (state: DinnerAlertState) => void;
      }
    >(),
  );
  const timer = useRef<number>(undefined);
  const turn = useRef<Promise<void>>(Promise.resolve());
  const again = useRef<() => void>(() => undefined);

  const flush = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    turn.current = turn.current.then(async () => {
      const handed = [...waiting.current];
      const news = new Set(
        (await takeHeardDinners()).filter(applyHeard).map(({ about }) => about),
      );
      if (handed.length === 0) return;
      const subscription = await currentSubscription();
      for (const [about, one] of handed) {
        /* Handed over again since. */
        if (waiting.current.get(about) !== one) continue;
        /* As it was before the answer: the plan's page hands it over anew. */
        if (one.meal && news.has(about)) {
          waiting.current.delete(about);
          continue;
        }
        try {
          const kept =
            subscription !== null &&
            (one.meal
              ? (await keepDinner(subscription.endpoint, one.meal)).scheduled
              : (await forgetDinner(subscription.endpoint, about), true));
          if (waiting.current.get(about) === one) waiting.current.delete(about);
          one.onState(kept ? "set" : "off");
          await closeDinnerNotifications(about, one.meal);
        } catch {
          one.onState("lost");
          timer.current ??= window.setTimeout(() => {
            again.current();
          }, RETRY_MS);
        }
      }
    });
  }, []);

  const keep = useCallback<KeepDinner>(
    (about, meal, onState) => {
      waiting.current.set(about, { meal, onState });
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(flush, SETTLE_MS);
    },
    [flush],
  );

  useEffect(() => {
    again.current = flush;
    flush();
    const onShow = () => {
      /* Locked right after the time was set: now or never. */
      if (document.visibilityState === "visible" || waiting.current.size > 0) {
        flush();
      }
    };
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; dinner?: unknown } | null;
      const heard =
        data?.type === "dinner-heard" ? heardDinner(data.dinner) : undefined;
      if (heard) applyHeard(heard);
    };
    const container = navigator.serviceWorker as
      ServiceWorkerContainer | undefined;
    container?.addEventListener("message", onMessage);
    document.addEventListener("visibilitychange", onShow);
    window.addEventListener("online", flush);
    return () => {
      window.clearTimeout(timer.current);
      container?.removeEventListener("message", onMessage);
      document.removeEventListener("visibilitychange", onShow);
      window.removeEventListener("online", flush);
    };
  }, [flush]);

  return (
    <DinnerAlertsContext.Provider value={keep}>
      {children}
    </DinnerAlertsContext.Provider>
  );
}
