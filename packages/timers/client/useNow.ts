"use client";

import { useSyncExternalStore } from "react";

const listeners = new Set<() => void>();
let now = 0;
let ticking: ReturnType<typeof setInterval> | undefined;

function subscribe(changed: () => void) {
  listeners.add(changed);
  now = Date.now();
  ticking ??= setInterval(() => {
    now = Date.now();
    listeners.forEach((tell) => tell());
  }, 500);
  return () => {
    listeners.delete(changed);
    if (listeners.size > 0) return;
    clearInterval(ticking);
    ticking = undefined;
  };
}
const never = () => () => {};

/** The time, twice a second while something is `counting`. */
export function useNow(counting: boolean): number {
  return useSyncExternalStore(
    counting ? subscribe : never,
    () => (now ||= Date.now()),
    () => 0,
  );
}
