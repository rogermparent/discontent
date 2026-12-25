import Fraction from "fraction.js";
import { describe, expect, it } from "vitest";
import {
  recipeAsText,
  yieldText,
  type TextRecipe,
} from "recipe-website-common/util/recipeAsText";

const n = (base: string) => `<Multiplyable baseNumber="${base}" />`;

const COOKIES: TextRecipe = {
  name: "Brown Butter Cookies",
  description:
    "*Imported from [https://example.com/cookies](https://example.com/cookies)*\n\nChewy, with **dark** chocolate chips.",
  recipeYield: `${n("24")} cookies`,
  times: { prepTime: 20, cookTime: 12, totalTime: 92 },
  ingredients: [
    { ingredient: `${n("2 1/4")} cups flour` },
    { ingredient: `${n("0.5")} tsp [vanilla](/recipe/vanilla-extract)` },
    { ingredient: "For the glaze:", type: "heading" },
    { ingredient: `${n("1-1/2".replace("-", " "))} cups sugar` },
  ],
  instructions: [
    { text: `Brown ${n("1")} cup butter.\n\nLet it cool.` },
    {
      name: "Glaze",
      instructions: [
        { name: "Whisk", text: "Whisk the sugar and milk." },
        { text: "Drizzle." },
      ],
    },
  ],
  notes: ["Keeps for 3 days."],
  source: { url: "https://www.example.com/cookies", name: "Example Baking" },
};

describe("a recipe as text", () => {
  it("reads as a message, as written", () => {
    expect(recipeAsText(COOKIES, {})).toBe(`Brown Butter Cookies

Chewy, with dark chocolate chips.

Makes 24 cookies
Prep 20 min · Cook 12 min · Total 1 hr 32 min

INGREDIENTS
- 2 1/4 cups flour
- 0.5 tsp vanilla

For the glaze:
- 1 1/2 cups sugar

STEPS
1. Brown 1 cup butter.
Let it cool.

Glaze:
2. Whisk: Whisk the sugar and milk.
3. Drizzle.

NOTES
- Keeps for 3 days.

From Example Baking: https://www.example.com/cookies`);
  });

  it("has the amounts at the scale on the screen, steps too, and says so", () => {
    const text = recipeAsText(COOKIES, { multiplier: new Fraction(2) });
    expect(text).toContain("Makes 48 cookies");
    expect(text).toContain(
      "Amounts are for 2× the recipe. Times are the recipe's own.",
    );
    expect(text).toContain("- 4 1/2 cups flour\n- 1 tsp vanilla");
    expect(text).toContain("1. Brown 2 cup butter.");
  });

  it("has a drink in the reader's units", () => {
    const drink: TextRecipe = {
      ...COOKIES,
      ingredients: [
        { ingredient: `${n("1 1/2")} oz gin` },
        { ingredient: `${n("3/4")} oz lime juice` },
      ],
    };
    const multiplier = new Fraction(2);
    expect(recipeAsText(drink, { multiplier, mode: "ml" }, "2 drinks")).toMatch(
      /Makes 2 drinks[\s\S]*- 90 ml gin\n- 45 ml lime juice/,
    );
    expect(
      recipeAsText(drink, { mode: "parts", base: new Fraction("3/4") }),
    ).toContain("- 2 parts gin\n- 1 part lime juice");
  });

  it("never carries an address only the sender's network can open", () => {
    const text = recipeAsText(
      {
        ...COOKIES,
        description: "Imported from http://uraninite:3000/recipe/x",
        ingredients: [
          {
            ingredient: "1 cup [stock](http://192.168.1.20:3000/recipe/stock)",
          },
        ],
        instructions: [
          { text: "See http://localhost:3000/recipe/stock first." },
        ],
        notes: ["https://kitchen.local/recipe/a", "https://example.com/tips"],
        source: { url: "http://10.0.0.5/recipe/x" },
      },
      {},
    );
    expect(text.match(/https?:\S+/g)).toEqual(["https://example.com/tips"]);
    expect(text).not.toMatch(/uraninite|192\.168|localhost|kitchen\.local/);
    expect(text).toContain("- 1 cup stock");
    expect(text).not.toContain("Imported");
  });

  it("says a yield plainly, and when it isn't scaled", () => {
    const multiplier = new Fraction(2);
    expect(yieldText("8", {})).toBe("Serves 8");
    expect(yieldText("Serves 4", {})).toBe("Serves 4");
    expect(yieldText(`${n("8")} servings`, { multiplier })).toBe(
      "Makes 16 servings",
    );
    expect(yieldText("8 bagels", { multiplier })).toBe("Makes 8 bagels at 1×");
    expect(yieldText(undefined, { multiplier })).toBe("");
  });
});
