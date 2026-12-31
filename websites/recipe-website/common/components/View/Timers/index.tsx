"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { RuleType, type MarkdownToJSX } from "markdown-to-jsx/react";
import {
  AlarmClockPlus,
  BellRing,
  Check,
  Pause,
  Play,
  TimerIcon,
  X,
} from "lucide-react";
import StyledMarkdown from "@discontent/component-library/components/Markdown";
import { cn } from "@discontent/component-library/lib/utils";
import {
  alertTimer,
  anyRinging,
  anyRunning,
  extendTimer,
  finishDue,
  heardTimers,
  keptTimers,
  lostTimers,
  ownTimer,
  pauseTimer,
  quietOverdue,
  quietTimers,
  remainingMs,
  removeTimer,
  resumeTimer,
  sharedTimers,
  startTimer,
  stepTimerId,
  timerKey,
  timerOnPage,
  timerRun,
  type HeardTimer,
  type KitchenTimer,
  type KitchenTimerStart,
  type TimerAlert,
} from "../../../util/kitchenTimers";
import {
  durationWords,
  findStepTimes,
  formatCountdown,
} from "../../../util/timeText";
import { joinSplitNumbers } from "../../../util/writtenNumbers";
import type { TimerShareHost } from "../../../util/kitchenLink";
import { usePageKeeper } from "../../../context/PageKeeper";
import { appState } from "../../../state/appState";
import { CookingStrip, useCookingDishes } from "../../CookingNow";
import { ElsewhereOffer, useElsewhereOffer } from "../../CookingNow/Elsewhere";
import {
  cookHref,
  dishPage,
  dishTimer,
  leadDish,
} from "../../CookingNow/cookingNow";
import { useScreenWakeLock } from "../WakeLock";
import { createTimerAlarm, type TimerAlarm } from "./alarm";
import { NewTimer } from "./NewTimer";
import {
  SmallWindow,
  useSmallWindow,
  type SmallWindowState,
} from "./SmallWindow";
import {
  keepsRinging,
  setKeepsRinging,
  useKeepsRinging,
} from "./ringPreference";
import { createTimerKeeper, type TimerKeeper } from "./timerKeeper";

/**
 * Kitchen timers in step text (42c2, canvas C's timer buttons).
 *
 * `TimersProvider` sits around the whole recipe view, so a timer started on
 * the page is the same timer in the cook view, and it outlives the cook view
 * opening and closing, scrolling, and the scaler. In both apps the timers
 * are not the page's at all (70c, 70f): `KitchenTimers`, above every page,
 * holds them, so they run on wherever the reader goes, its tray in sight,
 * and the device keeps them (`timerKeeper.ts`), so a closed or reloaded window
 * loses none; `TimersProvider` then only says which recipe a timer is started
 * from. There a timer can also be for
 * anything, named by the cook (`NewTimer.tsx`). State is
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
 * pause, cancel and clear. `finished` is not a stop: the push was due at the
 * same moment, and the service worker asks the page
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
  /** One ended on the page, as it was while it ran. */
  finished?(timer: KitchenTimer): void;
  /**
   * A provider's timers, readable while it is mounted: the service worker
   * asks whether a timer still rings here. `heard` tells the provider of one
   * answered on its notification: quiet here too, with `gone` ("Stop") taken
   * out, and with `next` ("+5 min") running on. The editor has been told by
   * then, so neither comes back as `started` or `stopped`. `alerted` says
   * whether the editor took a run of a timer (`KitchenTimer.alert`). Answers
   * the detach.
   */
  attach(
    timers: () => readonly KitchenTimer[],
    heard: (heard: HeardTimer) => void,
    alerted?: (id: string, run: string, alert?: TimerAlert) => void,
  ): () => void;
}

export const TimerEventsContext = createContext<TimerEvents | undefined>(
  undefined,
);

/**
 * The timers of the person's other screens (`util/kitchenLink.ts`), for the
 * host above every page alone. It is told of each change here, and tells of
 * theirs. Absent (the public site, a guest), each screen has its own.
 */
