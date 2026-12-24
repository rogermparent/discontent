import type { Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { fillSignInForm, markdownEditorReady } from "../support/helpers";
import { expectHydrated } from "../support/hydration";
import { readContentJson } from "../support/tasks";

/**
 * A form left open while its recipe or plan changed elsewhere: Save writes
 * nothing, says what changed, and joins the two on request. The change comes
 * through the API, as another device's or an agent's would.
 */
test.describe("Saving over a newer version", () => {
  let headers: { authorization: string };

  const itemName = (page: Page) => page.locator('input[name="name"]');

  test.beforeEach(async ({ resetData, createApiToken }) => {
    await resetData("three-recipes-groups");
    headers = { authorization: `Bearer ${await createApiToken()}` };
  });

  async function openRecipe(page: Page) {
    await page.goto("/recipe/first-recipe/edit");
    await fillSignInForm(page);
    await markdownEditorReady(page, "description");
  }

  test("a recipe's save keeps both changes", async ({ page, request }) => {
    await openRecipe(page);
    const changed = await request.put("/api/recipe/first-recipe", {
      headers,
      data: { description: "Written on another device." },
    });
    expect(changed.ok()).toBe(true);

    await itemName(page).fill("Renamed here");
    await page.getByRole("button", { name: "Save", exact: true }).click();

    const panel = page.getByTestId("changed-since-opened");
    await expect(panel).toBeVisible();
    await expect(panel.getByTestId("merge-description")).toContainText(
      "Written on another device.",
    );
    await expect(itemName(page)).toHaveValue("Renamed here");
    expect(
      await readContentJson("recipes/data/first-recipe/recipe.json"),
    ).not.toHaveProperty("name", "Renamed here");

    await panel.getByRole("button", { name: "Keep both changes" }).click();
    await expect(page.getByTestId("recipe-form-merged")).toBeVisible();
    await markdownEditorReady(page, "description");
    await page.getByRole("button", { name: "Save", exact: true }).click();

    await expect(page).toHaveURL(/\/recipe\/first-recipe$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Renamed here" }),
    ).toBeVisible();
    await expect(
      page.getByText("Written on another device.").first(),
    ).toBeVisible();
  });

  test("a recipe deleted meanwhile can be saved as a new one", async ({
    page,
    request,
  }) => {
    await openRecipe(page);
    const gone = await request.delete("/api/recipe/first-recipe", { headers });
    expect(gone.ok()).toBe(true);

    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.getByRole("button", { name: "Save as a new recipe" }).click();

    await expect(page).toHaveURL(/\/recipe\/first-recipe$/);
    /* By name: the app's own title is a level-1 heading too. */
    await expect(
      page.getByRole("heading", { level: 1, name: "First Recipe" }),
    ).toBeVisible();
  });

  test("a plan's save keeps a dish added elsewhere", async ({
    page,
    request,
  }) => {
    await page.goto("/group/week-of-may-4/edit");
    await fillSignInForm(page);
    const submit = page.getByRole("button", { name: "Submit", exact: true });
    await expectHydrated(submit);
    const added = await request.post("/api/group/week-of-may-4/items", {
      headers,
      data: { recipe: "third-recipe", label: "Thu · Dinner" },
    });
    expect(added.ok()).toBe(true);

    await itemName(page).fill("First week of May");
    await submit.click();
    const panel = page.getByTestId("changed-since-opened");
    await expect(panel).toBeVisible();
    await panel.getByRole("button", { name: "Keep both changes" }).click();
    await expect(page.getByTestId("group-form-merged")).toBeVisible();
    await submit.click();

    await expect(page).toHaveURL(/\/group\/week-of-may-4$/);
    const stored = (await readContentJson(
      "groups/data/week-of-may-4/group.json",
    )) as { name: string; items: { recipe?: string }[] };
    expect(stored.name).toBe("First week of May");
    expect(stored.items.map((item) => item.recipe)).toContain("third-recipe");
  });
});
