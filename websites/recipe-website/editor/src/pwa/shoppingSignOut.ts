"use client";

import { shoppingStore } from "recipe-website-common/util/shoppingOfflineDb";

/*
 * 64d (D8): signing out with shopping-list changes this device has not
 * synced warns and waits. The sign-out controls (`prepareSignOut`) ask
 * here first; the dialog (`SignOutGuard`, mounted by the root layout for a
 * signed-in page) tries to send the outbox and goes on by itself once it
 * is empty, or lets the person stay signed in, or sign out anyway (the
 * changes are deleted from this device). Signing out then clears the
 * device's shopping data — the kept list, the outbox, the notes.
 *
 * The sending is the dialog's (it brings the outbox's code and the
 * shopping API's URL): the sign-out controls, on every page, only read the
 * store.
 */

/** What the dialog is asked: how many wait, and a try at sending them. */
export interface SignOutGuardRequest {
  waiting: number;
  /** Send what waits; the number still waiting after. */
  send(): Promise<number>;
}

type Listener = (
  request: SignOutGuardRequest,
  answer: (signOut: boolean) => void,
) => void;

let listener: Listener | undefined;
let sender: (() => Promise<number>) | undefined;

/**
 * The mounted dialog takes the requests (one at a time); `send` sends
 * every list's outbox, held ticks too (signing out ends holding), and
 * answers how many changes still wait.
 */
export function subscribeSignOutGuard(
  next: Listener,
  send: () => Promise<number>,
): () => void {
  listener = next;
  sender = send;
  return () => {
    if (listener !== next) return;
    listener = undefined;
    sender = undefined;
  };
}

/** What waits, on every list. */
async function waitingCount(): Promise<number> {
  return (await shoppingStore().readOutbox()).size;
}

/** "3 changes to your shopping list haven't". */
export function waitingText(n: number): string {
  return n === 1
    ? "1 change to your shopping list hasn't"
    : `${n} changes to your shopping list haven't`;
}

/**
 * Before signing out: true to go on (nothing waits, it was sent, or the
 * person chose to lose it), false to stay signed in. On true the device's
 * shopping data is gone. Never throws.
 */
export async function settleShoppingBeforeSignOut(): Promise<boolean> {
  let waiting = 0;
  try {
    waiting = await waitingCount();
  } catch {
    waiting = 0;
  }
  if (waiting > 0) {
    /* No dialog mounted (a page that hydrated without it): nothing sends. */
    const send = sender ?? waitingCount;
    const request: SignOutGuardRequest = { waiting, send };
    const go = await new Promise<boolean>((resolve) => {
      if (listener) {
        listener(request, resolve);
        return;
      }
      void send()
        .catch(() => waiting)
        .then((left) =>
          resolve(
            left === 0 ||
              window.confirm(
                `${waitingText(left)} reached the editor. Signing out deletes ${left === 1 ? "it" : "them"} from this device. Sign out anyway?`,
              ),
          ),
        );
    });
    if (!go) return false;
  }
  try {
    await shoppingStore().clear({ outbox: true });
  } catch {
    /* Signing out goes on; the next owner's page drops another's outbox. */
  }
  return true;
}
