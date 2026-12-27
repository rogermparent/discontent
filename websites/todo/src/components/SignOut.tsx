"use client";

import { useTransition } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { dropWaiting } from "@discontent/todo-collection/components/waiting";
import { signOutAction } from "../app/login/actions";

/** Signing out takes the lists this device kept with it. */
export function SignOut() {
  const [pending, start] = useTransition();
  return (
    <Button
      type="button"
      variant="ghost"
      className="-ml-4 h-11"
      disabled={pending}
      onClick={() =>
        start(async () => {
          await signOutAction();
          dropWaiting(() => true);
          if ("caches" in window) {
            await Promise.all(
              (await caches.keys()).map((name) => caches.delete(name)),
            );
          }
        })
      }
    >
      Sign out
    </Button>
  );
}
