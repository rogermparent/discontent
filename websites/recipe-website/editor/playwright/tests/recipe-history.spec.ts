import type { Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { fillSignInForm, markdownEditorReady } from "../support/helpers";
import { expectHydrated } from "../support/hydration";
import { expectNoViolations } from "../support/a11y";
import { readContentJson } from "../support/tasks";

/** `/recipe/<slug>/history`: a recipe's earlier versions, and going back. */
test.describe("A recipe's earlier versions", () => {
  const RECIPE = "recipes/data/first-recipe/recipe.json";
  let headers: { authorization: string };

  test.beforeEach(
    async ({ resetData, initializeContentGit, createApiToken, request }) => {
      await resetData("three-recipes-groups");
      await initializeContentGit();
      headers = { authorization: `Bearer ${await createApiToken()}` };
      const changed = await request.put("/api/recipe/first-recipe", {
        headers,
        data: { name: "Renamed Recipe", cookTime: 95 },
      });
      expect(changed.ok()).toBe(true);
    },
  );

  /** From the edit page to the version before the change. */
  async function openOldest(page: Page) {
    await page.goto("/recipe/first-recipe/edit");
    await fillSignInForm(page);
    await markdownEditorReady(page, "description");
    await page.getByRole("link", { name: "Earlier versions" }).click();
    const versions = page.getByTestId("recipe-version");
    await expect(versions).toHaveCount(2);
    await expect(versions.first()).toContainText("As it is now");
    await versions.first().getByText("Name and cook time changed").click();
    await expect(versions.first()).toContainText("First Recipe");
    await expectNoViolations(page, { include: ["main"] });
    await versions
      .last()
      .getByRole("link", { name: /^Go back to this/ })
      .click();
    await expect(page.getByTestId("put-back-name")).toContainText(
      "Renamed Recipe",
    );
  }

  test("one part goes back, and the version before it stays @mobile", async ({
    page,
  }) => {
    await openOldest(page);
    await expectNoViolations(page, { include: ["main"] });
    const time = page.getByRole("checkbox", { name: "Cook time" });
    await expectHydrated(time);
    await time.uncheck();
    await page.getByRole("button", { name: "Put back 1 of 2 parts" }).click();

    await expect(
      page.getByRole("status").filter({ hasText: "Put back." }),
    ).toBeVisible();
    await expect(page.getByTestId("recipe-version")).toHaveCount(3);
    expect(await readContentJson(RECIPE)).toMatchObject({
      name: "First Recipe",
      cookTime: 95,
    });
  });

  test("a change made meanwhile is never written over", async ({
    page,
    request,
  }) => {
    await openOldest(page);
    const button = page.getByRole("button", { name: "Put it back" });
    await expectHydrated(button);
    const changed = await request.put("/api/recipe/first-recipe", {
      headers,
      data: { description: "Written on another device." },
    });
    expect(changed.ok()).toBe(true);
    await button.click();
    await expect(page.getByText("nothing was put back")).toBeVisible();
    expect(await readContentJson(RECIPE)).toMatchObject({
      name: "Renamed Recipe",
      description: "Written on another device.",
    });

    await page.getByRole("button", { name: "Compare again" }).click();
    await expect(page.getByTestId("put-back-description")).toContainText(
      "Written on another device.",
    );
    await button.click();
    await expect(
      page.getByRole("status").filter({ hasText: "Put back." }),
    ).toBeVisible();
    expect(await readContentJson(RECIPE)).toHaveProperty(
      "name",
      "First Recipe",
    );
  });

  test("asks for a sign-in first", async ({ page }) => {
    await page.goto("/recipe/first-recipe/history");
    await expect(page).toHaveURL(/\/login/);
    await fillSignInForm(page);
    await expect(
      page.getByRole("heading", { level: 1, name: "Earlier versions" }),
    ).toBeVisible();
  });
});
