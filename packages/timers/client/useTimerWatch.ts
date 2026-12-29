"use client";

import { useEffect, useRef, useState } from "react";
import { createTimerAlarm, type TimerAlarm } from "../alarm";
import { timerState, type Timer } from "../timer";
import { hearAnswer, syncTimers, useTimers } from "./store";
import { useNow } from "./useNow";

/** How long an open page waits before it asks how the timers stand. */
const LOOK_MS = 10_000;
const RINGING_LOOK_MS = 3_000;

const tell = async (message: object) =>
  (
    await navigator.serviceWorker?.getRegistration().catch(() => undefined)
  )?.active?.postMessage(message);

/**
 * What one page does for the timers, wherever it shows them: rings, stays the
 * same as the other devices, and leaves a note of what is still counting on the
 * lock screen when the app is left.
 */
export function useTimerWatch() {
  const found = useTimers();
  const { timers, lost } = found;
  const counting = timers.some(({ endsAt }) => endsAt !== undefined);
  const now = useNow(counting);
  const ringing = now > 0 ? timers.filter(isRinging(now)) : [];
  const rings = ringing.length > 0;

  const [alarm] = useState<TimerAlarm | undefined>(() =>
    typeof window === "undefined" ? undefined : createTimerAlarm(),
  );
  useEffect(() => {
    if (rings) alarm?.start();
    return () => alarm?.stop();
  }, [alarm, rings]);
  useEffect(() => () => alarm?.close(), [alarm]);
  /* A browser lets a page sound only once it has been touched. */
  useEffect(() => {
    if (!counting || !alarm) return;
    const touched = () => alarm.prime();
    window.addEventListener("pointerdown", touched);
    window.addEventListener("keydown", touched);
    return () => {
      window.removeEventListener("pointerdown", touched);
      window.removeEventListener("keydown", touched);
    };
  }, [alarm, counting]);

  useEffect(() => {
    const look = () => {
      if (document.visibilityState === "visible") void syncTimers();
    };
    look();
    const interval = setInterval(look, rings ? RINGING_LOOK_MS : LOOK_MS);
    window.addEventListener("online", look);
    return () => {
      clearInterval(interval);
      window.removeEventListener("online", look);
    };
  }, [rings]);

  const latest = useRef({ timers, lost });
  useEffect(() => {
    latest.current = { timers, lost };
  }, [timers, lost]);
  useEffect(() => {
    const onShow = () => {
      if (document.visibilityState === "visible") {
        void syncTimers();
        void tell({ type: "timers-here" });
        return;
      }
      const { timers, lost } = latest.current;
      const left = timers.filter(
        (timer) => timerState(timer, Date.now()) === "counting",
      );
      if (left.length === 0) return;
      void tell({
        type: "timers-left",
        timers: left,
        lost: lost.map(({ id }) => id),
      });
    };
    const onMessage = ({ data }: MessageEvent) => hearAnswer(data);
    onShow();
    document.addEventListener("visibilitychange", onShow);
    navigator.serviceWorker?.addEventListener("message", onMessage);
    return () => {
      document.removeEventListener("visibilitychange", onShow);
      navigator.serviceWorker?.removeEventListener("message", onMessage);
    };
  }, []);

  return { ...found, now, ringing };
}

const isRinging = (now: number) => (timer: Timer) =>
  timerState(timer, now) === "ringing";
