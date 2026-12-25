import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InSeason } from "recipe-website-common/components/InSeason";
import {
  recipesByProduce,
  seasonItems,
} from "recipe-website-common/util/inSeason";
import {
  COUNTRY_KEY,
  regionOf,
  type RegionKey,
} from "recipe-website-common/util/produceSeasons";

/* `/in-season`'s client half (docs/in-season.md). */

const NAMES: [name: string, line: string][] = [
  ["Cranberry Relish", "12 oz fresh cranberries"],
  ...Array.from({ length: 6 }, (_, n): [string, string] => [
    `Apple Pie ${n}`,
    "6 apples",
  ]),
  ["Brussels Sprout Hash", "1 pound Brussels sprouts"],
  ["Swiss Chard Gratin", "1 bunch Swiss chard"],
  ["Orange Cake", "2 oranges"],
  ["Potato Soup", "4 potatoes"],
];
const book = recipesByProduce(
  NAMES.map(([name, line], date) => ({
    slug: name.toLowerCase().replaceAll(" ", "-"),
    name,
    date,
    ingredients: [line],
  })),
);

function show(region: RegionKey, { canChange = false } = {}) {
  const { name, place, chart, sources } = regionOf(region);
  const whole = region === COUNTRY_KEY;
  return render(
    <InSeason
      region={{ name, place, chart, sources, whole }}
      farther={whole ? [] : regionOf(COUNTRY_KEY).sources}
      items={seasonItems(region, book)}
      serverDay="2026-06-01"
      canChange={canChange}
    />,
  );
}
const section = (id: string) => within(screen.getByTestId(`in-season-${id}`));

describe("InSeason", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date(2026, 11, 10, 12) });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("opens on the reader's month, not the server's", () => {
    show("new-england");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "In season in December",
    );
    expect(screen.getByTestId("in-season-lead").textContent).toBe(
      "New England has 2 fruits and vegetables in season. It is the last month for cranberries.",
    );
    expect(
      section("here")
        .getAllByTestId("in-season-item")
        .map((item) => within(item).getByRole("heading").textContent),
    ).toEqual(["Cranberries", "Apples"]);
    expect(section("here").getAllByText("Last month")).toHaveLength(1);
  });

  it("links four recipes and a search for the rest", () => {
    show("new-england");
    const apples = section("here").getAllByTestId("in-season-item")[1];
    const links = within(apples).getAllByRole("link");
    expect(links).toHaveLength(5);
    expect(links[4].textContent).toBe("More with apples");
    expect(links[4].getAttribute("href")).toBe("/search?q=ingredient%3Aapple");
  });

  it("names what the book has nothing for", () => {
    show("new-england");
    const none = section("away").getByTestId("in-season-none").textContent;
    expect(none).toMatch(/^No recipe for these yet: .*parsnips.*\.$/);
    expect(none).not.toContain("Brussels");
    expect(
      section("always").getByRole("link", { name: "Potatoes" }),
    ).toBeTruthy();
    expect(
      section("always").queryByRole("link", { name: "Bananas" }),
    ).toBeNull();
  });

  it("turns to another month, and says so when nothing is fresh", () => {
    show("midwest");
    fireEvent.click(screen.getByRole("button", { name: "February" }));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "In season in February",
    );
    expect(screen.getByTestId("in-season-lead").textContent).toContain(
      "Nothing is fresh from the Midwest in February",
    );
    expect(screen.queryByTestId("in-season-here")).toBeNull();
    expect(
      screen
        .getByRole("button", { name: "February" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
  });

  it("offers another region to its owner alone", () => {
    show("new-england");
    expect(screen.queryByRole("link", { name: "Change region" })).toBeNull();
    cleanup();
    show("new-england", { canChange: true });
    expect(
      screen.getByRole("link", { name: "Change region" }).getAttribute("href"),
    ).toBe("/settings#region");
  });

  it("has nowhere farther away than the whole country", () => {
    show(COUNTRY_KEY);
    expect(screen.queryByTestId("in-season-away")).toBeNull();
    expect(
      section("here").getByRole("heading", { name: "Good now" }),
    ).toBeTruthy();
    expect(screen.queryByText("From farther away")).toBeNull();
  });
});
