// What to use first of what's on hand: the written table, and which things
// have been there longest against it.

import { describe, expect, it } from "vitest";
import {
  FRESH_SOURCES,
  FRESH_TABLE,
  daysHereText,
  firstToUse,
  freshRow,
  freshSaysText,
} from "recipe-website-common/util/freshKeeps";
import { keepSpanText } from "recipe-website-common/util/keepTimes";

const says = (item: string) => {
  const row = freshRow(item);
  return row && `${row.source}: ${keepSpanText(row.span)}`;
};

describe("the table", () => {
  it("names a page, opened on a day, for every row", () => {
    for (const { source } of FRESH_TABLE) {
      expect(FRESH_SOURCES[source].url).toMatch(/^https:\/\//);
      expect(FRESH_SOURCES[source].read).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it.each([
    ["spinach", "clemson: 1 to 2 weeks"],
    ["Baby Spinach", "clemson: 1 to 2 weeks"],
    ["buttermilk", "clemson: 1 to 2 weeks"],
    ["whole milk", "clemson: 5 to 7 days"],
    ["heavy cream", "clemson: 10 days"],
    ["sour cream", "clemson: 4 weeks"],
    ["cream cheese", "colorado: 2 weeks"],
    ["mushrooms", "clemson: 2 to 7 days"],
    ["strawberries", "clemson: 2 to 3 days"],
    ["cherry tomatoes", "clemson: 1 week"],
    ["red bell pepper", "clemson: 1 week"],
    ["cilantro, chopped", "clemson: 2 to 3 weeks"],
    ["limes", "clemson: 2 weeks"],
    ["chicken thighs", "chart: 1 to 2 days"],
    ["ground beef", "chart: 1 to 2 days"],
    ["pork chops", "chart: 3 to 5 days"],
    ["sweet vermouth", "testKitchen: 2 months"],
    ["dry vermouth", "testKitchen: 2 months"],
  ])("knows %s", (item, row) => {
    expect(says(item)).toBe(row);
  });

  it.each([
    "canned tomatoes",
    "coconut milk",
    "almond milk",
    "evaporated milk",
    "ice cream",
    "Irish cream",
    "cream of tartar",
    "peanut butter",
    "black pepper",
    "cayenne pepper",
    "red pepper flakes",
    "lemon juice",
    "lime cordial",
    "maraschino cherries",
    "dried parsley",
    "frozen spinach",
    "chicken broth",
    "tomato paste",
    "onion powder",
    "apple cider vinegar",
    "pineapple juice",
    "simple syrup",
    "gin",
    "salt",
    "any bean",
    "/milk|cream/",
  ])("has no row for %s", (item) => {
    expect(says(item)).toBeUndefined();
  });
});

describe("what comes first", () => {
  const since = {
    spinach: "2026-12-16",
    buttermilk: "2026-12-14",
    berries: "2026-12-20",
    limes: "2026-12-24",
    gin: "2026-01-01",
  };
  const items = ["berries", "buttermilk", "gin", "kale", "limes", "spinach"];

  it("lists what is past half its time, the least left first", () => {
    const { first, over } = firstToUse(items, since, "2026-12-25");
    expect(first.map(({ item, days, left }) => [item, days, left])).toEqual([
      ["buttermilk", 11, 3],
      ["spinach", 9, 5],
    ]);
    /* Over its time: to look at. No row, no day, or new: not there. */
    expect(over.map(({ item, left }) => [item, left])).toEqual([
      ["berries", -2],
    ]);
  });

  it("lists what has two days left, but nothing put away today", () => {
    const at = (today: string) =>
      firstToUse(["berries"], { berries: "2026-12-20" }, today);
    expect(at("2026-12-20").first).toEqual([]);
    expect(at("2026-12-21").first).toHaveLength(1);
    expect(at("2026-12-23").first).toHaveLength(1);
    expect(at("2026-12-24").over).toHaveLength(1);
  });

  it("finds a day by any spelling of the item", () => {
    expect(
      firstToUse(["Crème fraîche", "Spinach"], since, "2026-12-25").first,
    ).toHaveLength(1);
  });

  it("says how long and who says so, never that it is off or safe", () => {
    const { first } = firstToUse(items, since, "2026-12-25");
    expect(freshSaysText(first[0])).toBe(
      "Clemson Extension says 1 to 2 weeks.",
    );
    expect(daysHereText(1)).toBe("1 day");
    expect(daysHereText(20)).toBe("20 days");
    expect(daysHereText(36)).toBe("5 weeks");
  });
});
