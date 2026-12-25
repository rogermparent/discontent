"use client";

import { useEffect } from "react";
import { WORKER_SESSION_EVENT } from "../pwa/offlineSession";
import { refreshTaken } from "./taken";

/** After a load, once the worker has looked for a newer library (72a). */
const AFTER_MS = 12_000;

/**
 * Keeps the plans taken along up to date while the editor answers: some
 * seconds after a load and when the app comes back into view. Mounted by the
 * root layout for a signed-in owner; does nothing where no worker runs or no
 * plan is taken.
 */
export function TakenPlans() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const soon = () => {
      clearTimeout(timer);
      if (document.visibilityState !== "visible") return;
      timer = setTimeout(
        () => void refreshTaken().catch(() => undefined),
        AFTER_MS,
      );
    };
    soon();
    document.addEventListener("visibilitychange", soon);
    window.addEventListener(WORKER_SESSION_EVENT, soon);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", soon);
      window.removeEventListener(WORKER_SESSION_EVENT, soon);
    };
  }, []);
  return null;
}
