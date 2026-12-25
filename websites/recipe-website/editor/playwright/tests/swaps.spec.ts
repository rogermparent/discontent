import type { APIRequestContext, Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { expectHydrated } from "../support/hydration";
import { expectNoViolations } from "../support/a11y";

/*
 * "Out of it?" on the recipe page (docs/ingredient-swaps.md): what to use
 * instead of an ingredient, how much at the reader's scale, the warnings, and
 * "Use this today" in the line's place on the page, in a step's "Uses" and in
 * the cook view. The recipe is written through the API, so no fixture's
 * counts move.
 */

const SLUG = "swap-biscuits";

async function writeRecipe(
  request: APIRequestContext,
  token: string,
  data: Record<string, unknown> = {},
) {
  const response = await request.post("/api/recipes", {
    headers: { authorization: `Bearer ${token}` },
    data: {
      name: "Swap Biscuits",
      slug: SLUG,
      ingredients: [
        "2 cups all-purpose flour",
        "1 tablespoon baking powder",
        '<Multiplyable baseNumber="1" /> cup buttermilk',
        "6 tablespoons cold butter",
        "1/4 cup tahini",
      ],
      instructions: [
        { text: "Rub the butter into the flour." },
        { text: "Stir in the buttermilk and pat out." },
      ],
      ...data,
    },
  });
  expect(response.status()).toBe(201);
}

const button = (page: Page, food: string) =>
  page.getByRole("button", { name: `Out of it? ${food}`, exact: true });
const line = (page: Page, text: string) =>
  page
    .getByRole("list", { name: "Ingredients" })
    .getByRole("listitem")
    .filter({ hasText: text });

async function open(page: Page, path = `/recipe/${SLUG}`) {
  await page.goto(path);
  await expectHydrated(button(page, "buttermilk"));
}

test.beforeEach(async ({ page, resetData, createApiToken }) => {
  await resetData("two-pages");
  await writeRecipe(page.request, await createApiToken());
});

test("says what to use instead, and how much", async ({ page }) => {
  await open(page);
  /* Flour has nothing in the table, so no button. */
  await expect(line(page, "all-purpose flour").getByRole("button")).toHaveCount(
    0,
  );
  await button(page, "buttermilk").click();
  const panel = page.getByRole("region", { name: "Instead of buttermilk" });
  await expect(panel).toContainText("Instead of 1 cup buttermilk");
  await expect(panel).toContainText(
    "1 Tbsp lemon juice, topped up with milk to 1 cup. Let it stand 5 minutes.",
  );
  await expect(panel).toContainText("Works in baking.");
  await expect(panel).toContainText(
    "1/3 cup plain Greek yogurt thinned with 2/3 cup milk",
  );
  await expectNoViolations(page);

  await page.getByRole("textbox", { name: "Multiply" }).fill("2");
  await expect(panel).toContainText("Instead of 2 cup");
  await expect(panel).toContainText(
    "2 Tbsp lemon juice, topped up with milk to 2 cup",
  );
});

test("warns of what a swap does to a bake, and of an allergen it brings", async ({
  page,
}) => {
  await open(page);
  await button(page, "butter").click();
  await expect(
    page.getByRole("region", { name: "Instead of butter" }),
  ).toContainText("Changes what you bake.");
  await button(page, "tahini").click();
  await expect(
    page
      .getByRole("region", { name: "Instead of tahini" })
      .getByTestId("swap-allergens"),
  ).toHaveText("Brings in peanuts.");
});

test("Use this today stands in for the line everywhere, until put back", async ({
  page,
}) => {
  await open(page);
  await button(page, "buttermilk").click();
  await page
    .getByRole("button", { name: "Use this today" })
    .first()
    .press("Enter");
  await expect(page.getByTestId("swap-panel")).toHaveCount(0);
  await expect(button(page, "buttermilk")).toBeFocused();
  await expect(line(page, "Instead of 1 cup buttermilk")).toContainText(
    "1 Tbsp lemon juice, topped up with milk to 1 cup",
  );
  const stands = "lemon juice, topped up with milk to 1 cup. Let it stand";
  await expect(
    page.getByTestId("step-uses-line").filter({ hasText: stands }),
  ).toContainText("(instead of the buttermilk)");

  /* Kept as the ticks are: a reload has it, and the cook view does. */
  await page.reload();
  await expect(page.getByTestId("swap-used")).toBeVisible();
  await page.goto(`/recipe/${SLUG}?cook=1`);
  const cook = page.getByRole("dialog");
  await cook.getByText("All ingredients").click();
  await expect(
    cook.getByRole("checkbox", { name: /lemon juice.*instead of the/ }),
  ).toBeVisible();

  await open(page);
  await page.getByRole("button", { name: "Put it back" }).click();
  await expect(line(page, "1 cup buttermilk")).toBeVisible();
  await expect(page.getByTestId("swap-used")).toHaveCount(0);
});

test("a can keeps its size, and a line for a diet offers nothing", async ({
  page,
  createApiToken,
}) => {
  await writeRecipe(page.request, await createApiToken(), {
    name: "Swap Soup",
    slug: "swap-soup",
    ingredients: [
      "1 (14.5 oz) can chicken broth",
      "2 tbsp soy sauce, gluten free",
      "1 cup sour cream (vegan)",
    ],
    instructions: [{ text: "Warm the chicken broth." }],
  });
  await page.goto("/recipe/swap-soup");
  await expectHydrated(button(page, "broth"));
  await expect(page.getByTestId("swap-button")).toHaveCount(1);
  await button(page, "broth").click();
  await page.getByRole("button", { name: "Use this today" }).click();
  await expect(page.getByTestId("swap-used")).toContainText(
    "Instead of 1 (14.5 oz) can chicken broth",
  );
  await expect(page.getByTestId("step-uses-line")).toContainText(
    "(instead of 1 (14.5 oz) can chicken broth)",
  );
});

test("a gathered line asks nothing", async ({ page }) => {
  await open(page);
  await page.getByRole("checkbox", { name: "1 cup buttermilk" }).click();
  await expect(button(page, "buttermilk")).toHaveCount(0);
});

test("names what is on your shelf", async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem(
      "make-inventory-v1",
      JSON.stringify({ version: 2, added: ["lemons"], removed: [] }),
    ),
  );
  await open(page);
  await button(page, "buttermilk").click();
  await expect(page.getByTestId("swap-on-shelf")).toHaveText([
    "On your shelf: lemon juice.",
  ]);
});

test("a drink has none", async ({ page, createApiToken }) => {
  await writeRecipe(page.request, await createApiToken(), {
    name: "Swap Sour",
    slug: "swap-sour",
    tags: ["drink"],
    ingredients: ["2 oz gin", "1 oz lemon juice", "1 egg white"],
  });
  await page.goto("/recipe/swap-sour");
  await expect(page.getByRole("heading", { name: "Swap Sour" })).toBeVisible();
  await expect(page.getByTestId("swap-button")).toHaveCount(0);
});
