import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AlsoCooking,
  CookingElsewhereContext,
  ElsewhereOffer,
  type CookingElsewhere,
} from "recipe-website-common/components/CookingNow/Elsewhere";
import {
  KitchenTimers,
  TimerButton,
  TimerEventsContext,
  TimerShareContext,
  TimersProvider,
  type TimerEvents,
  type TimerShare,
} from "recipe-website-common/components/View/Timers";
import type { TimerShareHost } from "recipe-website-common/util/kitchenLink";
import type { KitchenOffer } from "recipe-website-common/util/kitchenLink";
import { screenKind } from "../websites/recipe-website/editor/src/cooking/screenKind";

/*
 * Carry on cooking on another screen (`docs/cook-another-screen.md`): what the
 * pages show of it, and the timers' host taking in another screen's timers.
 * The rules between the screens are `cookElsewhere.test.ts`'s.
 */
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/shopping",
}));

const T0 = new Date(2026, 11, 25, 12, 0, 0).getTime();
const PAGE = "/recipe/lemon-tart";
const TIMER = {
  id: `${PAGE}#step-1-0`,
  label: "Step 1 · 10 minutes",
  text: "10 minutes",
  seconds: 600,
  recipe: "Lemon Tart",
  page: PAGE,
};

const offer: KitchenOffer = {
  id: "K1",
  on: "phone",
  dishes: [
    {
      dish: {
        slug: "lemon-tart",
        name: "Lemon Tart",
        about: "lemon-tart",
        query: "scale=2",
        step: 3,
        of: 6,
        started: true,
        at: T0,
      },
      scale: { input: "2", over: "2" },
    },
  ],
  timers: [{ ...TIMER, endsAt: T0 + 600_000 }],
};

const elsewhere = (over: Partial<CookingElsewhere> = {}) => ({
  here: "tablet" as const,
  with: [],
  carryOn: vi.fn(),
  notNow: vi.fn(),
  apart: vi.fn(),
  ...over,
});

