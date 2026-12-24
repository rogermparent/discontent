/**
 * The kitchen timers' alarm: the sound and the buzz. `once` is the short
 * chime a timer always had; `start` goes on, a round every `ROUND_MS`,
 * louder over the first few, until `stop`.
 *
 * Audio needs a user gesture first, so the tap that starts a timer also wakes
 * the audio context (`prime`), and so does any tap or key while a timer is
 * going (an app reopened with one had none yet). A browser that still refuses,
 * or has no vibration, gets the visible alarm alone. All of it is the phone's
 * media volume: a page can't reach the alarm volume.
 */

type AudioContextClass = typeof AudioContext;

function audioContextClass(): AudioContextClass | undefined {
  if (typeof window === "undefined") return undefined;
  return (
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: AudioContextClass })
      .webkitAudioContext
  );
}

/** One beep: `gain` at its loudest, in and out softly so it never clicks. */
function beep(
  context: AudioContext,
  { at, hertz, gain, seconds, type }: Beep,
): void {
  const oscillator = context.createOscillator();
  const volume = context.createGain();
  oscillator.type = type;
  oscillator.frequency.value = hertz;
  volume.gain.setValueAtTime(0.0001, at);
  volume.gain.exponentialRampToValueAtTime(gain, at + 0.02);
  volume.gain.setValueAtTime(gain, at + seconds - 0.05);
  volume.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
  oscillator.connect(volume).connect(context.destination);
  oscillator.start(at);
  oscillator.stop(at + seconds + 0.03);
}

interface Beep {
  at: number;
  hertz: number;
  gain: number;
  seconds: number;
  type: OscillatorType;
}

/** Three short beeps, twice. */
function chime(context: AudioContext): void {
  const start = context.currentTime + 0.05;
  for (let i = 0; i < 6; i++) {
    beep(context, {
      at: start + i * 0.32 + (i >= 3 ? 0.5 : 0),
      hertz: 880,
      gain: 0.3,
      seconds: 0.22,
      type: "sine",
    });
  }
}

/** The ringing alarm's rounds: this far apart, buzzing the first part. */
export const ROUND_MS = 2_000;
const BUZZ = [500, 150, 500, 150, 400];
/**
 * Before the first round: a stop that was pressed on the notification while
 * this page slept reaches it in time, and nothing sounds.
 */
export const LEAD_MS = 250;
/** Rounds from quiet to loud. */
const RISE = [0.15, 0.25, 0.35, 0.5];

/** Four beeps, two notes: a square wave carries over a fan and running water. */
function alarmRound(context: AudioContext, round: number): void {
  const start = context.currentTime + 0.03;
  const gain = RISE[Math.min(round, RISE.length - 1)];
  for (let i = 0; i < 4; i++) {
    beep(context, {
      at: start + i * 0.3,
      hertz: i % 2 === 0 ? 988 : 1319,
      gain,
      seconds: 0.24,
      type: "square",
    });
  }
}

export interface TimerAlarm {
  /** Wake (or make) the audio context: inside a tap. */
  prime(): void;
  /** The short chime, one time. */
  once(): void;
  /** Ring until `stop`; already ringing, it goes on as it was. */
  start(): void;
  stop(): void;
  /** Stop, and let the audio context go. */
  close(): void;
}

export function createTimerAlarm(): TimerAlarm {
  let context: AudioContext | null = null;
  let lead: number | undefined;
  let interval: number | undefined;
  let round = 0;
  let waking: Promise<void> | undefined;
  /** One sound waits for the gesture, not every round meanwhile. */
  let queued = false;

  const wake = (): Promise<void> => {
    if (!context || context.state === "closed") {
      const Context = audioContextClass();
      if (!Context) return Promise.reject(new Error("no audio"));
      context = new Context();
      waking = undefined;
    }
    if (context.state === "running") return Promise.resolve();
    waking ??= context.resume().finally(() => {
      waking = undefined;
    });
    return waking;
  };
  /** Sound now, or as soon as the browser allows, unless `wanted` says no. */
  const sound = (
    play: (context: AudioContext) => void,
    wanted: () => boolean = () => true,
  ) => {
    try {
      if (queued) return;
      queued = true;
      void wake()
        .then(() => {
          if (context?.state === "running" && wanted()) play(context);
        })
        .catch(() => {})
        .finally(() => {
          queued = false;
        });
    } catch {
      /* No audio: the visible alarm stands in. */
    }
  };
  const buzz = (pattern: number | number[]) => {
    try {
      navigator.vibrate?.(pattern);
    } catch {
      /* No vibration here. */
    }
  };
  const ringing = () => lead !== undefined || interval !== undefined;
  const ring = () => {
    const now = round++;
    sound((audio) => alarmRound(audio, now), ringing);
    buzz(BUZZ);
  };
  const stop = () => {
    if (!ringing()) return;
    window.clearTimeout(lead);
    window.clearInterval(interval);
    lead = undefined;
    interval = undefined;
    buzz(0);
  };

  return {
    prime() {
      try {
        /* Asked anew, not `waking`'s: only a tap's own resume is allowed. */
        void wake().catch(() => {});
        if (context?.state === "suspended") {
          void context.resume().catch(() => {});
        }
      } catch {
        /* No audio: the visible alarm stands in. */
      }
    },
    once() {
      sound(chime);
      buzz([400, 150, 400, 150, 400]);
    },
    start() {
      if (ringing()) return;
      round = 0;
      lead = window.setTimeout(() => {
        interval = window.setInterval(ring, ROUND_MS);
        lead = undefined;
        ring();
      }, LEAD_MS);
    },
    stop,
    close() {
      stop();
      queued = false;
      void context?.close().catch(() => {});
      context = null;
    },
  };
}
