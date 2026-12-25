import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import type { PlanPageData } from "recipe-website-common/util/planPage";
import { readClockSteps } from "recipe-website-common/util/dinnerSteps";
import { DinnerClockList } from "recipe-website-common/components/GroupDetailPage/DinnerClock";
import { useDinnerClock } from "recipe-website-common/components/GroupDetailPage/dinnerClockState";
import { DinnerPush } from "../websites/recipe-website/editor/src/pwa/DinnerPush";

/*
 * "Eat at" and the device's alerts: what the page hands the editor, and what
 * an answer on a notification does to the stored plan. `dinnerPushes.test.ts`
 * is the editor's side, `editorPushWorker.test.ts` the notification's.
 */
vi.mock("next/navigation", () => ({
  usePathname: () => "/group/boxing-day",
  useRouter: () => ({}),
}));

const NOW = new Date(2026, 11, 26, 14).getTime();
const at = (hours: number, minutes = 0) =>
  new Date(2026, 11, 26, hours, minutes).getTime();
const DATA = {
  slug: "boxing-day",
  name: "Boxing Day",
  kind: "meal-plan",
  date: Date.UTC(2026, 11, 26),
  rows: [
    {
      item: { recipe: "rice" },
      recipe: {
        slug: "rice",
        name: "Rice Pilaf",
        times: {},
        clock: readClockSteps({
          instructions: [
            { text: "Simmer the rice for 45 minutes." },
            { text: "Let it stand for 10 minutes." },
          ],
        }),
      },
    },
  ],
} as unknown as PlanPageData;

let visible: DocumentVisibilityState;
let subscribed: boolean;
let answer: () => Promise<Response> | Response;
let showing: { data: unknown; close: ReturnType<typeof vi.fn> }[];
let kept: Map<string, Response>;
let container: EventTarget;
const call = vi.fn();

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const sent = (method: string) =>
  call.mock.calls
    .filter(([, init]) => init.method === method)
    .map(([, init]) => JSON.parse(init.body));
const line = () => screen.queryByTestId("dinner-alerts")?.textContent;
const stored = () =>
  JSON.parse(localStorage.getItem("app-state:v1:dinner-clock:boxing-day")!)
    .value;

