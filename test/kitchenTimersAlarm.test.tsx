import { StrictMode } from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  KitchenTimers,
  TimerButton,
  TimerEventsContext,
  TimersProvider,
  type TimerEvents,
} from "recipe-website-common/components/View/Timers";
import {
  LEAD_MS,
  ROUND_MS,
} from "recipe-website-common/components/View/Timers/alarm";
import { askNewTimer } from "recipe-website-common/components/View/Timers/askNewTimer";
import { TIMER_RING_KEY } from "recipe-website-common/components/View/Timers/ringPreference";
import {
  RING_MS,
  timerRun,
  type HeardTimer,
  type KitchenTimer,
} from "recipe-website-common/util/kitchenTimers";
import {
  PageKeeperContext,
  type Keeper,
} from "recipe-website-common/context/PageKeeper";

/*
 * A finished kitchen timer rings until it is stopped: the sound's rounds, the
 * large row with Stop, "Ring once from now on", ten minutes at most, and a
 * stop pressed on the notification. Audio is counted, not heard.
 */

let beeps: OscillatorType[];
let allowed: boolean;
const vibrate = vi.fn();

class FakeAudio {
  state: AudioContextState = allowed ? "running" : "suspended";
  currentTime = 0;
  destination = {};
  private waiting: (() => void)[] = [];
  resume() {
    if (allowed) {
      this.state = "running";
      this.waiting.splice(0).forEach((done) => done());
      return Promise.resolve();
    }
    return new Promise<void>((done) => this.waiting.push(done));
  }
  close() {
    this.state = "closed";
    return Promise.resolve();
  }
  createGain() {
    const node = {
      gain: {
        setValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
      },
      connect: (next: unknown) => next,
    };
    return node;
  }
  createOscillator() {
    const node = {
      type: "sine" as OscillatorType,
      frequency: { value: 0 },
      connect: (next: unknown) => next,
      start: () => void beeps.push(node.type),
      stop: () => undefined,
    };
    return node;
  }
}

const PAGE = "/recipe/pie";
const T0 = Date.UTC(2026, 11, 24, 12, 0, 0);

function kitchen({
  events,
  kept,
}: { events?: TimerEvents; kept?: KitchenTimer[] } = {}) {
  const held: Record<string, unknown> = kept ? { timers: kept } : {};
  const keeper: Keeper = {
    read: (name) => held[name],
    write: (name, value) => void (held[name] = value),
  };
  render(
    <StrictMode>
      <TimerEventsContext value={events}>
        <PageKeeperContext
          value={kept ? { page: keeper, window: keeper } : null}
        >
          <KitchenTimers>
            <TimersProvider page={PAGE} recipe="Pie">
              <TimerButton
                id="step-1-0"
                step={1}
                text="1 minute"
                seconds={60}
              />
              <TimerButton
                id="step-2-0"
                step={2}
                text="5 minutes"
                seconds={300}
              />
            </TimersProvider>
          </KitchenTimers>
        </PageKeeperContext>
      </TimerEventsContext>
    </StrictMode>,
  );
}

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const start = () =>
  fireEvent.click(screen.getByRole("button", { name: /^Start timer: 1/ }));
const stop = () =>
  screen.queryByRole("button", { name: "Stop Step 1 · 1 minute" });

