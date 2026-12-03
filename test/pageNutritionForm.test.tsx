// 58c: the recipe form carries an import's page label to the save, unseen
// and unchanged — the form in its sections, the browser building FormData
// from the DOM as the page does, and the editor's own
// `parseRecipeFormData` reading it (the harness is
// `editFormRoundTrip.test.tsx`'s).

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";

import RecipeFields from "recipe-website-common/components/Form";
import { RecipeFormShell } from "recipe-website-common/components/Form/RecipeFormShell";
import type { ImportedRecipe } from "recipe-website-common/util/importRecipeData";
import type { PageNutrition } from "recipe-website-common/util/pageNutrition";
import parseRecipeFormData from "../websites/recipe-website/editor/controller/parseFormData";

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: unknown }) => (
    <a href={href}>{children as never}</a>
  ),
}));

beforeAll(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});
afterAll(() => {
  vi.unstubAllGlobals();
});

const LABEL: PageNutrition = {
  source: "page",
  perServing: { kcal: 200, fat: 8, satFat: 5, sodium: 300, protein: 5 },
  servingSize: "1 piece (70g)",
  readAt: 1_764_700_000_000,
};

const NAAN: Partial<ImportedRecipe> = {
  name: "Naan",
  recipeYield: "8 flatbreads",
  ingredients: [{ ingredient: '<Multiplyable baseNumber="3" /> cups flour' }],
  instructions: [{ text: "Mix, rest, griddle." }],
  source: { url: "https://www.example.com/recipes/naan", name: "Example" },
};

async function renderForm(recipe: Partial<ImportedRecipe>) {
  const view = render(
    <RecipeFormShell action={() => {}} recipe={recipe} slug="naan">
      <RecipeFields recipe={recipe} slug="naan" fromLabel="from the page" />
    </RecipeFormShell>,
  );
  /* Let the Lexical fields mount and mirror their values. */
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
  return view;
}

function post(container: HTMLElement) {
  const form = container.querySelector("form#recipe-form") as HTMLFormElement;
  const parsed = parseRecipeFormData(new FormData(form));
  expect(parsed.success).toBe(true);
  return parsed.data!;
}

describe("the form carries an import's page label (58c)", () => {
  it("posts it back exactly, from a hidden field", async () => {
    const { container } = await renderForm({ ...NAAN, nutrition: LABEL });
    const hidden = container.querySelector(
      'input[type="hidden"][name="nutrition"]',
    );
    expect(hidden).toBeTruthy();
    expect(post(container).nutrition).toEqual(LABEL);
  });

  it("posts none for a recipe without one", async () => {
    const { container } = await renderForm(NAAN);
    expect(container.querySelector('[name="nutrition"]')).toBeNull();
    expect(post(container).nutrition).toBeUndefined();
  });
});
