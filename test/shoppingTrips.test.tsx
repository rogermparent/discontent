// Buy now, buy Thursday (`docs/shopping-trips.md`): what won't keep, the days
// offered, what waits, and the page's own flow from "Two trips?" to one again.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { ShoppingPage } from "../websites/recipe-website/common/components/ShoppingPage";
import type {
  ShoppingListState,
  ShoppingPageActions,
} from "../websites/recipe-website/common/components/ShoppingPage/useShoppingList";
import {
  addDays,
  dayKey,
  localDay,
} from "../websites/recipe-website/common/util/holidays";
import { shoppingStore } from "../websites/recipe-website/common/util/shoppingOfflineDb";
import {
  keepsShort,
  splitTrips,
  suggestedTrip,
  tripDayName,
  tripOptions,
} from "../websites/recipe-website/common/util/shoppingTrips";
import {
  DEFAULT_SHOPPING_SETTINGS,
  parseShoppingItem,
  type ShoppingItem,
} from "../websites/recipe-website/common/util/shoppingTypes";
import { overlay } from "../websites/recipe-website/common/util/shoppingOutbox";
import { leftWithOutbox } from "../websites/recipe-website/common/util/shoppingLeft";
import { buildShoppingView } from "../websites/recipe-website/common/util/shoppingView";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
}));

beforeEach(() => shoppingStore().clear({ outbox: true }));

const texts = (items: readonly ShoppingItem[]) => items.map((i) => i.text);

let n = 0;
const item = (text: string, extra: Partial<ShoppingItem> = {}) => ({
  id: `01${String((n += 1)).padStart(12, "0")}`,
  text,
  ...extra,
});

describe("what won't keep", () => {
  it.each([
    "1 lb salmon fillets, patted dry",
    "4 (6-ounce) skin-on salmon fillets",
    "1 pound cod",
    "1 1/2 lbs large shrimp, peeled and deveined",
    "1/2 cup chopped fresh cilantro",
    "1 bunch flat-leaf parsley",
    "1/4 cup basil leaves, torn",
    "2 teaspoons fresh dill",
    "fresh mint leaves, for garnish",
    "5 ounces baby spinach, washed and dried",
    "1 head romaine lettuce",
    "4 cups arugula",
    "1 cup mixed greens",
    "1 tsp chopped parsley",
    "1 pint strawberries",
    "2 cups fresh blueberries",
  ])("waits: %s", (line) => expect(keepsShort(line)).toBe(true));

  it.each([
    "2 cans tuna, drained",
    "1 (5-ounce) can tuna in olive oil",
    "2 tbsp fish sauce",
    "1 cup frozen blueberries",
    "10 oz frozen spinach, thawed",
    "1 tsp dried basil",
    "1 teaspoon basil",
    "1/2 tsp dill",
    "1 tsp mint extract",
    "1/4 cup strawberry jam",
    "1 tsp ground coriander",
    "4 oz smoked salmon",
    "2 sprigs rosemary",
    "1 bunch kale",
    "1 cup dried cranberries",
    "1 cup parsnips, diced",
    "2 lbs chicken thighs",
    "1 onion",
    "1 tbsp juniper berries",
    "2 tbsp salad dressing",
    "1 cup basil pesto",
  ])("is bought now: %s", (line) => expect(keepsShort(line)).toBe(false));
});

const TODAY = "2027-01-03"; // a Sunday

const week = () => [
  item("1 lb spaghetti", { day: "2027-01-04" }),
  item("1 bunch parsley", { day: "2027-01-04" }),
  item("5 ounces baby spinach", { day: "2027-01-06" }),
  item("1 lb salmon fillets", { day: "2027-01-08" }),
  item("1 bunch parsley", { day: "2027-01-08" }),
  item("2 lemons", { day: "2027-01-08" }),
  item("1 pint strawberries"),
];

describe("the days offered", () => {
  it("offers each day something could wait for, and starts at three off", () => {
    const items = week();
    const options = tripOptions(items, TODAY);
    expect(
      options.map(({ day, ids }) => [
        day,
        texts(items.filter((each) => ids.includes(each.id))),
      ]),
    ).toEqual([
      [
        "2027-01-04",
        [
          "1 bunch parsley",
          "5 ounces baby spinach",
          "1 lb salmon fillets",
          "1 bunch parsley",
        ],
      ],
      [
        "2027-01-05",
        ["5 ounces baby spinach", "1 lb salmon fillets", "1 bunch parsley"],
      ],
      [
        "2027-01-06",
        ["5 ounces baby spinach", "1 lb salmon fillets", "1 bunch parsley"],
      ],
      ["2027-01-07", ["1 lb salmon fillets", "1 bunch parsley"]],
      ["2027-01-08", ["1 lb salmon fillets", "1 bunch parsley"]],
    ]);
    expect(suggestedTrip(options)).toBe("2027-01-06");
  });

  it("offers none when it all keeps, is eaten soon, or says no day", () => {
    expect(tripOptions([item("1 lb cod")], TODAY)).toEqual([]);
    expect(
      tripOptions([item("1 lb cod", { day: "2027-01-05" })], TODAY),
    ).toEqual([]);
    expect(
      tripOptions([item("2 lemons", { day: "2027-01-09" })], TODAY),
    ).toEqual([]);
    /* Bought already, or eaten before today. */
    expect(
      tripOptions(
        [
          item("1 lb cod", { day: "2027-01-09", checked: true }),
          item("1 lb cod", { day: "2027-01-01" }),
        ],
        TODAY,
      ),
    ).toEqual([]);
  });

  it("names the day by its weekday within the week", () => {
    expect(tripDayName("2027-01-07", TODAY)).toBe("Thursday");
    expect(tripDayName("2027-01-10", TODAY)).toBe("Sun 10 Jan");
    expect(tripDayName("2027-01-07", null)).toBe("Thursday");
  });
});

