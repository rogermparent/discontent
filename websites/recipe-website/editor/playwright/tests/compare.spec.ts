import type { Page } from "@playwright/test";
import { test, expect } from "../support/test";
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

/** An ingredient's row, by what the recipes call it. */
const row = (page: Page, name: string) =>
  page.getByRole("row").filter({
    has: page.getByRole("rowheader", { name, exact: true }),
  });

/* `/compare`: recipes side by side, over `drinks-bar`. */
test.describe("Comparing recipes", () => {
  test.beforeEach(async ({ resetData }) => {
    await resetData("drinks-bar");
  });

  test("lines up the recipes picked, at one size, on a phone", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/compare");
    const find = page.getByLabel("Find a recipe");
    await expectHydrated(find);
    await find.fill("classic");
    await page.getByRole("button", { name: "Add Classic Daiquiri" }).click();
    await expect(page).toHaveURL(/\?r=classic-daiquiri$/);

    /* The other daiquiri is offered by its name. */
    await page
      .getByRole("button", { name: "Add Daiquiri", exact: true })
      .click();
    await expect(page).toHaveURL(/\?r=classic-daiquiri,daiquiri$/);
    await expect(
      page.getByRole("button", { name: "Same pour" }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(row(page, "white rum").getByRole("cell")).toHaveText([
      "2 oz",
      "1¾ oz15% less",
    ]);
    await page.getByRole("button", { name: "As written" }).click();
    await expect(row(page, "white rum").getByRole("cell")).toHaveText([
      "2 oz",
      "2 oz",
    ]);

    /* Two more: all four fit across. */
    for (const name of ["Vodka Sour", "Chamomile Collins"]) {
      await page.getByLabel("Add another").fill(name);
      await page.getByRole("button", { name: `Add ${name}` }).click();
      await expect(
        page.getByRole("columnheader").filter({ hasText: name }),
      ).toBeVisible();
    }
    await expect(page.getByText("Four is the most.")).toBeVisible();
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
    ).toBe(0);
    await expectAccessible(page);

    /* Back undoes the last one added. */
    await page.goBack();
    await expect(page.getByRole("columnheader")).toHaveCount(3);
  });

  test("opens from a link, and says when a recipe is gone", async ({
    page,
  }) => {
    await page.goto("/compare?r=classic-daiquiri,vodka-sour,no-such-drink");
    await expect(
      page.getByText("One recipe in this link isn't here any more."),
    ).toBeVisible();
    await expect(page.getByTestId("compare-summary")).toContainText(
      "Vodka Sour: 40% more simple syrup. Adds vodka. No white rum.",
    );
    await expectAccessible(page);
  });
});
