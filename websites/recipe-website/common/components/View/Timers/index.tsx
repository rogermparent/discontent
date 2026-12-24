"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { RuleType, type MarkdownToJSX } from "markdown-to-jsx/react";
import { BellRing, Check, Pause, Play, TimerIcon, X } from "lucide-react";
import StyledMarkdown from "@discontent/component-library/components/Markdown";
import { cn } from "@discontent/component-library/lib/utils";
import {
  anyRinging,
  anyRunning,
  finishDue,
  keptTimers,
  pauseTimer,
  quietOverdue,
  quietTimers,
  remainingMs,
  removeTimer,
  resumeTimer,
  startTimer,
  stepTimerId,
  timerKey,
  timerOnPage,
  timerRun,
  type KitchenTimer,
  type KitchenTimerStart,
} from "../../../util/kitchenTimers";
import {
  durationWords,
  findStepTimes,
  formatCountdown,
} from "../../../util/timeText";
import { useKeptState } from "../../../context/PageKeeper";
import { useScreenWakeLock } from "../WakeLock";
import { createTimerAlarm, type TimerAlarm } from "./alarm";
import {
  keepsRinging,
  setKeepsRinging,
  useKeepsRinging,
} from "./ringPreference";

/**
 * Kitchen timers in step text (42c2, canvas C's timer buttons).
 *
 * `TimersProvider` sits around the whole recipe view, so a timer started on
 * the page is the same timer in the cook view, and it outlives the cook view
 * opening and closing, scrolling, and the scaler. In the editor the timers
 * are not the page's at all (70c): `KitchenTimers`, above every page, holds
 * them, so they run on wherever the reader goes, its tray in sight on each,
 * and the installed app brings them back; `TimersProvider` then only says
 * which recipe a timer is started from. State is
 * `util/kitchenTimers` (end times, not counted intervals); the provider adds
 * the clock, the alarm and the announcements.
 *
 * The alarm (`alarm.ts`) rings and buzzes until the timer is stopped, ten
 * minutes at most (`RING_MS`), its row large in the tray meanwhile and the
 * screen kept on. "Ring once" on that row turns this device down to one
 * short chime (`ringPreference.ts`).
 *
 * Announced politely at start and finish only, through one live region; the
 * countdowns themselves are `role="timer"`, which is not live. While the cook
 * view is open its own `TimerAnnouncer` speaks instead — a live region
 * outside an `aria-modal` dialog may go unheard — and the page's falls
 * silent, so nothing is said twice.
 */

/**
 * 69n: who else hears of the timers — the editor's push notifications
 * (`editor/src/pwa/TimerPush.tsx`), so a timer still rings on the phone
 * while the app is in the background. Absent (the export, a guest, push not
 * set up), the timers are the page's alone, as before.
 *
 * `started` is told each start and resume with when it ends; `stopped` each
 * pause, cancel and clear. A timer that finishes on the page says nothing:
 * its push was due at the same moment, and the service worker asks the page
 * (`attach`) whether it rings the timer itself.
 */
export interface TimerEvents {
  started(timer: {
    id: string;
    label: string;
    endsAt: number;
    /** The recipe's name, for the notification's second line. */
    recipe?: string;
    /** The recipe's page (70c); absent, the page on screen. */
    page?: string;
    /** Which run of the timer this is (`timerRun`). */
    run: string;
    /** Alert again and again until it is stopped, not once. */
    keepRinging: boolean;
  }): void;
  stopped(id: string, page?: string, run?: string): void;
  /**
   * A provider's timers, readable while it is mounted: the service worker
   * asks whether a timer still rings here. `heard` tells the provider of one
   * answered on its notification: quiet here too, and with `gone` ("Stop")
   * taken out. Answers the detach.
   */
  attach(
    timers: () => readonly KitchenTimer[],
    heard: (heard: HeardTimer) => void,
  ): () => void;
}

