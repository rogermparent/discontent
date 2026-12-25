import type { Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { signIn } from "../support/helpers";
import { expectNoViolations } from "../support/a11y";
import { expectHydrated } from "../support/hydration";

/** Axe with the chrome released, as `drinks-round.spec.ts` does. */
async function expectAccessible(page: Page) {
  await page.evaluate(() => {
    document.documentElement.dataset.stickyChrome = "off";
  });
  await expectNoViolations(page);
}

/* `/drinks/party`: people and hours to a buying list, over `drinks-bar`. */
test.describe("Drinks for a party", () => {
  test.beforeEach(async ({ resetData }) => {
    await resetData("drinks-bar");
  });

  test("is the signed-in host's", async ({ page }) => {
    await page.goto("/drinks/party");
    await expect(page).toHaveURL(/\/login/);
  });

  test("puts bottles, limes and ice on the shopping list", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await signIn(page);
    await page.goto("/drinks");
    await page.getByRole("link", { name: "Work out what to buy" }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Drinks for a party" }),
    ).toBeVisible();

    const people = page.getByLabel("People");
    await expectHydrated(people);
    await people.fill("10");
    await page.getByLabel("Not drinking alcohol").fill("2");
    await page.getByLabel("Hours").fill("4");
    await expect(page.getByTestId("party-total")).toContainText(
      "50 drinks in all, 10 without alcohol",
    );

    for (const name of ["Wine", "Beer", "Spirits and mixers", "Soft drinks"]) {
      await page.getByRole("button", { name: `Take off ${name}` }).click();
    }
    await page.getByRole("button", { name: "Add your own drinks" }).click();
    for (const name of ["Vodka Sour", "Lavender Gnista Tonic"]) {
      await page.getByLabel("Find a drink").fill(name);
      await page.getByRole("button", { name: `Add ${name}` }).click();
    }
    const buy = page.getByTestId("party-buy");
    /* 40 sours at 2 oz of vodka and 3/4 oz of lime juice. */
    await expect(buy).toContainText("4 bottles vodka");
    await expect(buy).toContainText("30 limes");
    await expect(buy).toContainText("2 liters tonic water");
    await expect(buy).toContainText("20 lb ice");
    await expect(
      buy.getByRole("link", { name: "Lavender Syrup" }),
    ).toHaveAttribute("href", "/recipe/lavender-syrup");
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.clientWidth,
      ),
    ).toBe(true);
    await expectAccessible(page);

    await buy.getByRole("checkbox", { name: /simple syrup/ }).uncheck();
    await buy.getByRole("button", { name: /^Add \d+ to the shopping/ }).click();
    await expect(page.getByTestId("shopping-add-result")).toContainText(
      "added to the shopping list",
    );
    await page.goto("/shopping");
    for (const line of [/4 bottles vodka/, /30 limes/, /20 lb ice/]) {
      await expect(page.getByText(line).first()).toBeVisible();
    }
    await expect(page.getByText(/simple syrup/)).toHaveCount(0);
  });
});
