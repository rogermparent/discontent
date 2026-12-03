import type { APIRequestContext } from "@playwright/test";
import { test, expect } from "../support/test";
import { expectNoViolations } from "../support/a11y";

/*
 * 58e1 (D8, D10): a whole-day plan on the plan page — rows that carry
 * `day`, `meal`, `portions`, `cook` and `from` read by day: each day's
 * meals with "From Sun's Chili" and "Cook ×6 portions", a person's totals
 * from the recipes' ingredients (58a), and the Cooking list; Cook mode
 * goes through the cooks only. Written through the API on `drinks-bar`,
 * so no shared fixture's counts move. The plan is dated Sunday 6 December
 * 2026 (UTC), so its days are Sun, Mon and Tue.
 */

const PLAN = "chili-days";
const SUNDAY = Date.UTC(2026, 11, 6);

const RECIPES = [
  {
    name: "Days Chili",
    slug: "days-chili",
    tags: ["soup"],
    recipeYield: "6 servings",
    ingredients: ["700 g ground beef", "800 g tomato"],
    instructions: [{ text: "Brown the beef, add the tomatoes, simmer." }],
  },
  {
    name: "Days Toast",
    slug: "days-toast",
    tags: ["side"],
    recipeYield: "4 servings",
    ingredients: ["200 g bread", "40 g butter"],
    instructions: [{ text: "Toast and butter." }],
  },
  {
    name: "Days Chili Mac",
    slug: "days-chili-mac",
    tags: ["main"],
    recipeYield: "2 servings",
    /* Under 60% counted by weight (the paste is in no bank): not counted. */
    ingredients: [
      "2 cups leftover chili",
      "100 g rice",
      "300 g house spice paste",
    ],
    instructions: [{ text: "Cook the rice, stir in the chili." }],
  },
];

async function writePlan(request: APIRequestContext, token: string) {
  const headers = { authorization: `Bearer ${token}` };
  for (const data of RECIPES) {
    const response = await request.post("/api/recipes", { headers, data });
    expect(response.status()).toBe(201);
  }
  const plan = await request.post("/api/groups", {
    headers,
    data: {
      name: "Chili Days",
      slug: PLAN,
      date: SUNDAY,
      items: [
        {
          recipe: "days-chili",
          label: "Sun · Dinner",
          day: 1,
          meal: "dinner",
          portions: 2,
          cook: "c1",
        },
        {
          recipe: "days-toast",
          label: "Sun · Dinner",
          day: 1,
          meal: "dinner",
          portions: 2,
          cook: "c2",
          scale: "1/2",
        },
        {
          recipe: "days-chili",
          label: "Mon · Lunch",
          day: 2,
          meal: "lunch",
          portions: 2,
          from: "c1",
        },
        {
          recipe: "days-chili-mac",
          label: "Tue · Dinner",
          day: 3,
          meal: "dinner",
          portions: 2,
          cook: "c3",
          from: "c1",
        },
      ],
    },
  });
  expect(plan.status()).toBe(201);
}

test.describe("Meal plan: whole days (58e1)", () => {
  test.beforeEach(async ({ resetData, request, createApiToken }) => {
    await resetData("drinks-bar");
    await writePlan(request, await createApiToken());
  });

  test("reads by day: meals, leftovers, a cook's portions, totals and the Cooking list", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/group/${PLAN}?mode=plan`);
    const days = page.getByRole("region", { name: "By day" });
    await expect(days.getByRole("heading", { level: 3 })).toHaveText([
      "Sun, Dec 6",
      "Mon, Dec 7",
      "Tue, Dec 8",
    ]);
    const day = page.getByTestId("plan-day");
    await expect(day.nth(0)).toContainText("Dinner");
    await expect(day.nth(0)).toContainText("Days Chili · Cook ×6 portions");
    await expect(day.nth(0)).toContainText("Days Toast");
    await expect(day.nth(1)).toContainText("Lunch");
    await expect(day.nth(1)).toContainText(
      "Days Chili · From Sun's Days Chili",
    );
    await expect(day.nth(2)).toContainText(
      "Days Chili Mac · Uses Sun's Days Chili",
    );
    /* A person's day, from the ingredients (58a), with what isn't counted. */
    for (const index of [0, 1, 2]) {
      await expect(day.nth(index).getByTestId("plan-day-totals")).toContainText(
        /^≈ [\d,]+ kcal · \d+ g protein/,
      );
    }
    await expect(day.nth(2).getByTestId("plan-day-totals")).toContainText(
      "not counted: Days Chili Mac",
    );

    /* The Cooking list: Sunday's chili for every meal it feeds. */
    const cooking = page.getByRole("region", { name: "Cooking" });
    await expect(
      cooking.getByTestId("plan-cooking").locator(":scope > li"),
    ).toHaveCount(2);
    await expect(cooking).toContainText("Days Chili · 6 portions");
    await expect(cooking).toContainText("Days Toast · 2 portions (×1/2)");
    await expect(cooking).toContainText("Days Chili Mac · 2 portions");

    /* The rows still read as before, labelled, each with its line. */
    await expect(page.getByTestId("plan-row-portion")).toHaveText([
      "Cook ×6 portions",
      "From Sun's Days Chili",
      "Uses Sun's Days Chili",
    ]);
    await expectNoViolations(page);
  });

  test("Cook mode goes through the cooks only", async ({ page }) => {
    await page.goto(`/group/${PLAN}?mode=cook`);
    await expect(
      page.getByRole("button", { name: "Cook", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    /* Four rows, one of them Monday's leftovers: three to cook. */
    await expect(page.getByTestId("plan-made-count")).toHaveText("0 of 3 made");
    await expectNoViolations(page);
  });
});
