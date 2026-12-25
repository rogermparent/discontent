import { test, expect } from "../support/test";
import { expectHydrated } from "../support/hydration";

/*
 * The Try it posture: a small working editor on the home page.
 *
 * What it saves, touches and puts back is unit-tested
 * (`test/portfolioTryIt.test.tsx`). These are the parts that need a browser:
 * that it works on the served page, that a change survives opening a case study,
 * and that it asks the server for nothing.
 */
test.describe("Try it posture", () => {
  test.beforeEach(async ({ page, resetData, writeSettings }) => {
    await resetData("projects");
    await writeSettings({ posture: "try", statement: "Go on, change it." });
    await page.goto("/");
    await expect(page.locator("main")).toHaveAttribute("data-posture", "try");
    await expectHydrated(
      page.getByRole("button", { name: "Save", exact: true }),
    );
  });

  test("an edit reaches the page, the file and the history", async ({
    page,
  }) => {
    await expect(
      page.getByRole("heading", { level: 1, name: "Go on, change it." }),
    ).toBeVisible();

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

    // Kept while the reader looks at the work, and gone on Start over.
    await page.getByTestId("project-index").getByRole("link").first().click();
    await expect(page).toHaveURL(/\/project\//);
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

  test("the recipe swaps for the site's own work", async ({ page }) => {
    await page.getByRole("button", { name: "Edit: This portfolio" }).click();
    await expect(page.getByTestId("try-file")).toContainText(
      /projects\/data\/[a-z-]+\/project\.json/,
    );
    await expect(page.getByLabel("Role", { exact: true })).toBeInViewport();
  });

  test("the works list still filters below it", async ({ page }) => {
    await page.getByLabel("Filter works").fill("recipe");
    await expect(
      page.getByTestId("project-index").getByRole("link"),
    ).toHaveCount(1);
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
