"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

/**
 * A small window that stays on top of everything else on a computer
 * (Document Picture-in-Picture: Chrome and Edge there, nothing on a phone):
 * the running timers, and the cook view's step while it is open.
 *
 * It is this page's own: React draws into it, so its buttons are the page's
 * and there is nothing to keep in step. It lives with the timers, above the
 * pages, so it stays while the reader goes from one to another; the cook view
 * draws its step into `slot`. The browser closes it with the page.
 */

interface PictureInPicture {
  requestWindow(size: { width: number; height: number }): Promise<Window>;
}

const pictureInPicture = () =>
  (window as { documentPictureInPicture?: PictureInPicture })
    .documentPictureInPicture;

const SIZE = { width: 360, height: 420 };

export interface SmallWindowState {
  /** Whether this browser has one. */
  supported: boolean;
  /** Open: its window. */
  window: Window | null;
  /** Where the cook view's step goes in it. */
  slot: HTMLElement | null;
  setSlot: (slot: HTMLElement | null) => void;
  /** From a press only: the browser refuses one that opens by itself. */
  open: () => void;
  close: () => void;
  /** A cook view has a step for it, until what this answers is called. */
  hold: () => () => void;
}

/** Empty this long, it closes: long enough to go from one dish to another. */
const EMPTY_MS = 5_000;

const noSubscription = () => () => {};

/** The page's looks: its styles, and the theme on its root element. */
function dress(from: Document, to: Document) {
  for (const sheet of from.querySelectorAll<HTMLElement>(
    'style, link[rel="stylesheet"]',
  )) {
    const copy = to.importNode(sheet, true);
    /* The new window has no address of its own to read a path against. */
    if (sheet instanceof HTMLLinkElement) {
      copy.setAttribute("href", sheet.href);
    }
    to.head.append(copy);
  }
  to.title = "Cooking now";
  to.body.className = "bg-background text-foreground";
}

function copyTheme(from: Element, to: Element) {
  for (const { name } of [...to.attributes]) {
    if (!from.hasAttribute(name)) to.removeAttribute(name);
  }
  for (const { name, value } of from.attributes) to.setAttribute(name, value);
}

/** `timers`: whether there are any to show. */
export function useSmallWindow(timers: boolean): SmallWindowState {
  const supported = useSyncExternalStore(
    noSubscription,
    () => pictureInPicture() !== undefined,
    () => false,
  );
  const [opened, setOpened] = useState<Window | null>(null);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [views, setViews] = useState(0);

  const open = useCallback(() => {
    void (async () => {
      try {
        const next = await pictureInPicture()?.requestWindow(SIZE);
        if (!next) return;
        dress(document, next.document);
        copyTheme(document.documentElement, next.document.documentElement);
        /* Its own ✕, "Back to tab", or `close` below. */
        next.addEventListener(
          "pagehide",
          () => setOpened((now) => (now === next ? null : now)),
          { once: true },
        );
        setOpened(next);
      } catch {
        /* Refused (a policy, or no press behind it): the page has it all. */
      }
    })();
  }, []);
  const close = useCallback(() => opened?.close(), [opened]);

  const hold = useCallback(() => {
    setViews((count) => count + 1);
    return () => setViews((count) => count - 1);
  }, []);
  const empty = !timers && views === 0;
  useEffect(() => {
    if (!opened || !empty) return;
    const timeout = setTimeout(() => opened.close(), EMPTY_MS);
    return () => clearTimeout(timeout);
  }, [opened, empty]);

  /* A theme changed on the page changes here too. */
  useEffect(() => {
    if (!opened) return;
    const root = document.documentElement;
    const watch = new MutationObserver(() =>
      copyTheme(root, opened.document.documentElement),
    );
    watch.observe(root, { attributes: true });
    return () => watch.disconnect();
  }, [opened]);
  useEffect(() => () => opened?.close(), [opened]);

  return useMemo(
    () => ({ supported, window: opened, slot, setSlot, open, close, hold }),
    [supported, opened, slot, open, close, hold],
  );
}

/** What is in it: the step's place, then the timers. */
export function SmallWindow({
  into,
  setSlot,
  children,
}: {
  into: Window | null;
  setSlot: SmallWindowState["setSlot"];
  children: ReactNode;
}) {
  if (!into) return null;
  return createPortal(
    <main
      data-testid="small-window"
      className="flex min-h-dvh flex-col gap-3 p-3"
    >
      <div ref={setSlot} className="empty:hidden" />
      {children}
    </main>,
    into.document.body,
  );
}