describe("what waits", () => {
  const later = { buyOn: "2027-01-07" };

  it("waits until its day, then is on the list by itself", () => {
    const items = [item("1 onion"), item("1 lb cod", later)];
    for (const [today, waiting] of [
      [TODAY, ["1 lb cod"]],
      ["2027-01-06", ["1 lb cod"]],
      ["2027-01-07", []],
      ["2027-01-09", []],
      /* The server's first paint knows no day. */
      [null, ["1 lb cod"]],
    ] as const) {
      expect(texts(splitTrips(items, today).later)).toEqual(waiting);
    }
    expect(splitTrips(items, TODAY).day).toBe("2027-01-07");
  });

  it("is on this trip once ticked", () => {
    const items = [item("1 lb cod", { ...later, checked: true })];
    expect(splitTrips(items, TODAY)).toEqual({ now: items, later: [] });
  });

  it("splits an ingredient both halves use by its day", () => {
    const items = [
      item("1 cup chopped parsley"),
      item("2 cups chopped parsley", later),
    ];
    const labels = (some: ShoppingItem[]) =>
      buildShoppingView(some, DEFAULT_SHOPPING_SETTINGS).stores[0].sections[0]
        .rows[0].quantity;
    const { now, later: waiting } = splitTrips(items, TODAY);
    expect([labels(now), labels(waiting)]).toEqual(["1 cup", "2 cups"]);
  });

  it("keeps an amount somebody set for both halves whole, on this trip", () => {
    const items = [item("1 bunch parsley"), item("1 bunch parsley", later)];
    const ids = items.map(({ id }) => id);
    const layer = {
      id: "l1",
      by: { kind: "person" as const },
      ops: [{ op: "amount" as const, ids, amount: "3 bunches" }],
    };
    expect(
      splitTrips(items, TODAY, { layers: [layer as never] }).later,
    ).toEqual([]);
    expect(
      splitTrips(items, TODAY, {
        layers: [{ ...layer, on: false } as never],
      }).later,
    ).toHaveLength(1);
  });

  it("an `OR:` line goes with the line above it", () => {
    const from = { recipe: "tacos", day: "2027-01-08" };
    const items = [
      item("1 lb cod", { ...from, line: 0 }),
      item("OR: 1 lb firm tofu", { ...from, line: 1 }),
      item("1 onion", { ...from, line: 2 }),
    ];
    expect(tripOptions(items, TODAY)[2].ids).toEqual([
      items[0].id,
      items[1].id,
    ]);
    const moved = items.map((each, i) =>
      i < 1 ? { ...each, ...later } : each,
    );
    expect(texts(splitTrips(moved, TODAY).later)).toEqual([
      "1 lb cod",
      "OR: 1 lb firm tofu",
    ]);
  });
});

describe("the two fields", () => {
  it("are read back, and a broken one is dropped", () => {
    const stored = item("1 lb cod", { day: "2027-01-08", buyOn: "2027-01-07" });
    expect(parseShoppingItem(JSON.parse(JSON.stringify(stored)))).toEqual(
      stored,
    );
    expect(parseShoppingItem({ ...stored, day: "Friday", buyOn: 7 })).toEqual({
      id: stored.id,
      text: stored.text,
    });
  });

  it("stay on a line this device has a change waiting for", () => {
    const line = item("1 lb cod", { day: "2027-01-08", buyOn: "2027-01-07" });
    const entry = {
      list: "main",
      id: line.id,
      checked: true,
      at: 1,
      label: "cod",
    };
    expect(
      overlay([line], new Map([["main/x", entry as never]]), "main"),
    ).toEqual([{ ...line, checked: true }]);
  });

  it("what waits isn't left to buy on the bottom bar", () => {
    const items = [item("1 onion"), item("1 lb cod", { buyOn: "2027-01-07" })];
    const view = buildShoppingView(items, DEFAULT_SHOPPING_SETTINGS);
    const left = (today: string) =>
      leftWithOutbox(view, items, new Map(), "main", today);
    expect([left(TODAY), left("2027-01-07")]).toEqual([1, 2]);
  });
});

