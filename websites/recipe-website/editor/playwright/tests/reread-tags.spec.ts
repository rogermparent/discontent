import AxeBuilder from "@axe-core/playwright";
import { WCAG_TAGS } from "../support/a11y";
import { test, expect } from "../support/test";
import { signIn } from "../support/helpers";
import { expectHydrated } from "../support/hydration";

/*
 * 71d: "Re-read tags" beside a recipe's tags. `weeknight-chili` is tagged
 * `quick` and takes 35 minutes; `shortbread` reads as it is tagged. The
 * selection's version is in `search-select.spec.ts`.
 */

test.describe("Recipe page — Re-read tags", () => {
  test.beforeEach(async ({ page, resetData, initializeContentGit }) => {
    await resetData("christmas-cookies");
    await initializeContentGit();
    await page.goto("/recipe/weeknight-chili");
  });

  test("a wrong tag is said, and taken off once ticked", async ({ page }) => {
    await expect(page.getByLabel("Tags", { exact: true })).toContainText(
      "quick",
    );
    /* A guest has no button. */
    await expect(page.getByTestId("reread-tags")).toHaveCount(0);
    await signIn(page);
    await page.goto("/recipe/weeknight-chili");

    const button = page.getByTestId("reread-tags");
    await expectHydrated(button);
    await button.click();
    const dialog = page.getByTestId("reread-tags-dialog");
    const off = dialog.getByRole("checkbox", { name: "Take off quick" });
    await expect(off).toBeVisible({ timeout: 30_000 });
    await expect(off).not.toBeChecked();

    await page.evaluate(() =>
      Promise.all(
        document
          .getAnimations()
          .map((animation) => animation.finished.then(() => undefined)),
      ).then(() => undefined),
    );
    const axe = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(axe.violations).toEqual([]);

    /* The words tick it as the box does. */
    await dialog.getByText("Take off quick").click();
    await expect(off).toBeChecked();
    await dialog.getByTestId("reread-tags-save").click();
    await expect(dialog.getByTestId("reread-tags-status")).toHaveText(
      "Changed the tags of 1 recipe.",
      { timeout: 30_000 },
    );
    await dialog.getByRole("button", { name: "Close" }).first().click();
    await expect(
      page.getByLabel("Tags", { exact: true }).getByRole("link"),
    ).toHaveText(["dinner"]);
  });

  test("a recipe that reads as it is tagged has nothing to save", async ({
    page,
  }) => {
    await signIn(page);
    await page.goto("/recipe/shortbread");
    const button = page.getByTestId("reread-tags");
    await expectHydrated(button);
    await button.click();
    const dialog = page.getByTestId("reread-tags-dialog");
    await expect(dialog.getByTestId("reread-tags-status")).toHaveText(
      "Nothing to change.",
      { timeout: 30_000 },
    );
    await expect(dialog.getByTestId("reread-tags-save")).toHaveCount(0);
  });
});