export interface TimerShare {
  attach(host: TimerShareHost): () => void;
  timersChanged(): void;
  /** The app's session is about to put these back. */
  restored(ids: readonly string[]): void;
}

export const TimerShareContext = createContext<TimerShare | undefined>(
  undefined,
);

interface TimersValue {
  /** Ids are `timerKey`s: a step's own, with its page where one is known. */
  timers: readonly KitchenTimer[];
  now: number;
  start: (timer: KitchenTimerStart) => void;
  pause: (id: string) => void;
  resume: (id: string) => void;
  /** Take out one that is done: Clear, and an alarm's Stop. */
  remove: (id: string) => void;
  /** Take out one still going or paused, with Undo for a while. */
  cancel: (id: string) => void;
  /** The ones cancelled a moment ago, as they were. */
  cancelled: readonly KitchenTimer[];
  /** Undo a cancel: it ends when it would have. */
  putBack: (id: string) => void;
  /** Its Undo is under the pointer or a keyboard's focus, so it waits. */
  holdUndo: (id: string, held: boolean) => void;
  /** Minutes more, on a timer going, paused or done. */
  extend: (id: string, minutes: number) => void;
  /** Asks for a timer of the cook's own; only above every page. */
  newTimer?: () => void;
  /** The window that stays on top, above every page alone (`SmallWindow`). */
  small?: SmallWindowState;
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
/** 70c: the timers above every page; absent, a page has its own. */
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
 * were started on, and its window: a closed one's are still counting (or done)
 * when the app or a tab is next opened.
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
  const elsewhere = useContext(TimerShareContext);
  const share = everywhere ? elsewhere : undefined;
  const [timers, setTimers] = useState<readonly KitchenTimer[]>([]);
  const [cancelled, setCancelled] = useState<readonly KitchenTimer[]>([]);
  const [heldUndo, setHeldUndo] = useState<string>();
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
  /* Every change goes through here and starts from the last one, drawn yet or
     not: a timer started just as another ends is there when that is marked. */
  const change = useCallback(
    (
      to: (current: readonly KitchenTimer[]) => readonly KitchenTimer[],
    ): void => {
      const next = to(timersRef.current);
      if (next === timersRef.current) return;
      timersRef.current = next;
      setTimers(next);
    },
    [],
  );
  const check = useCallback(() => {
    const at = Date.now();
    setNow(at);
    const before = timersRef.current;
    const { timers: due, finished } = finishDue(before, at, keepsRinging());
    const next = quietOverdue(due, at);
    if (next === before) return;
    change(() => next);
    if (finished.length > 0) ring(finished, anyRinging(next));
    for (const { id } of finished) {
      const timer = before.find((one) => one.id === id);
      if (timer) events?.finished?.(timer);
    }
  }, [change, ring, events]);

