// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { Recipe } from "../websites/recipe-website/common/controller/types";
import {
  SHARE_TEXT_MAX,
  listShareText,
  recipeShareText,
  shareText,
} from "../websites/recipe-website/common/util/shareText";

const recipe = (fields: Partial<Recipe>): Recipe => ({
  name: "Pie",
  date: 0,
  ...fields,
});

describe("a shared link's description", () => {
  it("is the recipe's own, as plain text", () => {
    expect(
      recipeShareText(
        recipe({ description: "A **plain** [pie](/x).\n\nHot." }),
      ),
    ).toBe("A plain pie. Hot.");
  });

  it("leaves out the source's address an old import begins with", () => {
    for (const source of [
      "*Imported from [https://example.com/pie/](https://example.com/pie/)*",
      "[https://example.com/pie/#card](https://example.com/pie/#card)",
      "https://example.com/pie/",
    ]) {
      expect(
        recipeShareText(recipe({ description: `${source}\n\nA pie.` })),
        source,
      ).toBe("A pie.");
    }
    /* Nothing but an address: what the page says at a glance instead. */
    expect(
      recipeShareText(
        recipe({ description: "https://example.com/pie/", recipeYield: "8" }),
      ),
    ).toBe("Serves 8");
  });

  it("is cut at a word when it is long", () => {
    const text = shareText("butter, ".repeat(60));
    expect(text.length).toBeLessThanOrEqual(SHARE_TEXT_MAX + 1);
    expect(text).toMatch(/butter…$/);
  });

  it("falls back to the time, the servings and the ingredients", () => {
    expect(
      recipeShareText(
        recipe({
          prepTime: 20,
          cookTime: 55,
          recipeYield: "8",
          ingredients: [
            { type: "heading", ingredient: "Crust" },
            { ingredient: "1 cup flour" },
            { ingredient: "4 apples" },
          ],
        }),
      ),
    ).toBe("1 hr 15 min · Serves 8 · 2 ingredients");
    expect(recipeShareText(recipe({ recipeYield: "2 loaves" }))).toBe(
      "2 loaves",
    );
    expect(recipeShareText(recipe({}))).toBe("");
  });

  it("lists a plan's or a tag's recipes", () => {
    expect(listShareText([])).toBe("");
    expect(listShareText(["Pie"])).toBe("1 recipe: Pie.");
    expect(listShareText(["Pie", "Soup"])).toBe("2 recipes: Pie and Soup.");
    expect(listShareText(["A", "B", "C", "D"], 40)).toBe(
      "40 recipes: A, B, C and 37 more.",
    );
  });
});
