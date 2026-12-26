import type { Page } from "@playwright/test";
import { expectNoViolations, settleAnimations } from "../support/a11y";
import { expectHydrated } from "../support/hydration";
import { test, expect } from "../support/test";

/*
 * "My pan" and "What I have" beside the scaler (`docs/pan-scaling.md`). The
 * potato bread's steps offer a 9 × 5 loaf and a 9 × 13, so it asks which.
 */

const flour = (page: Page) =>
  page
    .getByRole("list", { name: "Ingredients" })
    .getByRole("listitem")
    .filter({ hasText: "All-Purpose Flour" });

async function openSheet(page: Page, slug = "yogurt-potato-bread") {
  await page.goto(`/recipe/${slug}`);
  const button = page.getByRole("button", { name: /^(My pan|What I have)$/ });
  await expectHydrated(button);
  await button.click();
  return page.getByTestId("scale-to-fit");
}

async function attachSheet(page: Page, name: string) {
  await settleAnimations(page);
  await test.info().attach(name, {
    body: await page.screenshot(),
    contentType: "image/png",
  });
}

async function scaleToMyPan(page: Page) {
  const sheet = await openSheet(page);
  await expect(sheet).toContainText("The recipe names more than one pan.");
  await sheet.getByRole("button", { name: "9 × 5 loaf", exact: true }).click();
  await sheet.getByRole("button", { name: "9 × 13", exact: true }).click();
  await expect(sheet.getByTestId("scale-answer")).toContainText("Make 1¾×");
  await expect(sheet).toContainText("Baking time isn’t changed.");
  return sheet;
}

test.describe("Scale to fit", () => {
  test.beforeEach(async ({ resetData }) => {
    await resetData("linked-recipes");
  });

  test("my pan sets the scale, and the times stay", async ({ page }) => {
    const sheet = await scaleToMyPan(page);
    await expectNoViolations(page);
    await attachSheet(page, "my-pan");

    await sheet.getByRole("button", { name: "Use 1¾×" }).click();
    await expect(sheet).toHaveCount(0);
    await expect(page.getByLabel("Multiply")).toHaveValue("1 3/4");
    await expect(flour(page)).toContainText("5 1/4 cups");
    await expect(
      page.getByText("rise for 60 to 90 minutes").first(),
    ).toBeVisible();
  });

  test("what I have scales from one ingredient", async ({ page }) => {
    const sheet = await openSheet(page);
    await sheet.getByRole("tab", { name: "What I have" }).click();
    await sheet
      .getByLabel("Ingredient")
      .selectOption({ label: "2 tablespoons (28g) butter" });
    await sheet.getByLabel("Unit").selectOption("g");
    await sheet.getByLabel("How much you have").fill("14");
    await expect(sheet.getByTestId("scale-answer")).toContainText("Make ½×");
    await expectNoViolations(page);
    await attachSheet(page, "what-i-have");
    await sheet.getByRole("button", { name: "Use ½×" }).click();
    await expect(flour(page)).toContainText("1 1/2 cups");
  });

  test("it opens over the cook view too, and Escape leaves that open", async ({
    page,
  }) => {
    await page.goto("/recipe/yogurt-potato-bread?cook=1");
    const cook = page.getByTestId("focus-view");
    const button = cook.getByRole("button", { name: "My pan" });
    await expectHydrated(button);
    await button.click();
    const sheet = page.getByTestId("scale-to-fit");
    await expect(sheet).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
    await expect(cook).toBeVisible();
  });

  for (const mode of ["light", "dark"] as const) {
    test(`fits a phone, ${mode} @mobile`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: mode });
      await scaleToMyPan(page);
      await expectNoViolations(page);
      const wider = await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      );
      expect(wider).toBe(0);
      await attachSheet(page, `my-pan-phone-${mode}`);
    });
  }
});
