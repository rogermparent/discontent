"use client";

import { Pause, Play, Plus, X } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import {
  addTime,
  dropTimer,
  pauseTimer,
  resumeTimer,
  startTimer,
  useTimers,
} from "../client/store";
import { useNow } from "../client/useNow";
import { durationWords } from "../time";
import { MORE_MS, timerState, type Timer } from "../timer";
import { clockTime, Countdown } from "./Countdown";

/** One thing's timer, large: start it, or pause, lengthen or end it. */
export function TimerControls({
  what,
  seconds,
}: {
  what: Pick<Timer, "id" | "label" | "url">;
  /** How long it takes, if anybody said. */
  seconds?: number;
}) {
  const { timers } = useTimers();
  const timer = timers.find(({ id }) => id === what.id);
  const now = useNow(timer?.endsAt !== undefined);
  const state = timer && timerState(timer, now);
  const going = state === "counting" || state === "paused";
  if (!going && !seconds) return null;
  return (
    <section aria-label={`Timer of ${what.label}`} className="space-y-2">
      {timer && (
        <p className="flex items-baseline gap-3">
          <span className="text-4xl font-extrabold">
            <Countdown timer={timer} />
          </span>
          {state === "counting" && (
            <span className="text-muted-foreground">
              rings at {clockTime(timer.endsAt!)}
            </span>
          )}
        </p>
      )}
      {going ? (
        <div className="grid grid-cols-3 gap-2">
          <Button
            type="button"
            variant="outline"
            className="h-12"
            onClick={() =>
              state === "paused" ? resumeTimer(what.id) : pauseTimer(what.id)
            }
          >
            {state === "paused" ? <Play aria-hidden /> : <Pause aria-hidden />}
            {state === "paused" ? "Go on" : "Pause"}
          </Button>
          <Button
            type="button"
            variant="outline"
            className="h-12"
            onClick={() => addTime(what.id, MORE_MS)}
          >
            <Plus aria-hidden />5 min
          </Button>
          <Button
            type="button"
            variant="outline"
            className="h-12"
            onClick={() => dropTimer(what.id)}
          >
            <X aria-hidden />
            End it
          </Button>
        </div>
      ) : (
        <Button
          type="button"
          className="h-12 w-full text-base"
          onClick={() => startTimer(what, seconds!)}
        >
          <Play aria-hidden />
          Start {durationWords(seconds!)}
        </Button>
      )}
    </section>
  );
}
