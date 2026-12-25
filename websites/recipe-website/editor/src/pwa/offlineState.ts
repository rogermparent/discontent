"use client";

import { useSyncExternalStore } from "react";

/*
 * 64c (69c): whether the editor is out of reach from this page — the
 * browser says it is offline, or the page is itself a kept copy the worker
 * served because the editor did not answer. The second matters most: away
 * from home Wi-Fi a phone on mobile data is "online", but the LAN address
 * is not there. Write controls (`OfflineGate`) and ⌘K's Ask go quiet then.
 */

let keptCopy = false;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

/**
 * The registrar's word (`ServiceWorker.tsx`): this page is a kept copy
 * (the worker answered "kept-at"), or no longer (a new page, or back
 * online).
 */
export function markKeptCopy(kept: boolean): void {
  if (keptCopy === kept) return;
  keptCopy = kept;
  emit();
}

function subscribe(callback: () => void) {
  listeners.add(callback);
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    listeners.delete(callback);
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

const snapshot = () => keptCopy || navigator.onLine === false;

/** The same, asked once: before a write that waits when it can't be sent. */
export const isOffline = snapshot;

/* The server renders the page as online: the controls are there, and go
 * quiet after hydration when they can't work. */
const serverSnapshot = () => false;

/** Whether the editor is out of reach from this page (above). */
export function useOffline(): boolean {
  return useSyncExternalStore(subscribe, snapshot, serverSnapshot);
}
