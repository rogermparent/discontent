"use client";

/*
 * The cook view read aloud, with its buttons big enough for a knuckle
 * (`docs/cook-aloud.md`): each step is said as it comes up, with what it uses,
 * at the scale on the screen. The device's own voice says it, and nothing
 * listens.
 */
import { useEffect, useEffectEvent, useSyncExternalStore } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Pause,
  Play,
  TimerIcon,
  Volume2,
} from "lucide-react";
import { Button } from "@discontent/component-library/components/ui/button";
import { cn } from "@discontent/component-library/lib/utils";
import { readAloud } from "../../../state/kinds";
import { useAppState } from "../../../state/useAppState";
import { pickVoice, stepAloud, type AloudStep } from "../../../util/cookAloud";
import {
  anyRinging,
  remainingMs,
  stepTimerId,
  timerKey as keyOnPage,
} from "../../../util/kitchenTimers";
import { findStepTimes, formatCountdown } from "../../../util/timeText";
import { useMultiplier } from "../Multiplier/Provider";
import { useTimers } from "../Timers";
import { useUnits } from "../Units";

function speech(): SpeechSynthesis | undefined {
  return typeof window === "undefined" ? undefined : window.speechSynthesis;
}

const voice = () =>
  pickVoice(speech()?.getVoices?.() ?? [], document.documentElement.lang);

/** A browser may know its voices only a moment after it is asked. */
function onVoices(listener: () => void) {
  const synth = speech();
  synth?.addEventListener?.("voiceschanged", listener);
  return () => synth?.removeEventListener?.("voiceschanged", listener);
}

function say(pieces: readonly string[]): void {
  const synth = speech();
  const chosen = voice();
  if (!synth || !chosen) return;
  synth.cancel();
  for (const piece of pieces) {
    const words = new SpeechSynthesisUtterance(piece);
    words.voice = chosen;
    words.lang = chosen.lang;
    words.rate = 0.95;
    synth.speak(words);
  }
}

export interface ReadAloudState {
  /** The device has a voice of its own. */
  supported: boolean;
  on: boolean;
  toggle: () => void;
  again: () => void;
}

/**
 * Reads `step` as it comes up while it is on. With every step on the screen
 * there is no one step to read, so none is given.
 */
export function useReadAloud(
  step: AloudStep | undefined,
  /** Which step it is: another, and it is read. */
  about: string,
): ReadAloudState {
  const [kept, keep] = useAppState(readAloud);
  const supported = useSyncExternalStore(
    onVoices,
    () => voice() !== undefined,
    () => false,
  );
  const [{ multiplier }] = useMultiplier();
  const { mode, base } = useUnits();
  const ringing = anyRinging(useTimers()?.timers ?? []);
  const on = supported && kept === true;

  const again = () => {
    if (step) say(stepAloud(step, { multiplier, mode, base }));
  };
  /* Not over an alarm, and not again for a new scale: Say again has it. */
  const read = useEffectEvent(() => {
    if (!ringing) again();
  });
  const shown = step !== undefined;
  useEffect(() => {
    if (!on || !shown) return;
    read();
    return () => speech()?.cancel();
  }, [on, shown, about]);
  useEffect(() => {
    if (on && ringing) speech()?.cancel();
  }, [on, ringing]);

  return { supported, on, toggle: () => keep(on ? undefined : true), again };
}

export function ReadAloudToggle({ aloud }: { aloud: ReadAloudState }) {
  if (!aloud.supported) return null;
  return (
    <Button
      type="button"
      variant="ghost"
      className="size-11 p-0 aria-pressed:bg-accent aria-pressed:text-accent-foreground"
      aria-label="Read aloud"
      aria-pressed={aloud.on}
      title="Read each step aloud, with big buttons for messy hands"
      onClick={aloud.toggle}
    >
      <Volume2 aria-hidden="true" className="size-5" />
    </Button>
  );
}

const TALL =
  "h-auto min-w-0 flex-col gap-1.5 px-2 text-base whitespace-normal [&_svg]:size-7";

