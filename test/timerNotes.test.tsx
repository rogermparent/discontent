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
  TimersProvider,
} from "recipe-website-common/components/View/Timers";
import {
  RETRY_MS,
  TimerPush,
} from "../websites/recipe-website/editor/src/pwa/TimerPush";
import { TIMER_WAIT_MS } from "../websites/recipe-website/editor/src/pwa/pushClient";

/*
 * What the page has the service worker show for its timers: a note once the
 * app is left, an alert it must show itself, and "Keep the app open" when the
 * editor can't be told. `editorPushWorker.test.ts` is the worker's side.
 */
vi.mock("next/navigation", () => ({ usePathname: () => "/recipe/pie" }));

const T0 = Date.UTC(2026, 11, 25, 17, 0, 0);
const MINUTE = 60_000;
const TAG = "timer:/recipe/pie:step-1-0";
const run = String(T0 + 25 * MINUTE);

let visible: DocumentVisibilityState;
let answer: () => Promise<Response>;
let showing: { tag: string; data: unknown; close: () => void }[];
let subscribed: boolean;
const posted = vi.fn();
const call = vi.fn();
let container: EventTarget;

const note = (over = {}) => ({
  timer: "step-1-0",
  url: "/recipe/pie?cook=1",
  label: "Step 1 · 25 minutes",
  recipe: "Pie",
  run,
  keepRinging: true,
  lost: false,
  ...over,
});
const showNote = (counting: boolean) => {
  const one = {
    tag: TAG,
    data: { counting },
    close: vi.fn(() => void (showing = showing.filter((n) => n !== one))),
  };
  showing.push(one);
  return one;
};

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
async function look(state: DocumentVisibilityState) {
  visible = state;
  document.dispatchEvent(new Event("visibilitychange"));
  await pass(0);
}
const press = async (name: RegExp | string) => {
  fireEvent.click(screen.getByRole("button", { name }));
  await pass(0);
};
const calls = (method: string) =>
  call.mock.calls.filter(([, init]) => init.method === method);

beforeEach(() => {
  vi.useFakeTimers({ now: T0 });
  visible = "visible";
  subscribed = true;
  showing = [];
  posted.mockClear();
  call.mockReset();
  answer = async () => Response.json({ scheduled: true });
  call.mockImplementation(() => answer());
  vi.stubGlobal("fetch", call);
  vi.spyOn(document, "visibilityState", "get").mockImplementation(
    () => visible,
  );
  vi.stubGlobal("Notification", { permission: "granted", maxActions: 2 });
  container = Object.assign(new EventTarget(), {
    getRegistration: async () => ({
      active: { postMessage: posted },
      getNotifications: async () => [...showing],
      pushManager: {
        getSubscription: async () =>
          subscribed ? { endpoint: "https://push.example/me" } : null,
      },
    }),
  });
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: container,
  });
  render(
    <TimerPush>
      <KitchenTimers>
        <TimersProvider page="/recipe/pie" recipe="Pie">
          <TimerButton
            id="step-1-0"
            step={1}
            text="25 minutes"
            seconds={25 * 60}
          />
        </TimersProvider>
      </KitchenTimers>
    </TimerPush>,
  );
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, "serviceWorker");
  localStorage.clear();
});

describe("a timer the editor has", () => {
  it("is noted once the app is left, once for each run", async () => {
    await press(/^Start timer/);
    expect(posted).not.toHaveBeenCalled();
    await look("hidden");
    expect(posted.mock.calls).toEqual([
      [{ type: "timer-counting", timers: [note()] }],
    ]);
    /* Swiped away, it stays away. */
    await look("visible");
    await look("hidden");
    expect(posted).toHaveBeenCalledTimes(1);
    /* Given more time here, the note there says so. */
    await look("visible");
    await press(/^Add time to/);
    await press(/^\+5 min/);
    expect(posted.mock.calls[1][0]).toMatchObject({
      timers: [{ run: String(T0 + 30 * MINUTE) }],
    });
  });

  it("keeps its note in view, and loses it paused or done", async () => {
    await press(/^Start timer/);
    await look("hidden");
    const kept = showNote(true);
    await look("visible");
    expect(kept.close).not.toHaveBeenCalled();
    await press(/^Pause timer/);
    expect(kept.close).toHaveBeenCalled();
    await look("hidden");
    expect(posted).toHaveBeenCalledTimes(1);
    await look("visible");
    await press(/^Resume timer/);
    const done = showNote(true);
    await pass(25 * MINUTE);
    expect(done.close).toHaveBeenCalled();
    /* Its alert is the push's: the page adds none. */
    expect(posted).toHaveBeenCalledTimes(1);
  });

  it("isn't noted again when the worker moved it", async () => {
    await press(/^Start timer/);
    await look("hidden");
    const next = String(T0 + 30 * MINUTE);
    container.dispatchEvent(
      new MessageEvent("message", {
        data: {
          type: "timer-heard",
          timer: "step-1-0",
          url: "/recipe/pie?cook=1",
          run,
          gone: false,
          next,
        },
      }),
    );
    await look("visible");
    await look("hidden");
    expect(posted).toHaveBeenCalledTimes(1);
  });
});

