import type { APIRequestContext, Page } from "@playwright/test";
import { test, expect } from "../support/test";
import {
  fillMarkdownField,
  fillSignInForm,
  markdownEditorReady,
} from "../support/helpers";
import { expectHydrated } from "../support/hydration";
import { expectNoViolations } from "../support/a11y";

/*
 * "Re-read the page" on the edit page. The source
 * (`uploads/reread-squares.html`, served by this editor) publishes recipe
 * data with three ingredients and no steps, and shows six and three. No model
 * is configured: code reads the page's own lists.
 */
const SLUG = "toffee-squares";

async function writeSquares(
  request: APIRequestContext,
  token: string,
  baseURL: string,
  extra: Record<string, unknown> = {},
) {
  const response = await request.post("/api/recipes", {
    headers: { authorization: `Bearer ${token}` },
    data: {
      name: "Toffee Squares",
      slug: SLUG,
      description: "Nan's favourite.",
      ingredients: ["200g flour", "100g butter", "50g sugar"],
      source: { url: new URL("/uploads/reread-squares.html", baseURL).href },
      ...extra,
    },
  });
  expect(response.status()).toBe(201);
}

async function reread(page: Page) {
  const button = page.getByRole("button", { name: "Re-read the page" });
  await expectHydrated(button);
  await button.click();
  await expect(page.getByTestId("fill-summary")).toBeVisible({
    timeout: 30_000,
  });
}

const stored = async (request: APIRequestContext) =>
  (await request.get(`/api/recipe/${SLUG}`)).json();

test.describe("Re-read the page", () => {
  test.beforeEach(async ({ resetData }) => {
    await resetData("importable-uploads");
  });

  test("finds the steps an import missed, and changes what I wrote only when I say", async ({
    page,
    request,
    baseURL,
    createApiToken,
  }) => {
    await writeSquares(request, await createApiToken(), baseURL!);
    /* The recipe's own page says what is missing, and leads to the fix. */
    await page.goto(`/recipe/${SLUG}/edit`);
    await fillSignInForm(page);
    await markdownEditorReady(page, "description");
    await page.goto(`/recipe/${SLUG}`);
    await expect(page.getByTestId("no-steps")).toContainText(
      "This recipe has no steps.",
    );
    await page.getByRole("link", { name: "Re-read its page" }).click();
    await expect(page).toHaveURL(/\/edit#fill-from-source$/);
    await markdownEditorReady(page, "description");

    await reread(page);
    await expect(page.getByTestId("fill-summary")).toContainText(
      "Filled from the source: yield, picture and steps.",
    );
    const form = page.locator("#recipe-form");
    await expect(page.locator("#recipe-section-steps")).toContainText(
      "from the source",
    );

    /* What both say differently is shown, and the form still has mine. */
    const list = page.getByTestId("source-differences");
    await expect(list.getByRole("listitem").getByRole("button")).toHaveCount(2);
    const words = page.getByTestId("source-field-description");
    await expect(words).toContainText("Nan's favourite.");
    await expect(words).toContainText("The page's words about toffee squares.");
    const lines = page.getByTestId("source-field-ingredients");
    await expect(lines).toContainText("The page has 3 more.");
    const seventh = form.locator('[name="ingredients[7].ingredient"]');
    await expect(seventh).toHaveCount(0);
    await expectNoViolations(page);

    /* Taken, put back, and taken again. */
    const use = lines.getByRole("button", {
      name: "Use the page's ingredients",
    });
    await use.click();
    await expect(seventh).toHaveCount(1);
    await expect(lines).toContainText("not saved yet");
    await lines
      .getByRole("button", { name: "Put mine back: ingredients" })
      .click();
    await expect(seventh).toHaveCount(0);
    await use.click();
    await expect(seventh).toHaveCount(1);

    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/recipe/${SLUG}$`), {
      timeout: 15_000,
    });
    await expect(page.getByTestId("no-steps")).toHaveCount(0);
    const recipe = await stored(request);
    expect(recipe.description).toBe("Nan's favourite.");
    expect(recipe.recipeYield).toContain("squares");
    expect(recipe.instructions).toEqual([
      { text: "Rub the butter into the flour and sugar." },
      { text: "Press it into a tin and bake for 20 minutes." },
      { text: "Pour over the caramel, then the melted chocolate." },
    ]);
    expect(recipe.ingredients).toHaveLength(8);
    expect(recipe.ingredients[4]).toMatchObject({
      ingredient: "For the topping:",
      type: "heading",
    });
  });

  test("keeps an edit made after taking the page's steps", async ({
    page,
    request,
    baseURL,
    createApiToken,
  }) => {
    await writeSquares(request, await createApiToken(), baseURL!, {
      description: "",
      recipeYield: "12 squares",
      instructions: ["My own way: melt it all together."],
    });
    await page.goto(`/recipe/${SLUG}/edit`);
    await fillSignInForm(page);
    await markdownEditorReady(page, "description");
    await reread(page);
    /* My step stays until I take the page's. */
    const steps = page.getByTestId("source-field-instructions");
    await expect(steps).toContainText("My own way: melt it all together.");
    await expect(steps).toContainText("The page has 2 more.");
    await steps.getByRole("button", { name: "Use the page's steps" }).click();
    /* Edited since: the edit is mine, and is kept. */
    const first = page.locator('[name="instructions[0].text"]');
    await expect(first).toHaveValue("Rub the butter into the flour and sugar.");
    await fillMarkdownField(
      page,
      "instructions[0].text",
      "Rub it all together.",
    );
    await steps.getByRole("button", { name: "Put mine back: steps" }).click();
    await expect(page.getByTestId("source-differences")).toContainText(
      "You edited the steps since, so your edit was kept.",
    );
    await expect(first).toHaveValue("Rub it all together.");
    expect((await stored(request)).instructions).toEqual([
      { text: "My own way: melt it all together." },
    ]);
  });
});
