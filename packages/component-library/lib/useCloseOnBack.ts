"use client";

import { useEffect, useEffectEvent, useState } from "react";

/**
 * The platform's `CloseWatcher` (Chrome and Edge since 126), which TypeScript
 * 5.9's DOM types don't have yet.
 */
interface CloseWatcherLike {
  onclose: (() => void) | null;
  destroy(): void;
}
type CloseWatcherClass = new () => CloseWatcherLike;

/**
 * While `open`, the device's Back (an Android phone's button or edge swipe)
 * calls `onClose` instead of leaving the page. The one opened last goes
 * first, across everything that uses this.
 *
 * It is the browser's own close request, not a history entry, so the page's
 * back and forward, the router and the app's shell see nothing of it. A
 * desktop browser's Back button still goes back; where there is no
 * `CloseWatcher` (Safari, Firefox) Back leaves the page as it always has.
 *
 * On a desktop the same request is Escape. Whoever handles that key itself
 * calls `preventDefault`, as Radix does, and is not asked twice.
 */
export function useCloseOnBack(open: boolean, onClose: () => void): void {
  /* A watcher asks once. One that stays open anyway gets another. */
  const [asked, setAsked] = useState(0);
  const close = useEffectEvent(onClose);
  useEffect(() => {
    const { CloseWatcher } = window as { CloseWatcher?: CloseWatcherClass };
    if (!open || !CloseWatcher) return;
    const watcher = new CloseWatcher();
    watcher.onclose = () => {
      close();
      setAsked((times) => times + 1);
    };
    return () => watcher.destroy();
  }, [open, asked]);
}

interface OpenProps {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
}

/**
 * The open state of a Radix root (dialog, sheet, popover, select), held here
 * whether or not its caller holds it, so that Back can close it.
 */
export function useOpenWithBack(
  { open: given, defaultOpen = false, onOpenChange }: OpenProps,
  closeOnBack = true,
): { open: boolean; onOpenChange: (open: boolean) => void } {
  const [own, setOwn] = useState(defaultOpen);
  const open = given ?? own;
  const change = (next: boolean) => {
    if (given === undefined) setOwn(next);
    onOpenChange?.(next);
  };
  useCloseOnBack(open && closeOnBack, () => change(false));
  return { open, onOpenChange: change };
}
