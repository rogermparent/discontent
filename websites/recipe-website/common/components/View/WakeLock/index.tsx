"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Sun, SunDim } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { cn } from "@discontent/component-library/lib/utils";

/**
 * Hold the screen awake while `enabled` and mounted (the Screen Wake Lock
 * API); answer whether a lock is held. The lock drops whenever the page
 * hides (another app, the screen off), so it is asked for again each time
 * the page shows; it is let go when `enabled` turns off or the component
 * leaves (the person left the page). Where the API is missing, or a request
 * is refused (battery saver), nothing happens and the page works as ever.
 *
 * 42c2's cook view holds one for as long as it is open; since 65h the
 * recipe page's "Keep screen on" holds one while it is on; `/shopping`'s
 * Shop holds one while there is a list to walk (`ShoppingPage/ScreenPill`).
 */
export function useScreenWakeLock(enabled = true): boolean {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    if (typeof navigator === "undefined" || !("wakeLock" in navigator)) {
      return;
    }
    let sentinel: WakeLockSentinel | null = null;
    /* A request on its way: a second one would leak the first's lock. */
    let pending: Promise<void> | null = null;
    let active = true;

    const request = async () => {
      try {
        const next = await navigator.wakeLock.request("screen");
        if (!active) {
          await next.release();
          return;
        }
        sentinel = next;
        setHeld(true);
        next.addEventListener("release", () => {
          if (sentinel === next) setHeld(false);
        });
      } catch {
        /* Denied (battery saver, no user gesture): the view still works. */
        setHeld(false);
      }
    };
    const acquire = () => {
      /* Asked already, or still held (a show with no hide before it). */
      if (pending || (sentinel && !sentinel.released)) return;
      pending = request().finally(() => {
        pending = null;
      });
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") acquire();
    };

    acquire();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", onVisibility);
      const current = sentinel;
      sentinel = null;
      setHeld(false);
      void current?.release().catch(() => {});
    };
  }, [enabled]);
  return held;
}

/** This device's "Keep screen on" (65h): `"on"`, or nothing for off. */
export const KEEP_SCREEN_ON_KEY = "recipe-keep-screen-on";
const LOCAL_EVENT = "recipe-keep-screen-on-storage";

function subscribe(callback: () => void) {
  window.addEventListener(LOCAL_EVENT, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(LOCAL_EVENT, callback);
    window.removeEventListener("storage", callback);
  };
}

/* A private window may refuse storage: off, and a choice lives in memory. */
let unsaved: boolean | null = null;

function readOn(): boolean {
  if (unsaved !== null) return unsaved;
  try {
    return localStorage.getItem(KEEP_SCREEN_ON_KEY) === "on";
  } catch {
    return false;
  }
}

function writeOn(on: boolean) {
  try {
    if (on) localStorage.setItem(KEEP_SCREEN_ON_KEY, "on");
    else localStorage.removeItem(KEEP_SCREEN_ON_KEY);
    unsaved = null;
  } catch {
    unsaved = on;
  }
  window.dispatchEvent(new Event(LOCAL_EVENT));
}

const noSubscription = () => () => {};
const hasWakeLock = () =>
  typeof navigator !== "undefined" && "wakeLock" in navigator;

/** Can this browser hold its screen awake? False until the page knows. */
export function useWakeLockSupported(): boolean {
  return useSyncExternalStore(noSubscription, hasWakeLock, () => false);
}

/**
 * "Keep screen on" (65h), beside the recipe page's Cook view: a toggle that
 * holds the screen awake while the page is open, remembered on this device
 * (`localStorage`), so a phone propped by the stove stays lit from one
 * recipe to the next. Not drawn where the browser has no Screen Wake Lock
 * (nor on the server: it shows once the page knows).
 */
export function KeepScreenOnToggle({ className }: { className?: string }) {
  const supported = useWakeLockSupported();
  const on = useSyncExternalStore(subscribe, readOn, () => false);
  const held = useScreenWakeLock(supported && on);
  if (!supported) return null;
  const Icon = on ? Sun : SunDim;
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-pressed={on}
      aria-label="Keep screen on"
      title={
        on
          ? held
            ? "Screen stays on — tap to let it sleep"
            : "Keep screen on (asked; the browser may refuse, as in battery saver)"
          : "Keep screen on while this page is open"
      }
      data-testid="keep-screen-on"
      data-held={held ? "true" : undefined}
      onClick={() => writeOn(!on)}
      className={cn(
        "size-11 print:hidden",
        "aria-pressed:bg-accent aria-pressed:text-accent-foreground",
        className,
      )}
    >
      <Icon aria-hidden className="size-5" />
    </Button>
  );
}
