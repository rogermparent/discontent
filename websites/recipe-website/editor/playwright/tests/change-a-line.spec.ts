import { test, expect, type Page } from "../support/test";
import { expectHydrated } from "../support/hydration";
import { signIn } from "../support/helpers";
import { expectMode, expectNoViolations, type Mode } from "../support/a11y";

/*
 * "Change a line" (docs/change-a-line.md) from the recipe page and from the
 * cook view, saved for real, and the USDA's temperature under the step that
 * cooks the meat (docs/done-temperatures.md). The recipe is written through
 * the API, so no shared fixture's counts move.
 */

const SLUG = "weeknight-chicken";
const SAYS = "USDA says 165°F inside for chicken thighs.";

const picture = async (page: Page, name: string) =>
  test.info().attach(name, {
    body: await page.screenshot(),
    contentType: "image/png",
  });

/* Scrolled down here, so target size is judged with the pinned bars released,
 * as `my-days.spec.ts` does. */
const sweep = async (page: Page) => {
  await expectNoViolations(page, { disable: ["target-size"] });
  await page.evaluate(() => {
    document.documentElement.dataset.stickyChrome = "off";
  });
  await expectNoViolations(page, { only: ["target-size"] });
  await page.evaluate(() => {
    delete document.documentElement.dataset.stickyChrome;
  });
};

test.describe("Change a line", () => {
  test.beforeEach(async ({ resetData, request, createApiToken, page }) => {
    await resetData("two-pages");
    const response = await request.post("/api/recipes", {
      headers: { authorization: `Bearer ${await createApiToken()}` },
      data: {
        name: "Weeknight Chicken",
        slug: SLUG,
        ingredients: ["2 teaspoons salt", "6 chicken thighs"],
        instructions: [
          { text: "Rub the chicken thighs with the salt." },
          { text: "Roast the chicken thighs for 40 minutes." },
        ],
      },
    });
    expect(response.status()).toBe(201);
    await page.setViewportSize({ width: 390, height: 844 });
  });

  test("is not there for a reader, who still gets the temperature", async ({
    page,
  }) => {
    await page.goto(`/recipe/${SLUG}`);
    await expect(page.locator("#step-2").getByTestId("done-when")).toHaveText(
      `${SAYS} USDA temperature chart`,
    );
    await expect(page.getByTestId("done-when")).toHaveCount(1);
    await expect(page.getByText("Change a line")).toHaveCount(0);
  });

  for (const mode of ["light", "dark"] as Mode[]) {
    test(`changes an ingredient on the page and a step in the cook view, in ${mode} mode`, async ({
      page,
      request,
    }) => {
      test.slow();
      await page.emulateMedia({ colorScheme: mode });
      await page.goto(`/recipe/${SLUG}`);
      await signIn(page);
      await page.goto(`/recipe/${SLUG}`);
      await expectMode(page, mode);

      const change = page.getByRole("button", { name: "Change a line" });
      await expectHydrated(change.first());
      await change.first().click();
      await expect(page.getByTestId("change-line-button")).toHaveCount(4);
      await sweep(page);
      await picture(page, `pencils-${mode}`);
      await page
        .getByRole("button", { name: "Change 2 teaspoons salt" })
        .click();
      const sheet = page.getByTestId("change-line");
      await expect(sheet.getByLabel("The ingredient")).toBeFocused();
      await sheet.getByLabel("The ingredient").fill("1 teaspoon salt");
      await picture(page, `sheet-${mode}`);
      await sheet.getByRole("button", { name: "Save" }).click();
      await expect(sheet.getByRole("status")).toContainText(
        "Saved, changed by you.",
      );
      await expectNoViolations(page, {
        include: ['[data-testid="change-line"]'],
      });
      await sheet.getByRole("button", { name: "Done" }).click();
      await expect(sheet).toHaveCount(0);
      /* The page behind it has the new line, with nobody reloading. */
      await expect(
        page.getByRole("checkbox", { name: "1 teaspoon salt" }),
      ).toBeVisible();
      await expect(page.getByTestId("line-changed")).toHaveText(
        "Changed by you · History",
      );
      await sweep(page);

      await page.getByRole("button", { name: "Cook view" }).click();
      const view = page.getByRole("dialog", { name: /^Cook view/ });
      await view.getByRole("button", { name: "Change this step" }).click();
      await sheet
        .getByLabel("The step")
        .fill("Rub the chicken thighs well with the salt.");
      await sheet.getByRole("button", { name: "Save" }).click();
      await expect(sheet.getByRole("status")).toBeVisible();
      await sheet.getByRole("button", { name: "Done" }).click();
      await expect(view.getByTestId("cook-step")).toContainText(
        "Rub the chicken thighs well",
      );
      await expect(view).toBeVisible();
      await expectNoViolations(page, {
        include: ['[data-testid="focus-view"]'],
      });
      await picture(page, `cook-view-${mode}`);
      await view.getByTestId("cook-done").click();
      await expect(view.getByTestId("done-when")).toContainText(SAYS);

      const saved = await (await request.get(`/api/recipe/${SLUG}`)).json();
      expect(saved.ingredients[0].ingredient).toContain("teaspoon salt");
      expect(saved.ingredients[0].ingredient).toContain('"1"');
      expect(saved.instructions[0].text).toBe(
        "Rub the chicken thighs well with the salt.",
      );
    });
  }
});
