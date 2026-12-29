// The Nutrition panel on a recipe with no servings count whose source page
// gave a label: the servings line and the note beside the page's label say
// where the count came from; a recipe with a yield says nothing of it.
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { NutritionFacts } from "recipe-website-common/components/View/Nutrition";
import { gramsTableOf } from "recipe-website-common/util/gramsBank";
import { nutritionTableOf } from "recipe-website-common/util/nutritionBank";
import { nutritionPanelOf } from "recipe-website-common/util/nutritionPanel";

const tables = { grams: gramsTableOf(), nutrition: nutritionTableOf() };

function show(recipeYield?: string) {
  const data = nutritionPanelOf(
    {
      tags: ["main"],
      recipeYield,
      ingredients: [{ ingredient: "240 g all-purpose flour" }],
      nutrition: { source: "page", perServing: { kcal: 290 }, readAt: 1 },
    },
    tables,
  )!;
  render(<NutritionFacts data={data} view="serving" setView={() => {}} />);
}

describe("the page's own servings on the panel", () => {
  it("says so on a recipe with no servings count", () => {
    show();
    expect(screen.getByTestId("nutrition-servings").textContent).toMatch(
      /^Per serving · ≈ 3 servings, worked out from [\d,]+ kcal at the source page's 290 a serving$/,
    );
    expect(screen.getByTestId("nutrition-page-servings").textContent).toContain(
      "The recipe gives no servings count",
    );
  });

  it("leaves a recipe's own count alone", () => {
    show("4 servings");
    expect(screen.getByTestId("nutrition-servings").textContent).toBe(
      "Per serving · 4 servings",
    );
    expect(screen.queryByTestId("nutrition-page-servings")).toBeNull();
  });
});
