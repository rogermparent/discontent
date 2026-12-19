"use client";

import { useEffect, useState } from "react";
import { SavedRecipesPage } from "recipe-website-common/components/BookmarksPage";
import { useOffline } from "@/pwa/offlineState";
import { ask } from "@/pwa/offlineSession";

/**
 * 64c (69c): which saved recipes this device can open offline, asked of
 * the worker ("saved-list") while the editor is out of reach; undefined
 * online, when every card links as usual.
 */
function useKeptOffline(): ReadonlySet<string> | undefined {
  const offline = useOffline();
  const [kept, setKept] = useState<ReadonlySet<string> | undefined>();
  useEffect(() => {
    if (!offline) return;
    let stopped = false;
    const worker = navigator.serviceWorker?.controller;
    const answer = worker
      ? ask<{ slugs?: string[] }>(worker, { type: "saved-list" }, 5_000)
      : Promise.resolve(undefined);
    void answer.then((reply) => {
      if (!stopped) setKept(new Set(reply?.slugs ?? []));
    });
    return () => {
      stopped = true;
    };
  }, [offline]);
  return offline ? kept : undefined;
}

/** The editor's Saved: the shared page, told what is kept offline. */
export function EditorBookmarks() {
  const kept = useKeptOffline();
  return <SavedRecipesPage {...(kept ? { offlineKept: kept } : {})} />;
}
