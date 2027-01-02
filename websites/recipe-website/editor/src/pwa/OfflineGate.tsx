"use client";

import type { ReactNode } from "react";
import { useOffline } from "./offlineState";

/**
 * 64c (69c): controls that write through the editor — edit, delete, copy,
 * feature, add to a plan or the shopping list — disabled while it is out
 * of reach (`useOffline`: offline, or this page is a kept copy), with a
 * short reason. Online it is its children and nothing else.
 *
 * `inert` takes every control inside out of reach (clicks, focus, the
 * accessibility tree), links included, which `disabled` can't; the reason
 * stays outside it, so it is read. `layout="contents"` keeps a flex row's
 * own layout (`PageActions`), the reason then a line of its own.
 */
export function OfflineGate({
  children,
  reason,
  layout = "block",
  keeps = false,
}: {
  children: ReactNode;
  reason: string;
  layout?: "block" | "contents";
  /** What is done waits on this device meanwhile, so nothing is closed. */
  keeps?: boolean;
}) {
  const offline = useOffline();
  if (!offline || keeps) return <>{children}</>;
  const note = (
    <p
      data-testid="offline-disabled"
      className={
        layout === "contents"
          ? "basis-full text-center text-sm text-muted-foreground"
          : "mt-1 text-sm text-muted-foreground"
      }
    >
      {reason}{" "}
      {/* The editor may be back: the page as it is now, if it answers. */}
      <button
        type="button"
        className="min-h-6 underline underline-offset-2 hover:text-foreground"
        onClick={() => window.location.reload()}
      >
        Reload
      </button>
    </p>
  );
  if (layout === "contents") {
    return (
      <>
        <div inert className="contents [&>*]:opacity-50">
          {children}
        </div>
        {note}
      </>
    );
  }
  return (
    <div>
      <div inert className="opacity-50">
        {children}
      </div>
      {note}
    </div>
  );
}
