"use client";

import { useCallback, useEffect, useMemo, useRef, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import {
  TimerEventsContext,
  type TimerEvents,
} from "recipe-website-common/components/View/Timers";
import { cookHref } from "recipe-website-common/components/CookingNow/cookingNow";
import {
  lostTimers,
  timerKey,
  timerOnPage,
  timerRun,
  type HeardTimer,
  type KitchenTimer,
  type TimerAlert,
} from "recipe-website-common/util/kitchenTimers";
import { keepsRinging } from "recipe-website-common/components/View/Timers/ringPreference";
import {
  allowPushTestSeam,
  canNoteTimers,
  cancelTimerPush,
  currentSubscription,
  noteTimers,
  scheduleTimerPush,
  type NotedTimer,
} from "./pushClient";
import { clearSeenAlerts } from "./seenAlerts";
import {
  closeTimerNotifications,
  heardTimer,
  readHeardTimers,
  timerTag,
} from "./timerNotifications";

/** How soon the editor is asked again about a timer it couldn't be told of. */
export const RETRY_MS = 30_000;

type Attached = {
  heard: (heard: HeardTimer) => void;
  alerted?: (id: string, run: string, alert?: TimerAlert) => void;
};

/** Where a timer's notification goes: its recipe's cook view. */
function urlOf(page = window.location.pathname): string {
  return /^\/recipe\/[^/]+\/?$/.test(page)
    ? cookHref(page.replace(/\/$/, ""))
    : page;
}

function tagOf(timer: KitchenTimer): string {
  return timerTag(timer.page ?? window.location.pathname, timerOnPage(timer));
}

function notedTimer(timer: KitchenTimer, run: string): NotedTimer {
  return {
    timer: timerOnPage(timer),
    url: urlOf(timer.page),
    label: timer.label,
    ...(timer.recipe ? { recipe: timer.recipe } : {}),
    run,
    keepRinging: keepsRinging(),
    lost: timer.alert === "lost",
  };
}

function inView(): boolean {
  return document.visibilityState === "visible";
}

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
 * Leaving the app (another one, a locked phone) with timers counting has the
 * worker show each as a quiet note, "Rice rings at 6:42 PM": once for each run,
 * so one swiped away stays away. It goes when the timer is paused, stopped or
 * done here, and the alert that rings takes its place.
 *
 * A timer the editor couldn't be told of (away from home) is marked "lost":
 * the tray and the note say only the open app will ring it, the editor is
 * asked again every `RETRY_MS`, and when it ends with the app behind another,
 * the page has the worker show the alert no push will bring.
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
  const attached = useRef(new Map<() => readonly KitchenTimer[], Attached>());
  /* One call at a time for each timer, in order: a quick start-then-pause
     never lands reversed, and one waiting for an editor out of reach holds up
     no other. */
  const chains = useRef(new Map<string, Promise<unknown>>());
  /** The run noted for each tag, and whether as lost. */
  const noted = useRef(new Map<string, string>());
  const held = useCallback(
    () => [...attached.current.keys()].flatMap((timers) => timers()),
    [],
  );

  /* The timers counting, for the lock screen: all of them once the app is
     left; in view, only a note already there that says something else now. */
  const note = useCallback(async () => {
    if (!canNoteTimers() || !(await currentSubscription())) return;
    const timers = held().flatMap((timer): NotedTimer[] => {
      const run = timerRun(timer);
      if (timer.status !== "running" || !timer.alert || !run) return [];
      const tag = tagOf(timer);
      const as = `${run} ${timer.alert}`;
      const before = noted.current.get(tag);
      if (before === as || (inView() && before === undefined)) return [];
      noted.current.set(tag, as);
      return [notedTimer(timer, run)];
    });
    if (timers.length > 0) await noteTimers({ type: "timer-counting", timers });
  }, [held]);

  /* In front (again), or timers just brought back: what was answered
     meanwhile, and the page's own alarm in place of the notifications of
     the timers it holds. */
  const settle = useCallback(async () => {
    if (!inView()) return;
    for (const heard of await readHeardTimers()) {
      attached.current.forEach((to) => to.heard(heard));
    }
    /* A timer still counting keeps its note. */
    const counts = new Map(
      held().map((timer) => [tagOf(timer), timer.status === "running"]),
    );
    if (counts.size > 0) {
      await closeTimerNotifications(
        (tag, counting) => counts.has(tag) && !(counting && counts.get(tag)),
      );
    }
  }, [held]);

  const inTurn = useCallback(
    (tag: string, task: (endpoint: string) => Promise<unknown>) => {
      const turn = (chains.current.get(tag) ?? Promise.resolve())
        .then(currentSubscription)
        .then((found) => (found ? task(found.endpoint) : undefined))
        .catch(() => undefined)
        .finally(() => {
          if (chains.current.get(tag) === turn) chains.current.delete(tag);
        });
      chains.current.set(tag, turn);
      return turn;
    },
    [],
  );

  const retrying = useRef<number | undefined>(undefined);
  const again = useRef<() => void>(() => undefined);

  /* Tell the editor when a timer ends, and the page what came of it. */
  const schedule = useCallback(
    ({
      id,
      page,
      label,
      recipe,
      endsAt,
      run,
      keepRinging,
    }: Parameters<TimerEvents["started"]>[0]) => {
      const url = urlOf(page);
      return inTurn(timerTag(url, id), async (endpoint) => {
        const alert = await scheduleTimerPush(endpoint, {
          timer: id,
          url,
          label,
          ...(recipe ? { recipe } : {}),
          run,
          keepRinging,
          /* From now, as the call goes: the editor's clock sets the end. */
          remainingMs: Math.max(0, endsAt - Date.now()),
        }).then(
          ({ scheduled }): TimerAlert | undefined =>
            scheduled ? "set" : undefined,
          (): TimerAlert => "lost",
        );
        attached.current.forEach((to) =>
          to.alerted?.(timerKey(page, id), run, alert),
        );
        if (alert === "lost" && retrying.current === undefined) {
          retrying.current = window.setTimeout(() => {
            retrying.current = undefined;
            again.current();
          }, RETRY_MS);
        }
        await note();
      });
    },
    [inTurn, note],
  );

  const retry = useCallback(() => {
    for (const timer of lostTimers(held())) {
      const run = timerRun(timer);
      const { endsAt = 0 } = timer;
      /* Ended while the page slept, or being asked about now. */
      if (!run || endsAt <= Date.now()) continue;
      if (chains.current.has(tagOf(timer))) continue;
      void schedule({
        ...timer,
        id: timerOnPage(timer),
        endsAt,
        run,
        keepRinging: keepsRinging(),
      });
    }
  }, [held, schedule]);
  useEffect(() => {
    again.current = retry;
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [retry]);
  useEffect(() => () => window.clearTimeout(retrying.current), []);

  const events = useMemo<TimerEvents>(
    () => ({
      started: (timer) => void schedule(timer),
      stopped(id, page, run) {
        const url = urlOf(page);
        const tag = timerTag(url, id);
        noted.current.delete(tag);
        void inTurn(tag, (endpoint) =>
          cancelTimerPush(endpoint, {
            timer: id,
            url,
            ...(run ? { run } : {}),
          }),
        );
        void closeTimerNotifications((shown) => shown === tag);
      },
      finished(timer) {
        const tag = tagOf(timer);
        const run = timerRun(timer);
        noted.current.delete(tag);
        if (inView()) {
          void closeTimerNotifications(
            (shown, counting) => counting && shown === tag,
          );
        } else if (timer.alert === "lost" && run && canNoteTimers()) {
          void noteTimers({
            type: "timer-done",
            timer: notedTimer(timer, run),
          });
        }
      },
      attach(timers, heard, alerted) {
        attached.current.set(timers, { heard, alerted });
        void settle();
        retry();
        return () => {
          attached.current.delete(timers);
        };
      },
    }),
    [inTurn, retry, schedule, settle],
  );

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
        if (!heard) return;
        attached.current.forEach((to) => to.heard(heard));
        /* The worker has noted its new end itself, unless this is in front. */
        const moved = held().find(({ id }) => id === heard.id);
        if (moved && heard.next && !(inView() && document.hasFocus())) {
          noted.current.set(tagOf(moved), `${heard.next} set`);
        }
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
  }, [held]);

  useEffect(() => {
    const onChange = () => {
      if (!inView()) return void note();
      void settle();
      retry();
    };
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, [note, retry, settle]);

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
