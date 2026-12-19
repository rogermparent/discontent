"use client";

import { useEffect, useState } from "react";
import { SavedRecipesPage } from "recipe-website-common/components/BookmarksPage";
import { BOOKMARKS_STORAGE_KEY } from "recipe-website-common/context/BookmarksContext";
import { useOffline } from "@/pwa/offlineState";
import { ask } from "@/pwa/offlineSession";
import { savedRecipesOf } from "@/pwa/savedOffline";

/**
 * 64c (69c): which saved recipes this device can open while the editor is
 * out of reach — a saved copy or a visited one, asked of the worker
 * ("saved-list"). `undefined` online (every card links as usual), `null`
 * until the worker answers (no card links yet).
 */
function useKeptOffline(): ReadonlySet<string> | null | undefined {
  const offline = useOffline();
  const [kept, setKept] = useState<ReadonlySet<string>>();
  useEffect(() => {
    if (!offline) return;
    let stopped = false;
    let slugs: string[] = [];
    try {
      slugs = savedRecipesOf(localStorage.getItem(BOOKMARKS_STORAGE_KEY)).map(
        (recipe) => recipe.slug,
      );
    } catch {
      /* No storage: nothing saved to ask about. */
    }
    const worker = navigator.serviceWorker?.controller;
    const answer = worker
      ? ask<{ slugs?: string[] }>(worker, { type: "saved-list", slugs }, 5_000)
      : Promise.resolve(undefined);
    void answer.then((reply) => {
      if (!stopped) setKept(new Set(reply?.slugs ?? []));
    });
    return () => {
      stopped = true;
    };
  }, [offline]);
  if (!offline) return undefined;
  return kept ?? null;
}

/** The editor's Saved: the shared page, told what is kept offline. */
export function EditorBookmarks() {
  const kept = useKeptOffline();
  return (
    <SavedRecipesPage {...(kept !== undefined ? { offlineKept: kept } : {})} />
  );
}