beforeEach(() => {
  vi.useFakeTimers({ now: T0 });
  beeps = [];
  allowed = true;
  vibrate.mockClear();
  localStorage.clear();
  vi.stubGlobal("AudioContext", FakeAudio);
  Object.defineProperty(navigator, "vibrate", {
    configurable: true,
    value: vibrate,
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a finished timer", () => {
  it("rings, louder than a chime, until Stop, which takes it out", async () => {
    kitchen();
    start();
    await pass(60_000);
    expect(stop()).toBeVisible();
    await pass(LEAD_MS);
    expect(beeps).toEqual(["square", "square", "square", "square"]);
    await pass(ROUND_MS * 5);
    expect(beeps).toHaveLength(24);
    expect(vibrate).toHaveBeenCalledTimes(6);

    fireEvent.click(stop()!);
    expect(vibrate).toHaveBeenLastCalledWith(0);
    expect(screen.queryByTestId("timer-tray")).toBeNull();
    await pass(ROUND_MS * 5);
    expect(beeps).toHaveLength(24);
  });

  it("goes quiet after ten minutes, and still says Done", async () => {
    kitchen();
    start();
    await pass(60_000);
    await pass(RING_MS + 1000);
    const rung = beeps.length;
    expect(rung).toBeGreaterThan(1000);
    await pass(60_000);
    expect(beeps).toHaveLength(rung);
    expect(stop()).toBeNull();
    expect(screen.getByRole("timer")).toHaveTextContent("Done");
    expect(
      screen.getByRole("button", { name: "Clear Step 1 · 1 minute" }),
    ).toBeVisible();
  });

  it("rings once on a device turned down, from the ringing row, and back", async () => {
    kitchen();
    start();
    await pass(61_000);
    fireEvent.click(
      screen.getByRole("button", { name: "Ring once from now on" }),
    );
    expect(localStorage.getItem(TIMER_RING_KEY)).toBe("once");
    expect(stop()).toBeNull();
    beeps = [];
    await pass(10_000);
    expect(beeps).toEqual([]);

    fireEvent.click(
      screen.getByRole("button", { name: "Clear Step 1 · 1 minute" }),
    );
    start();
    await pass(70_000);
    /* The chime: six soft beeps, one time. */
    expect(beeps).toEqual(Array(6).fill("sine"));
    fireEvent.click(
      screen.getByRole("button", { name: "Keep ringing next time" }),
    );
    expect(localStorage.getItem(TIMER_RING_KEY)).toBeNull();
  });

  it("runs a minute or five more from its row, and rings again", async () => {
    kitchen();
    start();
    await pass(75_000);
    expect(screen.getByRole("timer")).toHaveTextContent("Done 0:15 ago");
    fireEvent.click(
      screen.getByRole("button", { name: "+1 min, Step 1 · 1 minute" }),
    );
    expect(stop()).toBeNull();
    expect(screen.getByRole("timer")).toHaveTextContent("1:00");
    expect(vibrate).toHaveBeenLastCalledWith(0);

    /* On a running one, behind the clock at the row's start. */
    expect(screen.queryByRole("button", { name: /^\+5 min/ })).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "Add time to Step 1 · 1 minute" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "+5 min, Step 1 · 1 minute" }),
    );
    expect(screen.getByRole("timer")).toHaveTextContent("6:00");
    expect(screen.getByTestId("timer-announcer")).toHaveTextContent(
      "5 minutes more: Step 1 · 1 minute",
    );
    await pass(6 * 60_000 - 500);
    expect(stop()).toBeNull();
    await pass(500);
    expect(stop()).toBeVisible();
  });

  it("sounds from the first tap where the browser held the sound back", async () => {
    allowed = false;
    kitchen();
    start();
    await pass(60_000);
    await pass(10_000);
    expect(beeps).toEqual([]);
    allowed = true;
    fireEvent.pointerDown(document.body);
    await pass(0);
    /* What waited sounds once, not every round missed. */
    expect(beeps).toHaveLength(4);
    await pass(ROUND_MS);
    expect(beeps).toHaveLength(8);
  });
});

