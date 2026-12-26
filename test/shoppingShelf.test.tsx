// What was bought, put on the shelf (`docs/shopping-shelf.md`): what is
// offered, and Shop's own flow from Done shopping to the shelf and back.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { ShoppingPage } from "../websites/recipe-website/common/components/ShoppingPage";
import {
  CLEAR_UNDO_MS,
  type ShoppingListState,
  type ShoppingPageActions,
} from "../websites/recipe-website/common/components/ShoppingPage/useShoppingList";
import { parseOverlay } from "../websites/recipe-website/common/util/inventoryText";
import { shoppingStore } from "../websites/recipe-website/common/util/shoppingOfflineDb";
import { shelfOffer } from "../websites/recipe-website/common/util/shoppingShelf";
import { DEFAULT_SHOPPING_SETTINGS } from "../websites/recipe-website/common/util/shoppingTypes";
import { buildShoppingView } from "../websites/recipe-website/common/util/shoppingView";

/* One store a page (in memory here), so one test's changes met the next's. */
beforeEach(() => shoppingStore().clear({ outbox: true }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
}));

const settings = (features: object = {}) => ({
  ...DEFAULT_SHOPPING_SETTINGS,
  features: { ...DEFAULT_SHOPPING_SETTINGS.features, ...features },
});

const items = (texts: string[]) =>
  texts.map((text, i) => ({ id: `01${i + 10}`, text, checked: true as const }));

const offered = (texts: string[], inventory: string[] = [], features = {}) =>
  shelfOffer(
    buildShoppingView(items(texts), settings(features)).checked,
    inventory,
  );

describe("what is offered", () => {
  it("names things as the shelf does, with how much was bought", () => {
    expect(
      offered(["4 eggs", "6 eggs", "5 lb potatoes", "2 cans tomatoes"]).items,
    ).toEqual([
      { name: "eggs", quantity: "10" },
      { name: "potatoes", quantity: "5 lb" },
      { name: "canned tomatoes", quantity: "2 cans" },
    ]);
  });

  it("reads each line's name with Merge off, and offers it once", () => {
    const { items: found } = offered(
      ["2 onions", "1 cup onion, chopped", "paper towels"],
      [],
      { merge: false },
    );
    expect(found.map((item) => item.name)).toEqual(["onion", "paper towel"]);
  });

  it("leaves out salt and what is there already, and says so", () => {
    expect(
      offered(
        ["2 tsp kosher salt", "4 lemons", "1 cup lemon juice", "black beans"],
        ["lemon", "any bean"],
      ),
    ).toEqual({
      /* Lemons at home are no bottle of lemon juice. */
      items: [{ name: "lemon juice", quantity: "1 cup" }],
      already: ["kosher salt", "lemons", "black beans"],
      /* Bought again, as the shelf spells it; a pattern is no one thing. */
      again: ["lemon"],
    });
  });
});

