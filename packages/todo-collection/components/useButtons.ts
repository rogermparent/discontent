"use client";

import { useState, useTransition } from "react";
import type { TodoOutcome } from "../controller/types";
import type { Sync } from "./useSync";

/** Press a button: say what went wrong, if it did, and sync what it saved. */
export function useButtons(sync: Sync) {
  const [pending, start] = useTransition();
  const [problem, setProblem] = useState<string>();
  const press = (
    run: () => Promise<TodoOutcome>,
    then?: (outcome: { id?: string }) => void,
    failed?: () => void,
  ) =>
    start(async () => {
      let outcome: TodoOutcome;
      try {
        outcome = await run();
      } catch {
        outcome = { error: "The app can’t be reached, so nothing was saved." };
      }
      if ("error" in outcome) {
        setProblem(outcome.error);
        failed?.();
        return;
      }
      setProblem(undefined);
      then?.(outcome);
      void sync.now();
    });
  return { press, pending, problem };
}
