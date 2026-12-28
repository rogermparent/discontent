"use client";

import { useSyncExternalStore } from "react";
import { BellRing, Play } from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { useAlerts } from "../client/alerts";
import { addTime, quietTimer } from "../client/store";
import { useTimerWatch } from "../client/useTimerWatch";
import { MORE_MS, timerState, type Timer } from "../timer";
import { clockTime } from "./Countdown";
import { TimerLink } from "./TimerLink";

export interface NextTimer {
  /** "Start Dryer, 55m" */
  words: string;
  start: () => void;
}

/**
 * The timers a page doesn't show itself, and over everything the ones that
 * ring. A page has one, and by having it rings them (`useTimerWatch`).
 */
export function TimerTray({
  shown,
  then,
  onDone,
}: {
  /** The page shows these where they belong. */
  shown?: ReadonlySet<string>;
  /** What comes after one that rang: the dryer, after the washer. */
  then?: (id: string) => NextTimer | undefined;
  /** What rang is done with: the thing itself, and not only its timer. */
  onDone: (id: string) => void;
}) {
  const { timers, lost, now, ringing, key } = useTimerWatch();
  const others = timers.filter(
    (timer) =>
      !shown?.has(timer.id) &&
      ["counting", "paused"].includes(timerState(timer, now)),
  );
  const { alerts, pending, problem, turnOn } = useAlerts(key);
  const [no, sayNo] = useSaidNo();
  const going = timers.some((timer) => timerState(timer, now) === "counting");
  const ask = going && lost.length === 0 && alerts === "off" && !no;
  if (now === 0 && others.length === 0) return null;
  if (!ask && [ringing, others, lost].every(({ length }) => length === 0)) {
    return null;
  }
  return (
    <section
      aria-label="Timers"
      className="space-y-2 print:hidden"
      data-testid="timer-tray"
    >
      {ringing.map((timer) => (
        <Ringing
          key={timer.id}
          timer={timer}
          next={then?.(timer.id)}
          onDone={onDone}
        />
      ))}
      {others.map((timer) => (
        <TimerLink key={timer.id} timer={timer} />
      ))}
      {lost.length > 0 && (
        <p role="status" className="text-sm font-semibold">
          Out of reach, so{" "}
          {lost.length === 1 ? `“${lost[0].label}” rings` : "these ring"} only
          while the app is open here.
        </p>
      )}
      {ask && (
        <div className="bg-accent text-accent-foreground space-y-2 rounded-lg p-3">
          <p className="font-semibold">
            Ring here when the phone is locked or the app is closed?
          </p>
          {problem && (
            <p role="alert" className="text-destructive text-sm font-semibold">
              {problem}
            </p>
          )}
          <div className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              className="h-11"
              disabled={pending}
              onClick={turnOn}
            >
              Turn on alerts
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-11"
              onClick={sayNo}
            >
              Not here
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}

function Ringing({
  timer: { id, label, endsAt },
  next,
  onDone,
}: {
  timer: Timer;
  next?: NextTimer;
  onDone: (id: string) => void;
}) {
  return (
    <div
      role="alert"
      data-testid="ringing"
      className="bg-primary text-primary-foreground space-y-3 rounded-xl p-4 shadow-lg"
    >
      <p className="flex items-center gap-3">
        <BellRing
          aria-hidden
          className="size-7 shrink-0 motion-safe:animate-bounce"
        />
        <span className="min-w-0 flex-1 text-xl leading-tight font-bold break-words">
          {label}
        </span>
        <span className="shrink-0 text-sm">{clockTime(endsAt!)}</span>
      </p>
      <Button
        type="button"
        variant="secondary"
        className="h-14 w-full text-xl font-bold"
        aria-label={`Stop, ${label}`}
        onClick={() => quietTimer(id)}
      >
        Stop
      </Button>
      {next && (
        <Button
          type="button"
          variant="secondary"
          className="h-14 w-full text-lg font-bold"
          onClick={() => {
            quietTimer(id);
            next.start();
          }}
        >
          <Play aria-hidden />
          {next.words}
        </Button>
      )}
      <div className="grid grid-cols-2 gap-2">
        {[
          { words: "+5 min", act: () => addTime(id, MORE_MS) },
          { words: "Tick it off", act: () => onDone(id) },
        ].map(({ words, act }) => (
          <Button
            key={words}
            type="button"
            variant="ghost"
            className="h-12 border border-current text-base"
            aria-label={`${words}, ${label}`}
            onClick={act}
          >
            {words}
          </Button>
        ))}
      </div>
    </div>
  );
}

const NO = "timer-alerts-no";
const listeners = new Set<() => void>();

/** "Not here" is about this device, and is for `AlertsSetting` to undo. */
function useSaidNo() {
  const no = useSyncExternalStore(
    (changed) => {
      listeners.add(changed);
      return () => void listeners.delete(changed);
    },
    () => {
      try {
        return localStorage.getItem(NO) !== null;
      } catch {
        return false;
      }
    },
    () => true,
  );
  const sayNo = () => {
    try {
      localStorage.setItem(NO, "1");
    } catch {
      /* Asked again next time. */
    }
    listeners.forEach((changed) => changed());
  };
  return [no, sayNo] as const;
}
