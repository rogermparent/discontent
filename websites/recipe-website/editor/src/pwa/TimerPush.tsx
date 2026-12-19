"use client";

import { useEffect, useMemo, useRef, type ReactNode } from "react";
import {
  TimerEventsContext,
  type TimerEvents,
} from "recipe-website-common/components/View/Timers";
import type { KitchenTimer } from "recipe-website-common/util/kitchenTimers";
import {
  allowPushTestSeam,
  cancelTimerPush,
  currentSubscription,
  scheduleTimerPush,
} from "./pushClient";

/**
 * 69n: kitchen timers that ring from another app. Around every page of a
 * signed-in editor with push set up (the root layout), so the cook view's
 * timers (42c2) tell the editor when each ends: a device that gets
 * notifications with Timers on is sent "Timer done: <label>" then, even
 * with the app in the background. A device without a subscription (the
 * browser is asked at each start and stop) sends nothing.
 *
 * The timer's link is the page it was started on, the cook view for a
 * recipe (`/recipe/<slug>?cook=1`). The service worker asks a page in front
 * whether it still holds a timer ("timer-ringing?") before it shows one:
 * the page's own alarm rings then, so nothing is doubled.
 */
export function TimerPush({
  children,
  testSeam = false,
}: {
  children: ReactNode;
  /** TEST_MODE: a spec's stand-in registration may be used. */
  testSeam?: boolean;
}) {
  allowPushTestSeam(testSeam);
  /* Where each started timer rings: its page, as it was started. */
  const pages = useRef(new Map<string, string>());
  const attached = useRef(new Set<() => readonly KitchenTimer[]>());
  /* One call at a time, in order: a quick start-then-pause never lands reversed. */
  const chain = useRef<Promise<unknown>>(Promise.resolve());

  const events = useMemo<TimerEvents>(() => {
    const lookup = (): Promise<string | undefined> =>
      currentSubscription().then((subscription) => subscription?.endpoint);
    const inTurn = (task: (endpoint: string) => Promise<unknown>) => {
      chain.current = chain.current
        .then(lookup)
        .then((found) => (found ? task(found) : undefined))
        .catch(() => undefined);
    };
    const pageOf = (): string => {
      const { pathname } = window.location;
      return /^\/recipe\/[^/]+\/?$/.test(pathname)
        ? `${pathname.replace(/\/$/, "")}?cook=1`
        : pathname;
    };
    return {
      started({ id, label, endsAt, recipe }) {
        const url = pageOf();
        pages.current.set(id, url);
        inTurn((found) =>
          scheduleTimerPush(found, {
            timer: id,
            url,
            label,
            ...(recipe ? { recipe } : {}),
            /* From now, as the call goes: the editor's clock sets the end. */
            remainingMs: Math.max(0, endsAt - Date.now()),
          }),
        );
      },
      stopped(id) {
        const url = pages.current.get(id) ?? pageOf();
        pages.current.delete(id);
        inTurn((found) => cancelTimerPush(found, { timer: id, url }));
      },
      attach(timers) {
        attached.current.add(timers);
        return () => {
          attached.current.delete(timers);
        };
      },
    };
  }, []);

  /* The worker asks whether a timer in front still rings here. */
  useEffect(() => {
    const container =
      typeof navigator !== "undefined" ? navigator.serviceWorker : undefined;
    if (!container) return;
    const onMessage = (event: MessageEvent) => {
      const data = event.data as
        { type?: string; timer?: unknown; url?: unknown } | undefined;
      if (data?.type !== "timer-ringing?") return;
      const port = event.ports?.[0];
      if (!port) return;
      let samePage = false;
      try {
        samePage =
          typeof data.url === "string" &&
          new URL(data.url, window.location.origin).pathname ===
            window.location.pathname;
      } catch {
        samePage = false;
      }
      const ringing =
        samePage &&
        [...attached.current].some((timers) =>
          timers().some(
            (timer) =>
              timer.id === data.timer &&
              (timer.status === "running" || timer.status === "done"),
          ),
        );
      port.postMessage({ ringing });
    };
    container.addEventListener("message", onMessage);
    return () => container.removeEventListener("message", onMessage);
  }, []);

  return (
    <TimerEventsContext.Provider value={events}>
      {children}
    </TimerEventsContext.Provider>
  );
}
