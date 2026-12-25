import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  BarOrder,
  BarView,
} from "../websites/recipe-website/common/util/bar";
import {
  drinkMenu,
  drinkRound,
} from "../websites/recipe-website/common/state/kinds";
import { appState } from "../websites/recipe-website/common/state/appState";
import { BarPage } from "../websites/recipe-website/editor/src/drinkBar/BarPage";

/* `/drinks/bar`, over an editor made of one value. */
type Open = Extract<BarView, { open: true }>;
const NOW = 1_800_000_000_000;
const DRINKS = ["Paloma", "Mule"].map((name) => ({
  slug: name.toLowerCase(),
  name,
  menuName: name,
  in: [],
  meta: [],
  zeroProof: false,
}));
const order = (id: string, who: string, minutes: number, count = 1) =>
  ({
    id,
    who,
    at: NOW - minutes * 60_000,
    items: [{ slug: "paloma", name: "Paloma", count }],
  }) satisfies BarOrder;
const openBar = (orders: BarOrder[]): Open => ({
  open: true,
  url: "http://192.168.1.20:3080/abcdefghjk",
  answering: true,
  closesAt: NOW + 1000,
  now: NOW,
  menu: { title: "Friday", also: "", drinks: ["paloma", "mule"] },
  orders,
});

let bar: BarView;
let posted: Record<string, unknown>[];
let fails: boolean;

beforeEach(() => {
  posted = [];
  fails = false;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, options: RequestInit = {}) => {
      if (fails) throw new TypeError("Failed to fetch");
      if (options.method === "POST") {
        const body = JSON.parse(options.body as string);
        posted.push(body);
        if (bar.open && body.action === "ready") {
          bar = {
            ...bar,
            orders: bar.orders.map((each) =>
              each.id === body.id ? { ...each, readyAt: NOW } : each,
            ),
          };
        }
        if (bar.open && body.action === "remove") {
          bar = {
            ...bar,
            orders: bar.orders.filter(({ id }) => id !== body.id),
          };
        }
        if (body.action === "open") bar = openBar([]);
        if (body.action === "close") {
          bar = { open: false, places: ["192.168.1.20"] };
        }
      }
      return Response.json(bar);
    }),
  );
  Object.defineProperty(navigator, "vibrate", {
    value: vi.fn(),
    configurable: true,
  });
});
afterEach(() => {
  cleanup();
  act(() => {
    appState().set(drinkMenu, "", undefined);
    appState().set(drinkRound, "", undefined);
  });
  localStorage.clear();
  vi.unstubAllGlobals();
});
const show = (view: BarView) => {
  bar = view;
  render(<BarPage bar={view} drinks={DRINKS} />);
};
const heading = () => screen.getByRole("heading", { level: 1 });

describe("the host's side of the bar", () => {
  it("lines orders up oldest first, and Ready moves one along", async () => {
    const user = userEvent.setup();
    show(openBar([order("b", "", 1), order("a", "Ana", 4, 2)]));
    expect(heading()).toHaveTextContent("2 orders to make");
    const rows = screen.getAllByTestId("bar-order");
    expect(rows[0]).toHaveTextContent("2 × Paloma");
    expect(rows[0]).toHaveTextContent("Ana, 4 min ago");
    expect(rows[1]).toHaveTextContent("A guest, 1 min ago");

    await user.click(
      screen.getByRole("button", { name: "Ready: 2 × Paloma for Ana" }),
    );
    await waitFor(() => expect(heading()).toHaveTextContent("1 order to make"));
    expect(posted).toEqual([{ action: "ready", id: "a" }]);
    const ready = screen.getByRole("region", { name: "Called ready" });
    expect(ready).toHaveTextContent("2 × Paloma Ana, just now");
    await user.click(
      within(ready).getByRole("button", { name: "Not ready: 2 × Paloma" }),
    );
    expect(posted.at(-1)).toEqual({ action: "waiting", id: "a" });
  });

  it("shows a new order by itself, and buzzes", async () => {
    show(openBar([]));
    expect(heading()).toHaveTextContent("The bar is open");
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    bar = openBar([order("a", "Ana", 0)]);
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    await waitFor(() => expect(heading()).toHaveTextContent("1 order to make"));
    expect(navigator.vibrate).toHaveBeenCalledTimes(1);
    fails = true;
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Can't reach the editor",
    );
    expect(heading()).toHaveTextContent("1 order to make");
  });

  it("asks before it takes an order off or closes", async () => {
    const user = userEvent.setup();
    show(openBar([order("a", "Ana", 0)]));
    await user.click(
      screen.getByRole("button", { name: "Can't make it: 1 × Paloma" }),
    );
    expect(screen.getByRole("button", { name: "Keep it" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Keep it" }));
    expect(posted).toEqual([]);
    await user.click(
      screen.getByRole("button", { name: "Can't make it: 1 × Paloma" }),
    );
    await user.click(screen.getByRole("button", { name: "Take it off" }));
    expect(posted).toEqual([{ action: "remove", id: "a" }]);
    await user.click(screen.getByRole("button", { name: "Close the bar" }));
    await user.click(screen.getByRole("button", { name: "Close it" }));
    await waitFor(() =>
      expect(heading()).toHaveTextContent("Take orders at the bar"),
    );
  });

  it("hands the line to Mix a round", async () => {
    show(openBar([order("a", "Ana", 2, 2), order("b", "", 1)]));
    const round = screen.getByRole("link", {
      name: "Make them all as one round",
    });
    expect(round).toHaveAttribute("href", "/drinks/round");
    round.addEventListener("click", (event) => event.preventDefault());
    await userEvent.click(round);
    expect(appState().get(drinkRound, "")).toEqual({
      items: [{ slug: "paloma", count: 3 }],
      pouring: false,
      done: [],
    });
  });

  it("opens with the menu made in this browser, and offers a changed one", async () => {
    const user = userEvent.setup();
    show({ open: false, places: ["192.168.1.20", "10.0.0.7"] });
    expect(screen.getByRole("link", { name: "Make the menu" })).toHaveAttribute(
      "href",
      "/drinks/menu",
    );
    const menu = {
      title: "Friday",
      also: "",
      drinks: ["paloma", "deleted", "mule"],
    };
    act(() => appState().set(drinkMenu, "", menu));
    await user.selectOptions(screen.getByRole("combobox"), "10.0.0.7");
    await user.click(screen.getByRole("button", { name: "Open the bar" }));
    expect(posted).toEqual([
      {
        action: "open",
        place: "10.0.0.7",
        menu: { title: "Friday", also: "", drinks: ["paloma", "mule"] },
      },
    ]);
    expect(
      await screen.findByRole("img", { name: "QR code to order at the bar" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Use the changed menu" }),
    ).toBeNull();
    act(() => appState().set(drinkMenu, "", { ...menu, drinks: ["mule"] }));
    await user.click(
      screen.getByRole("button", { name: "Use the changed menu" }),
    );
    expect(posted.at(-1)).toMatchObject({
      action: "menu",
      menu: { drinks: ["mule"] },
    });
  });
});
