"use client";

import {
  bindShoppingSession,
  clearJournal,
  pageJournal,
  replayJournal,
  waitingJournal,
  shoppingDbExists,
  shoppingStore,
  withOutboxLock,
} from "recipe-website-common/util/shoppingOfflineDb";
import {
  expireStale,
  outboxCount,
  type OutboxEntry,
  type OutboxNote,
} from "recipe-website-common/util/shoppingOutbox";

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
  /** Ticks and needs over a week old: never sent, deleted by signing out. */
  expired: number;
}

/** What of `entries` can still be sent, and how many changes are too old. */
export function splitStale(
  entries: Map<string, OutboxEntry>,
  now = Date.now(),
): { left: number; expired: number } {
  const { entries: fresh, expired } = expireStale(entries, now);
  return { left: outboxCount(fresh), expired: expired.length };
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
/** 69x: whose session the mounted dialog is for (`sessionKeyOf`). */
let guardOwner: string | undefined;

/**
 * The mounted dialog takes the requests (one at a time); `send` sends
 * every list's outbox, held ticks too (signing out ends holding), and
 * answers how many changes still wait.
 */
export function subscribeSignOutGuard(
  next: Listener,
  send: () => Promise<SignOutSend>,
  owner?: string,
): () => void {
  listener = next;
  sender = send;
  guardOwner = owner;
  return () => {
    if (listener !== next) return;
    listener = undefined;
    sender = undefined;
    guardOwner = undefined;
  };
}

/** The signing-out account (`sessionKeyOf`), as the mounted dialog has it. */
export function signOutOwner(): string | undefined {
  return guardOwner;
}

/** What waits, on every list, and the notes not yet seen. */
async function waitingNow(): Promise<SignOutSend> {
  const store = shoppingStore();
  const [outbox, notes] = await Promise.all([
    store.readOutbox(),
    store.readNotes(),
  ]);
  return { ...splitStale(outbox), signin: false, notes };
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
 * shopping data is gone. `owner` is the signing-out account
 * (`sessionKeyOf`): its journalled changes (69x) are bound and replayed
 * into the outbox first, so they are counted and sent. Never throws.
 */
export async function settleShoppingBeforeSignOut(
  owner: string | undefined,
): Promise<boolean> {
  const journal = pageJournal();
  const mine = owner && journal ? waitingJournal(journal, owner).length : 0;
  /* No list ever kept here, and none of this account's journalled: nothing
   * to send — clear the journal, and make no database. */
  if (mine === 0 && !(await shoppingDbExists())) {
    clearJournal(journal);
    return true;
  }
  if (owner && journal && mine > 0) {
    try {
      const store = shoppingStore();
      await bindShoppingSession(store, owner, journal);
      await withOutboxLock(() =>
        replayJournal(store, owner, journal, { sends: false }),
      );
    } catch {
      /* Counted or not, it goes with the outbox below. */
    }
  }
  let now: SignOutSend = { left: 0, signin: false, notes: [], expired: 0 };
  try {
    now = await waitingNow();
  } catch {
    /* No store: nothing kept to lose. */
  }
  if (now.left > 0 || now.notes.length > 0 || now.expired > 0) {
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
            (after.left === 0 &&
              after.notes.length === 0 &&
              after.expired === 0) ||
              window.confirm(
                after.left > 0
                  ? `${waitingText(after.left)} reached the editor. Signing out deletes ${after.left === 1 ? "it" : "them"} from this device. Sign out anyway?`
                  : `${after.notes.length + after.expired === 1 ? "A change" : `${after.notes.length + after.expired} changes`} to your shopping list couldn't be applied or ${after.notes.length + after.expired === 1 ? "is" : "are"} over a week old. Sign out anyway?`,
              ),
          ),
        );
    });
    if (!go) return false;
  }
  try {
    /* Under the senders' lock: never under a send in flight. */
    await withOutboxLock(async () => {
      clearJournal(pageJournal());
      await shoppingStore().clear({ outbox: true });
    });
  } catch {
    /* Signing out goes on; the next owner's page drops another's outbox. */
  }
  return true;
}