describe("with notifications", () => {
  function push() {
    const started: Parameters<TimerEvents["started"]>[0][] = [];
    const stopped: unknown[][] = [];
    const heard = new Set<(heard: HeardTimer) => void>();
    const events: TimerEvents = {
      started: (timer) => void started.push(timer),
      stopped: (...args) => void stopped.push(args),
      attach: (_timers, tell) => {
        heard.add(tell);
        return () => void heard.delete(tell);
      },
    };
    const tell = (one: HeardTimer) =>
      act(async () => heard.forEach((fn) => fn(one)));
    return { events, started, stopped, tell };
  }

  it("says which run it is and that it keeps ringing, and Stop takes that run back", async () => {
    const { events, started, stopped } = push();
    kitchen({ events });
    start();
    const run = String(T0 + 60_000);
    expect(started).toMatchObject([{ id: "step-1-0", run, keepRinging: true }]);
    await pass(61_000);
    fireEvent.click(stop()!);
    expect(stopped).toEqual([["step-1-0", PAGE, run]]);
  });

  it("moves the alert to the new end when it is given more time", async () => {
    const { events, started, stopped } = push();
    kitchen({ events });
    start();
    fireEvent.click(screen.getByRole("button", { name: /^Add time/ }));
    fireEvent.click(screen.getByRole("button", { name: /^\+1 min/ }));
    /* The same timer said again takes the place of the first alert. */
    expect(started).toMatchObject([
      { id: "step-1-0", endsAt: T0 + 60_000 },
      { id: "step-1-0", endsAt: T0 + 120_000, page: PAGE, recipe: "Pie" },
    ]);
    expect(stopped).toEqual([]);

    /* Ringing: that alert and its notification go, then the new one. */
    await pass(125_000);
    fireEvent.click(screen.getByRole("button", { name: /^\+5 min/ }));
    expect(stopped).toEqual([["step-1-0", PAGE, String(T0 + 120_000)]]);
    expect(started.at(-1)).toMatchObject({ endsAt: T0 + 425_000 });

    /* Paused: none until it runs again, and then for all it has. */
    fireEvent.click(
      screen.getByRole("button", { name: "Pause Step 1 · 1 minute" }),
    );
    started.length = 0;
    fireEvent.click(screen.getByRole("button", { name: /^Add time/ }));
    fireEvent.click(screen.getByRole("button", { name: /^\+1 min/ }));
    expect(started).toEqual([]);
    fireEvent.click(
      screen.getByRole("button", { name: "Resume Step 1 · 1 minute" }),
    );
    expect(started).toMatchObject([{ endsAt: T0 + 485_000 }]);
  });

  it("goes on for five more minutes given on its notification, however late the page hears", async () => {
    const { events, started, stopped, tell } = push();
    kitchen({ events });
    start();
    await pass(61_000);
    expect(stop()).toBeVisible();
    started.length = 0;
    const id = `${PAGE}#step-1-0`;
    const run = String(T0 + 60_000);
    const next = String(T0 + 61_000 + 300_000);
    await tell({ id, run, gone: false, next });
    expect(stop()).toBeNull();
    expect(screen.getByRole("timer")).toHaveTextContent("5:00");
    beeps = [];
    /* Told again (kept, then read when the app is opened): the same end. */
    await pass(60_000);
    await tell({ id, run, gone: false, next });
    expect(screen.getByRole("timer")).toHaveTextContent("4:00");
    expect(beeps).toEqual([]);
    /* The editor has it already: nothing is sent back. */
    expect(started).toEqual([]);
    expect(stopped).toEqual([]);
    /* It rang and was given more twice while the page slept. */
    const later = String(T0 + 900_000);
    await tell({
      id,
      run: String(T0 + 700_000),
      was: [run, next],
      gone: false,
      next: later,
    });
    expect(screen.getByRole("timer")).toHaveTextContent("12:59");
    /* …or was stopped in the end. */
    await tell({ id, run: "9", was: [run, next, later], gone: true });
    expect(screen.queryByTestId("timer-tray")).toBeNull();
  });

  it("is quiet once answered on its notification: a tap leaves Done, Stop takes it out", async () => {
    const { events, tell } = push();
    kitchen({ events });
    start();
    await pass(61_000);
    const id = `${PAGE}#step-1-0`;
    const run = String(T0 + 60_000);
    /* Another run of the same timer: not this one. */
    await tell({ id, run: "1", gone: true });
    expect(stop()).toBeVisible();
    await tell({ id, run, gone: false });
    expect(stop()).toBeNull();
    expect(screen.getByRole("timer")).toHaveTextContent("Done");
    beeps = [];
    await pass(10_000);
    expect(beeps).toEqual([]);
    await tell({ id, run, gone: true });
    expect(screen.queryByTestId("timer-tray")).toBeNull();
  });

  it("never rings for one answered before the page woke to its end", async () => {
    const { events, tell } = push();
    kitchen({ events });
    start();
    await tell({
      id: `${PAGE}#step-1-0`,
      run: String(T0 + 60_000),
      gone: false,
    });
    expect(screen.getByRole("timer")).toHaveTextContent("Done");
    await pass(70_000);
    expect(stop()).toBeNull();
    expect(beeps).toEqual([]);
  });

  it("turned down while another runs, tells the editor so", async () => {
    const { events, started, stopped } = push();
    kitchen({
      events,
      kept: [
        {
          id: "/recipe/stew#step-2-0",
          page: "/recipe/stew",
          label: "Step 2 · 1 hour",
          text: "1 hour",
          seconds: 3600,
          status: "running",
          endsAt: T0 + 3_600_000,
        },
      ],
    });
    start();
    await pass(61_000);
    started.length = 0;
    fireEvent.click(
      screen.getByRole("button", { name: "Ring once from now on" }),
    );
    expect(started).toMatchObject([
      { id: "step-2-0", page: "/recipe/stew", keepRinging: false },
    ]);
    expect(stopped).toHaveLength(1);
  });
});

