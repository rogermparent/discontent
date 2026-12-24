import type { Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { signIn } from "../support/helpers";
import { expectNoViolations } from "../support/a11y";
import { expectHydrated } from "../support/hydration";

/** Axe with the chrome released (41f's Tf2): the pinned tab bar covers
 * whatever straddles the fold, which axe's target-size counts. */
async function expectAccessible(page: Page) {
  await page.evaluate(() => {
    document.documentElement.dataset.stickyChrome = "off";
  });
  await expectNoViolations(page);
}

/* `/drinks/round`: several drinks made at once, over `drinks-bar`. */
test.describe("A round of drinks", () => {
  test.beforeEach(async ({ resetData }) => {
    await resetData("drinks-bar");
  });

  test("is the signed-in host's", async ({ page }) => {
    await page.goto("/drinks/round");
    await expect(page).toHaveURL(/\/login/);
  });

  test("counts drinks and pours them all from one screen", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await signIn(page);
    await page.goto("/drinks");
    await page.getByRole("link", { name: "Mix a round" }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Mix a round" }),
    ).toBeVisible();

    const find = page.getByLabel("Find a drink");
    await expectHydrated(find);
    await find.fill("vodka sour");
    await page.getByRole("button", { name: "Add Vodka Sour" }).click();
    await page.getByRole("button", { name: "One more Vodka Sour" }).click();
    await page.getByRole("button", { name: "Paste what guests sent" }).click();
    await page
      .getByLabel("What guests sent")
      .fill("Sam would like:\n1 × Lavender Gnista Tonic");
    await page.getByRole("button", { name: "Add to the round" }).click();
    await expectAccessible(page);

    await page.getByRole("button", { name: "Make all 3" }).click();
    const ready = page.getByTestId("round-ready");
    await expect(ready).toContainText("Get ready for 3 drinks");
    await expect(ready).toContainText("2 coupes");
    await expect(ready).toContainText("1 wine glass");
    await expect(ready).toContainText("Squeeze 1 1/2 oz lime juice");
    await expect(
      ready.getByRole("link", { name: "lavender syrup" }),
    ).toHaveAttribute("href", "/recipe/lavender-syrup");
    await expect(
      page.getByTestId("round-drink").getByRole("heading"),
    ).toHaveText(["2 × Vodka Sour", "1 × Lavender Gnista Tonic"]);
    await expectAccessible(page);

    await page.getByRole("checkbox", { name: /^4 oz vodka/ }).check();
    await page.reload();
    await expect(
      page.getByRole("checkbox", { name: /^4 oz vodka/ }),
    ).toBeChecked();
    await expect(page.getByRole("checkbox", { checked: true })).toHaveCount(1);
  });
});
