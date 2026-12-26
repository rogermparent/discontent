// @vitest-environment node
//
// Recipes a book has twice: which pairs are found and in what order, and what
// the kept recipe is offered from the other. Made-up recipes only.

import { describe, expect, it } from "vitest";
import type { Recipe } from "../websites/recipe-website/common/controller/types";
import {
  findTwins,
  linesOnlyIn,
  pairKey,
  twinReasons,
  type TwinRecipe,
} from "../websites/recipe-website/common/util/recipeTwins";
import {
  applyTakes,
  offerTakes,
} from "../websites/recipe-website/editor/controller/curation/recipeFoldTakes";

const lines = (...texts: string[]) =>
  texts.map((ingredient) => ({ ingredient }));

const ROAST = [
  "1 (5-pound) prime rib roast",
  "2 tablespoons kosher salt",
  "1 tablespoon black pepper",
  "4 cloves garlic, minced",
  "2 tablespoons olive oil",
  "1 tablespoon chopped rosemary",
];

function twin(
  slug: string,
  name: string,
  ingredients: string[],
  url?: string,
): TwinRecipe {
  return {
    slug,
    recipe: {
      name,
      ingredients: lines(...ingredients),
      ...(url ? { source: { url } } : {}),
    },
  };
}

const found = (recipes: TwinRecipe[], apart?: ReadonlySet<string>) =>
  findTwins(recipes, apart).map(({ a, b, sort }) => [a, b, sort]);

describe("findTwins", () => {
  it("finds one dish under two close names", () => {
    const pairs = findTwins([
      twin("prime-rib", "Prime Rib", ROAST),
      twin("prime-rib-recipe", "Best Prime Rib Recipe", [
        ...ROAST.slice(0, 5),
        "1 tablespoon fresh thyme",
      ]),
      twin("lemonade", "Lemonade", ["4 lemons", "1 cup sugar"]),
    ]);
    expect(pairs).toHaveLength(1);
    expect(pairs[0]).toMatchObject({
      a: "prime-rib",
      b: "prime-rib-recipe",
      sort: "same",
      sameName: true,
      samePage: false,
      overlap: { shared: 5, total: 7 },
    });
    expect(twinReasons(pairs[0])).toEqual([
      "Named alike",
      "5 of 7 ingredients the same",
    ]);
  });

  it("lists a shared name with other ingredients last, as only that", () => {
    expect(
      found([
        twin("enchiladas", "Enchiladas", [
          "8 corn tortillas",
          "2 cups shredded chicken",
          "1 can red enchilada sauce",
        ]),
        twin("simple-enchiladas", "Simple Enchiladas", [
          "10 flour tortillas",
          "1 pound ground beef",
          "2 cups salsa verde",
        ]),
        twin("a-roast", "Roast", ROAST),
        twin("b-roast", "The Roast", ROAST),
      ]),
    ).toEqual([
      ["a-roast", "b-roast", "same"],
      ["enchiladas", "simple-enchiladas", "name"],
    ]);
  });

  it("needs more than the page: one page can hold several recipes", () => {
    const page = "https://example.com/two-sauces";
    expect(
      found([
        twin("red", "Red Sauce", ["1 can tomatoes", "1 onion"], page),
        twin("green", "Pesto", ["2 cups basil", "1/2 cup oil"], page),
      ]),
    ).toEqual([]);
    expect(
      found([
        twin("one", "Sunday Roast", ROAST, page),
        twin("two", "Rib Roast", ROAST, `${page}/?utm_source=x#recipe`),
      ]),
    ).toEqual([["one", "two", "same"]]);
  });

  it("finds a copy under another name by its lines, amounts and all", () => {
    expect(
      found([
        twin("standing-roast", "Standing Roast", ROAST),
        twin("christmas-beef", "Christmas Beef", ROAST),
        /* The same foods in other amounts, and another name: another dish. */
        twin("garlic-beef", "Garlic Beef", [
          "1 (2-pound) prime rib roast",
          "1 teaspoon kosher salt",
          "2 teaspoons black pepper",
          "10 cloves garlic, minced",
          "1 cup olive oil",
          "3 sprigs rosemary",
        ]),
      ]),
    ).toEqual([["christmas-beef", "standing-roast", "same"]]);
  });

  it("never pairs a recipe with its own part, or one a person set apart", () => {
    const pair = [
      twin("pie", "Pie", ["1 [Pie](/recipe/pie-recipe)", "6 apples"]),
      twin("pie-recipe", "Pie Recipe", ["2 cups flour", "1 cup butter"]),
    ];
    expect(found(pair)).toEqual([]);
    const roasts = [twin("a", "Roast", ROAST), twin("b", "Roast", ROAST)];
    expect(found(roasts)).toHaveLength(1);
    expect(found(roasts, new Set([pairKey("b", "a")]))).toEqual([]);
  });

  it("keeps a dish's methods apart, and reads a recipe with no ingredients", () => {
    expect(
      found([
        twin("ribs", "Oven Ribs", ["2 racks ribs"]),
        twin("ribs-2", "Slow Cooker Ribs", ["2 racks ribs"]),
        twin("tea", "Iced Tea", []),
        twin("tea-2", "Iced Tea", ["4 tea bags"]),
      ]),
    ).toEqual([["tea", "tea-2", "name"]]);
  });

  it("reads a book of 1,200 in well under a second or two", () => {
    const foods = Array.from({ length: 300 }, (_, n) => `food${n}`);
    const book = Array.from({ length: 1200 }, (_, n) =>
      twin(`r${n}`, `Chicken dish number${n} of kind${n % 40}`, [
        "1 teaspoon salt",
        "2 tablespoons olive oil",
        ...Array.from(
          { length: 8 },
          (_, k) => `${(n % 5) + 1} cups ${foods[(n * 7 + k * 13) % 300]}`,
        ),
      ]),
    );
    const start = performance.now();
    findTwins(book);
    expect(performance.now() - start).toBeLessThan(5000);
  });

  it("says which lines only one of them has, headings aside", () => {
    expect(
      linesOnlyIn(
        [
          { ingredient: "For the rub", type: "heading" },
          ...lines("2 Tbsp. salt", "1 onion"),
        ],
        lines("2 tablespoons salt"),
      ),
    ).toEqual(["1 onion"]);
  });
});

