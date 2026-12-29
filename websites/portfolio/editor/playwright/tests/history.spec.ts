import { test, expect } from "../support/test";
import { expectHydrated } from "../support/hydration";

/*
 * The History posture: the owner first, then their featured works in the order
 * they happened. How the works are split is unit-tested
 * (`test/portfolioHistory.test.tsx`); this is the served page.
 */
test.describe("History posture", () => {
  test.beforeEach(async ({ page, resetData, writeSettings }) => {
    await resetData("projects");
    await writeSettings({
      posture: "history",
      title: "Ada Lovelace",
      statement: "I write programs for engines.",
      intro: "First the [notes](/about).\n\nThen the engine.",
    });
    await page.goto("/");
    await expect(page.locator("main")).toHaveAttribute(
      "data-posture",
      "history",
    );
  });

  test("opens with the owner, then their work oldest first", async ({
    page,
  }) => {
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Ada Lovelace",
    );
    await expect(page.locator("main")).toContainText("Then the engine.");
    await expect(
      page.locator("main").getByRole("link", { name: "notes" }),
    ).toHaveAttribute("href", "/about");

    const years = await page
      .getByTestId("project-index")
      .getByRole("listitem")
      .getByTestId("project-date")
      .allTextContents();
    expect(years.length).toBeGreaterThan(1);
    expect(years).toEqual([...years].sort());
  });

  test("the filter searches every work, featured or not", async ({ page }) => {
    const filter = page.getByLabel("Filter works");
    await expectHydrated(filter);
    await filter.fill("recipe");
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