function Plan() {
  const clock = useDinnerClock(DATA);
  return clock ? <DinnerClockList clock={clock} /> : null;
}
async function open(
  wrap: (plan: ReactNode) => ReactNode = (plan) => (
    <DinnerPush>{plan}</DinnerPush>
  ),
) {
  render(wrap(<Plan />));
  await pass(0);
}
async function eatAt(value: string) {
  fireEvent.change(screen.getByLabelText("Eat at", { selector: "input" }), {
    target: { value },
  });
  await pass(1000);
}
const heard = (over = {}) => ({
  about: "boxing-day",
  at: 18 * 60 + 40,
  eat: at(18, 40),
  started: { "recipe:rice/1": { at: at(17, 40), due: at(17, 35) } },
  ...over,
});

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  localStorage.clear();
  visible = "visible";
  subscribed = true;
  showing = [];
  kept = new Map();
  answer = () => Response.json({ scheduled: true });
  call.mockReset();
  call.mockImplementation(async () => answer());
  vi.stubGlobal("fetch", call);
  vi.stubGlobal("caches", {
    has: async () => kept.size > 0,
    open: async () => ({
      keys: async () => [...kept.keys()],
      match: async (key: string) => kept.get(key)?.clone(),
      delete: async (key: string) => kept.delete(key),
    }),
  });
  vi.spyOn(document, "visibilityState", "get").mockImplementation(
    () => visible,
  );
  container = Object.assign(new EventTarget(), {
    getRegistration: async () => ({
      getNotifications: async () => showing,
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
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("setting a time", () => {
  it("hands the meal over, and says this device tells you", async () => {
    await open();
    expect(line()).toBeUndefined();
    await eatAt("18:30");
    const [body, ...more] = sent("PUT");
    expect(more).toEqual([]);
    expect(body).toMatchObject({
      endpoint: "https://push.example/me",
      meal: {
        about: "boxing-day",
        url: "/group/boxing-day?mode=cook",
        at: 1110,
        eat: at(18, 30),
        started: {},
      },
    });
    expect(body.meal.dishes).toEqual([
      {
        key: "recipe:rice",
        name: "Rice Pilaf",
        steps: [
          expect.objectContaining({ step: 1 }),
          expect.objectContaining({ step: 2 }),
        ],
      },
    ]);
    expect(line()).toBe("This device tells you when to start each step. Don’t");
    /* A minute on, nothing is new. */
    await pass(120_000);
    expect(sent("PUT")).toHaveLength(1);
  });

  it("tells the editor of a step ticked here, and closes its alert", async () => {
    await open();
    await eatAt("18:30");
    const alert = {
      data: {
        dinner: {
          about: "boxing-day",
          eat: at(18, 30),
          steps: ["recipe:rice/1"],
        },
      },
      close: vi.fn(),
    };
    showing.push(alert);
    fireEvent.click(
      screen.getByRole("button", { name: /^Started: Rice Pilaf, step 1/ }),
    );
    await pass(1000);
    expect(Object.keys(sent("PUT")[1].meal.started)).toEqual(["recipe:rice/1"]);
    expect(alert.close).toHaveBeenCalled();
  });

  it("Don’t, and Clear, take it back; it stays off for a new time", async () => {
    await open();
    await eatAt("18:30");
    fireEvent.click(screen.getByRole("button", { name: "Don’t" }));
    await pass(1000);
    expect(sent("DELETE")).toEqual([
      { endpoint: "https://push.example/me", about: "boxing-day" },
    ]);
    expect(line()).toBe("Alert me when to start each step");
    await eatAt("19:00");
    expect(sent("PUT")).toHaveLength(1);

    fireEvent.click(
      screen.getByRole("button", { name: "Alert me when to start each step" }),
    );
    await pass(1000);
    expect(sent("PUT")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    await pass(1000);
    expect(sent("DELETE")).toHaveLength(2);
  });

  it("a time left from another day says nothing until asked", async () => {
    localStorage.setItem(
      "app-state:v1:dinner-clock:boxing-day",
      JSON.stringify({
        value: { at: 1110, alerts: at(18, 30) - 7 * 24 * 60 * 60_000 },
        until: null,
      }),
    );
    await open();
    await pass(1000);
    expect(call).not.toHaveBeenCalled();
    expect(line()).toBe("Alert me when to start each step");
  });

  it("points to Settings on a device that gets no notifications", async () => {
    subscribed = false;
    await open();
    await eatAt("18:30");
    expect(call).not.toHaveBeenCalled();
    expect(line()).toMatch(/^Turn on notifications with Timers/);
  });

  it("says when the editor couldn't be told, and tells it later", async () => {
    answer = () => Promise.reject(new Error("offline"));
    await open();
    await eatAt("18:30");
    expect(line()).toMatch(/^No alerts yet: the editor can’t be reached/);
    answer = () => Response.json({ scheduled: true });
    await pass(30_000);
    expect(line()).toMatch(/^This device tells you/);
  });

  it("says nothing of alerts on the public site, or signed out", async () => {
    await open((plan) => plan);
    await eatAt("18:30");
    expect(line()).toBeUndefined();
    expect(call).not.toHaveBeenCalled();
  });
});

describe("an answer on a notification", () => {
  it("moves the open plan, and what is there isn't sent back changed", async () => {
    await open();
    await eatAt("18:30");
    await act(async () => {
      container.dispatchEvent(
        new MessageEvent("message", {
          data: { type: "dinner-heard", dinner: heard() },
        }),
      );
    });
    expect(
      screen.getByLabelText("Eat at", { selector: "input" }),
    ).toHaveProperty("value", "18:40");
    expect(stored()).toMatchObject({
      at: 1120,
      alerts: at(18, 40),
      started: heard().started,
    });
    await pass(1000);
    expect(sent("PUT")[1].meal).toMatchObject({
      eat: at(18, 40),
      started: heard().started,
    });
  });

  it("is found by a page opened later, before the old plan is sent", async () => {
    await open();
    await eatAt("18:30");
    cleanup();
    call.mockClear();
    kept.set("a", Response.json({ at: NOW, dinner: heard() }));
    await open();
    await pass(1000);
    expect(sent("PUT").map(({ meal }) => meal.eat)).toEqual([at(18, 40)]);
    expect(kept.size).toBe(0);
  });

  it("from last night says nothing about today", async () => {
    await open();
    await eatAt("18:30");
    kept.set(
      "a",
      Response.json({ at: NOW - 13 * 60 * 60_000, dinner: heard() }),
    );
    document.dispatchEvent(new Event("visibilitychange"));
    await pass(1000);
    expect(stored().at).toBe(1110);
    expect(kept.size).toBe(0);
  });
});
