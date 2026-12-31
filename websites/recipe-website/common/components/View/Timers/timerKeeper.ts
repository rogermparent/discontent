import type { AppState } from "../../../state/appState";
import { keptTimer } from "../../../state/kinds";
import type { KitchenTimer } from "../../../util/kitchenTimers";

/**
 * The timers on this device, whatever becomes of the window they were started
 * in: each is an entry of the app's stored state (`state/kinds.ts`), written
 * as it changes, in the installed app and in a browser tab alike. Outside
 * React, so it is tested with two windows at once.
 *
 * A timer belongs to one window at a time, the one that rings for it (`by`).
 * That window holds a lock while it has any; once the browser lets it go
 * (closed, reloaded, thrown out of a phone's memory), a window in view takes
 * its timers over. Without the browser's locks (an address without HTTPS), a
 * page takes over whatever it finds as it opens.
 */

const LOCK = "kitchen-timers:";
/** The next window to look must find who has a timer now, not who had. */
const SETTLE_MS = 250;
/** A window that was only reloaded has this long to take its own back. */
const RELOAD_MS = 2_000;

export interface TimerKeeper {
  /** This window's timers are now these. */
  keep(timers: readonly KitchenTimer[]): void;
  /** Take over the timers no window has: at once, or when theirs goes. */
  look(): void;
  /** Out of view: another window may take them. */
  rest(): void;
  /** This window's timers whose entry is gone: somebody signed out. */
  gone(): string[];
  stop(): void;
}

export function createTimerKeeper(
  state: AppState,
  /** Timers taken over, as another version may have written them. */
  onBack: (timers: unknown[]) => void,
  locks: Pick<LockManager, "request"> | undefined = globalThis.navigator?.locks,
): TimerKeeper {
  const me = newId();
  /** What was last written, or taken over, by timer. */
  const written = new Map<string, string>();
  const waiting = new Map<string, AbortController>();
  let release: (() => void) | undefined;
  let looked = false;
  let again: ReturnType<typeof setTimeout> | undefined;

  const hold = () => {
    if (release || !locks) return;
    const held = new Promise<void>((done) => (release = done));
    locks.request(LOCK + me, () => held).catch(() => undefined);
  };

  const claim = (by: string) => {
    const theirs = state.all(keptTimer).filter(({ value }) => value.by === by);
    if (theirs.length === 0) return;
    hold();
    for (const { about, value } of theirs) {
      state.set(keptTimer, about, { ...value, by: me });
      written.set(about, JSON.stringify(value.timer));
    }
    onBack(theirs.map(({ value }) => value.timer));
  };

  return {
    keep(timers) {
      if (timers.length > 0) hold();
      const ids = new Set(timers.map(({ id }) => id));
      for (const timer of timers) {
        const text = JSON.stringify(timer);
        if (written.get(timer.id) === text) continue;
        written.set(timer.id, text);
        state.set(keptTimer, timer.id, { by: me, timer });
      }
      for (const id of [...written.keys()]) {
        if (ids.has(id)) continue;
        written.delete(id);
        /* Started again in another window since, it is that one's. */
        const by = state.get(keptTimer, id)?.by;
        if (by === me || !locks) state.set(keptTimer, id, undefined);
      }
    },

    look() {
      if (!locks && looked) return;
      looked = true;
      const others = new Set(state.all(keptTimer).map(({ value }) => value.by));
      others.delete(me);
      for (const by of others) {
        if (!locks) {
          claim(by);
          continue;
        }
        if (waiting.has(by)) continue;
        const wait = new AbortController();
        const asked = Date.now();
        waiting.set(by, wait);
        locks
          .request(LOCK + by, { signal: wait.signal }, async () => {
            if (Date.now() - asked > SETTLE_MS) {
              clearTimeout(again);
              again = setTimeout(() => this.look(), RELOAD_MS);
              return;
            }
            claim(by);
            await new Promise((done) => setTimeout(done, SETTLE_MS));
          })
          .catch(() => undefined)
          .finally(() => {
            if (waiting.get(by) === wait) waiting.delete(by);
          });
      }
    },

    rest() {
      clearTimeout(again);
      for (const wait of waiting.values()) wait.abort();
      waiting.clear();
    },

    gone: () => [...written.keys()].filter((id) => !state.get(keptTimer, id)),

    stop() {
      this.rest();
      release?.();
      release = undefined;
    },
  };
}

function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
