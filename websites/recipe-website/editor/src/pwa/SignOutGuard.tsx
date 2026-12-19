"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@discontent/component-library/components/ui/alert-dialog";
import { Button } from "@discontent/component-library/components/ui/button";
import Link from "next/link";
import {
  noteKey,
  noteText,
  type OutboxNote,
} from "recipe-website-common/util/shoppingOutbox";
import { OutboxSync } from "recipe-website-common/util/shoppingOutboxSync";
import {
  announceShoppingChange,
  shoppingStore,
} from "recipe-website-common/util/shoppingOfflineDb";
import { editorReachable } from "./editorReachable";
import {
  subscribeSignOutGuard,
  waitingText,
  type SignOutGuardRequest,
  splitStale,
  type SignOutSend,
} from "./shoppingSignOut";

/** How often the dialog tries again while it is open. */
const RETRY_MS = 5_000;

/**
 * One send of every list's outbox, held ticks too (signing out ends
 * holding), as `owner` (the page's account: another's outbox is not sent);
 * what still waits, whether only signing in sends it, and the notes.
 */
async function sendOutbox(owner: string): Promise<SignOutSend> {
  let notes: readonly OutboxNote[] = [];
  let signin = false;
  let dropped = 0;
  const sync = new OutboxSync({
    list: "main",
    store: shoppingStore(),
    owner,
    reachable: editorReachable,
    fetch: (input, init) => fetch(input, init),
    onItems: () => undefined,
    onChange: (snapshot) => {
      notes = snapshot.notes;
      signin = snapshot.status === "signin";
      /* The main list's week-old changes, dropped by this send. */
      dropped = snapshot.expired?.length ?? 0;
    },
    announce: announceShoppingChange,
  });
  await sync.refresh();
  await sync.flush({ withHeld: true });
  /* Other lists' week-old ones stay in the outbox, never sent: count them. */
  const { left, expired } = splitStale(sync.entries());
  return { left, signin, notes, expired: expired + dropped };
}

/** Where "Sign in to send" goes: sign in, then back here. */
function signInHere(): string {
  const here = `${window.location.pathname}${window.location.search}`;
  return `/login?redirectTo=${encodeURIComponent(here)}`;
}

/**
 * 64d (D8): "Your shopping list has changes that haven't synced". Shown by
 * a sign-out (`prepareSignOut`) while the outbox holds changes: it sends
 * them at once and every few seconds, and signs out by itself once they are
 * all sent. "Stay signed in" keeps them; "Sign out anyway" deletes them
 * from this device. A session already over can't send: "Sign in to send"
 * keeps them (69d review); and changes the editor couldn't apply are shown,
 * with Sign out, before they go.
 */
export function SignOutGuard({ owner }: { owner: string }) {
  const [open, setOpen] = useState(false);
  const [waiting, setWaiting] = useState(0);
  const [trying, setTrying] = useState(false);
  const [signin, setSignin] = useState(false);
  const [notes, setNotes] = useState<readonly OutboxNote[]>([]);
  const [expired, setExpired] = useState(0);
  const [loginHref, setLoginHref] = useState("/login");
  const pending = useRef<
    | { request: SignOutGuardRequest; answer: (signOut: boolean) => void }
    | undefined
  >(undefined);

  const finish = (signOut: boolean) => {
    const current = pending.current;
    pending.current = undefined;
    setOpen(false);
    current?.answer(signOut);
  };

  useEffect(
    () =>
      subscribeSignOutGuard(
        (request, answer) => {
          /* A second ask while one is open: the first one's answer is no. */
          pending.current?.answer(false);
          pending.current = { request, answer };
          setWaiting(request.waiting);
          setSignin(false);
          setNotes([]);
          setExpired(0);
          setLoginHref(signInHere());
          setOpen(true);
        },
        () => sendOutbox(owner),
        owner,
      ),
    [owner],
  );

  /*
   * While open: send, again every few seconds. All sent and nothing to
   * show signs out; a session that is over stops trying (only signing in
   * sends); notes wait for the person.
   */
  useEffect(() => {
    if (!open) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const attempt = async () => {
      const current = pending.current;
      if (!current) return;
      setTrying(true);
      const after = await current.request
        .send()
        .catch(() => ({ left: waiting, signin: false, notes, expired }));
      if (!live) return;
      setTrying(false);
      setWaiting(after.left);
      setSignin(after.signin);
      setNotes(after.notes);
      setExpired(after.expired);
      if (after.left === 0 && after.notes.length === 0 && after.expired === 0) {
        finish(true);
        return;
      }
      if (after.signin || after.left === 0) return;
      timer = setTimeout(() => void attempt(), RETRY_MS);
    };
    void attempt();
    return () => {
      live = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const them = waiting === 1 ? "it" : "them";
  const said = trying
    ? "Sending your shopping list's changes to the editor…"
    : waiting === 0
      ? "Your shopping list's changes reached the editor, but not all of them: some couldn't be applied, or were too old to send. Signing out deletes them from this device."
      : signin
        ? `${waitingText(waiting)} reached the editor, and your session has ended, so ${waiting === 1 ? "it" : "they"} can't be sent from here. Sign in to send ${them}; signing out now deletes ${them} from this device.`
        : `${waitingText(waiting)} reached the editor yet. You'll be signed out as soon as ${waiting === 1 ? "it has" : "they have"}; signing out now deletes ${them} from this device.`;

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next && pending.current) finish(false);
      }}
    >
      <AlertDialogContent data-testid="sign-out-guard">
        <AlertDialogHeader>
          <AlertDialogTitle>Shopping list not synced</AlertDialogTitle>
          <AlertDialogDescription>{said}</AlertDialogDescription>
        </AlertDialogHeader>
        {expired > 0 && (
          <p data-testid="sign-out-guard-expired" className="text-sm">
            {expired === 1
              ? "1 tick or “need” is over a week old and won't be sent."
              : `${expired} ticks or “needs” are over a week old and won't be sent.`}
          </p>
        )}
        {notes.length > 0 && (
          <div data-testid="sign-out-guard-notes" className="text-sm">
            <p className="font-medium">Couldn&apos;t apply:</p>
            <ul className="list-disc pl-5">
              {notes.map((note) => (
                <li key={noteKey(note)}>{noteText(note)}</li>
              ))}
            </ul>
          </div>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => finish(false)}>
            Stay signed in
          </AlertDialogCancel>
          {signin && waiting > 0 && (
            <Button asChild variant="default">
              <Link href={loginHref} onClick={() => finish(false)}>
                Sign in to send
              </Link>
            </Button>
          )}
          <Button
            type="button"
            variant="destructive"
            onClick={() => finish(true)}
          >
            {waiting === 0 ? "Sign out" : "Sign out anyway"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
