"use client";

import { OutboxSync } from "recipe-website-common/util/shoppingOutboxSync";
import { outboxCount } from "recipe-website-common/util/shoppingOutbox";
import {
  announceShoppingChange,
  shoppingStore,
} from "recipe-website-common/util/shoppingOfflineDb";

/*
 * 64d (D8): signing out with shopping-list changes this device has not
 * synced warns and waits. The sign-out controls (`prepareSignOut`) ask
 * here first; the dialog (`SignOutGuard`, mounted by the root layout for a
 * signed-in page) tries to send the outbox and goes on by itself once it
 * is empty, or lets the person stay signed in, or sign out anyway (the
 * changes are deleted from this device). Signing out then clears the
 * device's shopping data — the kept list, the outbox, the notes.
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

/** The mounted dialog takes the requests (one at a time). */
export function subscribeSignOutGuard(next: Listener): () => void {
  listener = next;
  return () => {
    if (listener === next) listener = undefined;
  };
}

/** One send of every list's outbox, held ticks too (signing out ends holding). */
async function sendOutbox(): Promise<number> {
  const store = shoppingStore();
  const sync = new OutboxSync({
    list: "main",
    store,
    fetch: (input, init) => fetch(input, init),
    onItems: () => undefined,
    onChange: () => undefined,
    announce: announceShoppingChange,
  });
  await sync.refresh();
  await sync.flush({ withHeld: true });
  return outboxCount(sync.entries());
}

/** "3 changes to your shopping list". */
export function waitingText(n: number): string {
  return `${n} ${n === 1 ? "change" : "changes"} to your shopping list`;
}

/**
 * Before signing out: true to go on (nothing waits, it was sent, or the
 * person chose to lose it), false to stay signed in. On true the device's
 * shopping data is gone. Never throws.
 */
export async function settleShoppingBeforeSignOut(): Promise<boolean> {
  const store = shoppingStore();
  let waiting = 0;
  try {
    waiting = outboxCount(await store.readOutbox());
  } catch {
    waiting = 0;
  }
  if (waiting > 0) {
    const request: SignOutGuardRequest = { waiting, send: sendOutbox };
    const go = await new Promise<boolean>((resolve) => {
      if (listener) {
        listener(request, resolve);
        return;
      }
      /* No dialog mounted (a page that hydrated without it): the plain ask. */
      void sendOutbox().then((left) =>
        resolve(
          left === 0 ||
            window.confirm(
              `${waitingText(left)} haven't reached the editor. Signing out deletes them from this device. Sign out anyway?`,
            ),
        ),
      );
    });
    if (!go) return false;
  }
  try {
    await store.clear({ outbox: true });
  } catch {
    /* Signing out goes on; the next owner's page drops another's outbox. */
  }
  return true;
}