describe("the page", () => {
  const inDays = (ahead: number) =>
    dayKey(addDays(localDay(new Date()), ahead));
  let stored: ShoppingItem[];
  const update = vi.fn();

  function open(items: ShoppingItem[], mode = "plan") {
    stored = items;
    window.localStorage.setItem("shopping-mode", mode);
    update.mockReset();
    update.mockImplementation(
      async ({ buyOn }: { buyOn: { ids: string[]; day: string | null } }) => {
        stored = stored.map((each) =>
          buyOn.ids.includes(each.id)
            ? { ...each, buyOn: buyOn.day ?? undefined }
            : each,
        );
        return { items: stored, changed: true };
      },
    );
    const initial = {
      items,
      settings: DEFAULT_SHOPPING_SETTINGS,
      inventory: [],
      merges: [],
    } as unknown as ShoppingListState;
    const actions = {
      load: vi.fn(async () => ({ ...initial, items: stored })),
      update,
    } as unknown as ShoppingPageActions;
    render(<ShoppingPage initial={initial} actions={actions} />);
  }

  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ items: stored })),
    );
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    window.localStorage.clear();
  });

  const dinners = () => [
    item("1 onion", { day: inDays(1) }),
    item("1 lb salmon fillets", { day: inDays(5) }),
    item("1 pint strawberries", { day: inDays(5) }),
  ];
  const panel = () => screen.getByTestId("shopping-trips");
  const list = () => screen.getByTestId("shopping-list");

  it("plans a second trip, says what waits, and makes it one again", async () => {
    const items = dinners();
    open(items);
    expect(panel()).toHaveTextContent("Two trips?");
    /* Not the strawberries: somebody wants them now. */
    fireEvent.click(within(panel()).getByLabelText(/strawberries/));
    fireEvent.change(within(panel()).getByLabelText("Go again on"), {
      target: { value: inDays(4) },
    });
    fireEvent.click(within(panel()).getByRole("button", { name: /^Buy 1/ }));
    await waitFor(() =>
      expect(panel()).toHaveTextContent(/Second trip on \w+day/),
    );
    expect(update).toHaveBeenCalledExactlyOnceWith({
      buyOn: { ids: [items[1].id], day: inDays(4) },
    });
    await waitFor(() =>
      expect(within(panel()).getByRole("heading")).toHaveFocus(),
    );
    expect(screen.getByTestId("shopping-counts")).toHaveTextContent(
      /^2 to buy · 1 on \w+day/,
    );
    const waiting = screen.getByTestId("shopping-later");
    expect(waiting).toHaveTextContent("salmon");
    /* The rest can still go with it. */
    fireEvent.click(
      within(panel()).getByRole("button", { name: "Add 1 thing" }),
    );
    await waitFor(() => expect(waiting).toHaveTextContent("strawberries"));

    fireEvent.click(
      within(panel()).getByRole("button", { name: "Make it one trip" }),
    );
    await waitFor(() => expect(panel()).toHaveTextContent("Two trips?"));
    expect(screen.queryByTestId("shopping-later")).toBeNull();
    await waitFor(() =>
      expect(within(panel()).getByRole("heading")).toHaveFocus(),
    );
  });

  it("asks nothing when everything keeps", () => {
    open([item("1 onion", { day: inDays(5) })]);
    expect(screen.queryByTestId("shopping-trips")).toBeNull();
  });

  it("Shop shows this trip, with the rest folded under its day", async () => {
    const items = dinners().map((each, i) =>
      i > 0 ? { ...each, buyOn: inDays(4) } : each,
    );
    open(items, "shop");
    const waiting = await screen.findByTestId("shopping-later");
    expect(screen.getByTestId("shopping-progress")).toHaveTextContent(
      "0 of 1 ticked",
    );
    const fold = within(waiting).getByRole("button", { expanded: false });
    fireEvent.click(fold);
    /* Nice salmon today: ticked, it is this trip's. */
    fireEvent.click(within(waiting).getByLabelText("1 lb salmon fillets"));
    await waitFor(() =>
      expect(screen.getByTestId("shopping-progress")).toHaveTextContent(
        "1 of 2 ticked",
      ),
    );
    expect(waiting).not.toHaveTextContent("salmon");
    expect(list()).toHaveTextContent("strawberries");
  });

  it.each(["plan", "shop"])(
    "isn't empty between the trips, while something waits (%s)",
    async (mode) => {
      open([item("1 lb salmon fillets", { buyOn: inDays(4) })], mode);
      expect(await screen.findByTestId("shopping-later")).toHaveTextContent(
        /day · waits for the second trip1/,
      );
      expect(list()).toHaveTextContent("Nothing left to buy.");
      expect(list()).not.toHaveTextContent("empty");
    },
  );

  it("a row's menu moves it either way", async () => {
    const items = dinners().map((each, i) =>
      i === 1 ? { ...each, buyOn: inDays(4) } : each,
    );
    open(items);
    fireEvent.click(
      screen.getByRole("button", { name: "Options for 1 onion" }),
    );
    fireEvent.click(await screen.findByRole("button", { name: /^Buy it on/ }));
    await waitFor(() =>
      expect(update).toHaveBeenLastCalledWith({
        buyOn: { ids: [items[0].id], day: inDays(4) },
      }),
    );
  });
});
