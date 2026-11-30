import AxeBuilder from "@axe-core/playwright";
import type { APIRequestContext, Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { fillSignInForm, markdownEditorReady } from "../support/helpers";
import { expectHydrated } from "../support/hydration";
import { WCAG_TAGS } from "../support/a11y";

/*
 * 53c: a cut-off ingredient name settled from the recipe's own steps (Roger's
 * d01 note). Maine Potato Doughnuts once had "1/4 cup butterm, at room
 * temperature" and its steps say buttermilk: the edit page offers the
 * completion under the row — dashed, "Did you mean buttermilk? — from the
 * steps" — and nothing changes until Accept; Undo and Dismiss; a known name
 * ("2 tbsp butter") is never offered one. No model anywhere: the helper is
 * code. The 53c review: focus follows Undo (to Accept) and Dismiss (to the
 * row's line), and a row that already read what Accept wrote is not the
 * accepted one.
 */
const SLUG = "maine-potato-doughnuts";

async function writeRecipe(
  request: APIRequestContext,
  token: string,
  /** A last line that already reads what Accept writes on line 2. */
  { twin = false }: { twin?: boolean } = {},
): Promise<void> {
  const response = await request.post("/api/recipes", {
    headers: { authorization: `Bearer ${token}` },
    data: {
      name: "Maine Potato Doughnuts",
      slug: SLUG,
      ingredients: [
        "3 1/2 cups flour",
        "1/4 cup butterm, at room temperature",
        "2 tbsp butter, melted",
        "2 eggs",
        ...(twin ? ["1/4 cup buttermilk, at room temperature"] : []),
      ],
      instructions: [
        "Beat the eggs, then add the buttermilk and the melted butter.",
        "Fry in batches until golden.",
      ],
    },
  });
  expect(response.status()).toBe(201);
}

const ingredientInputs = (page: Page) =>
  page.locator('#recipe-form [name$="].ingredient"]');

/* The wait for the recipe page after Save (dev mode compiles it first). */
const SAVE_WAIT = 45_000;

test.describe("Cut-off names on the edit page (53c)", () => {
  test.beforeEach(async ({ resetData }) => {
    await resetData("three-recipes");
  });

  test("offers buttermilk for butterm from the steps; Accept, Undo, Dismiss; nothing changes by itself", async ({
    page,
    request,
    createApiToken,
  }) => {
    test.slow();
    await writeRecipe(request, await createApiToken(), { twin: true });
    await page.goto(`/recipe/${SLUG}/edit`);
    await fillSignInForm(page);
    await markdownEditorReady(page, "description");

    const offers = page.getByTestId("cutoff-suggestion");
    /* One row only: "butter" is a known name, never completed. */
    await expect(offers).toHaveCount(1);
    const offer = offers.first();
    await expect(offer).toHaveAttribute("data-state", "offered");
    await expect(offer).toContainText("Did you mean buttermilk?");
    await expect(offer.getByTestId("cutoff-suggestion-mark")).toHaveText(
      "from the steps",
    );
    await expect(offer).toContainText(
      "“butterm” looks cut off. The recipe’s steps say buttermilk.",
    );
    /* Offered, not applied. */
    await expect(ingredientInputs(page).nth(1)).toHaveValue(
      /cup butterm, at room temperature$/,
    );
    const axe = await new AxeBuilder({ page })
      .include('[data-testid="cutoff-suggestion"]')
      .withTags(WCAG_TAGS)
      .analyze();
    expect(axe.violations).toEqual([]);

    const accept = page.getByRole("button", {
      name: "Accept buttermilk for ingredient 2",
      exact: true,
    });
    await expectHydrated(accept);
    await accept.click();
    await expect(ingredientInputs(page).nth(1)).toHaveValue(
      /cup buttermilk, at room temperature$/,
    );
    await expect(offer).toHaveAttribute("data-state", "accepted");
    await expect(offer).toContainText("Changed from “butterm”. Not saved yet.");
    /* Line 5 already read "1/4 cup buttermilk, …": it is not the accepted
     * row, so it has no note and no Undo of its own. */
    await expect(offers).toHaveCount(1);
    await expect(ingredientInputs(page).nth(4)).toHaveValue(
      await ingredientInputs(page).nth(1).inputValue(),
    );
    const undo = page.getByRole("button", {
      name: "Undo buttermilk on ingredient 2",
      exact: true,
    });
    await expect(undo).toBeFocused();

    /* Undo puts the line back, and the offer with it. */
    await undo.click();
    await expect(ingredientInputs(page).nth(1)).toHaveValue(
      /cup butterm, at room temperature$/,
    );
    await expect(offer).toHaveAttribute("data-state", "offered");
    /* Focus follows: the Undo button went, Accept came back. */
    await expect(accept).toBeFocused();

    /* Dismiss: gone for this visit, and the line as it was. */
    await page
      .getByRole("button", {
        name: "Dismiss buttermilk for ingredient 2",
        exact: true,
      })
      .click();
    await expect(offers).toHaveCount(0);
    await expect(ingredientInputs(page).nth(1)).toHaveValue(
      /cup butterm, at room temperature$/,
    );
    /* Focus follows: to the row's line, not the page. */
    await expect(
      page.getByRole("button", { name: /^Ingredient 2: .*butterm/ }),
    ).toBeFocused();
  });

  test("an accepted completion saves, and the saved line is offered nothing", async ({
    page,
    request,
    createApiToken,
  }) => {
    test.slow();
    await writeRecipe(request, await createApiToken());
    await page.goto(`/recipe/${SLUG}/edit`);
    await fillSignInForm(page);
    await markdownEditorReady(page, "description");
    const accept = page.getByRole("button", {
      name: "Accept buttermilk for ingredient 2",
      exact: true,
    });
    await expectHydrated(accept);
    await accept.click();
    const save = page.getByRole("button", { name: "Save", exact: true });
    await expect(save).toBeEnabled();
    await save.click();
    await expect(page).toHaveURL(new RegExp(`/recipe/${SLUG}$`), {
      timeout: SAVE_WAIT,
    });
    await expect(page.getByRole("list", { name: "Ingredients" })).toContainText(
      "buttermilk, at room temperature",
    );
    const stored = await (await request.get(`/api/recipe/${SLUG}`)).json();
    expect(stored.ingredients[1].ingredient).toMatch(
      /cup buttermilk, at room temperature$/,
    );

    await page.goto(`/recipe/${SLUG}/edit`);
    await markdownEditorReady(page, "description");
    await expectHydrated(
      page.getByRole("button", { name: "Add ingredient", exact: true }),
    );
    await expect(page.getByTestId("cutoff-suggestion")).toHaveCount(0);
  });
});
