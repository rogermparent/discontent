// How long made food keeps: the written table, what a recipe says itself, and
// which of the two a date goes by.

import { describe, expect, it } from "vitest";
import {
  KEEP_SOURCES,
  KEEP_TABLE,
  dishKind,
  keepFor,
  keepSpanText,
  keepUntil,
  keepWhy,
  readKeepSentence,
  readRecipeKeeps,
} from "recipe-website-common/util/keepTimes";

describe("the table", () => {
  it("names a page, opened on a day, for every row", () => {
    for (const row of Object.values(KEEP_TABLE)) {
      const source = KEEP_SOURCES[row.source];
      expect(source.url).toMatch(/^https:\/\/[^/]+\.(?:gov|edu)\//);
      expect(source.read).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it("gives cooked food an agency's fridge days, never a longer source's", () => {
    for (const row of Object.values(KEEP_TABLE)) {
      if ("limit" in row && row.limit) expect(row.source).not.toBe("colorado");
    }
    expect(KEEP_TABLE.dish).toMatchObject({
      source: "usda",
      fridge: { min: 3, max: 4, unit: "day" },
      freezer: { min: 3, max: 4, unit: "month" },
    });
  });

  it.each([
    ["Chicken Fried Rice", ["main"], "dish"],
    ["Beef Stew", ["soup"], "soup"],
    ["White Bean Chili", ["main"], "soup"],
    ["Chicken Pot Pie", ["main"], "dish"],
    ["Pumpkin Pie", ["dessert"], "pumpkinPie"],
    ["Coconut Cream Pie", ["dessert"], "custardPie"],
    ["Blueberry Pie", ["dessert"], "fruitPie"],
    ["Whoopie Pies", ["dessert"], "unknown"],
    ["Tuna Salad", ["sandwich"], "mixedSalad"],
    ["Greek Salad", ["salad"], "salad"],
    ["Sausage Egg Casserole", ["breakfast", "eggs"], "eggCasserole"],
    ["Tuna Noodle Casserole", ["main"], "dish"],
    ["Oatmeal Cookies", ["dessert"], "cookies"],
    ["Cream Cheese Cookies", ["dessert"], "unknown"],
    ["Pistachio Linzers", ["dessert"], "unknown"],
    ["Crab Cakes", ["main"], "dish"],
    ["Pancakes", ["breakfast"], "dish"],
    ["Bran Muffins", ["bread", "breakfast"], "muffins"],
    ["Sourdough Loaf", ["bread"], "bread"],
    ["Pizza Dough", ["bread"], "unknown"],
    ["Strawberry Jam", ["breakfast"], "unknown"],
    ["Granola", ["breakfast"], "unknown"],
    ["Alfredo Sauce", ["sauce"], "unknown"],
    ["Negroni", ["drink"], "unknown"],
    ["Dan's rice thing", undefined, "dish"],
  ])("reads %s", (name, tags, kind) => {
    expect(dishKind({ name, tags })).toBe(kind);
  });

  it("tells a frosted cake by its lines", () => {
    const cake = { name: "Carrot Cake", tags: ["dessert"] };
    expect(dishKind(cake)).toBe("cake");
    expect(
      dishKind({ ...cake, ingredients: [{ ingredient: "## Frosting" }] }),
    ).toBe("frostedCake");
  });
});

describe("the recipe's own words", () => {
  it.each([
    [
      "Leftovers keep in the refrigerator for 3 days.",
      { fridge: { max: 3, unit: "day" } },
    ],
    [
      "Keep covered in the fridge for up to 5 days.",
      { fridge: { max: 5, unit: "day" } },
    ],
    [
      "Cover and store leftovers at room temperature for 1–2 days or in the refrigerator for 4–5 days.",
      { fridge: { min: 4, max: 5, unit: "day" } },
    ],
    [
      "Store in the fridge for up to 4 days, or freeze for up to three months.",
      {
        fridge: { max: 4, unit: "day" },
        freezer: { max: 3, unit: "month" },
      },
    ],
    [
      "Leftovers will keep 4 days in the fridge and 2 months in the freezer.",
      {
        fridge: { max: 4, unit: "day" },
        freezer: { max: 2, unit: "month" },
      },
    ],
    [
      "Refrigerate leftovers for up to a week.",
      { fridge: { max: 1, unit: "week" } },
    ],
  ])("reads %s", (sentence, spans) => {
    const read = readKeepSentence(sentence);
    expect(
      Object.fromEntries(
        Object.entries(read).map(([place, { span }]) => [place, span]),
      ),
    ).toEqual(spans);
  });

  it.each([
    /* Ahead of the cooking, or a wait. */
    "The dough can stay in the fridge up to 7 days.",
    "Freeze the dough for up to 3 months.",
    "Refrigerate unbaked rolls for up to 2 days.",
    "Chill for at least 4 hours, or up to 2 days, in the refrigerator.",
    "Marinate in the refrigerator for up to 2 days.",
    "Thaw in the refrigerator and use within 2 days of storing.",
    /* A part of the dish. */
    "The dressing keeps in the refrigerator for up to 2 weeks.",
    /* No place, or no days. */
    "Store in an airtight container for 3 days.",
    "Store at room temperature for up to 2 days.",
    "Leftovers keep well in the fridge.",
    "Freeze for 30 minutes.",
  ])("leaves %s", (sentence) => {
    expect(readKeepSentence(sentence)).toEqual({});
  });

  it("reads a part when the dish is one", () => {
    expect(
      readKeepSentence("The dressing keeps in the refrigerator for 2 weeks.", {
        name: "Ranch Dressing",
      }).fridge?.span,
    ).toEqual({ max: 2, unit: "week" });
  });

  it("takes a plain refrigerate from a note, not from a step", () => {
    const text = "Cover and refrigerate for up to 3 days.";
    expect(readRecipeKeeps({ name: "Slaw", notes: [text] })).toHaveProperty(
      "fridge",
    );
    expect(
      readRecipeKeeps({ name: "Slaw", instructions: [{ name: "", text }] }),
    ).toEqual({});
  });

  it("goes by the shortest of two", () => {
    expect(
      readRecipeKeeps({
        name: "Dal",
        notes: ["Leftovers keep in the fridge for up to 5 days."],
        instructions: [
          { name: "", text: "Store in the fridge for 3 days." },
        ] as never,
      }).fridge?.span.max,
    ).toBe(3);
  });
});

describe("the date", () => {
  const dal = (note?: string) => ({
    name: "Dal",
    tags: ["main"],
    ...(note ? { notes: [note] } : {}),
  });

  it("goes by the USDA when the recipe says nothing", () => {
    const answer = keepFor(dal(), "fridge");
    expect(answer.by).toBe("usda");
    expect(keepWhy(answer, "fridge")).toBe(
      "The USDA says 3 to 4 days in the fridge.",
    );
  });

  it("goes by the recipe when it says less", () => {
    const answer = keepFor(
      dal("Leftovers keep in the fridge for 2 days."),
      "fridge",
    );
    expect(answer).toMatchObject({ by: "recipe", span: { max: 2 } });
  });

  it("goes by the USDA, and says both, when the recipe says more", () => {
    const answer = keepFor(
      dal("Leftovers keep in the fridge for up to 7 days."),
      "fridge",
    );
    expect(answer).toMatchObject({ by: "usda", span: { max: 4 } });
    expect(keepWhy(answer, "fridge")).toBe(
      "The USDA says 3 to 4 days in the fridge; the recipe says 7 days. The date goes by the shorter one.",
    );
  });

  it("takes the recipe's freezer time, which is about taste", () => {
    expect(keepFor(dal("Freeze for up to 6 months."), "freezer")).toMatchObject(
      { by: "recipe", span: { max: 6, unit: "month" } },
    );
  });

  it("gives anything thawed the USDA's days", () => {
    const cookies = { name: "Oatmeal Cookies", tags: ["dessert"] };
    expect(keepFor(cookies, "fridge", { thawed: true })).toMatchObject({
      by: "usda",
      span: { max: 4, unit: "day" },
    });
  });

  it("says when a dish freezes badly, and when nothing says", () => {
    const salad = keepFor({ name: "Egg Salad" }, "freezer");
    expect(salad.span).toBeUndefined();
    expect(keepWhy(salad, "freezer")).toBe(
      "FoodSafety.gov says this kind of dish doesn't freeze well.",
    );
    const jam = keepFor({ name: "Plum Jam" }, "fridge");
    expect(jam.span).toBeUndefined();
    expect(keepWhy(jam, "fridge")).toBe(
      "The recipe doesn't say how long it keeps.",
    );
  });

  it("counts days, weeks and calendar months", () => {
    expect(keepUntil("2026-12-29", { max: 4, unit: "day" })).toBe("2027-01-02");
    expect(keepUntil("2026-12-29", { max: 1, unit: "week" })).toBe(
      "2027-01-05",
    );
    expect(keepUntil("2026-10-31", { max: 4, unit: "month" })).toBe(
      "2027-02-28",
    );
    expect(keepUntil("2026-12-15", { max: 12, unit: "month" })).toBe(
      "2027-12-15",
    );
    expect(keepSpanText({ max: 1, unit: "month" })).toBe("1 month");
  });

  it("never calls food safe", () => {
    for (const name of ["Dal", "Egg Salad", "Plum Jam", "Bran Muffins"]) {
      for (const place of ["fridge", "freezer"] as const) {
        expect(keepWhy(keepFor({ name }, place), place)).not.toMatch(
          /\bsafe\b/i,
        );
      }
    }
  });
});
