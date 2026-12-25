"use client";

import { useEffect } from "react";
import {
  BOOKMARKS_EVENT,
  BOOKMARKS_STORAGE_KEY,
} from "recipe-website-common/context/BookmarksContext";
import { WORKER_SESSION_EVENT, activeWorker } from "./offlineSession";
import {
  PERSIST_KEY,
  photoNeeds,
  readPersistAnswer,
  savedRecipesOf,
  shouldAskPersist,
} from "./savedOffline";

/** The saved set as stored, or `[]` when storage can't be read. */
function readSaved() {
  try {
    return savedRecipesOf(localStorage.getItem(BOOKMARKS_STORAGE_KEY));
  } catch {
    return [];
  }
}

/**
 * Asked once, on the first save under a worker or the first plan taken along,
 * and the answer recorded whatever it is: never asked again (no nagging). Chrome answers by its
 * own measure, without a prompt.
 */
export async function askPersist(): Promise<void> {
  try {
    if (readPersistAnswer(localStorage.getItem(PERSIST_KEY))) return;
    const record = { at: Date.now(), persisted: false };
    localStorage.setItem(PERSIST_KEY, JSON.stringify(record));
    const storage = navigator.storage;
    if (!storage?.persist) return;
    /* True at once when it already is. */
    record.persisted = await storage.persist();
    localStorage.setItem(PERSIST_KEY, JSON.stringify(record));
  } catch {
    /* Recorded as not persisted: never asked again. */
  }
}

/**
 * 64c (69c): saved recipes read offline. Tells the editor's worker which
 * recipes this browser has saved — on load, on every save or unsave (this
 * tab or another), when the worker hears the session (a first install, a
 * new build taking over, a purge) and when the device comes back online —
 * and the worker keeps each one's page and photo (`sw.js`, "saved
 * recipes"). The first save asks for persistent storage, once.
 *
 * Mounted by the root layout for a signed-in owner only: the worker keeps
 * nothing for anyone else either. Reads storage itself, not the bookmarks
 * context, whose first render is the server's empty list (the export's
 * `SavedOffline` lesson). Does nothing where no worker runs.
 */
export function SavedOffline() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;
    let stopped = false;
    let count = readSaved().length;

    const send = async () => {
      const worker = await activeWorker(0);
      if (!worker || stopped) return;
      worker.postMessage({
        type: "saved",
        recipes: readSaved(),
        widths: photoNeeds(window.screen, window.devicePixelRatio),
      });
    };
    const onSaved = () => {
      const after = readSaved().length;
      let recorded = null;
      try {
        recorded = readPersistAnswer(localStorage.getItem(PERSIST_KEY));
      } catch {
        /* No storage: nothing to record either. */
      }
      if (
        navigator.serviceWorker.controller &&
        shouldAskPersist(count, after, recorded)
      ) {
        void askPersist();
      }
      count = after;
      void send();
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === BOOKMARKS_STORAGE_KEY) {
        onSaved();
      }
    };
    const resend = () => void send();

    void send();
    window.addEventListener(BOOKMARKS_EVENT, onSaved);
    window.addEventListener("storage", onStorage);
    window.addEventListener("online", resend);
    window.addEventListener(WORKER_SESSION_EVENT, resend);
    return () => {
      stopped = true;
      window.removeEventListener(BOOKMARKS_EVENT, onSaved);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("online", resend);
      window.removeEventListener(WORKER_SESSION_EVENT, resend);
    };
  }, []);
  return null;
}
