"use client";

import { useEffect, useState } from "react";
import { editorReachable } from "./editorReachable";

/*
 * 72a: noticing that the editor is back, from a page shown without it: a kept
 * copy, or one drawn from the library. The worker says so when a request of
 * its own is answered ("editor-back"); the page asks too, while it is looked
 * at, and tells the worker.
 */

const EVERY_MS = 15_000;

/** Whether the editor has answered since `away` began. */
export function useEditorBack(away: boolean): boolean {
  const [back, setBack] = useState(false);
  useEffect(() => {
    if (!away || back) return;
    let stopped = false;
    let asking = false;
    const found = () => {
      if (!stopped) setBack(true);
    };
    const ask = async () => {
      if (asking || document.visibilityState !== "visible") return;
      if (!navigator.onLine) return;
      asking = true;
      const reachable = await editorReachable();
      asking = false;
      if (!reachable || stopped) return;
      navigator.serviceWorker?.controller?.postMessage({
        type: "editor-reached",
      });
      found();
    };
    const onMessage = (event: MessageEvent) => {
      if ((event.data as { type?: string } | null)?.type === "editor-back") {
        found();
      }
    };
    const onLook = () => void ask();
    const container = navigator.serviceWorker;
    container?.addEventListener("message", onMessage);
    document.addEventListener("visibilitychange", onLook);
    window.addEventListener("online", onLook);
    const timer = setInterval(onLook, EVERY_MS);
    return () => {
      stopped = true;
      container?.removeEventListener("message", onMessage);
      document.removeEventListener("visibilitychange", onLook);
      window.removeEventListener("online", onLook);
      clearInterval(timer);
    };
  }, [away, back]);
  return back;
}