  const ringing = anyRinging(timers);
  const going = anyRunning(timers) || ringing;
  const small = useSmallWindow(timers.length + cancelled.length > 0);
  const smallWindow = small.window;
  useEffect(() => {
    if (!going) return;
    /*
     * Twice a second so the countdown never skips a visible second. On the
     * small window's own clock while it is open: the page behind other work
     * is hidden, and a hidden page's clock slows to once a minute.
     */
    const clock = smallWindow ?? window;
    const interval = clock.setInterval(check, 500);
    /* A tab coming back from the background catches up at once. */
    const onVisible = () => {
      if (document.visibilityState === "visible") check();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clock.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [going, check, smallWindow]);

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
  const restore = useCallback(
    (kept: unknown) => {
      const here = timersRef.current;
      const more = keptTimers(kept, Date.now()).filter(
        ({ id }) => !here.some((timer) => timer.id === id),
      );
      if (more.length === 0) return;
      share?.restored(more.map(({ id }) => id));
      change((current) => [...current, ...more]);
      setRestores((count) => count + 1);
      /* One that ended meanwhile says so now. */
      check();
    },
    [change, check, share],
  );

  /* This device keeps them. A page's own host keeps nothing. */
  const keeper = useRef<TimerKeeper | null>(null);
  const bringBack = useEffectEvent(restore);
  useEffect(() => {
    if (!everywhere) return;
    const state = appState();
    const mine = createTimerKeeper(state, (back) => {
      bringBack(back);
      mine.keep(timersRef.current);
    });
    keeper.current = mine;
    mine.keep(timersRef.current);
    const look = () => {
      if (document.visibilityState === "visible") mine.look();
      else mine.rest();
    };
    /* Once effects have settled: StrictMode's first try is taken down again. */
    queueMicrotask(() => keeper.current === mine && look());
    document.addEventListener("visibilitychange", look);
    window.addEventListener("focus", look);
    /* Signed out, or somebody else signed in, in any window (D8). */
    const stopPerson = state.onPerson(() => {
      const gone = mine.gone();
      if (gone.length > 0) {
        change((current) => current.filter(({ id }) => !gone.includes(id)));
      }
      setCancelled((current) => (current.length > 0 ? [] : current));
    });
    return () => {
      keeper.current = null;
      stopPerson();
      document.removeEventListener("visibilitychange", look);
      window.removeEventListener("focus", look);
      mine.stop();
    };
  }, [everywhere, change]);
  useEffect(() => keeper.current?.keep(timers), [timers]);

  /* The ones a version before this kept with the app's session. */
  const session = usePageKeeper()?.window;
  useEffect(() => {
    if (!everywhere || !session) return;
    let gone = false;
    queueMicrotask(() => {
      const kept = gone ? undefined : session.read("timers");
      if (kept === undefined) return;
      session.write("timers", undefined);
      bringBack(kept);
    });
    return () => {
      gone = true;
    };
  }, [everywhere, session]);

  /* 69n: the push side can ask what still rings here while mounted, and
     says which was answered on its notification. */
  const heard = useCallback(
    (one: HeardTimer) => {
      change((current) => heardTimers(current, one));
      /* Running on: its countdown reads from now, not from its old end. */
      if (one.next !== undefined) setNow(Date.now());
    },
    [change],
  );
  const alerted = useCallback(
    (id: string, run: string, alert?: TimerAlert) => {
      const before = timersRef.current;
      const after = alertTimer(before, id, run, alert);
      if (after === before) return;
      change(() => after);
      if (alert === "lost") {
        setAnnouncement(lostWords(after.filter((timer) => timer.id === id)));
      }
    },
    [change],
  );
  useEffect(
    () => events?.attach(() => timersRef.current, heard, alerted),
    [events, heard, alerted, restores],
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

  /* What another screen of the cook's did with them. */
  useEffect(
    () =>
      share?.attach({
        timers: () => timersRef.current,
        apply(changes) {
          const at = Date.now();
          setNow(at);
          for (const { id, timer } of changes) {
            /* Gone or paused there: its alert and its notification go here. */
            if (timer?.status !== "running") stopped(id);
          }
          change((current) => sharedTimers(current, changes));
          const taken = changes.flatMap(({ timer }) => timer ?? []);
          setCancelled((current) =>
            current.filter(({ id }) => !taken.some((one) => one.id === id)),
          );
          for (const timer of taken) {
            if (timer.status === "running" && timer.endsAt !== undefined) {
              tell(timer, timer.endsAt);
            }
          }
          /* The tap that carried on here lets them sound. */
          if (taken.length > 0 && navigator.userActivation?.isActive) {
            primeAudio();
          }
        },
      }),
    [change, share, stopped, tell, primeAudio],
  );
  useEffect(() => share?.timersChanged(), [share, timers]);

  const forget = useCallback(
    (id: string) =>
      setCancelled((current) => current.filter((timer) => timer.id !== id)),
    [],
  );

  const holdUndo = useCallback(
    (id: string, held: boolean) =>
      setHeldUndo((now) => (held ? id : now === id ? undefined : now)),
    [],
  );

  const value = useMemo<TimersValue>(
    () => ({
      timers,
      now,
      cancelled,
      holdUndo,
      start: (timer) => {
        primeAudio();
        const at = Date.now();
        setNow(at);
        change((current) => startTimer(current, timer, at));
        forget(timer.id);
        setAnnouncement(`Timer started: ${timer.label}`);
        tell({ ...timer, status: "running" }, at + timer.seconds * 1000);
      },
      pause: (id) => {
        const at = Date.now();
        setNow(at);
        stopped(id);
        change((current) => pauseTimer(current, id, at));
      },
      resume: (id) => {
        primeAudio();
        const at = Date.now();
        setNow(at);
        const paused = timersRef.current.find(
          (timer) => timer.id === id && timer.status === "paused",
        );
        change((current) => resumeTimer(current, id, at));
        if (paused) tell(paused, at + (paused.remainingMs ?? 0));
      },
      remove: (id) => {
        stopped(id);
        change((current) => removeTimer(current, id));
      },
      cancel: (id) => {
        const timer = timersRef.current.find((one) => one.id === id);
        if (!timer) return;
        stopped(id);
        change((current) => removeTimer(current, id));
        setCancelled((current) => [...removeTimer(current, id), timer]);
        setHeldUndo(undefined);
        setAnnouncement(`Timer cancelled: ${timer.label}`);
      },
      putBack: (id) => {
        const timer = cancelled.find((one) => one.id === id);
        if (!timer) return;
        primeAudio();
        const at = Date.now();
        /* The editor let its alert go, so it is asked again. */
        const back = { ...timer, alert: undefined };
        setNow(at);
        forget(id);
        change((current) => [...removeTimer(current, id), back]);
        setAnnouncement(`Timer back: ${timer.label}`);
        /* One whose end went by meanwhile rings here, at the next check. */
        if (back.endsAt !== undefined && back.endsAt > at) {
          tell(back, back.endsAt);
        }
      },
      extend: (id, minutes) => {
        primeAudio();
        const at = Date.now();
        const ms = minutes * 60_000;
        const before = timersRef.current.find((timer) => timer.id === id);
        if (!before) return;
        setNow(at);
        /* The alert for the end it had, and its notification, go first. */
        if (before.status === "done") stopped(id);
        change((current) => extendTimer(current, id, ms, at));
        setAnnouncement(`${durationWords(minutes * 60)} more: ${before.label}`);
        const [after] = extendTimer([before], id, ms, at);
        if (after.endsAt !== undefined) tell(after, after.endsAt);
      },
      keepRinging: (keep) => {
        setKeepsRinging(keep);
        for (const timer of timersRef.current) {
          if (timer.status === "running" && timer.endsAt !== undefined) {
            tell(timer, timer.endsAt);
          } else if (timer.ringing && !keep) stopped(timer.id);
        }
        if (!keep) change((current) => quietTimers(current));
      },
      announcement,
      host,
      hosted: hosts > 0,
    }),
    [
      timers,
      now,
      cancelled,
      change,
      forget,
      holdUndo,
      primeAudio,
      announcement,
      host,
      hosts,
      stopped,
      tell,
    ],
  );

  const [asking, setAsking] = useState(false);
  const above = useMemo<TimersValue>(
    () =>
      everywhere ? { ...value, newTimer: () => setAsking(true), small } : value,
    [everywhere, value, small],
  );

  const Context = everywhere ? KitchenContext : TimersContext;
  return (
    <Context.Provider value={above}>
      {children}
      {cancelled.map(({ id }) => (
        <UndoClock key={id} id={id} held={heldUndo === id} onGone={forget} />
      ))}
      {everywhere && (
        <TimersContext.Provider value={above}>
          <Tray variant="floating" strip />
          <SmallWindow into={small.window} setSlot={small.setSlot}>
            <SmallTimers />
          </SmallWindow>
          <NewTimer
            open={asking}
            onOpenChange={setAsking}
            onStart={(name, minutes) =>
              value.start(ownTimer(name, minutes, Date.now()))
            }
          />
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
      /*
       * The button is the touch area, 44px tall for a finger, over the words
       * above and below; what is drawn is the chip in it, which is over every
       * other timer's touch area (`isolate` in `StepText`).
       */
      className="group/timer touch-tall mx-0.5 inline-flex items-baseline align-baseline outline-none"
    >
      <span
        className={cn(
          "inline-flex min-h-6 items-baseline gap-1 rounded-md px-1.5 py-0.5 font-mono text-[0.92em] font-semibold tabular-nums transition-colors print:bg-transparent print:p-0 print:font-normal pointer-coarse:relative pointer-coarse:z-[1]",
          "group-focus-visible/timer:ring-[3px] group-focus-visible/timer:ring-ring",
          status === "idle" &&
            "bg-accent text-accent-foreground group-hover/timer:bg-accent/80",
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
      </span>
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
    /* A link by a timer keeps its own taps, over the timer's touch area. */
    <span className="pointer-coarse:isolate pointer-coarse:[&_a]:relative pointer-coarse:[&_a]:z-[1]">
      <StyledMarkdown
        components={components}
        renderRule={timerRenderRule(step, timerKey)}
      >
        {joinSplitNumbers(text)}
      </StyledMarkdown>
    </span>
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

/** That only the open app will ring these. */
function lostWords(timers: readonly KitchenTimer[]): string {
  return `Keep the app open to hear ${timers.map(({ label }) => label).join(", ")}: the editor couldn’t set ${timers.length === 1 ? "its alert" : "their alerts"}.`;
}

/**
 * The running timers, in a small tray (canvas C): the step and words, the
 * countdown, pause or resume, cancel, and more minutes behind the clock at
 * its start; a finished timer rings on a large
 * row with Stop, and one gone quiet says "Done" and offers to clear. `floating` pins it to the viewport's bottom corner on the
 * page, above the phone's tab bar, so it stays in sight while the reader
 * scrolls; `inline` is the cook view's, at the top of its screen. In both
 * apps the floating one is `KitchenTimers`', over every page, and a
 * recipe's own is not drawn. A timer from another recipe names it. That one
 * also ends with the strip of what is on the go in the cook view
 * (`CookingNow`), which shows one running timer in place of its row.
 */
export function TimerTray(props: {
  variant: "floating" | "inline";
  className?: string;
  /** Running timers shown elsewhere in the view already. */
  without?: ReadonlySet<string>;
}) {
  const kitchen = useContext(KitchenContext);
  if (kitchen && props.variant === "floating") return null;
  return <Tray {...props} />;
}

function Tray({
  variant,
  className,
  without,
  strip = false,
}: {
  variant: "floating" | "inline";
  className?: string;
  without?: ReadonlySet<string>;
  /** With what is on the go in the cook view, on every page but its own. */
  strip?: boolean;
}) {
  const context = useTimers();
  const dishes = useCookingDishes();
  const pathname = usePathname();
  const trayRef = useRef<HTMLDivElement>(null);
  const away = strip
    ? dishes.filter((dish) => dishPage(dish) !== pathname)
    : [];
  const all = context?.timers ?? [];
  const now = context?.now ?? 0;
  /* Going on another of the cook's screens; a cook view has its own. */
  const offered = Boolean(useElsewhereOffer()) && strip && !context?.hosted;
  const lead = leadDish(away, all, now);
  const leadTimer = lead && dishTimer(lead, all, now);
  const onStrip = leadTimer?.status === "running" ? leadTimer : undefined;
  const timers = all.filter(
    ({ id, status }) =>
      status !== "running" || (id !== onStrip?.id && !without?.has(id)),
  );
  /* Said wherever they are shown: the strip and the cook view's own steps too. */
  const lost = lostTimers(all);
  /* Under an open cook view, that one's tray has the Undo. */
  const cancelled =
    context && (variant === "inline") === context.hosted
      ? context.cancelled
      : [];
  const shown = Boolean(
    context &&
    (timers.length > 0 ||
      cancelled.length > 0 ||
      lead ||
      offered ||
      lost.length > 0),
  );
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
    const room = () => {
      scroller.style[side] = `${tray.offsetHeight + 16}px`;
      /* 70c: what else sits at the foot of a phone's page goes above it. */
      if (variant === "floating") {
        scroller.style.setProperty(
          "--timer-tray",
          `${tray.offsetHeight + 8}px`,
        );
      }
    };
    room();
    /* A row opened or gone, one ringing, the strip come or gone. */
    const sizes =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(room);
    sizes?.observe(tray);
    return () => {
      sizes?.disconnect();
      scroller.style[side] = before;
      if (variant === "floating") scroller.style.removeProperty("--timer-tray");
    };
  }, [shown, variant]);
  if (!context || !shown) return null;
  return (
    <div
      ref={trayRef}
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
      {offered && <ElsewhereOffer />}
      {lost.length > 0 && (
        <p
          data-testid="timer-lost"
          className="rounded-lg border border-border bg-card px-3 py-2 text-sm text-card-foreground shadow-sm"
        >
          {lostWords(lost)}
        </p>
      )}
      <TimerRows context={context} timers={timers} cancelled={cancelled} />
      {lead && (
        <CookingStrip
          dish={lead}
          more={away.length - 1}
          timer={onStrip}
          now={now}
        />
      )}
    </div>
  );
}

/** The rows, each with what its buttons do, and those just cancelled. */
function TimerRows({
  context,
  timers,
  cancelled,
  links = true,
}: {
  context: TimersValue;
  timers: readonly KitchenTimer[];
  cancelled: readonly KitchenTimer[];
  /** A timer from another recipe leads to it; the small window opens none. */
  links?: boolean;
}) {
  const { now, pause, resume, remove, cancel, putBack, holdUndo, extend } =
    context;
  const keeps = useKeepsRinging();
  const pathname = usePathname();
  /* The timer whose button was just pressed here and went with its row: the
     row that comes in its place takes the focus, once. */
  const pressedRef = useRef<string>(undefined);
  return (
    <>
      {timers.length > 0 && (
        <section
          aria-label="Timers"
          data-testid="timer-tray"
          className="flex flex-col gap-1.5"
        >
          {timers.map((timer) => {
            const row = {
              timer,
              now,
              elsewhere:
                timer.page && (!links || timer.page !== pathname)
                  ? timer.recipe
                  : undefined,
              links,
              onExtend: (minutes: number) => extend(timer.id, minutes),
            };
            return timer.ringing ? (
              <RingingRow
                key={timer.id}
                {...row}
                onStop={() => remove(timer.id)}
                onOnce={() => context.keepRinging(false)}
              />
            ) : (
              <TimerRow
                key={timer.id}
                {...row}
                pressedRef={pressedRef}
                onPause={() => pause(timer.id)}
                onResume={() => resume(timer.id)}
                onRemove={() => {
                  if (timer.status === "done") return remove(timer.id);
                  pressedRef.current = timer.id;
                  cancel(timer.id);
                }}
                onKeepRinging={
                  keeps ? undefined : () => context.keepRinging(true)
                }
              />
            );
          })}
        </section>
      )}
      {cancelled.map((timer) => (
        <CancelledRow
          key={timer.id}
          timer={timer}
          pressedRef={pressedRef}
          onUndo={(id) => {
            pressedRef.current = id;
            putBack(id);
          }}
          onHold={holdUndo}
        />
      ))}
    </>
  );
}

/** How long a cancelled timer can be had back. */
const UNDO_MS = 10_000;

/** One clock for each, however many places show its Undo. */
function UndoClock({
  id,
  held,
  onGone,
}: {
  id: string;
  held: boolean;
  onGone: (id: string) => void;
}) {
  useEffect(() => {
    if (held) return;
    const timeout = setTimeout(() => onGone(id), UNDO_MS);
    return () => clearTimeout(timeout);
  }, [held, id, onGone]);
  return null;
}

type Pressed = RefObject<string | undefined>;

/** Focus for a row that comes in where the pressed one was, as it comes in. */
function useTakeFocus(id: string, pressedRef: Pressed) {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (pressedRef.current !== id) return;
    pressedRef.current = undefined;
    button.current?.focus();
  }, [id, pressedRef]);
  return button;
}

/**
 * "Cancelled Step 4 · 50 minutes. Undo", for ten seconds, and for as long as
 * the pointer or a keyboard's focus is on it (WCAG 2.2.1). A finger's tap
 * leaves focus here too, unseen, and doesn't hold it.
 */
function CancelledRow({
  timer: { id, label },
  pressedRef,
  onUndo,
  onHold,
}: {
  timer: KitchenTimer;
  pressedRef: Pressed;
  onUndo: (id: string) => void;
  onHold: (id: string, held: boolean) => void;
}) {
  const undoRef = useTakeFocus(id, pressedRef);
  const [over, setOver] = useState(false);
  const [focused, setFocused] = useState(false);
  const held = over || focused;
  useEffect(() => {
    if (!held) return;
    onHold(id, true);
    return () => onHold(id, false);
  }, [held, id, onHold]);
  return (
    <div
      data-testid="timer-cancelled"
      onPointerEnter={(event) => setOver(event.pointerType === "mouse")}
      onPointerLeave={() => setOver(false)}
      className="flex items-center gap-2 rounded-lg border border-border bg-card py-1 pr-1 pl-3 text-sm text-card-foreground shadow-sm"
    >
      <p className="min-w-0 flex-1 truncate">Cancelled {label}</p>
      <button
        ref={undoRef}
        type="button"
        onClick={() => onUndo(id)}
        onFocus={(event) =>
          setFocused(event.currentTarget.matches(":focus-visible"))
        }
        onBlur={() => setFocused(false)}
        aria-label={`Undo, ${label}`}
        className="min-h-11 shrink-0 rounded-md px-4 font-semibold text-primary underline outline-none hover:bg-accent hover:text-accent-foreground focus-visible:ring-[3px] focus-visible:ring-ring"
      >
        Undo
      </button>
    </div>
  );
}

/** What the small window shows under the step (`SmallWindow`). */
function SmallTimers() {
  const context = useTimers();
  if (!context) return null;
  const { timers, cancelled, announcement } = context;
  return (
    <>
      <TimerRows
        context={context}
        timers={timers}
        cancelled={cancelled}
        links={false}
      />
      {timers.length + cancelled.length === 0 && (
        <p className="text-sm text-muted-foreground">No timers running.</p>
      )}
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </>
  );
}

interface RowProps {
  timer: KitchenTimer;
  now: number;
  /** The recipe's name, when it isn't the page on screen. */
  elsewhere?: string;
  /** …and leads there. */
  links: boolean;
  onExtend: (minutes: number) => void;
}

/** The recipe a timer is from, where it isn't on the page on screen. */
function Elsewhere({
  timer,
  elsewhere,
  links,
  className,
}: Pick<RowProps, "timer" | "elsewhere" | "links"> & { className: string }) {
  if (!elsewhere || !timer.page) return null;
  if (!links) {
    return <span className={cn("block truncate", className)}>{elsewhere}</span>;
  }
  return (
    <Link
      href={cookHref(timer.page)}
      className={cn(
        "block truncate rounded-sm py-1 underline outline-none focus-visible:ring-[3px] focus-visible:ring-ring",
        className,
      )}
    >
      {elsewhere}
    </Link>
  );
}

/** What a timer can be given more of, in minutes. */
const MORE_MINUTES = [1, 5];

function MoreMinutes({
  timer,
  onExtend,
  className,
}: Pick<RowProps, "timer" | "onExtend"> & { className: string }) {
  return MORE_MINUTES.map((minutes) => (
    <button
      key={minutes}
      type="button"
      onClick={() => onExtend(minutes)}
      aria-label={`+${minutes} min, ${timer.label}`}
      className={cn(
        "rounded-lg border border-current/60 font-semibold whitespace-nowrap outline-none hover:bg-current/10 focus-visible:ring-[3px] focus-visible:ring-ring",
        className,
      )}
    >
      +{minutes} min
    </button>
  ));
}

function TimerRow({
  timer,
  now,
  elsewhere,
  links,
  pressedRef,
  onExtend,
  onPause,
  onResume,
  onRemove,
  onKeepRinging,
}: RowProps & {
  pressedRef: Pressed;
  onPause: () => void;
  onResume: () => void;
  onRemove: () => void;
  /** On a device that rings once: from now on, until stopped. */
  onKeepRinging?: () => void;
}) {
  const [adding, setAdding] = useState(false);
  const addId = useId();
  const removeRef = useTakeFocus(timer.id, pressedRef);
  const done = timer.status === "done";
  const running = timer.status === "running";
  const iconButton =
    "touch-tall inline-flex size-10 items-center justify-center rounded-md outline-none hover:bg-current/10 focus-visible:ring-[3px] focus-visible:ring-ring";
  return (
    <div
      data-testid="timer-row"
      data-timer-status={timer.status}
      className={cn(
        "grid grid-cols-[2.5rem_minmax(0,1fr)_auto_auto] items-center gap-x-1.5 rounded-lg border px-1 py-1 shadow-sm",
        running || done
          ? "border-primary bg-primary text-primary-foreground"
          : "border-border bg-card text-card-foreground",
      )}
    >
      <button
        type="button"
        onClick={() => setAdding((open) => !open)}
        aria-label={`Add time to ${timer.label}`}
        aria-expanded={adding}
        aria-controls={adding ? addId : undefined}
        className={iconButton}
      >
        <AlarmClockPlus
          aria-hidden="true"
          className={cn("size-5", !running && !done && "text-primary")}
        />
      </button>
      <p className="min-w-0 text-sm leading-tight">
        <span className="block truncate">{timer.label}</span>
        <Elsewhere
          timer={timer}
          elsewhere={elsewhere}
          links={links}
          className="text-xs"
        />
        {done && onKeepRinging && (
          <button
            type="button"
            onClick={onKeepRinging}
            className="block min-h-6 rounded-sm text-left text-xs underline outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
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
      {/* Apart: Pause's neighbour takes the timer out. */}
      <div className="flex flex-row gap-2">
        {!done && (
          <button
            type="button"
            onClick={running ? onPause : onResume}
            aria-label={`${running ? "Pause" : "Resume"} ${timer.label}`}
            className={iconButton}
          >
            {running ? (
              <Pause aria-hidden="true" className="size-4" />
            ) : (
              <Play aria-hidden="true" className="size-4" />
            )}
          </button>
        )}
        <button
          ref={removeRef}
          type="button"
          onClick={onRemove}
          aria-label={`${done ? "Clear" : "Cancel"} ${timer.label}`}
          className={iconButton}
        >
          <X aria-hidden="true" className="size-4" />
        </button>
      </div>
      {adding && (
        <div id={addId} className="col-span-full flex gap-1.5 p-1">
          <MoreMinutes
            timer={timer}
            onExtend={onExtend}
            className="min-h-11 flex-1 text-base"
          />
        </div>
      )}
    </div>
  );
}

/**
 * A timer whose alarm is going: large, with one big Stop, which takes the
 * timer out as Clear does, and a minute or five more when it isn't done yet.
 * "Ring once from now on" quiets every one and
 * turns this device down.
 */
function RingingRow({
  timer,
  now,
  elsewhere,
  links,
  onExtend,
  onStop,
  onOnce,
}: RowProps & {
  onStop: () => void;
  onOnce: () => void;
}) {
  const ago = Math.max(0, now - (timer.since ?? now));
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
          <Elsewhere
            timer={timer}
            elsewhere={elsewhere}
            links={links}
            className="text-sm"
          />
          <p
            role="timer"
            aria-label={`${timer.label}: done`}
            className="font-mono text-sm tabular-nums"
          >
            {/* Whole seconds gone by: a countdown rounds up. */}
            Done {formatCountdown(ago - (ago % 1000))} ago
          </p>
        </div>
      </div>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={onStop}
          aria-label={`Stop ${timer.label}`}
          className="min-h-14 min-w-0 flex-1 rounded-lg bg-primary-foreground text-xl font-bold text-primary outline-none hover:opacity-90 focus-visible:ring-[3px] focus-visible:ring-ring"
        >
          Stop
        </button>
        <MoreMinutes
          timer={timer}
          onExtend={onExtend}
          className="min-h-14 px-3 text-base"
        />
      </div>
      <button
        type="button"
        onClick={onOnce}
        className="min-h-6 self-center rounded-sm px-2 text-sm underline outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
      >
        Ring once from now on
      </button>
    </div>
  );
}
