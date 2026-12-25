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
 * A timer cancelled by mistake comes back with Undo.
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
