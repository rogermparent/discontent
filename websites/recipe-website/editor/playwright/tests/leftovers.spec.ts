import { test, expect, type Page } from "../support/test";
import { signIn } from "../support/helpers";
import { expectHydrated } from "../support/hydration";
import {
  expectNoViolations,
  expectNoViolationsScrolled,
} from "../support/a11y";
import { expectPageFits } from "../support/pageWidth";

/*
 * Leftovers (docs/leftovers.md): put away from a recipe's page or typed in,
 * what to eat first on top, and gone once eaten. The cook's own: a guest is
 * sent to sign in.
 */

const FAR = { timeout: 20_000 };
const row = (page: Page, name: string) =>
  page.getByTestId("leftover").filter({ hasText: name });

/** `days` before today, as this browser's calendar and a date field have it. */
const daysAgo = (page: Page, days: number) =>
  page.evaluate((back) => {
    const day = new Date();
    day.setDate(day.getDate() - back);
    const two = (part: number) => String(part).padStart(2, "0");
    return `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}`;
  }, days);

async function openLeftovers(page: Page) {
  await page.goto("/leftovers");
  await expectHydrated(page.getByTestId("add-leftovers"));
}

test.describe("Leftovers @mobile", () => {
  test.beforeEach(async ({ page, resetData, initializeContentGit }) => {
    await resetData("two-pages");
    await initializeContentGit();
    await page.goto("/");
    await signIn(page);
  });

  test("asked about as soon as a dish is logged", async ({ page }) => {
    await page.goto("/recipe/recipe-6");
    const made = page.getByTestId("made-it");
    await expectHydrated(made);
    await made.click();
    const log = page.getByTestId("cooked-log");
    await log.getByRole("button", { name: "Save" }).click();
    const asks = log.getByTestId("any-left");
    await expect(asks).toBeVisible(FAR);
    await expectNoViolationsScrolled(page);
    await asks.getByRole("button", { name: "Put some away" }).click();
    await log.getByLabel("Portions").fill("3");
    await log.getByRole("button", { name: "Save", exact: true }).click();
    await expect(
      page.getByRole("link", { name: "3 portions in the fridge" }),
    ).toBeVisible(FAR);
    await expect(asks).toHaveCount(0);
  });

  test("typed in, frozen, eaten and put back", async ({ page }) => {
    await openLeftovers(page);
    await expect(page.getByText(/^Nothing put away/)).toBeVisible();
    await page.getByTestId("add-leftovers").click();
    await page.getByLabel("What is it?").fill("Takeout rice");
    await page.getByLabel("Portions").fill("2");
    await page.getByLabel("Day it was made").fill(await daysAgo(page, 6));
    await expectNoViolations(page);
    await page.getByRole("button", { name: "Save", exact: true }).click();

    const rice = row(page, "Takeout rice");
    await expect(rice).toBeVisible(FAR);
    await expect(rice.getByTestId("leftover-until")).toHaveAttribute(
      "data-status",
      "late",
    );
    await expect(rice).toContainText(
      "The USDA says 3 to 4 days in the fridge.",
    );
    await expectNoViolations(page);
    await expectPageFits(page, "/leftovers");

    await rice.getByRole("button", { name: "Ate one: Takeout rice" }).click();
    await expect(rice).toContainText("1 portion", FAR);
    await rice.getByRole("button", { name: "Freeze it: Takeout rice" }).click();
    await expect(
      page.getByRole("region", { name: "In the freezer" }),
    ).toContainText("Best by", FAR);

    await row(page, "Takeout rice")
      .getByRole("button", { name: "Ate it: Takeout rice" })
      .click();
    await expect(row(page, "Takeout rice")).toHaveCount(0, FAR);
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(row(page, "Takeout rice")).toBeVisible(FAR);
    await page.reload();
    await expect(row(page, "Takeout rice")).toContainText("1 portion");
  });

  test("a recipe picked from the book brings its page", async ({ page }) => {
    await openLeftovers(page);
    await page.getByTestId("add-leftovers").click();
    await page.getByRole("button", { name: "Pick a recipe" }).click();
    const picker = page.getByRole("dialog", { name: "Select a recipe" });
    await picker.getByLabel("Search recipes").fill("Recipe 6");
    await picker
      .getByRole("listitem")
      .filter({ hasText: "Recipe 6" })
      .first()
      .getByRole("button")
      .first()
      .click(FAR);
    await expect(page.getByLabel("What is it?")).toHaveValue("Recipe 6");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(
      row(page, "Recipe 6").getByRole("link", { name: "Recipe 6" }),
    ).toHaveAttribute("href", "/recipe/recipe-6", FAR);
  });

  test("a recipe's page offers it once the dish is made", async ({
    page,
    browser,
    baseURL,
  }) => {
    await page.goto("/recipe/recipe-6");
    await expectHydrated(page.getByTestId("made-it"));
    await expect(page.getByTestId("add-leftovers")).toHaveCount(0);
    await page.getByTestId("made-it").click();
    await page
      .getByTestId("cooked-log")
      .getByRole("button", { name: "Save" })
      .click();
    const add = page.getByTestId("add-leftovers");
    await expect(add).toBeVisible(FAR);
    await add.click();
    await page.getByLabel("Portions").fill("3");
    await page
      .getByTestId("leftover-form")
      .getByRole("button", { name: "Save" })
      .click();
    const left = page.getByTestId("recipe-leftovers").getByRole("link", {
      name: "3 portions in the fridge",
    });
    await expect(left).toBeVisible(FAR);
    await expectNoViolationsScrolled(page);
    await left.click();
    await expect(row(page, "Recipe 6")).toBeVisible(FAR);

    const guest = await browser.newContext({ baseURL });
    const guestPage = await guest.newPage();
    await guestPage.goto("/recipe/recipe-6");
    await expect(
      guestPage.getByRole("heading", { level: 1, name: "Recipe 6" }),
    ).toBeVisible();
    expect(await guestPage.content()).not.toContain("3 portions");
    await guestPage.goto("/leftovers");
    await expect(guestPage).toHaveURL(/\/login/);
    await guest.close();
  });
});
