"use client";

import {
  shoppingDbExists,
  shoppingStore,
} from "recipe-website-common/util/shoppingOfflineDb";
import { appState } from "recipe-website-common/state/appState";
import { forgetPushDevice } from "./pushClient";
import { askBeforeLeaving } from "../outbox/leave";
import { clearOutbox } from "../outbox/store";
import { OWN_CACHE, PURGE_PENDING } from "./serviceWorkerRules";
import { settleShoppingBeforeSignOut, signOutOwner } from "./shoppingSignOut";
import { dropSharedPhotos } from "./sharedPhotos";
import { appShell } from "./shellInstance";
import { putAwaySaved } from "../saved/savedKeys";

/*
 * 64b (69b review): the page's side of the worker's kept copies — asking the
 * worker to purge them, telling it the session — shared by the registrar
 * (`ServiceWorker.tsx`) and the sign-out controls (the footer's and ⌘K's),
 * which clear this device before the session ends (D8).
 */

/** Who the last page here was rendered for (`sessionChanged`). */
export const SESSION_KEY = "recipe-sw-session";

/**
 * Fired on the window once the worker has been told the session, or has
 * purged (64c, 69c): `SavedOffline` sends the saved set again then — the
 * worker keeps nothing before it knows the session, and a purge drops it.
 */
export const WORKER_SESSION_EVENT = "recipe-sw-session-told";

function sessionTold(): void {
  window.dispatchEvent(new Event(WORKER_SESSION_EVENT));
}

/** How long a sign-out waits for the worker's purge before going on. */
const SIGN_OUT_WAIT_MS = 2_000;

/** Resolves to `promise`'s value, or `undefined` after `ms`. */
export function within<T>(
  promise: Promise<T>,
  ms: number,
): Promise<T | undefined> {
  return Promise.race([
    promise,
    new Promise<undefined>((resolve) => setTimeout(resolve, ms)),
  ]);
}

/**
 * The active worker; with `waitMs`, waiting that long for an install in
 * progress. Undefined when there is none (or the browser refuses to say:
 * Firefox's private mode rejects `getRegistration`).
 */
export async function activeWorker(
  waitMs = 15_000,
): Promise<ServiceWorker | undefined> {
  try {
    const container = navigator.serviceWorker;
    if (!container) return undefined;
    const reg = await container.getRegistration("/");
    if (!reg) return undefined;
    if (reg.active) return reg.active;
    if (waitMs <= 0) return undefined;
    return (await within(container.ready, waitMs))?.active ?? undefined;
  } catch {
    return undefined;
  }
}

/** Send `message` with a reply port; the reply, or undefined after `ms`. */
export function ask<T>(
  worker: ServiceWorker,
  message: object,
  ms: number,
): Promise<T | undefined> {
  const channel = new MessageChannel();
  const reply = new Promise<T>((resolve) => {
    channel.port1.onmessage = (event) => resolve(event.data as T);
  });
  worker.postMessage(message, [channel.port2]);
  return within(reply, ms).finally(() => channel.port1.close());
}

/**
 * D8: every cache the worker keeps — the pages, their static files, the
 * shell, the session — deleted by the worker under `waitUntil`, which then
 * records `until` as the session. `true` once it says it is done; with no
 * worker here, the page deletes them itself.
 */
export async function purgeOfflineCopies(
  until: number | null,
  { waitMs = 15_000, replyMs = 30_000 } = {},
): Promise<boolean> {
  /*
   * 64d: the shopping list kept on this device is the session's too. Its
   * outbox stays — the person's own changes, sent once they sign in again
   * (a 401 keeps them); another account's is dropped by its page.
   */
  /* None kept here: nothing to clear (opening it would make one). */
  if (await shoppingDbExists()) {
    await shoppingStore()
      .clear({ outbox: false })
      .catch(() => undefined);
  }
  if (typeof caches === "undefined") return true;
  const worker = await activeWorker(waitMs);
  if (worker) {
    const answer = await ask<{ type: string }>(
      worker,
      { type: "purge", until },
      replyMs,
    );
    if (answer?.type !== "purged") return false;
    sessionTold();
    return true;
  }
  try {
    for (const name of await caches.keys()) {
      if (OWN_CACHE.test(name)) await caches.delete(name);
    }
    return true;
  } catch {
    return false;
  }
}

/** Tell the worker when this page's session ends (null: a guest's). */
export async function tellSession(until: number | null): Promise<void> {
  const worker = await activeWorker();
  if (!worker) return;
  worker.postMessage({ type: "session", until });
  sessionTold();
}

/**
 * Before signing out (D8): first the shopping list's unsynced changes —
 * sent, or the person warned and asked (64d: false means stay signed in,
 * and nothing else happens, push included), and with them the changes made
 * away from home (`docs/away-changes.md`). Then this device's push
 * notifications are dropped (69n) while the marker reads "pending", so whatever
 * happens next the following page purges again, and the worker is asked to
 * purge now — waited on for about 2 s, so the sign-out is never held up by
 * a slow worker. The saved recipes go with the account
 * (`docs/saved-everywhere.md`). Never throws.
 */
export async function prepareSignOut(): Promise<boolean> {
  if (!(await askBeforeLeaving())) return false;
  try {
    if (!(await settleShoppingBeforeSignOut(signOutOwner()))) return false;
  } catch {
    /* Signing out goes on. */
  }
  await clearOutbox().catch(() => undefined);
  /* 70b (D8): and this window's open pages, titles and all. */
  appShell()?.forget();
  appState().signedOut();
  putAwaySaved();
  /* Photos shared in and never imported. */
  await within(dropSharedPhotos(), SIGN_OUT_WAIT_MS);
  /* 69n: and this device's push notifications stop, in the same wait. */
  const push = within(forgetPushDevice(), SIGN_OUT_WAIT_MS);
  try {
    localStorage.setItem(SESSION_KEY, PURGE_PENDING);
  } catch {
    /* No storage: the worker's purge alone. */
  }
  try {
    await within(
      purgeOfflineCopies(null, { waitMs: 0, replyMs: SIGN_OUT_WAIT_MS }),
      SIGN_OUT_WAIT_MS,
    );
  } catch {
    /* Signing out goes on. */
  }
  await push;
  return true;
}
