import type { APIRequestContext } from "@playwright/test";
import { test, expect, type Page } from "../support/test";
import { expectNoViolations } from "../support/a11y";
import { signIn } from "../support/helpers";
import { expectHydrated } from "../support/hydration";

/*
 * What a plan can be taken away as: a little cookbook to print
 * (`/group/<slug>/book`) and a calendar file (`/group/<slug>/calendar`).
 *
 * The PDFs are the browser's own, so their pages and paper are what a printer
 * would get. Every recipe here is made up.
 */

const RECIPES = [
  {
    name: "Maple Ham",
    slug: "book-ham",
    recipeYield: "8 servings",
    ingredients: [
      "1 (8 lb) smoked ham",
      "1/2 cup maple syrup",
      "1 batch [Plum Sauce](/recipe/book-sauce)",
    ],
    instructions: [
      { text: "Marinate the ham overnight." },
      { text: "Bake for 2 hours." },
    ],
  },
  {
    name: "Plum Sauce",
    slug: "book-sauce",
    ingredients: ["2 cups plums"],
    instructions: [{ text: "Simmer for 20 minutes." }],
  },
  {
    name: "Rye Smash",
    slug: "book-smash",
    tags: ["drink"],
    drink: { method: "shake", glass: "rocks" },
    ingredients: ["2 oz rye"],
    instructions: [{ text: "Shake." }],
  },
  {
    name: "Pear Fizz",
    slug: "book-fizz",
    tags: ["drink"],
    ingredients: ["3 oz pear juice"],
    instructions: [{ text: "Pour." }],
  },
];

async function write(
  request: APIRequestContext,
  token: string,
  path: string,
  data: Record<string, unknown>,
) {
  const response = await request.post(path, {
    headers: { authorization: `Bearer ${token}` },
    data,
  });
  expect(response.status()).toBe(201);
}

/** The page as the browser prints it: how many pages, on what paper. */
async function printed(page: Page) {
  const pdf = (await page.pdf({ preferCSSPageSize: true })).toString("latin1");
  const box = /\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)/.exec(pdf);
  return {
    pages: pdf.match(/\/Type\s*\/Page\b(?!s)/g)?.length,
    /* In points: 72 to an inch. */
    paper: box?.slice(1).map((points) => Math.round(Number(points))),
  };
}

test.describe("A plan to take away", () => {
  test.beforeEach(async ({ resetData, request, createApiToken }) => {
    await resetData("three-recipes");
    const token = await createApiToken();
    for (const recipe of RECIPES) {
      await write(request, token, "/api/recipes", recipe);
    }
    await write(request, token, "/api/groups", {
      name: "Boxing Day Dinner",
      slug: "boxing-day",
      date: "2026-12-26",
      items: [
        { recipe: "book-ham", label: "Main", scale: "2" },
        { recipe: "book-smash" },
        { recipe: "book-fizz" },
      ],
    });
  });

  test("a little cookbook prints a page a dish, two drinks to a page", async ({
    page,
  }) => {
    await page.goto("/group/boxing-day/book");
    await expect(page).toHaveTitle(/^Boxing Day Dinner cookbook/);
    const recipes = page.getByTestId("booklet-recipe");
    await expect(recipes.getByRole("heading")).toHaveText([
      "Maple Ham",
      "Rye Smash",
      "Pear Fizz",
      /* What the ham needs comes along. */
      "Plum Sauce",
    ]);
    await expect(recipes.first()).toContainText(
      "Amounts are for 2× the recipe",
    );
    await expectNoViolations(page);

    /* Cover, contents, the ham, both drinks, the sauce. */
    expect(await printed(page)).toEqual({ pages: 5, paper: [612, 792] });

    await page.getByRole("link", { name: "Half letter" }).click();
    await expect(page).toHaveURL(/size=half/);
    await expect(page.getByTestId("booklet")).toHaveAttribute(
      "data-size",
      "half",
    );
    expect(await printed(page)).toEqual({ pages: 5, paper: [396, 612] });
  });

  test("its More menu has the calendar file and the cookbook", async ({
    page,
  }) => {
    await page.goto("/group/boxing-day");
    await signIn(page);
    const more = page.getByRole("button", { name: "More", exact: true });
    await expectHydrated(more);
    await more.click();
    const list = page.getByRole("list", { name: "More for this plan" });
    await expectNoViolations(page);
    await expect(
      list.getByRole("link", { name: "Add it with the days to start ahead" }),
    ).toHaveAttribute("href", "/group/boxing-day/calendar?prep=1");
    const download = page.waitForEvent("download");
    await list.getByRole("link", { name: "Add to calendar" }).click();
    expect((await download).suggestedFilename()).toBe("boxing-day.ics");
    await more.click();
    await list.getByRole("link", { name: "Print as a cookbook" }).click();
    await expect(page).toHaveTitle(/^Boxing Day Dinner cookbook/);
  });

  test("its cards are the recipes alone", async ({ page }) => {
    await page.goto("/group/boxing-day/book?size=card");
    await expect(page.getByTestId("booklet-recipe")).toHaveCount(4);
    expect(await printed(page)).toEqual({ pages: 4, paper: [288, 432] });
  });

  test("a dated plan is a calendar file", async ({ request }) => {
    const response = await request.get("/group/boxing-day/calendar?prep=1");
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toContain("text/calendar");
    expect(response.headers()["content-disposition"]).toBe(
      'attachment; filename="boxing-day.ics"',
    );
    const text = (await response.text()).replace(/\r\n /g, "");
    expect(text).toContain("DTSTART;VALUE=DATE:20261226");
    expect(text).toContain("SUMMARY:Boxing Day Dinner");
    expect(text).toContain("Main: Maple Ham (2×)");
    expect(text).toContain("SUMMARY:Start today: Maple Ham");
    expect(text).toMatch(/URL:http:\/\/localhost:\d+\/group\/boxing-day\r\n/);

    const gone = await request.get("/group/no-such-plan/calendar");
    expect(gone.status()).toBe(404);
  });
});
