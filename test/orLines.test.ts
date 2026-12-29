/*
 * "X or Y" ingredient lines: what each side says, and the wider reading a
 * page that picks a side of every line goes by. `itemVariations.test.ts`
 * holds the plan rows' own cases.
 */
import { describe, expect, it } from "vitest";
import {
  readAnyOrLine,
  readLineChoices,
  readOrLine,
} from "recipe-website-common/util/orLines";

const texts = (line: string, read = readAnyOrLine) =>
  read(line)?.sides.map((side) => side.text);
const labels = (line: string, read = readAnyOrLine) =>
  read(line)?.sides.map((side) => side.label);

describe("readOrLine: each side names its own food", () => {
  it.each([
    [
      "1 cup chicken or beef stock",
      ["1 cup chicken stock", "1 cup beef stock"],
    ],
    [
      "10 ounces semi-sweet or white chocolate, chopped",
      [
        "10 ounces semi-sweet chocolate, chopped",
        "10 ounces white chocolate, chopped",
      ],
    ],
    [
      "3/4 cup brown or white rice",
      ["3/4 cup brown rice", "3/4 cup white rice"],
    ],
    [
      "2 tsp instant or active dry yeast",
      ["2 tsp instant yeast", "2 tsp active dry yeast"],
    ],
    /* A whole food borrows nothing. */
    ["2 tbsp lard or vegetable oil", ["2 tbsp lard", "2 tbsp vegetable oil"]],
    ["1 tbsp oil or bacon drippings", ["1 tbsp oil", "1 tbsp bacon drippings"]],
    /* Nothing is said twice. */
    [
      "1/2 cup hot coffee or hot water",
      ["1/2 cup hot coffee", "1/2 cup hot water"],
    ],
    [
      "1/3 cup dried cherries or dried cranberries",
      ["1/3 cup dried cherries", "1/3 cup dried cranberries"],
    ],
    [
      "14 ounces firm or extra firm tofu",
      ["14 ounces firm tofu", "14 ounces extra firm tofu"],
    ],
    ["1 cup half and half or milk", ["1 cup half and half", "1 cup milk"]],
  ])("%s", (line, sides) => {
    expect(texts(line, readOrLine)).toEqual(sides);
  });

  it("a side put right keeps the slug a plan row stored", () => {
    const read = readOrLine("1 cup chicken or beef stock");
    expect(read?.key).toBe("chicken-or-beef-stock");
    expect(read?.sides.map((side) => side.slug)).toEqual([
      "chicken",
      "beef-stock",
    ]);
  });
});

