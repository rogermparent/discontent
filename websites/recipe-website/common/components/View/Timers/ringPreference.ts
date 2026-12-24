"use client";

import { useSyncExternalStore } from "react";

/**
 * How a finished timer rings on this device: until it is stopped (the
 * default), or `"once"`, the short chime and one notification. Kept in this
 * browser, set from a finished timer's row.
 */
export const TIMER_RING_KEY = "recipe-timer-ring";
const LOCAL_EVENT = "recipe-timer-ring-storage";

/* A private window may refuse storage: the choice then lives in memory. */
let unsaved: boolean | null = null;

/** Whether a finished timer keeps ringing until it is stopped. */
export function keepsRinging(): boolean {
  if (unsaved !== null) return unsaved;
  try {
    return window.localStorage.getItem(TIMER_RING_KEY) !== "once";
  } catch {
    return true;
  }
}

export function setKeepsRinging(keep: boolean): void {
  try {
    if (keep) window.localStorage.removeItem(TIMER_RING_KEY);
    else window.localStorage.setItem(TIMER_RING_KEY, "once");
    unsaved = null;
  } catch {
    unsaved = keep;
  }
  window.dispatchEvent(new Event(LOCAL_EVENT));
}

function subscribe(callback: () => void) {
  window.addEventListener(LOCAL_EVENT, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(LOCAL_EVENT, callback);
    window.removeEventListener("storage", callback);
  };
}

export function useKeepsRinging(): boolean {
  return useSyncExternalStore(subscribe, keepsRinging, () => true);
}
