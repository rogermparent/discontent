"use client";

import { useRef, type ReactNode } from "react";
import { prepareSignOut } from "@/pwa/offlineSession";

/**
 * The footer's Sign Out form (47e), which since 64b clears this device's
 * kept copies before the session ends (D8, `prepareSignOut`: the marker
 * "pending" and the worker's purge, waited on for about 2 s). The form
 * still posts the server action: before hydration it does so natively, and
 * the next page's own check purges instead.
 */
export function SignOutForm({
  action,
  className,
  children,
}: {
  action: () => Promise<void>;
  className?: string;
  children: ReactNode;
}) {
  const cleared = useRef(false);
  return (
    <form
      className={className}
      action={action}
      onSubmit={(event) => {
        if (cleared.current) return;
        /* The action waits for the device to be cleared, then runs. */
        event.preventDefault();
        const form = event.currentTarget;
        const submitter = (event.nativeEvent as SubmitEvent).submitter;
        void prepareSignOut().then((go) => {
          /* 64d (D8): stayed signed in for unsynced shopping changes. */
          if (!go) return;
          cleared.current = true;
          form.requestSubmit(submitter ?? undefined);
        });
      }}
    >
      {children}
    </form>
  );
}
