import { test, expect, type Page } from "../support/test";
import { expectHydrated } from "../support/hydration";
import { expectNoViolations } from "../support/a11y";

/*
 * "Ready by" on a recipe: a time gives every step a start, overnight waits
 * included. The browser's clock is set, since the list is about now.
 *
 * Every dish here is made up.
 */

const at = (day: number, hours: number, minutes = 0) =>
  new Date(2026, 11, day, hours, minutes);

const BUNS = {
  name: "Cardamom Buns",
  slug: "ready-buns",
  prepTime: 45,
  cookTime: 25,
  ingredients: ["4 cups bread flour", "1 cup milk", "2 tsp cardamom"],
  instructions: [
    { text: "Mix the dough and knead for 8 minutes." },
    { text: "Cover and let rise for 1 hour, or overnight in the fridge." },
    { text: "Roll out, fill and cut into 12 buns." },
    { text: "Cover and let rise for 45 minutes." },
    { text: "Preheat the oven to 375°F." },
    { text: "Bake for 25 minutes." },
  ],
};
const TOAST = {
  name: "Plain Toast",
  slug: "ready-toast",
  ingredients: ["2 slices bread"],
  instructions: [{ text: "Toast for 3 minutes." }],
};

const section = (page: Page) => page.getByTestId("ready-by");
const opener = (page: Page) =>
  section(page).getByRole("button", { name: /^Ready by/ });
const list = (page: Page) => section(page).getByTestId("ready-list");

async function open(page: Page, slug: string, now: Date) {
  await page.clock.setFixedTime(now);
  await page.goto(`/recipe/${slug}`);
  await expectHydrated(opener(page));
  await opener(page).click();
}

test.describe("Ready by", () => {
  test.beforeEach(async ({ resetData, request, createApiToken }) => {
    await resetData("three-recipes");
    const token = await createApiToken();
    for (const data of [BUNS, TOAST]) {
      const response = await request.post("/api/recipes", {
        headers: { authorization: `Bearer ${token}` },
        data,
      });
      expect(response.status()).toBe(201);
    }
  });

  test("a time gives every step a start, and a night's rise in place of 5 AM", async ({
    page,
  }) => {
    await open(page, "ready-buns", at(26, 20));
    await section(page).getByLabel("Ready at").fill("08:00");
    await expect(section(page).getByLabel("Day")).toHaveValue("2026-12-27");

    /* Counted plainly it means getting up, and the recipe has another way. */
    const night = section(page).getByTestId("ready-night");
    await expect(night).toContainText(
      "That means being up at about 5:20 AM tomorrow for step 1.",
    );
    await expect(night).toContainText(
      "Step 2 can wait longer: let it rest 1 h, or overnight.",
    );
    await expectNoViolations(page);
    await night.getByRole("button", { name: "Use the longer wait" }).click();
    await expect(night).toBeHidden();
    await expect(list(page).getByRole("heading")).toHaveText([
      "Today",
      "Tomorrow",
    ]);
    await expect(list(page)).toContainText("in the fridge as step 2 says");
    await expect(list(page)).toContainText("Turn the oven on to 375°F");
    await expect(list(page).getByRole("listitem").last()).toContainText(
      "Ready",
    );

    /* It is there after a reload, and says the next thing without opening. */
    await page.reload();
    await expect(opener(page)).toHaveText("Ready by 8:00 AM tomorrow");
    await expect(section(page).getByTestId("ready-first")).toHaveText(
      /^Start about 10:\d\d PM$/,
    );

    /* A step's number goes to the step. */
    await opener(page).click();
    await list(page).getByRole("link", { name: "Step 4" }).click();
    await expect(page).toHaveURL(/#step-4$/);
  });

  test("too little time moves the ready time, and a quick recipe has none of it", async ({
    page,
  }) => {
    await open(page, "ready-buns", at(26, 14));
    await section(page).getByLabel("Ready at").fill("15:00");
    const late = section(page).getByTestId("ready-late");
    await expect(late).toContainText(
      "There isn’t time by 3:00 PM. The earliest is about 4:40 PM, with every wait kept whole.",
    );
    await late.getByRole("button", { name: "Ready 4:40 PM instead" }).click();
    await expect(late).toBeHidden();
    await expect(section(page).getByTestId("ready-first")).toHaveText(
      "Start now",
    );
    await section(page)
      .getByRole("button", { name: "Started: step 1", exact: true })
      .click();
    await expect(
      section(page).getByRole("button", {
        name: "Not started after all: step 1",
      }),
    ).toHaveAttribute("aria-pressed", "true");

    await page.goto("/recipe/ready-toast");
    await expect(
      page.getByRole("heading", { name: "Plain Toast", level: 1 }),
    ).toBeVisible();
    await expect(section(page)).toHaveCount(0);
  });

  test("fits a narrow phone, between the times and the ingredients", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await open(page, "ready-buns", at(26, 20));
    const box = (await section(page).boundingBox())!;
    const total = (await page
      .getByText("Total", { exact: true })
      .first()
      .boundingBox())!;
    const ingredients = (await page
      .getByRole("heading", { level: 2, name: "Ingredients" })
      .boundingBox())!;
    expect(box.y).toBeGreaterThan(total.y + total.height);
    expect(box.y + box.height).toBeLessThan(ingredients.y);
    await section(page).getByLabel("Ready at").fill("08:00");
    await expect(list(page)).toBeVisible();
    const over = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(over).toBeLessThanOrEqual(0);
  });
});
