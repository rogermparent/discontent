"use client";

import { useTransition } from "react";
import { Button } from "@discontent/component-library/components/ui/button";
import { turnOffAlerts } from "@discontent/timers/client/alerts";
import { forgetTimers } from "@discontent/timers/client/store";
import { dropWaiting } from "@discontent/todo-collection/components/waiting";
import { signOutAction } from "../app/login/actions";

/** Signing out takes what this device kept with it. */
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
          await turnOffAlerts().catch(() => {});
          await signOutAction();
          forgetTimers();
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
