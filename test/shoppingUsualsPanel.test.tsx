// "Your usuals" on `/shopping` (`docs/shopping-usuals.md`), at home.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import {
  ShoppingPage,
  type ShoppingListState,
  type ShoppingPageActions,
  type ShoppingUsualsSurface,
} from "../websites/recipe-website/common/components/ShoppingPage";
import { shoppingStore } from "../websites/recipe-website/common/util/shoppingOfflineDb";
import { DEFAULT_SHOPPING_SETTINGS } from "../websites/recipe-website/common/util/shoppingTypes";
import type { ShoppingUsuals } from "../websites/recipe-website/common/util/shoppingUsuals";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
}));

let stored: { id: string; text: string; manual?: true }[];

beforeEach(async () => {
  await shoppingStore().clear({ outbox: true });
  window.localStorage.setItem("shopping-mode", "plan");
  stored = [];
  /* The editor answers an add with its whole list. */
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      stored = [...stored, ...(body.items ?? [])];
      return Response.json({ items: stored });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

const panel = () => screen.getByTestId("shopping-usuals");
const button = (name: string | RegExp) =>
  within(panel()).getByRole("button", { name });

function open(
  usuals: ShoppingUsuals,
  {
    onList = [],
    slow,
    ...learned
  }: {
    onList?: string[];
    /** The history, read meanwhile. */
    slow?: Promise<void>;
    offers?: { text: string; name: string; weeks: number }[];
    bought?: { text: string; at: number }[];
  } = {},
) {
  const change = vi.fn(
    async (patch: { add?: string[]; decline?: string[] }) => {
      usuals = {
        items: [...usuals.items, ...(patch.add ?? [])],
        declined: [...usuals.declined, ...(patch.decline ?? [])],
      };
      return { usuals };
    },
  );
  const surface = {
    usuals,
    load: vi.fn(async () => {
      const answer = { usuals, offers: [], bought: [], ...learned };
      await slow;
      return answer;
    }),
    change,
  } as unknown as ShoppingUsualsSurface;
  stored = onList.map((text, i) => ({ id: `01${i}`, text, manual: true }));
  const initial = {
    items: stored,
    settings: DEFAULT_SHOPPING_SETTINGS,
    inventory: [],
    merges: [],
  } as unknown as ShoppingListState;
  render(
    <ShoppingPage
      initial={initial}
      actions={{ load: async () => initial } as unknown as ShoppingPageActions}
      usuals={surface}
    />,
  );
  return change;
}

describe("Your usuals", () => {
  it("adds what is ticked, leaving out what is there or was just bought", async () => {
    open(
      { items: ["1 gallon milk", "eggs", "bread", "coffee"], declined: [] },
      { onList: ["6 eggs"], bought: [{ text: "bread", at: Date.now() }] },
    );
    await waitFor(() => expect(panel()).toHaveTextContent("bought this week"));
    expect(within(panel()).getByLabelText(/^bread/)).not.toBeChecked();
    expect(panel()).toHaveTextContent("On the list already: eggs.");
    fireEvent.click(button("Add 2 to the list"));
    await waitFor(() =>
      expect(within(panel()).getByRole("status")).toHaveTextContent(
        "Added 1 gallon milk and coffee.",
      ),
    );
    const list = screen.getByTestId("shopping-list");
    expect(list).toHaveTextContent("milk");
    expect(list).toHaveTextContent("coffee");
    expect(list).not.toHaveTextContent("bread");
    expect(panel()).toHaveTextContent(
      "On the list already: 1 gallon milk, eggs and coffee.",
    );
    expect(button("Add 0 to the list")).toBeDisabled();
    expect(within(panel()).getByRole("heading")).toHaveFocus();
    /* Out of bread after all. */
    fireEvent.click(within(panel()).getByLabelText(/^bread/));
    expect(button("Add 1 to the list")).toBeEnabled();
  });

  it("asks about what is typed most weeks, and takes no for an answer", async () => {
    const change = open(
      { items: [], declined: [] },
      {
        offers: [
          { text: "1 gallon milk", name: "milk", weeks: 5 },
          { text: "gum", name: "gum", weeks: 4 },
        ],
      },
    );
    await waitFor(() =>
      expect(panel()).toHaveTextContent(
        "You’ve added milk in 5 of the last 6 weeks.",
      ),
    );
    fireEvent.click(button("No, gum isn’t a usual"));
    await waitFor(() => expect(panel()).not.toHaveTextContent("added gum"));
    expect(change).toHaveBeenLastCalledWith({ decline: ["gum"] });
    fireEvent.click(button("Make milk a usual"));
    await waitFor(() => button("Add 1 to the list"));
    expect(change).toHaveBeenLastCalledWith({ add: ["1 gallon milk"] });
    expect(screen.queryAllByTestId("shopping-usual-offer")).toEqual([]);
  });

  it("shows nothing until there is one, made from a row's menu", async () => {
    const change = open(
      { items: [], declined: [] },
      { onList: ["2 lb coffee"] },
    );
    expect(screen.queryByTestId("shopping-usuals")).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "Options for 2 lb coffee" }),
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "Make it a usual" }),
    );
    await waitFor(() =>
      expect(panel()).toHaveTextContent("On the list already: 2 lb coffee."),
    );
    expect(change).toHaveBeenCalledExactlyOnceWith({ add: ["2 lb coffee"] });
    expect(screen.getByText("One of your usuals")).toBeInTheDocument();
  });

  it("keeps a usual made while the history was still being read", async () => {
    let answer = () => {};
    open(
      { items: ["eggs"], declined: [] },
      {
        slow: new Promise((resolve) => (answer = resolve)),
        bought: [{ text: "eggs", at: Date.now() }],
      },
    );
    fireEvent.change(within(panel()).getByLabelText("A new usual"), {
      target: { value: "milk" },
    });
    fireEvent.click(button("Make it a usual"));
    await waitFor(() => button("Add 2 to the list"));
    answer();
    await waitFor(() => expect(panel()).toHaveTextContent("bought this week"));
    expect(within(panel()).getByLabelText("milk")).toBeChecked();
  });

  it("keeps what was typed when the editor refuses it", async () => {
    const change = open({ items: ["eggs"], declined: [] });
    change.mockResolvedValueOnce({ error: "At most 100 usuals." } as never);
    const box = within(panel()).getByLabelText("A new usual");
    fireEvent.change(box, { target: { value: "milk" } });
    fireEvent.click(button("Make it a usual"));
    await waitFor(() =>
      expect(panel()).toHaveTextContent("At most 100 usuals."),
    );
    expect(box).toHaveValue("milk");
  });
});
