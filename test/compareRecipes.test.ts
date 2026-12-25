// @vitest-environment node
//
// Recipes side by side: a recipe as a comparison reads it, then the lining up,
// the sizes and the sentence.
import { describe, expect, it } from "vitest";
import {
  compareFacts,
  compareHref,
  compareRows,
  compareScales,
  compareSizeNote,
  compareSizes,
  compareSlugs,
  compareSummary,
  findNamed,
  likeNamed,
  ratioNote,
  type CompareRow,
  type CompareSide,
  type CompareSize,
} from "../websites/recipe-website/common/util/compareRecipes";
import {
  compareSide,
  compareTables,
} from "../websites/recipe-website/common/util/compareSide";
import type { Recipe } from "../websites/recipe-website/common/controller/types";

const tables = compareTables([], { entries: [] });
/** A line as it is stored: its first number tagged. */
const line = (text: string) => ({
  ingredient: text.replace(
    /^[\d/. ]*\d/,
    (amount) => `<Multiplyable baseNumber="${amount}" />`,
  ),
});
const side = (
  name: string,
  ingredients: string[],
  rest: Partial<Recipe> = {},
): CompareSide =>
  compareSide(
    name.toLowerCase().replace(/\W+/g, "-"),
    { name, date: 1, ingredients: ingredients.map(line), ...rest } as Recipe,
    tables,
  );
const bake = (text: string) => ({ instructions: [{ text }] });

const CLASSIC = side(
  "Classic Pumpkin Pie",
  [
    "1 can (15 oz) pumpkin puree",
    "3 large eggs",
    "1 cup heavy cream",
    "3/4 cup packed light brown sugar",
    "1 teaspoon ground ginger",
    "1/2 teaspoon salt",
  ],
  {
    recipeYield: '<Multiplyable baseNumber="8" /> servings',
    prepTime: 30,
    cookTime: 60,
    ...bake("Bake at 350°F for 55 minutes."),
  },
);
const CREAMY = side(
  "Creamy Pumpkin Pie",
  [
    "1 can (15 oz) canned pumpkin",
    "3 eggs",
    "2 cups heavy whipping cream",
    "3/4 cup dark brown sugar",
    "1 teaspoon ginger",
    "1/4 cup maple syrup",
    "Kosher salt, to taste",
  ],
  {
    recipeYield: "8 slices",
    prepTime: 20,
    cookTime: 45,
    ...bake("Preheat the oven to 375°F. Bake 45 minutes."),
  },
);

const rowsAt = (sides: CompareSide[], size: CompareSize) =>
  compareRows(sides, compareScales(sides, size));
const row = (rows: CompareRow[], key: string) =>
  rows.find((each) => each.key === key);

describe("recipes in a link", () => {
  it("reads up to four, each once, and no path", () => {
    expect(compareSlugs("a,b,,a, c ,d,e")).toEqual(["a", "b", "c", "d"]);
    expect(compareSlugs(["a", "b"])).toEqual(["a", "b"]);
    expect(compareSlugs("../x,a/b,.hidden")).toEqual([]);
    expect(compareSlugs(undefined)).toEqual([]);
  });
  it("writes the same link back", () => {
    expect(compareHref([])).toBe("/compare");
    expect(compareHref(["a", "b"], "flour")).toBe("/compare?r=a,b&size=flour");
  });
});

describe("lining up", () => {
  const rows = rowsAt([CLASSIC, CREAMY], "servings");

  it("puts one ingredient in one row, whatever it is called", () => {
    expect(rows.map(({ key }) => key)).toEqual([
      "pumpkin puree",
      "egg",
      "heavy cream",
      "brown sugar",
      "ginger",
      "salt",
      "maple syrup",
    ]);
    expect(rows.at(-1)).toMatchObject({ shared: false, same: false });
    expect(rows.at(-1)!.cells[0]).toBeNull();
  });

  it("says what differs, and which kind each uses", () => {
    expect(row(rows, "heavy cream")!.cells).toEqual([
      { amount: "1 cup", differs: true, lines: 1 },
      { amount: "2 cups", note: "twice as much", differs: true, lines: 1 },
    ]);
    expect(row(rows, "egg")).toMatchObject({ label: "eggs", same: true });
    const sugar = row(rows, "brown sugar")!;
    expect(sugar.same).toBe(false);
    expect(sugar.cells.map((cell) => cell?.name)).toEqual([
      "light brown sugar",
      "dark brown sugar",
    ]);
    expect(row(rows, "salt")!.cells[1]).toMatchObject({ amount: "as needed" });
  });

  it("keeps milk apart from coconut milk, and butter from peanut butter", () => {
    const keys = rowsAt(
      [
        side("A", [
          "1 cup whole milk",
          "1/2 cup unsalted butter",
          "1 cup sugar",
        ]),
        side("B", [
          "1 cup coconut milk",
          "1/2 cup creamy peanut butter",
          "1 cup powdered sugar",
        ]),
      ],
      "written",
    );
    expect(keys.every(({ shared }) => !shared)).toBe(true);
    expect(keys).toHaveLength(6);
  });

  it("adds up a recipe's lines of one thing", () => {
    const [butter] = rowsAt(
      [
        side("Plain", ["1/2 cup butter"]),
        side("Frosted", [
          "1/2 cup unsalted butter",
          "1/2 cup butter, softened",
        ]),
      ],
      "written",
    );
    expect(butter.cells[1]).toMatchObject({
      amount: "1 cup",
      lines: 2,
      note: "twice as much",
    });
  });

  it("sets cups beside grams, and sticks beside cups", () => {
    const [flour, butter] = rowsAt(
      [
        side("Cups", ["2 cups all-purpose flour", "1 cup butter"]),
        side("Grams", ["240 g plain flour", "2 sticks butter"]),
      ],
      "written",
    );
    expect(flour.cells[1]!.note).toBeUndefined();
    expect(butter.cells[1]!.note).toBeUndefined();
  });

  it("keeps a line it can't read a name from", () => {
    const rows = rowsAt(
      [side("A", ["1 egg"]), side("B", ["1 egg", "1 cup"])],
      "written",
    );
    expect(rows).toHaveLength(2);
    expect(rows[1].cells[1]!.amount).toBe("1 cup");
  });
});

