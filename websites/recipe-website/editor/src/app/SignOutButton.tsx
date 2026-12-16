"use client";

import { useState } from "react";
import { prepareSignOut } from "@/pwa/signOut";
import { signOutAction } from "./authActions";

/**
 * The footer's Sign Out (47e), since 64d a client button: the shopping
 * changes on this device go first, or the person agrees to lose them (D8),
 * and the device's offline copies are cleared; then the server action.
 */
export function SignOutButton({ className }: { className?: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className={className}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          if (await prepareSignOut()) await signOutAction();
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? "Signing out…" : "Sign Out"}
    </button>
  );
}
