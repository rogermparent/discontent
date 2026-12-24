// @vitest-environment node
import { describe, expect, it } from "vitest";
import { glassLabel } from "../websites/recipe-website/common/util/glassLabel";
import {
  menuDrinkName,
  menuIngredientName,
  menuIngredients,
} from "../websites/recipe-website/common/util/menuIngredients";

const lines = (...ingredients: string[]) => ({
  ingredients: ingredients.map((ingredient) => ({ ingredient })),
});

describe("what a menu says is in a drink", () => {
  it.each([
    ['<Multiplyable baseNumber="1 1/2" /> oz añejo tequila', "añejo tequila"],
    ["2 dashes Angostura bitters", "Angostura bitters"],
    ["1/2 oz [lavender syrup](/recipe/lavender-syrup)", "lavender syrup"],
    ["1 1/2 oz non-alcoholic aperitif (Gnista)", "non-alcoholic aperitif"],
    ["Club soda, to top", "club soda"],
    ["Campari", "Campari"],
    ["1 cup [Simple Syrup](/recipe/simple-syrup)", "simple syrup"],
    ["¾ oz freshly squeezed lemon juice", "lemon juice"],
    [
      "1 oz orgeat syrup or 1/2 oz simple syrup",
      "orgeat syrup or simple syrup",
    ],
    ["One 14-ounce can coconut milk", "coconut milk"],
    ["2 cups 2% milk", "milk"],
    ["2 4-inch cinnamon sticks", "cinnamon sticks"],
    ["2 dashes hot sauce", "hot sauce"],
    ["Juice of 1 lime", "lime juice"],
    ["4 egg whites\\*", "egg whites"],
    [
      "1 cup raspberries and/or sliced strawberries",
      "raspberries or strawberries",
    ],
    ["½ cup store-bought or Homemade Eggnog", "Eggnog"],
    ["12 oz", ""],
  ])("%s is %s", (line, name) => {
    expect(menuIngredientName(line)).toBe(name);
  });

  it("leaves out garnishes, ice and water, and says each thing once", () => {
    expect(
      menuIngredients(
        lines(
          "2 oz gin",
          "3/4 oz lime juice",
          "1/4 oz lime juice",
          "2 oz cold water",
          "Ice",
          "Lime wedge, for garnish",
        ),
      ),
    ).toEqual(["gin", "lime juice"]);
  });

  it("serves a recipe with alternatives its default way", () => {
    expect(
      menuIngredients({
        ingredients: [
          { ingredient: "2 oz lemon juice" },
          { ingredient: "With gin", type: "heading", choice: "Spirit" },
          { ingredient: "2 oz gin" },
          { ingredient: "With vodka", type: "heading", choice: "Spirit" },
          { ingredient: "2 oz vodka" },
        ],
        instructions: [
          {
            name: "Gin",
            choice: "Spirit",
            instructions: [{ text: "Shake." }],
          },
          {
            name: "Vodka",
            choice: "Spirit",
            instructions: [{ text: "Shake." }],
          },
        ],
      }),
    ).toEqual(["lemon juice", "gin"]);
  });
});

describe("glassLabel", () => {
  it.each([
    ["collins", "collins glass"],
    ["Coupe", "coupe"],
    ["mug, warmed", "mug"],
    ["rocks glass", "rocks glass"],
    ["glasses, filled 3/4 full", ""],
    ["Irish coffee mug", "Irish coffee mug"],
    [undefined, ""],
  ])("%s is %s", (glass, label) => {
    expect(glassLabel(glass)).toBe(label);
  });
});

describe("menuDrinkName", () => {
  const from = (name: string, url: string, source?: string) =>
    menuDrinkName({
      name,
      source: { url, ...(source ? { name: source } : {}) },
    });
  it("leaves out where the recipe is from, and only that", () => {
    expect(from("Negroni (Imbibe)", "https://imbibemagazine.com/negroni")).toBe(
      "Negroni",
    );
    expect(
      from(
        "Champurrado (King Arthur Baking)",
        "https://www.kingarthurbaking.com/x",
      ),
    ).toBe("Champurrado");
    expect(from("Punch (Our Book)", "https://x.example/p", "Our Book")).toBe(
      "Punch",
    );
    expect(
      from("Sangria (non-alcoholic)", "https://www.thekitchn.com/sangria"),
    ).toBe("Sangria (non-alcoholic)");
    expect(menuDrinkName({ name: "Gimlet (Mine)" })).toBe("Gimlet (Mine)");
  });
});
