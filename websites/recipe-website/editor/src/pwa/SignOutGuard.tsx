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
import { outboxCount } from "recipe-website-common/util/shoppingOutbox";
import { OutboxSync } from "recipe-website-common/util/shoppingOutboxSync";
import {
  announceShoppingChange,
  shoppingStore,
} from "recipe-website-common/util/shoppingOfflineDb";
import {
  subscribeSignOutGuard,
  waitingText,
  type SignOutGuardRequest,
} from "./shoppingSignOut";

/** How often the dialog tries again while it is open. */
const RETRY_MS = 5_000;

/**
 * One send of every list's outbox, held ticks too (signing out ends
 * holding); how many changes still wait.
 */
async function sendOutbox(): Promise<number> {
  const sync = new OutboxSync({
    list: "main",
    store: shoppingStore(),
    fetch: (input, init) => fetch(input, init),
    onItems: () => undefined,
    onChange: () => undefined,
    announce: announceShoppingChange,
  });
  await sync.refresh();
  await sync.flush({ withHeld: true });
  return outboxCount(sync.entries());
}

/**
 * 64d (D8): "Your shopping list has changes that haven't synced". Shown by
 * a sign-out (`prepareSignOut`) while the outbox holds changes: it sends
 * them at once and every few seconds, and signs out by itself once they are
 * all sent. "Stay signed in" keeps them; "Sign out anyway" deletes them
 * from this device.
 */
export function SignOutGuard() {
  const [open, setOpen] = useState(false);
  const [waiting, setWaiting] = useState(0);
  const [trying, setTrying] = useState(false);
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
      subscribeSignOutGuard((request, answer) => {
        /* A second ask while one is open: the first one's answer is no. */
        pending.current?.answer(false);
        pending.current = { request, answer };
        setWaiting(request.waiting);
        setOpen(true);
      }, sendOutbox),
    [],
  );

  /* While open: send, again every few seconds; all sent signs out. */
  useEffect(() => {
    if (!open) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const attempt = async () => {
      const current = pending.current;
      if (!current) return;
      setTrying(true);
      const left = await current.request.send().catch(() => waiting);
      if (!live) return;
      setTrying(false);
      setWaiting(left);
      if (left === 0) {
        finish(true);
        return;
      }
      timer = setTimeout(() => void attempt(), RETRY_MS);
    };
    void attempt();
    return () => {
      live = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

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
          <AlertDialogDescription>
            {trying
              ? "Sending your shopping list's changes to the editor…"
              : `${waitingText(waiting)} reached the editor yet. You'll be signed out as soon as ${waiting === 1 ? "it has" : "they have"}; signing out now deletes ${waiting === 1 ? "it" : "them"} from this device.`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => finish(false)}>
            Stay signed in
          </AlertDialogCancel>
          <Button
            type="button"
            variant="destructive"
            onClick={() => finish(true)}
          >
            Sign out anyway
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