beforeEach(() => {
  vi.useFakeTimers({ now: T0 });
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("the offer", () => {
  it("is on every page: the dish, where it is, its scale and its timer", () => {
    const value = elsewhere({ offer });
    render(
      <CookingElsewhereContext value={value}>
        <KitchenTimers>
          <p>Shopping</p>
        </KitchenTimers>
      </CookingElsewhereContext>,
    );
    const card = within(screen.getByTestId("cooking-elsewhere"));
    expect(card.getByText("Lemon Tart is going on your phone")).toBeVisible();
    expect(
      card.getByText(/^step 4 of 6 · 2× · timer rings at 12:10/),
    ).toBeVisible();
    const link = card.getByRole("link", { name: "Carry on here" });
    expect(link).toHaveAttribute("href", `${PAGE}?scale=2&cook=1`);
    link.addEventListener("click", (event) => event.preventDefault());
    fireEvent.click(link);
    expect(value.carryOn).toHaveBeenCalledOnce();
    fireEvent.click(card.getByRole("button", { name: "Not now" }));
    expect(value.notNow).toHaveBeenCalledOnce();
  });

  it("says the scale of the link a dish was opened by, too", () => {
    const [{ dish }] = offer.dishes;
    render(
      <CookingElsewhereContext
        value={elsewhere({ offer: { ...offer, dishes: [{ dish }] } })}
      >
        <KitchenTimers>
          <p>Shopping</p>
        </KitchenTimers>
      </CookingElsewhereContext>,
    );
    expect(screen.getByText(/^step 4 of 6 · 2× · timer/)).toBeVisible();
  });

  it("in a cook view is that dish's alone", () => {
    const at = (slug: string) => (
      <CookingElsewhereContext value={elsewhere({ offer, here: "phone" })}>
        <ElsewhereOffer slug={slug} />
      </CookingElsewhereContext>
    );
    const { rerender } = render(at("gravy"));
    expect(screen.queryByTestId("cooking-elsewhere")).toBeNull();
    rerender(at("lemon-tart"));
    expect(screen.getByText(/is going on your other phone$/)).toBeVisible();
  });

  it("of a timer alone has no recipe to open", () => {
    render(
      <CookingElsewhereContext
        value={elsewhere({
          offer: {
            ...offer,
            dishes: [],
            timers: [
              {
                id: "/#own-1",
                label: "Rice",
                text: "",
                seconds: 60,
                leftMs: 5,
                since: T0,
              },
            ],
          },
        })}
      >
        <ElsewhereOffer />
      </CookingElsewhereContext>,
    );
    expect(screen.getByText("Rice is going on your phone")).toBeVisible();
    expect(screen.getByText("timer paused")).toBeVisible();
    expect(screen.getByRole("button", { name: "Carry on here" })).toBeVisible();
  });

  it("is none on the public site", () => {
    render(
      <KitchenTimers>
        <AlsoCooking />
      </KitchenTimers>,
    );
    expect(screen.queryByTestId("cooking-elsewhere")).toBeNull();
    expect(screen.queryByTestId("also-cooking")).toBeNull();
  });
});

it("the cook view says which screens it is on, and leaves them", () => {
  const value = elsewhere({ with: ["phone", "phone", "tablet"] });
  render(
    <CookingElsewhereContext value={value}>
      <AlsoCooking />
    </CookingElsewhereContext>,
  );
  expect(screen.getByTestId("also-cooking")).toHaveTextContent(
    "Also on your phone and your other tablet",
  );
  fireEvent.click(screen.getByRole("button", { name: "Cook apart" }));
  expect(value.apart).toHaveBeenCalledOnce();
});

it("another screen's timers count here, ring here and stop here", () => {
  let host!: TimerShareHost;
  const share: TimerShare = {
    attach(given) {
      host = given;
      return () => undefined;
    },
    timersChanged: vi.fn(),
    restored: vi.fn(),
  };
  const events = {
    started: vi.fn(),
    stopped: vi.fn(),
    attach: () => () => undefined,
  } satisfies TimerEvents;
  render(
    <TimerEventsContext value={events}>
      <TimerShareContext value={share}>
        <KitchenTimers>
          <TimersProvider page={PAGE} recipe="Lemon Tart">
            <TimerButton
              id="step-1-0"
              step={1}
              text="10 minutes"
              seconds={600}
            />
          </TimersProvider>
        </KitchenTimers>
      </TimerShareContext>
    </TimerEventsContext>,
  );
  act(() =>
    host.apply([
      {
        id: TIMER.id,
        timer: { ...TIMER, status: "running", endsAt: T0 + 60_000 },
      },
    ]),
  );
  /* The step's own button has it, and this device's alert is asked for. */
  expect(
    screen.getByRole("button", {
      name: /^Pause timer: 10 minutes · 1:00 left/,
    }),
  ).toBeVisible();
  expect(events.started).toHaveBeenCalledWith(
    expect.objectContaining({ id: "step-1-0", endsAt: T0 + 60_000 }),
  );
  act(() => vi.advanceTimersByTime(61_000));
  expect(screen.getByRole("button", { name: /^Stop Step 1/ })).toBeVisible();

  act(() => host.apply([{ id: TIMER.id }]));
  expect(screen.queryByRole("button", { name: /^Stop/ })).toBeNull();
  expect(events.stopped).toHaveBeenCalledWith(
    "step-1-0",
    PAGE,
    String(T0 + 60_000),
  );
  expect(host.timers()).toEqual([]);
});

it("knows a phone, a tablet and a computer", () => {
  const kind = (userAgent: string, maxTouchPoints = 0) =>
    screenKind({ userAgent, maxTouchPoints });
  expect(kind("Mozilla/5.0 (Linux; Android 10; K) Chrome/143 Mobile")).toBe(
    "phone",
  );
  expect(kind("Mozilla/5.0 (Linux; Android 10; K) Chrome/143")).toBe("tablet");
  expect(kind("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5)).toBe(
    "tablet",
  );
  expect(kind("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)")).toBe(
    "computer",
  );
  expect(kind("Mozilla/5.0 (iPhone; CPU iPhone OS 19_0) Mobile")).toBe("phone");
});
