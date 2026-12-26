import { expectNoViolations } from "../support/a11y";
import { test, expect, type Page } from "../support/test";
import { narrowRow, searchFor } from "../support/helpers";
import { expectHydrated } from "../support/hydration";

/*
 * Search by tool: "dutch oven" and "no oven" in plain words, `tool:`, and
 * the Narrow column's Tools. What a recipe uses is read from its steps when
 * the index is built (`test/recipeTools.test.ts` has the rules); this is the
 * page on top of it.
 *
 * `linked-recipes`, six recipes: three use an oven, one a Dutch oven, and
 * two a mixer they also say how to do without ("by hand or mixer").
 */

const SEARCH_TIMEOUT = 20_000;

const main = (page: Page) => page.getByRole("main");
const field = (page: Page) => main(page).getByLabel("Search recipes");
const ticker = (page: Page) => main(page).getByTestId("search-ticker");
const chip = (page: Page) => main(page).getByTestId("query-chip-face");
const names = (page: Page) =>
  main(page).getByTestId("recipe-list").getByRole("heading");

test.describe("Search: by tool", () => {
  test.beforeEach(async ({ page, resetData }) => {
    await resetData("linked-recipes");
    await page.goto("/search");
    await expectHydrated(page.getByLabel("Search recipes"));
    await expect(ticker(page)).toHaveText(/All 6 recipes/i, {
      timeout: SEARCH_TIMEOUT,
    });
  });

  test("a tool's name finds the recipes that use it, and no leaves them out", async ({
    page,
  }) => {
    await searchFor(page, "dutch oven");
    await expect(names(page)).toHaveText(["Pork Carnitas"], {
      timeout: SEARCH_TIMEOUT,
    });
    await expect(chip(page)).toHaveText(["dutch oven"]);

    await searchFor(page, "no oven");
    await expect(ticker(page)).toHaveText(/^3 results/i);
    await expect(names(page).filter({ hasText: "Pork" })).toHaveCount(0);
    /* "no oven" is not struck through: that would say the opposite. */
    await expect(chip(page)).toHaveText(["no oven"]);
    await expect(chip(page)).not.toHaveCSS("text-decoration-line", /through/);
    await expectNoViolations(page, { include: ["main"] });

    await main(page)
      .getByRole("button", { name: "no oven: include it instead" })
      .click();
    await expect(field(page)).toHaveValue("tool:oven");
    await expect(ticker(page)).toHaveText(/^3 results/i);
    await expect(names(page).filter({ hasText: "Pork" })).toHaveCount(1);

    /* Both can be made by hand, so having no mixer rules nothing out. */
    await searchFor(page, "no mixer");
    await expect(ticker(page)).toHaveText(/^6 results/i);
  });

  test("the Narrow column lists the tools, and the field offers them", async ({
    page,
  }) => {
    const mixer = narrowRow(page, "Mixer");
    await expect(mixer).toHaveText("Mixer 2");
    await mixer.click();
    await expect(field(page)).toHaveValue("tool:mixer");
    await expect(names(page)).toHaveCount(2);
    await expect(mixer).toHaveAttribute("aria-pressed", "true");
    await expect(mixer).toBeFocused();
    await mixer.click();
    await expect(field(page)).toHaveValue("");

    await field(page).click();
    await field(page).pressSequentially("tool:du");
    const option = page.getByRole("option", { name: /Dutch oven/ });
    await expect(option).toBeVisible();
    await option.click();
    await expect(field(page)).toHaveValue('tool:"dutch oven" ');
    await expect(names(page)).toHaveText(["Pork Carnitas"]);
  });
});
