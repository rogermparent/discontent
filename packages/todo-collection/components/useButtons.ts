"use client";

import { useState, useTransition } from "react";
import type { TodoChange } from "../controller/changes";
import type { TodoOutcome } from "../controller/types";
import { holdChange } from "./waiting";
import type { Sync } from "./useSync";

/** No answer by now, and the change waits on the device instead. */
const ANSWER_MS = 6_000;

const inTime = (answer: Promise<TodoOutcome>) =>
  new Promise<TodoOutcome>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("No answer")), ANSWER_MS);
    answer.then(resolve, reject).finally(() => clearTimeout(timer));
  });

export interface Press {
  failed?: () => void;
  /** The same as a change that can wait on this device, if it can. */
  later?: TodoChange;
}

/** Press a button: say what went wrong, if it did, and sync what it saved. */
export function useButtons(sync: Sync) {
  const [pending, start] = useTransition();
  const [problem, setProblem] = useState<string>();
  const press = (
    run: () => Promise<TodoOutcome>,
    /** Once it is done, or waits to be. */
    then?: (outcome: { id?: string }) => void,
    { failed, later }: Press = {},
  ) =>
    start(async () => {
      let outcome: TodoOutcome;
      if (later && (sync.away || sync.waiting > 0)) {
        /* After the ones that wait already, so they are made in order. */
        holdChange(later);
        outcome = { ok: true };
      } else {
        try {
          outcome = await (later ? inTime(run()) : run());
        } catch {
          if (later) holdChange(later);
          outcome = later
            ? { ok: true }
            : { error: "That needs a connection to your lists." };
        }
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
  return { press, pending, problem: problem ?? sync.refused };
}
