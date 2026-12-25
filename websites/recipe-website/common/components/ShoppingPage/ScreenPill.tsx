"use client";

import { Sun, SunDim } from "lucide-react";
import { cn } from "@discontent/component-library/lib/utils";
import { shopScreenOn } from "../../state/kinds";
import { useAppState } from "../../state/useAppState";
import { useScreenWakeLock, useWakeLockSupported } from "../View/WakeLock";

/**
 * Shop keeps the screen on, and says so: a phone in one hand and a basket in
 * the other shouldn't go dark between aisles. It is on until turned off here,
 * which this device remembers. "Screen can sleep" is also what it says when
 * the browser refuses (battery saver). Not drawn where the browser can't.
 */
export function ScreenPill({ className }: { className?: string }) {
  const supported = useWakeLockSupported();
  const [kept, setKept] = useAppState(shopScreenOn);
  const on = kept ?? true;
  const held = useScreenWakeLock(supported && on);
  if (!supported) return null;
  const Icon = held ? Sun : SunDim;
  return (
    <button
      type="button"
      title={
        held
          ? "Tap to let the screen sleep"
          : on
            ? "This browser won't keep the screen on just now (battery saver, perhaps)"
            : "Tap to keep the screen on while you shop"
      }
      data-testid="shop-screen"
      data-held={held ? "true" : undefined}
      onClick={() => setKept(!on)}
      className={cn(
        "inline-flex h-11 min-w-0 items-center gap-1.5 rounded-full border border-border px-3 text-xs font-medium whitespace-nowrap print:hidden",
        held
          ? "bg-accent text-accent-foreground"
          : "text-muted-foreground hover:text-foreground",
        className,
      )}
    >
      <Icon aria-hidden className="size-4 shrink-0" />
      <span className="truncate">
        {held ? "Screen stays on" : "Screen can sleep"}
      </span>
    </button>
  );
}
