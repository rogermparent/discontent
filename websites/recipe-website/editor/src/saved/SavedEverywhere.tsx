"use client";

import { useEffect } from "react";
import { BOOKMARKS_EVENT } from "recipe-website-common/context/BookmarksContext";
import { isOffline } from "../pwa/offlineState";
import type { SavedAnswer, SavedVisit } from "./savedSync";

/** Presses close together go as one. */
const SEND_AFTER_MS = 400;
/** While the app is looked at, for what another device saved. */
const EVERY_MS = 60_000;
const CALL_TIMEOUT_MS = 15_000;

async function send(visit: SavedVisit): Promise<SavedAnswer | undefined> {
  const response = await fetch("/api/saved", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(visit),
    signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
  });
  return response.ok ? ((await response.json()) as SavedAnswer) : undefined;
}

/**
 * Saved recipes follow the person signed in to each of their devices
 * (`docs/saved-everywhere.md`): told as they are saved, and heard when the app
 * opens, comes back into view or online, and every minute it is looked at. With
 * the editor out of reach the list works as ever, and catches up after.
 */
export function SavedEverywhere({ owner }: { owner: string }) {
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stop = () => {};
    void import("./savedSync").then(({ SavedSync }) => {
      if (stopped) return;
      const sync = new SavedSync({
        owner,
        storage: localStorage,
        send,
        announce: () => window.dispatchEvent(new Event(BOOKMARKS_EVENT)),
      });
      const go = () => {
        if (!isOffline() && document.visibilityState === "visible") {
          void sync.visit();
        }
      };
      const onSaved = () => {
        if (!sync.note()) return;
        clearTimeout(timer);
        timer = setTimeout(go, SEND_AFTER_MS);
      };
      const onMessage = (event: MessageEvent) => {
        if ((event.data as { type?: string } | null)?.type === "editor-back") {
          go();
        }
      };
      const container = navigator.serviceWorker;
      const every = setInterval(go, EVERY_MS);
      window.addEventListener(BOOKMARKS_EVENT, onSaved);
      window.addEventListener("online", go);
      document.addEventListener("visibilitychange", go);
      container?.addEventListener("message", onMessage);
      stop = () => {
        clearInterval(every);
        window.removeEventListener(BOOKMARKS_EVENT, onSaved);
        window.removeEventListener("online", go);
        document.removeEventListener("visibilitychange", go);
        container?.removeEventListener("message", onMessage);
      };
      try {
        sync.adopt();
        go();
      } catch {
        /* No storage, or none left: the list stays as it is. */
      }
    });
    return () => {
      stopped = true;
      clearTimeout(timer);
      stop();
    };
  }, [owner]);
  return null;
}
