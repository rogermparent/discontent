import { test, expect } from "@playwright/test";
import { expectHydrated } from "../support/hydration";
import { expectNoViolations } from "../support/a11y";

/* `/compare` on the public site: one static page reads the link's recipes. */
test("compares the link's recipes in the browser", async ({ page }) => {
  await page.goto("/compare?r=buttermilk-pancakes,chocolate-chip-cookies");
  await expect(
    page.getByRole("button", { name: "Same flour" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("compare-size")).toContainText("g of flour in");
  await expect(page.getByTestId("compare-summary")).toContainText(
    "chocolate chips",
  );
  await expectNoViolations(page);

  const remove = page.getByRole("button", { name: /^Remove Chocolate/ });
  await expectHydrated(remove);
  await remove.click();
  await expect(page).toHaveURL(/\?r=buttermilk-pancakes&?/);
  await expect(page.getByRole("table")).toHaveCount(0);
  await page.goBack();
  await expect(page.getByRole("table")).toBeVisible();
});