describe("a device that gets no timer alerts", () => {
  it.each([
    ["no subscription", () => void (subscribed = false)],
    [
      "Timers off",
      () =>
        void (answer = async () =>
          Response.json({ scheduled: false, reason: "timers-off" })),
    ],
    [
      "no buttons on its notifications",
      () => vi.stubGlobal("Notification", { permission: "granted" }),
    ],
  ])("notes nothing and warns of nothing: %s", async (_, set) => {
    set();
    await press(/^Start timer/);
    await look("hidden");
    expect(posted).not.toHaveBeenCalled();
    expect(screen.queryByTestId("timer-lost")).toBeNull();
  });
});

describe("a timer the editor couldn't be told of", () => {
  const away = () => Promise.reject(new TypeError("Failed to fetch"));

  it("says so on the page and the note, and tries again", async () => {
    answer = away;
    await press(/^Start timer/);
    const words =
      "Keep the app open to hear Step 1 · 25 minutes: the editor couldn’t set its alert.";
    expect(screen.getByTestId("timer-lost")).toHaveTextContent(words);
    expect(screen.getByTestId("timer-announcer")).toHaveTextContent(words);
    await look("hidden");
    expect(posted.mock.calls[0][0].timers).toEqual([note({ lost: true })]);

    await pass(RETRY_MS);
    expect(calls("POST")).toHaveLength(2);
    expect(screen.getByTestId("timer-lost")).toBeInTheDocument();
    /* Home again: the same run, what is left of it, and the note put right. */
    answer = async () => Response.json({ scheduled: true });
    window.dispatchEvent(new Event("online"));
    await pass(0);
    expect(screen.queryByTestId("timer-lost")).toBeNull();
    expect(JSON.parse(calls("POST")[2][1].body)).toMatchObject({
      run,
      remainingMs: 25 * MINUTE - RETRY_MS,
    });
    expect(posted.mock.calls[1][0].timers).toEqual([note()]);
    await pass(10 * RETRY_MS);
    expect(calls("POST")).toHaveLength(3);
  });

  it("gives an editor that never answers a few seconds", async () => {
    call.mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_, reject) =>
          init.signal?.addEventListener("abort", () =>
            reject(new DOMException("late", "TimeoutError")),
          ),
        ),
    );
    const timeout = vi
      .spyOn(AbortSignal, "timeout")
      .mockImplementation((ms) => {
        const late = new AbortController();
        setTimeout(() => late.abort(), ms);
        return late.signal;
      });
    await press(/^Start timer/);
    expect(screen.queryByTestId("timer-lost")).toBeNull();
    await pass(TIMER_WAIT_MS);
    expect(timeout).toHaveBeenCalledWith(TIMER_WAIT_MS);
    expect(screen.getByTestId("timer-lost")).toBeInTheDocument();
  });

  it("has its alert shown by the page, behind another app", async () => {
    answer = away;
    await press(/^Start timer/);
    await look("hidden");
    await pass(25 * MINUTE);
    expect(posted.mock.calls.at(-1)).toEqual([
      { type: "timer-done", timer: note({ lost: true }) },
    ]);
  });

  it("only rings here when the app is in view", async () => {
    answer = away;
    await press(/^Start timer/);
    await pass(25 * MINUTE);
    expect(posted).not.toHaveBeenCalled();
    expect(screen.queryByTestId("timer-lost")).toBeNull();
  });
});