/** A timer whose notification was answered. */
export interface HeardTimer {
  /** Its `timerKey`. */
  id: string;
  /** The run it was (`timerRun`): a later one is not this one. */
  run: string;
  gone: boolean;
}

export const TimerEventsContext = createContext<TimerEvents | undefined>(
  undefined,
);

interface TimersValue {
  /** Ids are `timerKey`s: a step's own, with its page where one is known. */
  timers: readonly KitchenTimer[];
  now: number;
  start: (timer: KitchenTimerStart) => void;
  pause: (id: string) => void;
  resume: (id: string) => void;
  remove: (id: string) => void;
  /** Ring until stopped from now on, or once: which also stops it now. */
  keepRinging: (keep: boolean) => void;
  /** The recipe's page a timer button here belongs to (70c). */
  page?: string;
  /** The latest start or finish, for whichever live region is speaking. */
  announcement: string;
  /** A `TimerAnnouncer` mounted inside a dialog takes over the speaking. */
  host: () => () => void;
  /** One has: that dialog shows the timers itself. */
  hosted: boolean;
}

const TimersContext = createContext<TimersValue | undefined>(undefined);
/** 70c: the timers above every page; absent (the export), a page has its own. */
const KitchenContext = createContext<TimersValue | undefined>(undefined);

/** The page's timers, or `undefined` outside a recipe view. */
export function useTimers(): TimersValue | undefined {
  return useContext(TimersContext);
}

export function TimersProvider({
  children,
  recipe,
  page,
}: {
  children: ReactNode;
  /** The recipe's name (69n: a timer's push notification says it). */
  recipe?: string;
  /** The recipe's page: whose timers these are among everyone's (70c). */
  page?: string;
}) {
  const kitchen = useContext(KitchenContext);
  const own = useMemo<TimersValue | undefined>(
    () =>
      kitchen && {
        ...kitchen,
        page,
        start: (timer) =>
          kitchen.start({
            ...timer,
            id: timerKey(page, timer.id),
            ...(page ? { page } : {}),
            ...(recipe ? { recipe } : {}),
          }),
      },
    [kitchen, page, recipe],
  );
  if (own) {
    return (
      <TimersContext.Provider value={own}>{children}</TimersContext.Provider>
    );
  }
  return <TimersHost recipe={recipe}>{children}</TimersHost>;
}

/**
 * 70c: every recipe's timers, above the pages. They outlast the page they
 * were started on; in the installed app they are kept with the session, so
 * a closed window's timers are still counting (or done) when it is back.
 */
export function KitchenTimers({ children }: { children: ReactNode }) {
  return <TimersHost everywhere>{children}</TimersHost>;
}

