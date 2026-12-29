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

  test("a note becomes a change of the recipe, and is undone", async ({
    page,
  }) => {
    await page.getByTestId("made-it").click();
    await page.getByLabel("Note for next time (optional)").fill("Less salt");
    await log(page).getByRole("button", { name: "Save" }).click();
    await expect(page.getByTestId("next-time")).toBeVisible(FAR);

    const change = log(page).getByRole("button", { name: "Change the recipe" });
    await change.click();
    const form = page.getByTestId("note-changes");
    await expect(form.getByText("Now: 1 1/2 tsp salt")).toBeVisible();
    const after = form.getByLabel("It would say");
    await expect(after).toHaveValue("1 tsp salt");
    await form.getByRole("button", { name: "3/4 tsp" }).click();
    await expect(after).toHaveValue("3/4 tsp salt");
    await expectNoViolations(page);
    /* Back on a phone leaves the form, not the recipe. */
    await pressPhoneBack(page);
    await expect(form).toHaveCount(0);
    await change.click();
    await form.getByRole("button", { name: "Save to the recipe" }).click();

    /* The recipe has it, and the note asks no more. */
    const line = page.getByRole("checkbox", { name: /tsp salt$/ }).first();
    await expect(log(page)).toContainText("1 line changed", FAR);
    await expect(line).toHaveAccessibleName("1 tsp salt");
    await expect(page.getByTestId("next-time")).toHaveCount(0);

    await log(page).getByRole("button", { name: "Undo" }).click();
    await expect(page.getByTestId("next-time")).toBeVisible(FAR);
    await expect(line).toHaveAccessibleName("1 1/2 tsp salt");
  });

  test("a note the lines can't answer goes to the edit page", async ({
    page,
  }) => {
    await page.getByTestId("made-it").click();
    await page
      .getByLabel("Note for next time (optional)")
      .fill("Use the big pan");
    await log(page).getByRole("button", { name: "Save" }).click();
    await expect(page.getByTestId("next-time")).toBeVisible(FAR);
    await log(page).getByRole("button", { name: "Change the recipe" }).click();
    const form = page.getByTestId("note-changes");
    await expect(
      form.getByRole("link", { name: "Open the edit page with this note" }),
    ).toHaveAttribute("href", /\/recipe\/recipe-6\/edit\?note=\w{26}$/);
    await form.getByRole("checkbox", { name: /Stop showing/ }).click();
    await form.getByRole("button", { name: "Stop showing it" }).click();
    await expect(page.getByTestId("next-time")).toHaveCount(0, FAR);
    await page.reload();
    await expect(log(page)).toContainText("Made once");
    await expect(page.getByTestId("next-time")).toHaveCount(0);
  });

  test("how long it took is kept, beside the recipe's own time", async ({
    page,
  }) => {
    await page.getByTestId("made-it").click();
    await page.getByLabel("Hours").fill("1");
    await page.getByLabel("Minutes").fill("20");
    await expectNoViolations(page);
    await log(page).getByRole("button", { name: "Save" }).click();
    await expect(page.getByTestId("took-you")).toHaveText(
      "Took you 1 hr 20 min.",
      FAR,
    );
    await page.reload();
    await expect(page.getByTestId("took-you")).toBeVisible();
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
