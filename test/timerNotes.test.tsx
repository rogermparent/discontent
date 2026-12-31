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
const second = () =>
  note({
    timer: "step-2-0",
    label: "Step 2 · 10 minutes",
    run: String(T0 + 10 * MINUTE),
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
/** What the worker was asked to show; `update` only puts right what is there. */
const shownNotes = () =>
  posted.mock.calls.map(([message]) => message).filter((m) => !m.update);
const calls = (method: string) =>
  call.mock.calls.filter(([, init]) => init.method === method);

const open = () =>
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
          <TimerButton
            id="step-2-0"
            step={2}
            text="10 minutes"
            seconds={10 * 60}
          />
        </TimersProvider>
      </KitchenTimers>
    </TimerPush>,
  );
/** The phone ends the app, and it is opened again `ms` later. */
async function reopen(ms = 0) {
  cleanup();
  await pass(ms);
  posted.mockClear();
  call.mockClear();
  visible = "visible";
  open();
  await pass(0);
}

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
  open();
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
  it("is noted once the app is left", async () => {
    await press(/^Start timer: 25/);
    expect(shownNotes()).toEqual([]);
    await look("hidden");
    expect(shownNotes()).toEqual([
      { type: "timer-counting", timers: [note()] },
    ]);
    /* Swiped away or cleared with the rest, it is back the next time. */
    await look("visible");
    await look("hidden");
    expect(shownNotes()).toHaveLength(2);
    /* Given more time here, the note there says so. */
    await look("visible");
    await press(/^Add time to/);
    await press(/^\+5 min/);
    expect(posted.mock.lastCall![0]).toMatchObject({
      update: true,
      timers: [{ run: String(T0 + 30 * MINUTE) }],
    });
  });

  it("is noted as it starts on Android, which may end the app at any time", async () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(
      "Mozilla/5.0 (Linux; Android 16) Chrome/149.0 Mobile",
    );
    await press(/^Start timer: 25/);
    expect(shownNotes().at(-1).timers).toEqual([note()]);
    await press(/^Start timer: 10/);
    expect(shownNotes().at(-1).timers).toEqual([note(), second()]);
    await press(/^Pause timer: 25/);
    await look("hidden");
    expect(shownNotes().at(-1).timers).toEqual([second()]);
  });

  it("is noted though the app is left before the editor answers", async () => {
    let arrive: (response: Response) => void = () => undefined;
    answer = () => new Promise((done) => (arrive = done));
    await press(/^Start timer: 25/);
    await look("hidden");
    expect(shownNotes()).toEqual([
      { type: "timer-counting", timers: [note()] },
    ]);
    /* This device has its timer alerts off after all. */
    const shown = showNote(true);
    arrive(Response.json({ scheduled: false, reason: "timers-off" }));
    await pass(0);
    expect(shown.close).toHaveBeenCalled();
    await look("visible");
    await look("hidden");
    expect(shownNotes()).toHaveLength(1);
  });

  it("keeps its note in view, and loses it paused or done", async () => {
    await press(/^Start timer: 25/);
    await look("hidden");
    const kept = showNote(true);
    await look("visible");
    expect(kept.close).not.toHaveBeenCalled();
    await press(/^Pause timer/);
    expect(kept.close).toHaveBeenCalled();
    await look("hidden");
    expect(shownNotes()).toHaveLength(1);
    await look("visible");
    await press(/^Resume timer/);
    const done = showNote(true);
    await pass(25 * MINUTE);
    expect(done.close).toHaveBeenCalled();
    /* Its alert is the push's: the page adds none. */
    expect(shownNotes()).toHaveLength(1);
  });
});

describe("the app closed with timers going", () => {
  it.each([1, 2])("%i of them still there, and still noted", async (count) => {
    await press(/^Start timer: 25/);
    if (count === 2) await press(/^Start timer: 10/);
    const all = [note(), second()].slice(0, count);
    await reopen(3 * MINUTE);
    expect(screen.getAllByRole("timer").map((one) => one.textContent)).toEqual(
      ["22:00", "7:00"].slice(0, count),
    );
    /* The editor is told again: it may have lost them, or this device. */
    expect(
      calls("POST").map(([, init]) => JSON.parse(init.body)),
    ).toMatchObject(
      all.map(({ timer, run }) => ({
        timer,
        run,
        remainingMs: Number(run) - T0 - 3 * MINUTE,
      })),
    );
    await look("hidden");
    expect(shownNotes().at(-1).timers).toEqual(all);
    /* Once is enough. */
    await look("visible");
    expect(calls("POST")).toHaveLength(count);
  });

  it("leaves out one stopped on its notification meanwhile", async () => {
    await press(/^Start timer: 25/);
    await press(/^Start timer: 10/);
    const heard = {
      timer: "step-2-0",
      url: "/recipe/pie?cook=1",
      run: second().run,
      gone: true,
    };
    vi.stubGlobal("caches", {
      has: async () => true,
      open: async () => ({
        keys: async () => ["heard"],
        match: async () => Response.json(heard),
      }),
    });
    await reopen();
    expect(screen.getAllByRole("timer")).toHaveLength(1);
    expect(calls("POST")).toHaveLength(1);
    await reopen();
    expect(screen.getAllByRole("timer")).toHaveLength(1);
  });

  it("doesn't bring back one that was cancelled", async () => {
    await press(/^Start timer: 25/);
    await press("Cancel Step 1 · 25 minutes");
    await reopen();
    expect(screen.queryByRole("timer")).toBeNull();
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
    await press(/^Start timer: 25/);
    await look("hidden");
    expect(posted).not.toHaveBeenCalled();
    expect(screen.queryByTestId("timer-lost")).toBeNull();
  });
});

describe("a timer the editor couldn't be told of", () => {
  const away = () => Promise.reject(new TypeError("Failed to fetch"));

  it("says so on the page and the note, and tries again", async () => {
    answer = away;
    await press(/^Start timer: 25/);
    const words =
      "Keep the app open to hear Step 1 · 25 minutes: the editor couldn’t set its alert.";
    expect(screen.getByTestId("timer-lost")).toHaveTextContent(words);
    expect(screen.getByTestId("timer-announcer")).toHaveTextContent(words);
    await look("hidden");
    expect(shownNotes()[0].timers).toEqual([note({ lost: true })]);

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
    expect(posted.mock.lastCall![0].timers).toEqual([note()]);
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
    await press(/^Start timer: 25/);
    expect(screen.queryByTestId("timer-lost")).toBeNull();
    await pass(TIMER_WAIT_MS);
    expect(timeout).toHaveBeenCalledWith(TIMER_WAIT_MS);
    expect(screen.getByTestId("timer-lost")).toBeInTheDocument();
  });

  it("has its alert shown by the page, behind another app", async () => {
    answer = away;
    await press(/^Start timer: 25/);
    await look("hidden");
    await pass(25 * MINUTE);
    expect(posted.mock.calls.at(-1)).toEqual([
      { type: "timer-done", timer: note({ lost: true }) },
    ]);
  });

  it("only rings here when the app is in view", async () => {
    answer = away;
    await press(/^Start timer: 25/);
    await pass(25 * MINUTE);
    expect(shownNotes()).toEqual([]);
    expect(screen.queryByTestId("timer-lost")).toBeNull();
  });
});