describe("one size", () => {
  const cookies = (name: string, flour: string, sugar: string, makes: string) =>
    side(
      name,
      [`${flour} all-purpose flour`, `${sugar} sugar`, "1 cup butter"],
      { recipeYield: makes },
    );
  const small = cookies("Small", "2 cups", "1 cup", "24 cookies");
  const big = cookies("Big", "4 cups", "2 cups", "18 cookies");

  it("goes by flour for baking, and leaves the first as it is", () => {
    const sides = [small, big];
    expect(compareSizes(sides)).toEqual(["flour", "servings", "written"]);
    expect(compareScales(sides, "flour")).toEqual([1, 0.5]);
    const rows = rowsAt(sides, "flour");
    expect(row(rows, "sugar")).toMatchObject({ same: true });
    expect(row(rows, "butter")!.cells[1]).toMatchObject({
      amount: "½ cup",
      note: "half as much",
    });
    expect(compareSizeNote(sides, "flour")).toBe(
      "Each is brought to the 240 g of flour in Small.",
    );
  });

  it("goes by servings for the rest, and says when that is a guess", () => {
    expect(compareSizes([CLASSIC, CREAMY])).toEqual(["servings", "written"]);
    expect(compareSizeNote([CLASSIC, CREAMY], "servings")).toBe(
      "Each is brought to 8 servings, as many as Classic Pumpkin Pie.",
    );
    const pie = side("Pie", ["3 eggs"], { recipeYield: "one 9-inch pie" });
    expect(compareSizeNote([CLASSIC, pie], "servings")).toContain("about 8");
  });

  it("offers only what every recipe has", () => {
    expect(compareSizes([CLASSIC, side("No yield", ["3 eggs"])])).toEqual([
      "written",
    ]);
  });

  it("goes by the ounces a drink pours", () => {
    const drink = (name: string, lines: string[]) =>
      side(name, lines, { tags: ["drink"], recipeYield: "1 drink" });
    const sides = [
      drink("Daiquiri", ["2 oz white rum", "1 oz fresh lime juice"]),
      drink("Big Daiquiri", ["4 oz light rum", "2 oz lime juice"]),
    ];
    expect(compareSizes(sides)[0]).toBe("pour");
    const rows = rowsAt(sides, "pour");
    expect(row(rows, "rum")!.cells.map((cell) => cell?.amount)).toEqual([
      "2 oz",
      "2 oz",
    ]);
    expect(compareSizeNote(sides, "pour")).toContain("3 oz that Daiquiri");
  });
});

describe("in a sentence", () => {
  it("says what sets a recipe apart from the first", () => {
    const sides = [CLASSIC, CREAMY];
    expect(compareSummary(sides, compareScales(sides, "servings"))).toEqual([
      "",
      "Twice the heavy cream. Adds maple syrup. 25°F hotter, 25 min shorter.",
    ]);
    const plain = [CREAMY, CLASSIC, side("Two eggs", ["2 eggs"])];
    const [, classic, two] = compareSummary(plain, [1, 1, 1]);
    expect(classic).toContain("Half the heavy cream. No maple syrup.");
    expect(two).toContain("35% fewer eggs. No ");
    expect(compareSummary([CLASSIC, CLASSIC], [1, 1])[1]).toBe(
      "Much the same.",
    );
  });
  it("reads a ratio as a person would", () => {
    expect(
      [1.05, 1.2, 2, 3, 0.5, 0.8].map((ratio) => ratioNote(ratio)),
    ).toEqual([
      undefined,
      "20% more",
      "twice as much",
      "3× as much",
      "half as much",
      "20% less",
    ]);
  });
  it("lists the times, the oven and the yield when a recipe says them", () => {
    const facts = compareFacts([CLASSIC, CREAMY]);
    expect(facts.find(({ label }) => label === "Oven")).toEqual({
      label: "Oven",
      values: ["350°F", "375°F"],
      differs: true,
    });
    expect(facts.map(({ label }) => label)).not.toContain("Glass");
  });
});

describe("finding another", () => {
  const book = [
    "Pumpkin Bread",
    "Best Pumpkin Pie",
    "Apple Pie",
    "Onion Soup",
    "Pumpkin Pie (Vegan)",
  ].map((name) => ({ name }));
  it("offers the ones most like it, by name", () => {
    expect(likeNamed(book, "Classic Pumpkin Pie").map((r) => r.name)).toEqual([
      "Best Pumpkin Pie",
      "Pumpkin Pie (Vegan)",
      "Pumpkin Bread",
      "Apple Pie",
    ]);
  });
  it("finds by every word typed", () => {
    expect(findNamed(book, "pie pump").map((r) => r.name)).toEqual([
      "Best Pumpkin Pie",
      "Pumpkin Pie (Vegan)",
    ]);
    expect(findNamed(book, " ")).toEqual([]);
  });
});