describe("Done shopping, then the shelf", () => {
  const calls: { url: string; body: Record<string, string[]> }[] = [];
  let shelf: string[];

  beforeEach(() => {
    calls.length = 0;
    shelf = ["olive oil"];
    window.localStorage.setItem("shopping-mode", "shop");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (!init?.body) return new Response("{}");
        const body = JSON.parse(String(init.body)) as Record<string, string[]>;
        calls.push({ url, body });
        if (url !== "/api/inventory") return Response.json({ items: [] });
        const added = (body.add ?? []).filter((item) => !shelf.includes(item));
        shelf = [...shelf, ...added].filter(
          (item) => !body.remove?.includes(item),
        );
        return Response.json({ items: shelf, added });
      }),
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    window.localStorage.clear();
  });

  const toShelf = () =>
    calls.filter((call) => call.url === "/api/inventory").map((c) => c.body);
  const onDevice = () =>
    parseOverlay(window.localStorage.getItem("make-inventory-v1")).added;

  function open(texts: string[], inventory = ["olive oil"]) {
    const initial = {
      items: items(texts),
      settings: settings(),
      inventory,
      merges: [],
    } as unknown as ShoppingListState;
    const actions = {
      load: vi.fn(async () => initial),
    } as unknown as ShoppingPageActions;
    render(<ShoppingPage initial={initial} actions={actions} />);
  }

  const finish = () =>
    fireEvent.click(screen.getByRole("button", { name: "Done shopping" }));
  const sheet = () => screen.findByTestId("shopping-put-away");
  const press = (name: string | RegExp) =>
    fireEvent.click(screen.getByRole("button", { name }));

  it("adds what is still ticked as one change, and takes it off again", async () => {
    open(["4 lemons", "1 cup heavy cream", "dinner rolls", "olive oil"]);
    finish();
    const asked = await sheet();
    expect(asked).toHaveTextContent("You bought 4 things.");
    expect(asked).toHaveTextContent("At home already: olive oil.");
    fireEvent.click(within(asked).getByLabelText(/dinner rolls/));
    press("Add 2 things");

    await waitFor(() =>
      expect(toShelf()).toEqual([{ add: ["lemons", "heavy cream"] }]),
    );
    /* What can I make? counts this device's own list, so they are there too. */
    expect(onDevice()).toEqual(["lemons", "heavy cream"]);
    const notice = await screen.findByTestId("shopping-shelved");
    expect(notice).toHaveTextContent("2 things went on your shelf.");
    expect(
      within(notice).getByRole("link", { name: "What can I make?" }),
    ).toHaveAttribute("href", "/make");

    press("Take them off");
    await waitFor(() =>
      expect(toShelf().at(-1)).toEqual({ remove: ["lemons", "heavy cream"] }),
    );
    expect(shelf).toEqual(["olive oil"]);
    expect(onDevice()).toEqual([]);
    expect(notice).toHaveTextContent("Taken off your shelf again.");
  });

  it("leaves this device's own list alone where Make counts the shared one", async () => {
    window.localStorage.setItem(
      "make-settings-v1",
      JSON.stringify({ source: "saved" }),
    );
    open(["4 lemons"]);
    finish();
    await sheet();
    press("Add 1 thing");
    await waitFor(() => expect(toShelf()).toEqual([{ add: ["lemons"] }]));
    expect(onDevice()).toEqual([]);
  });

  it("never takes off what the editor had before this page knew", async () => {
    shelf = ["olive oil", "lemons"];
    open(["4 lemons", "1 cup heavy cream"]);
    finish();
    await sheet();
    press("Add 2 things");
    await waitFor(() => expect(toShelf()).toHaveLength(1));
    press("Take them off");
    await waitFor(() =>
      expect(toShelf().at(-1)).toEqual({ remove: ["heavy cream"] }),
    );
    expect(shelf).toEqual(["olive oil", "lemons"]);
  });

  it("Not this time adds nothing, and the clear can still be undone", async () => {
    open(["4 lemons", "1 cup heavy cream"]);
    vi.useFakeTimers();
    finish();
    await act(() => vi.advanceTimersByTimeAsync(CLEAR_UNDO_MS * 2));
    /* The question is still up, so nothing has gone for good. */
    press("Not this time");
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    expect(screen.queryByTestId("shopping-put-away")).toBeNull();
    press("Undo");
    expect(screen.getByTestId("shopping-ticked")).toBeInTheDocument();

    finish();
    press("Not this time");
    await act(() => vi.advanceTimersByTimeAsync(CLEAR_UNDO_MS + 1_000));
    expect(calls.map((call) => call.body)).toEqual([
      { remove: ["0110", "0111"] },
    ]);
  });

  it("says what was bought again, once the clear can't be undone", async () => {
    open(["1 cup olive oil", "1 tsp salt"]);
    vi.useFakeTimers();
    finish();
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    press("Undo");
    await act(() => vi.advanceTimersByTimeAsync(CLEAR_UNDO_MS + 1_000));
    expect(calls).toEqual([]);

    finish();
    await act(() => vi.advanceTimersByTimeAsync(CLEAR_UNDO_MS + 1_000));
    expect(toShelf()).toEqual([{ add: ["olive oil"] }]);
    expect(shelf).toEqual(["olive oil"]);
    expect(onDevice()).toEqual([]);
  });

  it("asks nothing when all of it is at home already", async () => {
    open(["olive oil", "1 tsp salt"]);
    finish();
    expect(
      await screen.findByRole("button", { name: "Undo" }),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("shopping-put-away")).toBeNull();
  });

  it("shows four of a long shop, and the rest on a tap", async () => {
    const bought = "eggs milk potatoes carrots onions celery parsley thyme";
    open(bought.split(" "));
    finish();
    const asked = await sheet();
    expect(within(asked).getAllByRole("checkbox")).toHaveLength(4);
    press("4 more");
    expect(within(asked).getAllByRole("checkbox")).toHaveLength(8);
    press("Add 8 things");
    await waitFor(() => expect(toShelf()[0].add).toHaveLength(8));
  });
});

describe("the screen in Shop", () => {
  const request = vi.fn(async () => ({
    released: false,
    addEventListener: () => undefined,
    release: async () => undefined,
  }));

  beforeEach(() => {
    request.mockClear();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}")),
    );
    Object.defineProperty(navigator, "wakeLock", {
      configurable: true,
      value: { request },
    });
  });
  afterEach(() => {
    cleanup();
    delete (navigator as { wakeLock?: unknown }).wakeLock;
    vi.unstubAllGlobals();
    window.localStorage.clear();
  });

  const page = (texts: string[]) => (
    <ShoppingPage
      initial={
        {
          items: items(texts),
          settings: settings(),
          inventory: [],
        } as unknown as ShoppingListState
      }
      actions={{ load: vi.fn() } as unknown as ShoppingPageActions}
    />
  );

  it("stays on by itself, until it is turned off on this device", async () => {
    window.localStorage.setItem("shopping-mode", "shop");
    const { unmount } = render(page(["4 lemons"]));
    fireEvent.click(
      await screen.findByRole("button", { name: "Screen stays on" }),
    );
    expect(
      await screen.findByRole("button", { name: "Screen can sleep" }),
    ).toBeInTheDocument();
    unmount();
    request.mockClear();
    render(page(["4 lemons"]));
    await screen.findByRole("button", { name: "Screen can sleep" });
    expect(request).not.toHaveBeenCalled();
  });

  it("is left alone at home (Plan), and with nothing on the list", async () => {
    window.localStorage.setItem("shopping-mode", "plan");
    const { unmount } = render(page(["4 lemons"]));
    expect(screen.queryByTestId("shop-screen")).toBeNull();
    unmount();
    window.localStorage.setItem("shopping-mode", "shop");
    render(page([]));
    expect(screen.queryByTestId("shop-screen")).toBeNull();
    expect(request).not.toHaveBeenCalled();
  });
});