/** Back, Say again and Done, each a palm wide, under the step's own timers. */
export function BigTaps({
  text,
  number,
  timerKey = number,
  doneLabel,
  aloud,
  onBack,
  onDone,
}: {
  /** The step's, as `StepText` draws it. */
  text: string;
  number: number;
  timerKey?: number | string;
  doneLabel: string;
  aloud: ReadAloudState;
  /** Undefined where they do nothing. */
  onBack?: () => void;
  onDone?: () => void;
}) {
  const off = "aria-disabled:cursor-not-allowed aria-disabled:opacity-50";
  return (
    <div className="flex flex-col gap-2" data-testid="big-taps">
      <BigTimers text={text} number={number} timerKey={timerKey} />
      <div className="grid grid-cols-[1fr_1fr_1.5fr] gap-2">
        <Button
          type="button"
          variant="outline"
          className={cn(TALL, "min-h-28", off)}
          aria-disabled={!onBack || undefined}
          onClick={onBack}
        >
          <ArrowLeft aria-hidden="true" />
          Back
        </Button>
        <Button
          type="button"
          variant="outline"
          className={cn(TALL, "min-h-28")}
          onClick={aloud.again}
        >
          <Volume2 aria-hidden="true" />
          Say again
        </Button>
        <Button
          type="button"
          className={cn(TALL, "min-h-28 text-lg font-semibold", off)}
          aria-disabled={!onDone || undefined}
          onClick={onDone}
          data-testid="cook-done"
        >
          <ArrowRight aria-hidden="true" />
          {doneLabel}
        </Button>
      </div>
    </div>
  );
}

/** As many as fit; a step with more has them in its words. */
const BIG_TIMERS = 2;

/**
 * The times in a step's words, numbered as `StepText` numbers them: each is the
 * same timer as the button there. A step with a link in it is left to its words,
 * where a time inside the link has no timer.
 */
function stepTimes(text: string) {
  if (/\]\(/.test(text)) return [];
  return text.split(/<[^>]*>|[*_`]+|\n/).flatMap(findStepTimes);
}

function BigTimers({
  text,
  number,
  timerKey,
}: {
  text: string;
  number: number;
  timerKey: number | string;
}) {
  const kitchen = useTimers();
  const times = stepTimes(text).slice(0, BIG_TIMERS);
  if (!kitchen || times.length === 0) return null;
  const { timers, now, page, start, pause, resume, remove } = kitchen;
  return (
    <div className="grid auto-cols-fr grid-flow-col gap-2">
      {times.map((time, index) => {
        const own = stepTimerId(timerKey, index);
        const id = keyOnPage(page, own);
        const timer = timers.find((each) => each.id === id);
        const left = timer && formatCountdown(remainingMs(timer, now));
        const status = timer?.status;
        const [Icon, action, words] =
          status === "running"
            ? [Pause, "Pause", `${left} left`]
            : status === "paused"
              ? [Play, "Resume", `${left} left`]
              : status === "done"
                ? [Check, "Clear", `${time.text}, done`]
                : [TimerIcon, "Start", time.text];
        return (
          <Button
            key={own}
            type="button"
            variant="secondary"
            className="h-auto min-h-16 min-w-0 gap-3 px-3 text-lg whitespace-normal tabular-nums [&_svg]:size-6"
            /* The words on it first, for who says them to press it. */
            aria-label={`${action} ${words}${left && status !== "done" ? `, ${time.text}` : ""} timer`}
            onClick={() => {
              if (status === "running") pause(id);
              else if (status === "paused") resume(id);
              else if (status === "done") remove(id);
              else {
                start({
                  id: own,
                  label: `Step ${number} · ${time.text}`,
                  text: time.text,
                  seconds: time.seconds,
                });
              }
            }}
          >
            <Icon aria-hidden="true" />
            <span>
              {action} {words}
            </span>
          </Button>
        );
      })}
    </div>
  );
}