function TimersHost({
  children,
  recipe,
  everywhere = false,
}: {
  children: ReactNode;
  recipe?: string;
  /** Above every page, with a tray of its own. */
  everywhere?: boolean;
}) {
  const events = useContext(TimerEventsContext);
  const [timers, setTimers] = useState<readonly KitchenTimer[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const [announcement, setAnnouncement] = useState("");
  const [hosts, setHosts] = useState(0);
  const alarmRef = useRef<TimerAlarm | null>(null);
  const alarm = useCallback(
    () => (alarmRef.current ??= createTimerAlarm()),
    [],
  );

  /* A tap that starts a timer also wakes the sound. */
  const primeAudio = useCallback(() => alarm().prime(), [alarm]);

  const ring = useCallback(
    (finished: KitchenTimer[], ringing: boolean) => {
      setAnnouncement(
        `Timer done: ${finished.map(({ label }) => label).join(", ")}`,
      );
      /* Ringing until stopped is the effect's below. */
      if (!ringing) alarm().once();
    },
    [alarm],
  );

  /*
   * One check: move the clock, mark what is due as done and ring for it. Read
   * from a ref rather than inside a state updater, which StrictMode runs
   * twice — that would ring twice.
   */
  const timersRef = useRef(timers);
  useEffect(() => {
    timersRef.current = timers;
  }, [timers]);
  const check = useCallback(() => {
    const at = Date.now();
    setNow(at);
    const { timers: due, finished } = finishDue(
      timersRef.current,
      at,
      keepsRinging(),
    );
    const next = quietOverdue(due, at);
    if (next === timersRef.current) return;
    timersRef.current = next;
    setTimers(next);
    if (finished.length > 0) ring(finished, anyRinging(next));
  }, [ring]);

  const ringing = anyRinging(timers);
  const going = anyRunning(timers) || ringing;
  useEffect(() => {
    if (!going) return;
    /* Twice a second so the countdown never skips a visible second. */
    const interval = window.setInterval(check, 500);
    /* A tab coming back from the background catches up at once. */
    const onVisible = () => {
      if (document.visibilityState === "visible") check();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [going, check]);

  useEffect(() => {
    if (!ringing) return;
    alarm().start();
    return () => alarm().stop();
  }, [ringing, alarm]);
  useScreenWakeLock(ringing);
  /* The app reopened with a timer going: any tap lets it sound. */
  useEffect(() => {
    if (!going) return;
    document.addEventListener("pointerdown", primeAudio, true);
    document.addEventListener("keydown", primeAudio, true);
    return () => {
      document.removeEventListener("pointerdown", primeAudio, true);
      document.removeEventListener("keydown", primeAudio, true);
    };
  }, [going, primeAudio]);
  useEffect(() => () => alarmRef.current?.close(), []);

  /** Timers were brought back: the push side looks at them again. */
  const [restores, setRestores] = useState(0);
  /* 70c: kept with the app's session. A page's own host keeps nothing. */
  const restore = useCallback(
    (kept: unknown) => {
      const here = timersRef.current;
      const more = keptTimers(kept, Date.now()).filter(
        ({ id }) => !here.some((timer) => timer.id === id),
      );
      if (more.length === 0) return;
      const back = [...here, ...more];
      timersRef.current = back;
      setTimers(back);
      setRestores((count) => count + 1);
      /* One that ended meanwhile says so now. */
      check();
    },
    [check],
  );
  useKeptState("timers", everywhere ? timers : null, restore, {
    scope: "window",
    merges: true,
  });

  /* 69n: the push side can ask what still rings here while mounted, and
     says which was answered on its notification. */
  const heard = useCallback(({ id, run, gone }: HeardTimer) => {
    const answered = (timer: KitchenTimer) =>
      timer.id === id && timerRun(timer) === run;
    const update = (current: readonly KitchenTimer[]) =>
      gone
        ? current.some(answered)
          ? current.filter((timer) => !answered(timer))
          : current
        : quietTimers(current, answered);
    timersRef.current = update(timersRef.current);
    setTimers(update);
  }, []);
  useEffect(
    () => events?.attach(() => timersRef.current, heard),
    [events, heard, restores],
  );

  const host = useCallback(() => {
    setHosts((count) => count + 1);
    return () => setHosts((count) => count - 1);
  }, []);

  const stopped = useCallback(
    (id: string) => {
      const timer = timersRef.current.find((one) => one.id === id);
      events?.stopped(
        timer ? timerOnPage(timer) : id,
        timer?.page,
        timer && timerRun(timer),
      );
    },
    [events],
  );

  /* A running timer's end, for the push side. */
  const tell = useCallback(
    (timer: KitchenTimer, endsAt: number) => {
      const from = timer.recipe ?? recipe;
      events?.started({
        id: timerOnPage(timer),
        label: timer.label,
        endsAt,
        run: String(endsAt),
        keepRinging: keepsRinging(),
        ...(from ? { recipe: from } : {}),
        ...(timer.page ? { page: timer.page } : {}),
      });
    },
    [events, recipe],
  );

  const value = useMemo<TimersValue>(
    () => ({
      timers,
      now,
      start: (timer) => {
        primeAudio();
        const at = Date.now();
        setNow(at);
        setTimers((current) => startTimer(current, timer, at));
        setAnnouncement(`Timer started: ${timer.label}`);
        tell({ ...timer, status: "running" }, at + timer.seconds * 1000);
      },
      pause: (id) => {
        const at = Date.now();
        setNow(at);
        setTimers((current) => pauseTimer(current, id, at));
        stopped(id);
      },
      resume: (id) => {
        primeAudio();
        const at = Date.now();
        setNow(at);
        setTimers((current) => resumeTimer(current, id, at));
        /* Read from the ref, not inside the updater (StrictMode runs it twice). */
        const paused = timersRef.current.find(
          (timer) => timer.id === id && timer.status === "paused",
        );
        if (paused) tell(paused, at + (paused.remainingMs ?? 0));
      },
      remove: (id) => {
        stopped(id);
        setTimers((current) => removeTimer(current, id));
      },
      keepRinging: (keep) => {
        setKeepsRinging(keep);
        for (const timer of timersRef.current) {
          if (timer.status === "running" && timer.endsAt !== undefined) {
            tell(timer, timer.endsAt);
          } else if (timer.ringing && !keep) stopped(timer.id);
        }
        if (!keep) setTimers((current) => quietTimers(current));
      },
      announcement,
      host,
      hosted: hosts > 0,
    }),
    [timers, now, primeAudio, announcement, host, hosts, stopped, tell],
  );

  const Context = everywhere ? KitchenContext : TimersContext;
  return (
    <Context.Provider value={value}>
      {children}
      {everywhere && (
        <TimersContext.Provider value={value}>
          <Tray variant="floating" />
        </TimersContext.Provider>
      )}
      <p aria-live="polite" className="sr-only" data-testid="timer-announcer">
        {hosts > 0 ? "" : announcement}
      </p>
    </Context.Provider>
  );
}

/**
 * A duration in a step, as a button (canvas C's `.tm`): tap to start; while it
 * runs it shows the countdown and a tap pauses it; paused, a tap resumes; done,
 * it says so until tapped. The name is the action, then the visible words
 * ("Start timer: 25 minutes"), so it says what it does and a speech user can
 * still say what they see (41f, WCAG 2.5.3 label in name; Dc2-2).
 */
export function TimerButton({
  id: stepId,
  step,
  text,
  seconds,
  maxSeconds,
}: {
  /** The step's own (`stepTimerId`). */
  id: string;
  step: number;
  text: string;
  seconds: number;
  maxSeconds?: number;
}) {
  const context = useTimers();
  if (!context) return <>{text}</>;
  const { timers, now, start, pause, resume, remove, page } = context;
  const id = timerKey(page, stepId);
  const timer = timers.find((candidate) => candidate.id === id);
  const status = timer?.status ?? "idle";
  const left = timer ? formatCountdown(remainingMs(timer, now)) : undefined;
  const action =
    status === "running"
      ? "Pause timer"
      : status === "paused"
        ? "Resume timer"
        : status === "done"
          ? "Clear finished timer"
          : maxSeconds
            ? `Start timer at ${durationWords(seconds)}`
            : "Start timer";

  return (
    <button
      type="button"
      data-testid="timer-button"
      data-timer-status={status}
      /*
       * One string, not sr-only pieces: accessible-name computation drops
       * the spaces at inline elements' edges ("timer:25 minutes").
       */
      aria-label={`${action}: ${text}${
        left === undefined
          ? ""
          : status === "done"
            ? ", done"
            : ` · ${left} left`
      }`}
      onClick={(event) => {
        /* Inside a step's label: the tap is the timer's, not the checkbox's. */
        event.preventDefault();
        event.stopPropagation();
        if (status === "running") pause(id);
        else if (status === "paused") resume(id);
        else if (status === "done") remove(id);
        else
          start({ id: stepId, label: `Step ${step} · ${text}`, text, seconds });
      }}
      className={cn(
        "mx-0.5 inline-flex min-h-6 items-baseline gap-1 rounded-md px-1.5 py-0.5 align-baseline font-mono text-[0.92em] font-semibold tabular-nums transition-colors print:bg-transparent print:p-0 print:font-normal",
        "outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
        status === "idle" &&
          "bg-accent text-accent-foreground hover:bg-accent/80",
        status === "running" && "bg-primary text-primary-foreground",
        status === "paused" &&
          "bg-secondary text-secondary-foreground ring-1 ring-inset ring-primary",
        status === "done" &&
          "bg-primary text-primary-foreground ring-2 ring-primary ring-offset-1 ring-offset-background",
      )}
    >
      {status === "done" ? (
        <Check aria-hidden="true" className="size-3.5 self-center" />
      ) : (
        <TimerIcon
          aria-hidden="true"
          className={cn(
            "size-3.5 self-center print:hidden",
            status === "idle" && "text-primary",
          )}
        />
      )}
      {text}
      {left !== undefined && (
        <span className="font-normal">
          {" · "}
          {status === "done" ? "done" : left}
        </span>
      )}
    </button>
  );
}

/**
 * A markdown render rule that turns each duration in a step's text into a
 * `TimerButton`. Text inside a link stays text (a button inside a link is not
 * valid, and a link's words are its own). Made fresh for every render: its
 * counter numbers the step's times in order, so the third time in step 5 has
 * the same id on the page and in the cook view.
 */
function timerRenderRule(
  step: number,
  timerKey: number | string = step,
): MarkdownToJSX.Options["renderRule"] {
  let index = 0;
  let inLink = 0;
  const renderTimers: NonNullable<MarkdownToJSX.Options["renderRule"]> = (
    next,
    node,
    _renderChildren,
    state,
  ) => {
    if (node.type === RuleType.link) {
      inLink += 1;
      try {
        return next();
      } finally {
        inLink -= 1;
      }
    }
    if (node.type !== RuleType.text || inLink > 0) return next();
    const times = findStepTimes(node.text);
    if (times.length === 0) return next();
    const pieces: ReactNode[] = [];
    let at = 0;
    for (const time of times) {
      if (time.start > at) pieces.push(node.text.slice(at, time.start));
      const id = stepTimerId(timerKey, index++);
      pieces.push(
        <TimerButton
          key={id}
          id={id}
          step={step}
          text={time.text}
          seconds={time.seconds}
          maxSeconds={time.maxSeconds}
        />,
      );
      at = time.end;
    }
    if (at < node.text.length) pieces.push(node.text.slice(at));
    return <React.Fragment key={state.key}>{pieces}</React.Fragment>;
  };
  return renderTimers;
}

/** A step's text, its durations as timer buttons (42c2). */
export function StepText({
  text,
  step,
  timerKey,
  components,
}: {
  text: string;
  /** The step's page number (42c1's `stepNumbers`). */
  step: number;
  /** What its timer ids are keyed by, when not the number (45e). */
  timerKey?: number | string;
  components?: MarkdownToJSX.Overrides;
}) {
  return (
    <StyledMarkdown
      components={components}
      renderRule={timerRenderRule(step, timerKey)}
    >
      {text}
    </StyledMarkdown>
  );
}

/**
 * The timers' live region inside a dialog (the cook view): while mounted it
 * speaks the starts and finishes and the page's own region stays quiet.
 */
export function TimerAnnouncer() {
  const context = useTimers();
  const host = context?.host;
  useEffect(() => host?.(), [host]);
  if (!context) return null;
  return (
    <p aria-live="polite" className="sr-only" data-testid="timer-announcer">
      {context.announcement}
    </p>
  );
}

/**
 * The running timers, in a small tray (canvas C): the step and words, the
 * countdown, pause or resume, and cancel; a finished timer rings on a large
 * row with Stop, and one gone quiet says "Done" and offers to clear. `floating` pins it to the viewport's bottom corner on the
 * page, above the phone's tab bar, so it stays in sight while the reader
 * scrolls; `inline` is the cook view's, at the top of its screen. In the
 * editor the floating one is `KitchenTimers`', over every page, and a
 * recipe's own is not drawn. A timer from another recipe names it.
 */
export function TimerTray(props: {
  variant: "floating" | "inline";
  className?: string;
}) {
  const kitchen = useContext(KitchenContext);
  if (kitchen && props.variant === "floating") return null;
  return <Tray {...props} />;
}

function Tray({
  variant,
  className,
}: {
  variant: "floating" | "inline";
  className?: string;
}) {
  const context = useTimers();
  const keeps = useKeepsRinging();
  const pathname = usePathname();
  const trayRef = useRef<HTMLElement>(null);
  const shown = Boolean(context && context.timers.length > 0);
  const rows = context?.timers.length ?? 0;
  /* The dialog with an announcer in it (the cook view) has its own tray. */
  const ringing = anyRinging(context?.timers ?? []);
  /*
   * Room for the tray when the page scrolls something into view (WCAG 2.2
   * 2.4.11, focus not obscured): bottom padding on the page for the
   * floating tray, top padding on the cook view's scroller for the sticky
   * one.
   */
  useEffect(() => {
    const tray = trayRef.current;
    if (!shown || !tray) return;
    const scroller =
      variant === "floating"
        ? document.documentElement
        : (tray.closest<HTMLElement>("[role=dialog]") ?? undefined);
    if (!scroller) return;
    const side =
      variant === "floating" ? "scrollPaddingBottom" : "scrollPaddingTop";
    const before = scroller.style[side];
    scroller.style[side] = `${tray.offsetHeight + 16}px`;
    /* 70c: what else sits at the foot of a phone's page goes above it. */
    if (variant === "floating") {
      scroller.style.setProperty("--timer-tray", `${tray.offsetHeight + 8}px`);
    }
    return () => {
      scroller.style[side] = before;
      if (variant === "floating") scroller.style.removeProperty("--timer-tray");
    };
  }, [shown, rows, ringing, variant]);
  if (!context || !shown) return null;
  const { timers, now, pause, resume, remove, keepRinging } = context;
  return (
    <section
      ref={trayRef}
      aria-label="Timers"
      data-testid="timer-tray"
      className={cn(
        "flex flex-col gap-1.5 print:hidden",
        variant === "floating" &&
          "fixed inset-x-4 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-40 sm:inset-x-auto sm:right-4 sm:bottom-4 sm:w-80",
        /* Over an open dialog too, unless that one shows the timers. */
        variant === "floating" &&
          ringing &&
          !context.hosted &&
          "pointer-events-auto z-[60]",
        className,
      )}
    >
      {timers.map((timer) => {
        const done = timer.status === "done";
        const running = timer.status === "running";
        const elsewhere =
          timer.page && timer.page !== pathname ? timer.recipe : undefined;
        if (timer.ringing) {
          return (
            <RingingRow
              key={timer.id}
              timer={timer}
              now={now}
              elsewhere={elsewhere}
              onStop={() => remove(timer.id)}
              onOnce={() => keepRinging(false)}
            />
          );
        }
        return (
          <div
            key={timer.id}
            data-testid="timer-row"
            data-timer-status={timer.status}
            className={cn(
              "grid grid-cols-[1.25rem_minmax(0,1fr)_auto_auto] items-center gap-2 rounded-lg border py-1 pl-3 pr-1 shadow-sm",
              running || done
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-card-foreground",
            )}
          >
            {done ? (
              <Check aria-hidden="true" className="size-5" />
            ) : (
              <TimerIcon
                aria-hidden="true"
                className={cn("size-5", !running && "text-primary")}
              />
            )}
            <p className="min-w-0 text-sm leading-tight">
              <span className="block truncate">{timer.label}</span>
              {elsewhere && timer.page && (
                <Link
                  href={`${timer.page}?cook=1`}
                  className="block truncate rounded-sm py-1 text-xs underline outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                  {elsewhere}
                </Link>
              )}
              {done && !keeps && (
                <button
                  type="button"
                  onClick={() => keepRinging(true)}
                  className="block min-h-6 rounded-sm text-left text-xs underline outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                  Keep ringing next time
                </button>
              )}
            </p>
            <span
              role="timer"
              aria-label={`${timer.label}: ${done ? "done" : `${formatCountdown(remainingMs(timer, now))} left`}`}
              className="font-mono text-xl font-semibold tabular-nums"
            >
              {done ? "Done" : formatCountdown(remainingMs(timer, now))}
            </span>
            <div className="flex flex-row">
              {!done && (
                <button
                  type="button"
                  onClick={() => (running ? pause(timer.id) : resume(timer.id))}
                  aria-label={`${running ? "Pause" : "Resume"} ${timer.label}`}
                  className="inline-flex size-10 items-center justify-center rounded-md outline-none hover:bg-current/10 focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                  {running ? (
                    <Pause aria-hidden="true" className="size-4" />
                  ) : (
                    <Play aria-hidden="true" className="size-4" />
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={() => remove(timer.id)}
                aria-label={`${done ? "Clear" : "Cancel"} ${timer.label}`}
                className="inline-flex size-10 items-center justify-center rounded-md outline-none hover:bg-current/10 focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                <X aria-hidden="true" className="size-4" />
              </button>
            </div>
          </div>
        );
      })}
    </section>
  );
}

/**
 * A timer whose alarm is going: large, with one big Stop, which takes the
 * timer out as Clear does. "Ring once from now on" quiets every one and
 * turns this device down.
 */
function RingingRow({
  timer,
  now,
  elsewhere,
  onStop,
  onOnce,
}: {
  timer: KitchenTimer;
  now: number;
  /** The recipe's name, when it isn't the page on screen. */
  elsewhere?: string;
  onStop: () => void;
  onOnce: () => void;
}) {
  const minutes = Math.floor((now - (timer.since ?? now)) / 60_000);
  return (
    <div
      data-testid="timer-row"
      data-timer-status={timer.status}
      data-timer-ringing=""
      className="relative flex flex-col gap-3 rounded-xl border border-primary bg-primary p-4 text-primary-foreground shadow-lg"
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -inset-1 rounded-2xl border-4 border-primary motion-safe:animate-pulse"
      />
      <div className="flex items-start gap-3">
        <BellRing
          aria-hidden="true"
          className="mt-1 size-7 shrink-0 motion-safe:animate-bounce"
        />
        <div className="min-w-0 flex-1">
          <p className="text-lg leading-tight font-semibold">{timer.label}</p>
          {elsewhere && timer.page && (
            <Link
              href={`${timer.page}?cook=1`}
              className="block truncate rounded-sm py-1 text-sm underline outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              {elsewhere}
            </Link>
          )}
          {minutes > 0 && <p className="text-sm">{minutes} min ago</p>}
        </div>
        <span
          role="timer"
          aria-label={`${timer.label}: done`}
          className="font-mono text-xl font-semibold"
        >
          Done
        </span>
      </div>
      <button
        type="button"
        onClick={onStop}
        aria-label={`Stop ${timer.label}`}
        className="min-h-14 rounded-lg bg-primary-foreground text-xl font-bold text-primary outline-none hover:opacity-90 focus-visible:ring-[3px] focus-visible:ring-ring"
      >
        Stop
      </button>
      <button
        type="button"
        onClick={onOnce}
        className="min-h-6 self-center rounded-sm px-2 text-sm underline outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        Ring once from now on
      </button>
    </div>
  );
}
