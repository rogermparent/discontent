"use client";

import {
  shoppingDbExists,
  shoppingStore,
} from "recipe-website-common/util/shoppingOfflineDb";
import type { OutboxNote } from "recipe-website-common/util/shoppingOutbox";

/*
 * 64d (D8): signing out with shopping-list changes this device has not
 * synced warns and waits. The sign-out controls (`prepareSignOut`) ask
 * here first; the dialog (`SignOutGuard`, mounted by the root layout for a
 * signed-in page) tries to send the outbox and goes on by itself once it
 * is empty, or lets the person stay signed in, or sign out anyway (the
 * changes are deleted from this device). Signing out then clears the
 * device's shopping data — the kept list, the outbox, the notes.
 *
 * Two stops before that (69d review): a session already over (a 401) can't
 * send — "Sign in to send" keeps the outbox and goes to sign in; and
 * changes the editor couldn't apply are shown before they are deleted.
 *
 * The sending is the dialog's (it brings the outbox's code and the
 * shopping API's URL): the sign-out controls, on every page, only read the
 * store.
 */

/** One try at sending: what still waits, and why. */
export interface SignOutSend {
  /** Changes still waiting. */
  left: number;
  /** The editor said the session is over: only signing in sends them. */
  signin: boolean;
  /** Changes the editor couldn't apply (D3), not yet seen. */
  notes: readonly OutboxNote[];
}

/** What the dialog is asked: how many wait, and a try at sending them. */
export interface SignOutGuardRequest {
  waiting: number;
  /** Send what waits. */
  send(): Promise<SignOutSend>;
}

type Listener = (
  request: SignOutGuardRequest,
  answer: (signOut: boolean) => void,
) => void;

let listener: Listener | undefined;
let sender: (() => Promise<SignOutSend>) | undefined;

/**
 * The mounted dialog takes the requests (one at a time); `send` sends
 * every list's outbox, held ticks too (signing out ends holding), and
 * answers how many changes still wait.
 */
export function subscribeSignOutGuard(
  next: Listener,
  send: () => Promise<SignOutSend>,
): () => void {
  listener = next;
  sender = send;
  return () => {
    if (listener !== next) return;
    listener = undefined;
    sender = undefined;
  };
}

/** What waits, on every list, and the notes not yet seen. */
async function waitingNow(): Promise<SignOutSend> {
  const store = shoppingStore();
  const [outbox, notes] = await Promise.all([
    store.readOutbox(),
    store.readNotes(),
  ]);
  return { left: outbox.size, signin: false, notes };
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
  /* No list ever kept here: nothing to send or clear (and none made). */
  if (!(await shoppingDbExists())) return true;
  let now: SignOutSend = { left: 0, signin: false, notes: [] };
  try {
    now = await waitingNow();
  } catch {
    /* No store: nothing kept to lose. */
  }
  if (now.left > 0 || now.notes.length > 0) {
    /* No dialog mounted (a page that hydrated without it): nothing sends. */
    const send = sender ?? waitingNow;
    const request: SignOutGuardRequest = { waiting: now.left, send };
    const go = await new Promise<boolean>((resolve) => {
      if (listener) {
        listener(request, resolve);
        return;
      }
      void send()
        .catch(() => now)
        .then((after) =>
          resolve(
            (after.left === 0 && after.notes.length === 0) ||
              window.confirm(
                after.left > 0
                  ? `${waitingText(after.left)} reached the editor. Signing out deletes ${after.left === 1 ? "it" : "them"} from this device. Sign out anyway?`
                  : `${after.notes.length === 1 ? "A change" : `${after.notes.length} changes`} to your shopping list couldn't be applied. Sign out anyway?`,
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
