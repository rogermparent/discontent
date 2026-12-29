// An empty shopping list says where to go next: another list with lines left,
// the plans ahead, all the plans, the recipes.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { ShoppingPage } from "../websites/recipe-website/common/components/ShoppingPage";
import type {
  ShoppingListState,
  ShoppingPageActions,
} from "../websites/recipe-website/common/components/ShoppingPage/useShoppingList";
import {
  dayKey,
  localDay,
} from "../websites/recipe-website/common/util/holidays";
import { shoppingStore } from "../websites/recipe-website/common/util/shoppingOfflineDb";
import {
  PLANS_AHEAD_READ,
  plansAhead,
  type ShoppingPlanAhead,
} from "../websites/recipe-website/common/util/shoppingPlansAhead";
import type { ShoppingListSummary } from "../websites/recipe-website/common/util/shoppingLists";
import { DEFAULT_SHOPPING_SETTINGS } from "../websites/recipe-website/common/util/shoppingTypes";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
}));

const DAY = 86_400_000;
const utc = (day: string) => Date.parse(`${day}T00:00:00Z`);

describe("the plans read for an empty list", () => {
  const now = utc("2026-12-25") + 5 * 3_600_000;
  const row = (slug: string, date: number, kind = "meal-plan" as const) => ({
    slug,
    name: slug,
    date,
    kind,
  });
  const none = async () => [];

  it("keeps meal plans near or ahead, soonest first, and no collections", async () => {
    const plans = await plansAhead(
      [
        row("new-year", utc("2027-01-01")),
        row("christmas", utc("2026-12-25")),
        row("october", utc("2026-10-19")),
        { ...row("cookies", utc("2026-12-26")), kind: "collection" as const },
      ],
      none,
      now,
    );
    expect(plans.map((plan) => plan.slug)).toEqual(["christmas", "new-year"]);
    expect(plans[0]).toMatchObject({
      shape: true,
      start: "2026-12-25",
      end: "2026-12-25",
    });
  });

  it("knows a whole-day plan's last day, and copes with one it can't read", async () => {
    const plans = await plansAhead(
      [row("week", utc("2026-12-21")), row("broken", utc("2026-12-28"))],
      async (slug) => {
        if (slug === "broken") throw new Error("gone");
        return [{ day: 1 }, { day: 7 }];
      },
      now,
    );
    expect(plans).toMatchObject([
      { slug: "week", wholeDay: true, end: "2026-12-27" },
      { slug: "broken", end: "2026-12-28" },
    ]);
  });

  it("reads a few on each side of today, however many there are", async () => {
    const read = vi.fn(none);
    const plans = await plansAhead(
      Array.from({ length: 40 }, (_, i) =>
        row(`p${i}`, utc("2026-12-05") + i * DAY),
      ),
      read,
      now,
    );
    expect(read).toHaveBeenCalledTimes(2 * PLANS_AHEAD_READ);
    /* The nearest on each side, not the furthest. */
    expect(plans.map((plan) => plan.start)).toContain("2026-12-25");
    expect(plans.map((plan) => plan.start)).toContain("2026-12-27");
  });
});

describe("/shopping with nothing to buy", () => {
  beforeEach(() => shoppingStore().clear({ outbox: true }));
  afterEach(() => {
    cleanup();
    window.localStorage.clear();
  });

  const ahead = (slug: string, days: number): ShoppingPlanAhead => {
    const at = new Date();
    at.setDate(at.getDate() + days);
    const start = dayKey(localDay(at));
    return {
      slug,
      name: `Plan ${slug}`,
      date: utc(start),
      shape: true,
      start,
      end: start,
      holidays: [],
    };
  };
  const list = (
    id: string,
    left: number,
    extra: Partial<ShoppingListSummary> = {},
  ): ShoppingListSummary => ({
    id,
    name: `List ${id}`,
    items: 9,
    left,
    ...extra,
  });

  function open(
    mode: "plan" | "shop",
    {
      items = [],
      plans = [],
      lists = [],
    }: {
      items?: object[];
      plans?: ShoppingPlanAhead[];
      lists?: ShoppingListSummary[];
    },
  ) {
    window.localStorage.setItem("shopping-mode", mode);
    const initial = {
      items,
      settings: DEFAULT_SHOPPING_SETTINGS,
      inventory: [],
      merges: [],
    } as unknown as ShoppingListState;
    render(
      <ShoppingPage
        initial={initial}
        actions={
          {
            load: vi.fn(async () => initial),
          } as unknown as ShoppingPageActions
        }
        lists={{ lists, plans: [], create: vi.fn(), edit: vi.fn() }}
        plansAhead={plans}
      />,
    );
  }
  const links = () =>
    within(screen.getByTestId("shopping-empty"))
      .queryAllByRole("link")
      .map((link) => [link.textContent, link.getAttribute("href")]);

  it.each(["plan", "shop"] as const)(
    "points at the next plans, all plans and the recipes (%s)",
    (mode) => {
      open(mode, {
        plans: [ahead("over", -3), ahead("a", 0), ahead("b", 1), ahead("c", 2)],
      });
      expect(screen.getByTestId("shopping-empty")).toHaveTextContent(
        `The list is empty. Add lines ${mode === "plan" ? "above" : "below"}, or start from one of these.`,
      );
      expect(links()).toEqual([
        ["Plan atoday", "/group/a"],
        ["Plan btomorrow", "/group/b"],
        ["Pick a meal plan", "/groups"],
        ["Find a recipe", "/search"],
      ]);
    },
  );

  it("offers another list that has something left, never this one", () => {
    open("shop", {
      lists: [
        list("main", 0, { main: true }),
        list("01party", 6),
        list("01done", 0),
        list("01old", 4, { archived: true }),
      ],
    });
    expect(links()[0]).toEqual([
      "List 01party6 left",
      "/shopping?list=01party",
    ]);
    expect(links()).toHaveLength(3);
  });

  it("doesn't call a list empty whose lines are all ticked", () => {
    const items = [{ id: "0110", text: "4 lemons", checked: true }];
    open("plan", { items, plans: [ahead("a", 0)] });
    expect(screen.getByTestId("shopping-empty")).toHaveTextContent(
      "Nothing left to buy. 1 ticked.",
    );
    expect(links()).toEqual([]);
  });
});
