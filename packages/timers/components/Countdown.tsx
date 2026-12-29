"use client";

import { formatCountdown } from "../time";
import { msLeft, timerState, type Timer } from "../timer";
import { useNow } from "../client/useNow";

/** "1:12:03", "Paused, 40:00", or "Rang 2:15 PM". */
export function Countdown({ timer }: { timer: Timer }) {
  const now = useNow(timer.endsAt !== undefined);
  if (now === 0 && timer.endsAt !== undefined) return null;
  const state = timerState(timer, now);
  return (
    <span role="timer" className="tabular-nums">
      {state === "counting" || state === "paused"
        ? `${state === "paused" ? "Paused, " : ""}${formatCountdown(msLeft(timer, now))}`
        : `Rang ${clockTime(timer.endsAt!)}`}
    </span>
  );
}

export const clockTime = (at: number) =>
  new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
