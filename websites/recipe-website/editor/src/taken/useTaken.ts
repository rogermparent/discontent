"use client";

import { useCallback, useEffect, useState } from "react";
import { onTaken, readTaken, type TakenPlan } from "./taken";

/** Nothing heard of a plan being taken for this long: ask how it stands. */
const QUIET_MS = 45_000;

/**
 * The plans taken here, followed as they change. Undefined until the worker
 * has said, and for good where there is none.
 */
export function useTaken(): TakenPlan[] | undefined {
  const [plans, setPlans] = useState<TakenPlan[]>();
  const read = useCallback(async () => {
    const taken = await readTaken();
    if (taken) setPlans(taken.plans);
  }, []);
  useEffect(() => {
    let gone = false;
    const look = () => {
      void readTaken().then((taken) => {
        if (taken && !gone) setPlans(taken.plans);
      });
    };
    look();
    const stop = onTaken((slug, plan) => {
      setPlans((had = []) => {
        if (!plan) return had.filter((each) => each.slug !== slug);
        return had.some((each) => each.slug === slug)
          ? had.map((each) => (each.slug === slug ? plan : each))
          : [plan, ...had];
      });
    });
    const container = navigator.serviceWorker;
    container?.addEventListener("controllerchange", look);
    return () => {
      gone = true;
      stop();
      container?.removeEventListener("controllerchange", look);
    };
  }, []);

  /* The browser may stop the worker partway: it says nothing then. */
  const taking = plans?.some((plan) => plan.state === "taking");
  useEffect(() => {
    if (!taking) return;
    const timer = setTimeout(() => void read(), QUIET_MS);
    return () => clearTimeout(timer);
  }, [plans, taking, read]);
  return plans;
}