describe("readAnyOrLine", () => {
  it("what readOrLine reads is read the same", () => {
    for (const line of [
      "2/3 cup almonds or pistachios*",
      "1 cup chicken or beef stock",
      "2 tbsp olive oil or butter, melted",
    ]) {
      expect(readAnyOrLine(line)).toEqual(readOrLine(line));
      expect(readOrLine(line)).toBeDefined();
    }
  });

  it("an aside is the same amount of something else", () => {
    const line = '<Multiplyable baseNumber="1 1/2" /> oz gin (or vodka)';
    expect(readOrLine(line)).toBeUndefined();
    expect(readAnyOrLine(line)).toEqual({
      key: "gin-or-vodka",
      label: "gin or vodka",
      sides: [
        {
          slug: "gin",
          label: "gin",
          text: '<Multiplyable baseNumber="1 1/2" /> oz gin',
        },
        {
          slug: "vodka",
          label: "vodka",
          text: '<Multiplyable baseNumber="1 1/2" /> oz vodka',
        },
      ],
    });
    expect(texts("1/2 cup oil ((or melted butter)), divided")).toEqual([
      "1/2 cup oil, divided",
      "1/2 cup melted butter, divided",
    ]);
    expect(labels("2 tbsp sugar (or honey or maple syrup)")).toEqual([
      "sugar",
      "honey",
      "maple syrup",
    ]);
    expect(
      labels("2 cans black beans (or pinto or cannellini beans), drained"),
    ).toEqual(["black beans", "pinto beans", "cannellini beans"]);
    expect(texts("3 tbsp honey (or maple syrup for vegan)")).toEqual([
      "3 tbsp honey",
      "3 tbsp maple syrup",
    ]);
    expect(texts("2 lbs short ribs (bone in) (or back ribs)")).toEqual([
      "2 lbs short ribs (bone in)",
      "2 lbs back ribs",
    ]);
  });

  it("an amount each: each side is its own line", () => {
    expect(
      texts("1/4 cup (78g) maple syrup or 1/2 cup (78g) maple sugar"),
    ).toEqual(["1/4 cup (78g) maple syrup", "1/2 cup (78g) maple sugar"]);
    expect(
      texts(
        "1 can chickpeas, rinsed and drained, or 1 1/2 cups cooked chickpeas",
      ),
    ).toEqual([
      "1 can chickpeas, rinsed and drained",
      "1 1/2 cups cooked chickpeas",
    ]);
    expect(texts("2 cloves garlic, minced (or 1/2 tsp garlic powder)")).toEqual(
      ["2 cloves garlic, minced", "1/2 tsp garlic powder"],
    );
    expect(
      texts(
        '<Multiplyable baseNumber="2" /> tsp vanilla or <Multiplyable baseNumber="4" /> tsp bourbon',
      ),
    ).toEqual([
      '<Multiplyable baseNumber="2" /> tsp vanilla',
      '<Multiplyable baseNumber="4" /> tsp bourbon',
    ]);
  });

  it.each([
    /* One food measured twice. */
    "100g or 1/2 cup sugar",
    "250g or 2c ap flour (sifted)",
    "1/4 or 1/2 teaspoon almond extract",
    "1 cup whole or 2% milk",
    "2 scant cups (425g) or 1 15-ounce can pumpkin puree",
    /* One food, more or less of it, or however it comes. */
    "1 tbsp lemon juice (or more to taste)",
    "1 tsp salt (or to taste)",
    "1 cup cranberries (or frozen & thawed)",
    "1 tbsp chopped fresh parsley (or 2 teaspoons dried)",
    "1 tbsp fresh thyme leaves or 1 teaspoon dried",
    "1 1/2 cups pumpkin puree (canned or fresh)",
    "3 cups oil (or enough for the pot)",
    /* No food named, or a food only half named. */
    "3 eggs (or egg substitute)",
    "1 lb pasta (or pasta of choice)",
    "1 tbsp pink peppercorns (or green)",
    "1 tsp ham bouillon ((or chicken), optional)",
    "24 cookies (or about 1 standard package)",
    "1 1/2 tsp Diamond Crystal or 1 tsp Morton kosher salt",
    "1 tbsp ghee (or half each butter + oil)",
    /* The remark's own "or", and a list. */
    "1 cup onions, from 1 large or 2 small onions",
    "1 bottle red wine (Tempranillo or Rioja)",
    "3 tbsp light brown sugar, dark brown sugar, or 3 tbsp honey",
    "1 red pepper, diced (or sliced tomatoes)",
    "OR: 1 cup milk",
    "1 cup flour",
    "",
  ])("left as written: %s", (line) => {
    expect(readAnyOrLine(line)).toBeUndefined();
  });

  it("readLineChoices takes it as its reader; by itself it reads as before", () => {
    const ingredients = [
      { ingredient: "1 oz gin (or vodka)" },
      { ingredient: "1/2 oz honey or maple syrup" },
      { ingredient: "A splash of gin (or vodka)" },
    ];
    const keys = (choices: ReturnType<typeof readLineChoices>) =>
      choices.map((choice) => [choice.key, choice.lines.map((l) => l.line)]);
    expect(keys(readLineChoices(ingredients))).toEqual([
      ["honey-or-maple-syrup", [1]],
    ]);
    const wide = keys(readLineChoices(ingredients, new Set(), readAnyOrLine));
    expect(wide).toContainEqual(["honey-or-maple-syrup", [1]]);
    expect(wide[0]).toEqual(["gin-or-vodka", [0, 2]]);
  });
});
