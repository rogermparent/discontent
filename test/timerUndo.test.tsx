import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FocusViewButton } from "recipe-website-common/components/View/FocusView";
import { Ingredients } from "recipe-website-common/components/View/Ingredients";
import { MultiplierProvider } from "recipe-website-common/components/View/Multiplier/Provider";
import {
  KitchenTimers,
  TimerButton,
  TimerEventsContext,
  TimersProvider,
  type TimerEvents,
} from "recipe-website-common/components/View/Timers";

/*
 * A timer cancelled by mistake comes back with Undo, and the small window on
 * top of other work (`Timers/SmallWindow.tsx`).
 */

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/recipe/rolls",
}));

const START = new Date("2026-12-25T17:00:00Z").getTime();
const events = {
  started: vi.fn(),
  stopped: vi.fn(),
  attach: () => () => undefined,
} satisfies TimerEvents;

function kitchen() {
  return render(
    <TimerEventsContext.Provider value={events}>
      <KitchenTimers>
        <MultiplierProvider slug="rolls">
          <TimersProvider recipe="Rolls" page="/recipe/rolls">
            <TimerButton
              id="step-4-0"
              step={4}
              text="50 minutes"
              seconds={3000}
            />
            <FocusViewButton
              name="Rolls"
              slug="rolls"
              ingredients={[{ ingredient: "3 cups flour" }]}
              uses={[[[0]], [[]]]}
              instructions={[
                { name: "", text: "Mix the flour." },
                { name: "", text: "Bake for 20 minutes." },
              ]}
            />
            <Ingredients slug="rolls" ingredients={[]} />
          </TimersProvider>
        </MultiplierProvider>
      </KitchenTimers>
    </TimerEventsContext.Provider>,
  );
}
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
const press = (name: string | RegExp) =>
  fireEvent.click(screen.getByRole("button", { name }));
const left = () => screen.queryByRole("timer")?.textContent;

beforeEach(() => {
  vi.useFakeTimers({ now: START });
  localStorage.clear();
  events.started.mockClear();
  events.stopped.mockClear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  delete (window as { documentPictureInPicture?: unknown })
    .documentPictureInPicture;
  document.querySelectorAll("iframe").forEach((frame) => frame.remove());
});

describe("a cancelled timer", () => {
  it("comes back ending when it would have, and the editor hears of both", () => {
    kitchen();
    press("Start timer: 50 minutes");
    wait(10 * 60_000);
    press("Cancel Step 4 · 50 minutes");
    expect(left()).toBeUndefined();
    expect(events.stopped).toHaveBeenCalledTimes(1);
    const undo = screen.getByRole("button", {
      name: "Undo, Step 4 · 50 minutes",
    });
    expect(document.activeElement).toBe(undo);
    fireEvent.blur(undo);
    wait(5_000);
    fireEvent.click(undo);
    expect(left()).toBe("39:55");
    expect(screen.queryByTestId("timer-cancelled")).toBeNull();
    expect(events.started.mock.calls.map(([{ endsAt }]) => endsAt)).toEqual([
      START + 3_000_000,
      START + 3_000_000,
    ]);
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Cancel Step 4 · 50 minutes" }),
    );
  });

  it("is let go after ten seconds, or when it is started again", () => {
    kitchen();
    press("Start timer: 50 minutes");
    press("Cancel Step 4 · 50 minutes");
    fireEvent.blur(document.activeElement!);
    wait(9_000);
    expect(screen.queryByTestId("timer-cancelled")).not.toBeNull();
    wait(1_500);
    expect(screen.queryByTestId("timer-cancelled")).toBeNull();

    press("Start timer: 50 minutes");
    press("Cancel Step 4 · 50 minutes");
    press("Start timer: 50 minutes");
    expect(screen.queryByTestId("timer-cancelled")).toBeNull();
    expect(screen.getAllByRole("timer")).toHaveLength(1);
  });

  it("comes back paused as it was, and rings at once if its end went by", () => {
    kitchen();
    press("Start timer: 50 minutes");
    wait(60_000);
    press("Pause Step 4 · 50 minutes");
    press("Cancel Step 4 · 50 minutes");
    wait(3_000);
    press(/^Undo, /);
    expect(left()).toBe("49:00");
    press("Resume Step 4 · 50 minutes");
    events.started.mockClear();
    wait(49 * 60_000 - 2_000);
    press("Cancel Step 4 · 50 minutes");
    fireEvent.blur(document.activeElement!);
    wait(4_000);
    press(/^Undo, /);
    wait(500);
    expect(left()).toMatch(/^Done 0:0\d ago$/);
    /* Past its end, there is no alert to ask the editor for. */
    expect(events.started).not.toHaveBeenCalled();
  });

  it("takes the focus once, not each time its row comes back", () => {
    kitchen();
    press("Start timer: 50 minutes");
    press("Cancel Step 4 · 50 minutes");
    const start = screen.getByRole("button", {
      name: "Start timer: 50 minutes",
    });
    start.focus();
    fireEvent.click(start);
    expect(document.activeElement).toBe(start);
  });

  it("waits while the pointer is on it", () => {
    kitchen();
    press("Start timer: 50 minutes");
    press("Cancel Step 4 · 50 minutes");
    const row = screen.getByTestId("timer-cancelled");
    fireEvent.blur(document.activeElement!);
    fireEvent.pointerEnter(row, { pointerType: "mouse" });
    wait(30_000);
    expect(screen.queryByTestId("timer-cancelled")).not.toBeNull();
    fireEvent.pointerLeave(row);
    wait(10_500);
    expect(screen.queryByTestId("timer-cancelled")).toBeNull();
  });

  it("has its Undo in the cook view while that is open", () => {
    kitchen();
    press("Start timer: 50 minutes");
    press("Cook view");
    const view = within(screen.getByRole("dialog"));
    fireEvent.click(
      view.getByRole("button", { name: "Cancel Step 4 · 50 minutes" }),
    );
    expect(screen.getAllByTestId("timer-cancelled")).toHaveLength(1);
    fireEvent.click(view.getByRole("button", { name: /^Undo, / }));
    expect(view.getByRole("timer").textContent).toBe("50:00");
  });
});