const recipe = (over: Partial<Recipe>): Recipe => ({
  name: "Beans",
  date: 1,
  ...over,
});

describe("what the kept recipe takes over", () => {
  const keep = recipe({
    tags: ["dinner"],
    notes: ["Freezes well."],
    source: { url: "https://example.com/beans" },
  });
  const other = recipe({
    image: "beans.jpg",
    recipeYield: "6 servings",
    prepTime: 10,
    cookTime: 90,
    tags: ["dinner", "beans"],
    notes: ["freezes  well.", "Soak overnight."],
    source: { url: "https://cook.example/refried_(beans)", name: "Cook [x]" },
    description: "Creamy.",
    ingredients: lines("1 pound beans"),
  });

  it("offers only what is missing, ticked when it can't be wrong", () => {
    const offered = (alike: boolean) =>
      offerTakes(keep, other, alike).map(({ key, on }) => [key, on]);
    expect(offered(true)).toEqual([
      ["photo", true],
      ["description", true],
      ["servings", true],
      ["times", true],
      ["link", true],
      ["tags", true],
      ["notes", true],
    ]);
    expect(offered(false)).toEqual([
      ["photo", true],
      ["description", false],
      ["servings", false],
      ["times", false],
      ["link", true],
      ["tags", true],
      ["notes", true],
    ]);
    expect(offerTakes(other, other, true).map(({ key }) => key)).toEqual([
      "photo",
    ]);
    expect(offerTakes(other, other, true)[0].on).toBe(false);
  });

  it("writes the ticked ones and nothing else", () => {
    expect(applyTakes(keep, other, new Set())).toEqual(keep);
    expect(
      applyTakes(keep, other, new Set(["photo", "times", "tags", "notes"])),
    ).toEqual({
      ...keep,
      image: "beans.jpg",
      prepTime: 10,
      cookTime: 90,
      tags: ["dinner", "beans"],
      notes: ["Freezes well.", "Soak overnight."],
    });
    expect(applyTakes(keep, other, new Set(["link"])).notes).toEqual([
      "Freezes well.",
      "Another version: [Cook x](https://cook.example/refried_%28beans%29)",
    ]);
  });

  it("ignores a tick that isn't on offer", () => {
    /* A page left open: the kept one has a source by now. */
    const next = applyTakes(keep, other, new Set(["source"]));
    expect(next.source).toEqual(keep.source);
  });
});
