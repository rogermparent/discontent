import { test, expect } from "../support/test";
import { expectHydrated } from "../support/hydration";

/*
 * The small working editor a case study can hold (`<TryIt />` in its content).
 *
 * What it saves, touches and puts back is unit-tested
 * (`test/portfolioTryIt.test.tsx`). These are the parts that need a browser:
 * that it works on the served page, that a change survives leaving and coming
 * back, and that it asks the server for nothing.
 */
test.describe("The small editor in a case study", () => {
  test.beforeEach(async ({ page, resetData }) => {
    await resetData("projects");
    await page.goto("/project/recipe-website");
    await expectHydrated(
      page.getByRole("button", { name: "Save", exact: true }),
    );
  });

  test("an edit reaches the page, the file and the history", async ({
    page,
  }) => {
    const writes: string[] = [];
    page.on("request", (request) => {
      if (request.method() !== "GET") writes.push(request.url());
    });

    await page.getByLabel("Name", { exact: true }).fill("Raspberry linzers");
    await expect(page.getByRole("status")).toHaveText("Not saved yet.");
    await expect(page.getByTestId("try-page")).toContainText(
      "Raspberry linzers",
    );

    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("status")).toContainText("Saved.");
    await expect(page.getByTestId("try-touched")).toContainText(
      "The recipe list",
    );
    const history = page.getByTestId("try-history").getByRole("listitem");
    await expect(history).toHaveCount(3);

    // Kept while the reader looks elsewhere, and gone on Start over.
    await page.getByRole("banner").getByRole("link", { name: "Work" }).click();
    await expect(page.getByTestId("project-index")).toBeVisible();
    await page.goBack();
    await expect(page.getByLabel("Name", { exact: true })).toHaveValue(
      "Raspberry linzers",
    );
    await page.getByRole("button", { name: "Start over" }).click();
    await expect(page.getByLabel("Name", { exact: true })).toHaveValue(
      "Linzer cookies",
    );
    expect(writes).toEqual([]);
  });

  test("the recipe swaps for the page it is on", async ({ page }) => {
    await page.getByRole("button", { name: "Edit: This page" }).click();
    await expect(page.getByTestId("try-file")).toContainText(
      "projects/data/recipe-website/project.json",
    );
    await expect(page.getByLabel("Role", { exact: true })).toBeInViewport();
  });

  test("nothing runs off a phone's screen @mobile", async ({ page }) => {
    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);
  });
});