describe("the small window", () => {
  function pictureInPicture() {
    const frame = document.createElement("iframe");
    document.body.append(frame);
    const small = frame.contentWindow! as Window & typeof globalThis;
    const ticks = vi.fn(window.setInterval);
    Object.assign(small, {
      setInterval: ticks,
      clearInterval: window.clearInterval,
      close: () => small.dispatchEvent(new Event("pagehide")),
    });
    const requestWindow = vi.fn(async () => small);
    Object.assign(window, { documentPictureInPicture: { requestWindow } });
    return { small, ticks, requestWindow };
  }
  const openIt = () =>
    act(async () => {
      press("Small window on top");
      await Promise.resolve();
    });

  it("isn't offered where the browser has none", () => {
    kitchen();
    press("Cook view");
    expect(
      screen.queryByRole("button", { name: "Small window on top" }),
    ).toBeNull();
  });

  it("has the step and the timers, and its buttons are the page's", async () => {
    const { small, ticks } = pictureInPicture();
    document.documentElement.classList.add("dark");
    kitchen();
    press("Cook view");
    await openIt();
    const inside = within(small.document.body);
    expect(small.document.documentElement.className).toBe("dark");
    expect(inside.getByTestId("small-step").textContent).toContain(
      "Step 1 of 2",
    );
    expect(
      inside.getByRole("list", { name: "For this step" }).textContent,
    ).toBe("3 cups flour");
    expect(inside.getByText("No timers running.")).toBeTruthy();

    fireEvent.click(inside.getByRole("button", { name: "Done" }));
    expect(screen.getByTestId("cook-progress").textContent).toBe("Step 2 of 2");
    fireEvent.click(
      inside.getByRole("button", { name: "Start timer: 20 minutes" }),
    );
    /* On its own clock: the hidden page's is slowed. */
    expect(ticks).toHaveBeenCalled();
    wait(60_000);
    expect(inside.getByRole("timer").textContent).toBe("19:00");

    document.documentElement.classList.remove("dark");
    await act(async () => {});
    expect(small.document.documentElement.className).toBe("");

    /* The cook view closed: the timer alone. */
    press("Close cook view");
    expect(inside.queryByTestId("small-step")).toBeNull();
    expect(inside.getByRole("timer").textContent).toBe("19:00");
    press("Cook view");
    press("Small window on top");
    expect(small.document.body.textContent).toBe("");
    wait(60_000);
    expect(screen.getAllByRole("timer")[0].textContent).toBe("18:00");
  });

  it("closes once it is empty, not between two dishes", async () => {
    const { small } = pictureInPicture();
    kitchen();
    press("Cook view");
    await openIt();
    press("Close cook view");
    wait(3_000);
    press("Cook view");
    wait(10_000);
    expect(within(small.document.body).getByTestId("small-step")).toBeTruthy();
    press("Close cook view");
    wait(5_500);
    expect(small.document.body.textContent).toBe("");
  });

  it("keeps its Tab to itself", async () => {
    const { small } = pictureInPicture();
    kitchen();
    press("Cook view");
    await openIt();
    screen.getByRole("button", { name: "Close cook view" }).focus();
    const back = within(small.document.body).getByRole("button", {
      name: "Back",
    });
    /* True: nobody prevented it. */
    expect(fireEvent.keyDown(back, { key: "Tab", shiftKey: true })).toBe(true);
  });
});