describe("the app opened again", () => {
  const ended = (ago: number): KitchenTimer => ({
    id: `${PAGE}#step-1-0`,
    page: PAGE,
    recipe: "Pie",
    label: "Step 1 · 1 minute",
    text: "1 minute",
    seconds: 60,
    status: "running",
    endsAt: T0 - ago,
  });

  it("rings for a timer that ended minutes ago", async () => {
    kitchen({ kept: [ended(3 * 60_000)] });
    await pass(0);
    await pass(LEAD_MS);
    expect(stop()).toBeVisible();
    expect(screen.getByRole("timer")).toHaveTextContent("Done 3:00 ago");
    expect(beeps).toHaveLength(4);
  });

  it("only chimes for one long over", async () => {
    kitchen({ kept: [ended(30 * 60_000)] });
    await pass(10_000);
    expect(stop()).toBeNull();
    expect(new Set(beeps)).toEqual(new Set(["sine"]));
  });
});

describe("two timers at once", () => {
  it("keeps the one started just as the other ends", async () => {
    kitchen();
    start();
    await pass(59_900);
    /* Both before either is drawn, as when a phone wakes to the tap. */
    act(() => {
      vi.setSystemTime(T0 + 60_000);
      screen.getByRole("button", { name: /^Start timer: 5/ }).click();
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(screen.getAllByRole("timer").map((one) => one.textContent)).toEqual([
      "Done 0:00 ago",
      "5:00",
    ]);
  });
});

describe("a timer for anything", () => {
  const button = (name: string | RegExp) =>
    screen.getByRole("button", { name });
  const open = () => act(async () => void askNewTimer());

  it("has a name and minutes, and no recipe", async () => {
    const started: Parameters<TimerEvents["started"]>[0][] = [];
    kitchen({
      events: {
        started: (timer) => void started.push(timer),
        stopped: () => undefined,
        attach: () => () => undefined,
      },
    });
    await open();
    fireEvent.change(screen.getByLabelText("What is it for?"), {
      target: { value: "  Pan   gravy " },
    });
    expect(button("15 minutes")).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(button("20 minutes"));
    fireEvent.click(button("One minute less"));
    fireEvent.click(button("Start 19 minutes"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(
      screen.getByRole("timer", { name: /^Pan gravy:/ }),
    ).toHaveTextContent("19:00");
    expect(started).toMatchObject([
      { label: "Pan gravy", page: "/", endsAt: T0 + 19 * 60_000 },
    ]);
    expect(started[0].id).toMatch(/^own-[\w-]+$/);
    expect(started[0]).not.toHaveProperty("recipe");
  });

  it("takes any minutes typed, and no name", async () => {
    kitchen();
    await open();
    fireEvent.change(screen.getByLabelText("Minutes"), {
      target: { value: "" },
    });
    expect(button(/^Pick 1 to/)).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(button(/^Pick 1 to/));
    expect(screen.queryByTestId("timer-tray")).toBeNull();
    fireEvent.change(screen.getByLabelText("Minutes"), {
      target: { value: "95" },
    });
    fireEvent.click(button("Start 1 hour 35 minutes"));
    await open();
    fireEvent.click(button("Start 15 minutes"));
    expect(
      screen.getAllByRole("timer").map((timer) => timer.textContent),
    ).toEqual(["1:35:00", "15:00"]);
  });
});

describe("timerRun", () => {
  it("is the end, running or done, and nothing while paused", () => {
    const base = { id: "a", label: "a", text: "a", seconds: 1 };
    expect(timerRun({ ...base, status: "running", endsAt: 5 })).toBe("5");
    expect(timerRun({ ...base, status: "done", since: 5 })).toBe("5");
    expect(timerRun({ ...base, status: "paused", since: 5 })).toBeUndefined();
  });
});
