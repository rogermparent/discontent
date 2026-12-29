import { test, expect } from "../support/test";
import { signIn } from "../support/helpers";
import { expectHydrated } from "../support/hydration";
import { expectNoViolations } from "../support/a11y";
import { expectPageFits } from "../support/pageWidth";

/*
 * `/in-season` (docs/in-season.md): the month's produce with the book's
 * recipes, another month, and the owner's region. Written through the API
 * over an empty fixture; every test is on 10 December 2026.
 *
 * No screenshot baseline: the assertions read the page's words.
 */

const RECIPES = [
  { name: "Cranberry Relish", ingredients: ["12 ounces fresh cranberries"] },
  { name: "Apple Crisp", ingredients: ["6 apples, peeled"] },
  { name: "Orange Cake", ingredients: ["2 oranges, zested", "2 cups flour"] },
  { name: "Tomato Toast", ingredients: ["2 ripe tomatoes"] },
  { name: "Winter Tomato Soup", ingredients: ["1 (28 oz) can tomatoes"] },
  { name: "Sweet Potato Hash", ingredients: ["2 sweet potatoes, diced"] },
];

test.describe("In season", () => {
  test.beforeEach(async ({ resetData, request, createApiToken, page }) => {
    await resetData("front-page-only");
    const headers = { authorization: `Bearer ${await createApiToken()}` };
    for (const data of RECIPES) {
      const made = await request.post("/api/recipes", { headers, data });
      expect(made.status()).toBe(201);
    }
    await page.clock.setFixedTime(new Date(2026, 11, 10, 12));
  });

  test("shows the month, and any other, with the recipes for it", async ({
    page,
  }) => {
    await page.goto("/in-season");
    const title = page.getByRole("heading", { name: /^In season in/ });
    await expect(title).toHaveText("In season in December");
    await expect(page.getByTestId("in-season-region")).toHaveText(
      "New England",
    );
    /* A visitor has no setting to change. */
    await expect(page.getByRole("link", { name: "Change region" })).toHaveCount(
      0,
    );

    const here = page.getByTestId("in-season-here");
    await expect(
      here.getByRole("link", { name: "Cranberry Relish" }),
    ).toHaveAttribute("href", "/recipe/cranberry-relish");
    await expect(here.getByText("Last month")).toHaveCount(1);
    await expect(here.getByRole("link", { name: "Apple Crisp" })).toBeVisible();
    await expect(
      page.getByTestId("in-season-away").getByRole("link", {
        name: "Orange Cake",
      }),
    ).toBeVisible();
    await expect(page.getByText("Tomato Toast")).toHaveCount(0);
    await expect(
      page.getByRole("link", {
        name: "Massachusetts-Grown Produce Availability Calendar",
      }),
    ).toBeVisible();
    await expectNoViolations(page);

    const september = page.getByRole("button", { name: "Sep" });
    await expectHydrated(september);
    await september.click();
    await expect(title).toHaveText("In season in September");
    await expect(
      here.getByRole("link", { name: "Tomato Toast" }),
    ).toBeVisible();
    /* From a can, in any month. */
    await expect(page.getByText("Winter Tomato Soup")).toHaveCount(0);
  });

  test("goes by the owner's region", async ({ page }) => {
    await page.goto("/");
    await signIn(page);
    await page.goto("/holidays");
    await page
      .getByRole("link", { name: "What’s in season this month" })
      .click();
    await expect(page).toHaveURL(/\/in-season$/);
    await page.getByRole("link", { name: "Change region" }).click();
    await expect(page).toHaveURL(/\/settings#region$/);
    const card = page.getByTestId("region");
    const save = card.getByRole("button", { name: "Save region" });
    await expectHydrated(save);
    await card.getByLabel("Region").click();
    await page.getByRole("option", { name: "Southeast" }).click();
    await save.click();
    await expect(card.getByRole("status")).toHaveText("Settings saved.");

    await page.goto("/in-season");
    await expect(page.getByTestId("in-season-region")).toHaveText("Southeast");
    await expect(
      page
        .getByTestId("in-season-always")
        .getByRole("link", { name: "Sweet potatoes" }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", {
        name: "North Carolina Fruit and Vegetable Availability",
      }),
    ).toBeVisible();
  });

  test("fits a phone, and Plans leads to it @mobile", async ({ page }) => {
    await page.goto("/");
    await signIn(page);
    await page.goto("/groups");
    await page
      .getByRole("link", { name: "What’s in season this month" })
      .click();
    await expect(page).toHaveURL(/\/in-season$/);
    await expect(
      page.getByRole("heading", { name: /^In season in/ }),
    ).toHaveText("In season in December");
    await expectPageFits(page, "/in-season");
    const box = await page.getByRole("button", { name: "Dec" }).boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);
    await expectNoViolations(page);
  });
});
