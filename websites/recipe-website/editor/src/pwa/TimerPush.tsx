"use client";

import { useCallback, useEffect, useMemo, useRef, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import {
  TimerEventsContext,
  type TimerEvents,
} from "recipe-website-common/components/View/Timers";
import { cookHref } from "recipe-website-common/components/CookingNow/cookingNow";
import {
  timerKey,
  timerOnPage,
  type HeardTimer,
  type KitchenTimer,
} from "recipe-website-common/util/kitchenTimers";
import {
  allowPushTestSeam,
  cancelTimerPush,
  currentSubscription,
  scheduleTimerPush,
} from "./pushClient";
import { clearSeenAlerts } from "./seenAlerts";
import {
  closeTimerNotifications,
  heardTimer,
  readHeardTimers,
  timerTag,
} from "./timerNotifications";

/**
 * 69n: kitchen timers that ring from another app. Around every page of a
 * signed-in editor with push set up (the root layout), so the cook view's
 * timers (42c2) tell the editor when each ends: a device that gets
 * notifications with Timers on is sent "Timer done: <label>" then, even
 * with the app in the background. A device without a subscription (the
 * browser is asked at each start and stop) sends nothing.
 *
 * The timer's link is the page it was started on, the cook view for a
 * recipe (`/recipe/<slug>?cook=1`, with a plan's scale when it is cooked at
 * one). The service worker asks a window in
 * front whether it still holds a timer ("timer-ringing?") before it shows
 * one: the window's own alarm rings then, whichever page it is on (70c), so
 * nothing is doubled.
 *
 * Unless this device rings once, the editor alerts again and again until the
 * timer is stopped, on the page or on the notification. A stop on the page
 * takes the push back and closes the notification; one on the notification
 * ("timer-heard", or kept by the worker while the page was away) quiets the
 * page, and "+5 min" there, once the editor has it, moves the page's timer to
 * the same end.
 *
 * It also closes this device's import and curator alerts once they are seen,
 * here or on another device (`seenAlerts.ts`).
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
  const attached = useRef(
    new Map<() => readonly KitchenTimer[], (heard: HeardTimer) => void>(),
  );
  /* One call at a time, in order: a quick start-then-pause never lands reversed. */
  const chain = useRef<Promise<unknown>>(Promise.resolve());

  /* In front (again), or timers just brought back: what was answered
     meanwhile, and the page's own alarm in place of the notifications of
     the timers it holds. */
  const settle = useCallback(async () => {
    if (document.visibilityState !== "visible") return;
    for (const heard of await readHeardTimers()) {
      attached.current.forEach((tell) => tell(heard));
    }
    const held = new Set(
      [...attached.current.keys()].flatMap((timers) =>
        timers().map((timer) =>
          timerTag(timer.page ?? window.location.pathname, timerOnPage(timer)),
        ),
      ),
    );
    if (held.size > 0) await closeTimerNotifications((tag) => held.has(tag));
  }, []);

  const events = useMemo<TimerEvents>(() => {
    const lookup = (): Promise<string | undefined> =>
      currentSubscription().then((subscription) => subscription?.endpoint);
    const inTurn = (task: (endpoint: string) => Promise<unknown>) => {
      chain.current = chain.current
        .then(lookup)
        .then((found) => (found ? task(found) : undefined))
        .catch(() => undefined);
    };
    const pageOf = (pathname = window.location.pathname): string => {
      return /^\/recipe\/[^/]+\/?$/.test(pathname)
        ? cookHref(pathname.replace(/\/$/, ""))
        : pathname;
    };
    return {
      started({ id, label, endsAt, recipe, page, run, keepRinging }) {
        const url = pageOf(page);
        inTurn((found) =>
          scheduleTimerPush(found, {
            timer: id,
            url,
            label,
            ...(recipe ? { recipe } : {}),
            run,
            keepRinging,
            /* From now, as the call goes: the editor's clock sets the end. */
            remainingMs: Math.max(0, endsAt - Date.now()),
          }),
        );
      },
      stopped(id, page, run) {
        const url = pageOf(page);
        inTurn((found) =>
          cancelTimerPush(found, { timer: id, url, ...(run ? { run } : {}) }),
        );
        void closeTimerNotifications((tag) => tag === timerTag(url, id));
      },
      attach(timers, heard) {
        attached.current.set(timers, heard);
        void settle();
        return () => {
          attached.current.delete(timers);
        };
      },
    };
  }, [settle]);

  /* The worker asks whether a timer in front still rings here. */
  useEffect(() => {
    const container =
      typeof navigator !== "undefined" ? navigator.serviceWorker : undefined;
    if (!container) return;
    const onMessage = (event: MessageEvent) => {
      const data = event.data as
        { type?: string; timer?: unknown; url?: unknown } | undefined;
      if (data?.type === "timer-heard") {
        const heard = heardTimer(data);
        if (heard) attached.current.forEach((tell) => tell(heard));
        return;
      }
      if (data?.type !== "timer-ringing?") return;
      const port = event.ports?.[0];
      if (!port) return;
      let page: string | undefined;
      try {
        if (typeof data.url === "string") {
          page = new URL(data.url, window.location.origin).pathname;
        }
      } catch {
        /* No page: no timer of ours. */
      }
      const key =
        page && typeof data.timer === "string" && timerKey(page, data.timer);
      const ringing = [...attached.current.keys()].some((timers) =>
        timers().some(
          (timer) =>
            timer.id === key &&
            (timer.status === "running" || timer.status === "done"),
        ),
      );
      port.postMessage({ ringing });
    };
    container.addEventListener("message", onMessage);
    return () => container.removeEventListener("message", onMessage);
  }, []);

  useEffect(() => {
    const onShow = () => void settle();
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, [settle]);

  const pathname = usePathname();
  useEffect(() => {
    void clearSeenAlerts();
    const onShow = () => void clearSeenAlerts();
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, [pathname]);

  return (
    <TimerEventsContext.Provider value={events}>
      {children}
    </TimerEventsContext.Provider>
  );
}
