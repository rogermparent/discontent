"use client";

import { useEffect } from "react";

/**
 * Has the service worker keep the lists as they are now, for when the app is out
 * of reach. Only from an address that a browser lets keep anything: `https`, or
 * the computer itself.
 */
export function Keeper({ head }: { head: string | null }) {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;
    /* A run of ticks is kept once. */
    const timer = setTimeout(() => {
      void navigator.serviceWorker
        .register("/sw.js")
        .then(() => navigator.serviceWorker.ready)
        .then(({ active }) => active?.postMessage("keep"))
        .catch(() => {});
    }, 1_000);
    return () => clearTimeout(timer);
  }, [head]);
  return null;
}
