"use client";

import { useSyncExternalStore } from "react";
import { MINUTE } from "../../../util/dinnerClock";

/*
 * The minute it is, looked at every quarter of one while something counts by
 * it. Undefined on the server and in the first render, so hydration matches.
 */
let minute: number | undefined;
const watchers = new Set<() => void>();
let ticking: number | undefined;

const read = () => Math.floor(Date.now() / MINUTE) * MINUTE;

function look() {
  const now = read();
  if (now === minute) return;
  minute = now;
  for (const watcher of watchers) watcher();
}

function watch(watcher: () => void) {
  if (watchers.size === 0) {
    minute = read();
    ticking = window.setInterval(look, 15_000);
    document.addEventListener("visibilitychange", look);
  }
  watchers.add(watcher);
  return () => {
    watchers.delete(watcher);
    if (watchers.size > 0) return;
    minute = undefined;
    window.clearInterval(ticking);
    document.removeEventListener("visibilitychange", look);
  };
}

/** The start of this minute, in ms. */
export function useNow(): number | undefined {
  return useSyncExternalStore(
    watch,
    () => (minute ??= read()),
    () => undefined,
  );
}
