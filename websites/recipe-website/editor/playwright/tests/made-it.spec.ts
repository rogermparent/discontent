import { test, expect, type Page } from "../support/test";
import { signIn } from "../support/helpers";
import { expectHydrated } from "../support/hydration";
import { expectNoViolations } from "../support/a11y";
import { pressPhoneBack } from "../support/phoneBack";

/*
 * 71f: "Made it" on the recipe page and at the end of the cook view. The log
 * is the cook's own: a guest sees none of it.
 */

const RECIPE = "/recipe/recipe-6";
const log = (page: Page) => page.getByTestId("cooked-log");
const FAR = { timeout: 20_000 };

test.describe("Made it (71f)", () => {
  test.beforeEach(async ({ page, resetData, initializeContentGit }) => {
    await resetData("two-pages");
    await initializeContentGit();
    await page.goto("/");
    await signIn(page);
    await page.goto(RECIPE);
    await expectHydrated(page.getByTestId("made-it"));
  });

  test("logs a dish with a note, which a reload and only the cook see", async ({
    page,
    browser,
    baseURL,
  }) => {
    await page.getByTestId("made-it").click();
    await page.getByLabel("Day you made it").fill("2026-01-05");
    await page
      .getByLabel("Note for next time (optional)")
      .fill("Less salt, and rest it longer.");
    await expectNoViolations(page);
    await log(page).getByRole("button", { name: "Save" }).click();

    /* The save's own response brings the page back with the entry. */
    await expect(log(page)).toContainText("Made once, on Jan 5, 2026", FAR);
    await expect(page.getByTestId("next-time")).toHaveText(
      "Next time: Less salt, and rest it longer.",
    );
    await page.reload();
    await expect(page.getByTestId("next-time")).toBeVisible();
    await expectNoViolations(page);

    const guest = await browser.newContext({ baseURL });
    const guestPage = await guest.newPage();
    await guestPage.goto(RECIPE);
    await expect(
      guestPage.getByRole("heading", { level: 1, name: "Recipe 6" }),
    ).toBeVisible();
    await expect(log(guestPage)).toHaveCount(0);
    expect(await guestPage.content()).not.toContain("Less salt, and rest");
    await guest.close();
  });

  test("an entry can be changed, then removed", async ({ page }) => {
    await page.getByTestId("made-it").click();
    await page.getByLabel("Day you made it").fill("2026-01-05");
    await log(page).getByRole("button", { name: "Save" }).click();
    await expect(log(page)).toContainText("Made once, on Jan 5, 2026", FAR);

    await log(page).getByText("The time you made it").click();
    await log(page)
      .getByRole("button", { name: "Edit the entry for Jan 5, 2026" })
      .click();
    await page.getByLabel("Note for next time (optional)").fill("Hotter pan.");
    await log(page).getByRole("button", { name: "Save" }).click();
    await expect(page.getByTestId("next-time")).toHaveText(
      "Next time: Hotter pan.",
      FAR,
    );

    await log(page)
      .getByRole("button", { name: "Edit the entry for Jan 5, 2026" })
      .click();
    await log(page).getByRole("button", { name: "Remove" }).click();
    await expect(page.getByTestId("next-time")).toHaveCount(0, FAR);
    await expect(log(page).getByText(/^Made once/)).toHaveCount(0);
  });

  test("the cook view asks once the last step is done", async ({ page }) => {
    await page.getByRole("button", { name: "Cook view" }).click();
    const view = page.getByTestId("focus-view");
    await expect(view.getByTestId("made-it-after")).toHaveCount(0);
    await view.getByTestId("cook-done").click();
    await view.getByRole("button", { name: "Made it", exact: true }).click();
    await view.getByLabel("Note for next time (optional)").fill("Double it.");
    /* Escape leaves the form, not the cook view. */
    await page.keyboard.press("Escape");
    await expect(view.getByTestId("made-it-form")).toHaveCount(0);
    await expect(view).toBeVisible();
    /* So does Back on a phone. */
    await view.getByRole("button", { name: "Made it", exact: true }).click();
    await pressPhoneBack(page);
    await expect(view.getByTestId("made-it-form")).toHaveCount(0);
    await expect(view).toBeVisible();

    await view.getByRole("button", { name: "Made it", exact: true }).click();
    await view.getByLabel("Note for next time (optional)").fill("Double it.");
    await view.getByRole("button", { name: "Save" }).click();
    await expect(view.getByText("Saved")).toBeVisible(FAR);
    await view.getByRole("button", { name: "Close cook view" }).click();
    await expect(page.getByTestId("next-time")).toHaveText(
      "Next time: Double it.",
    );
  });
});
