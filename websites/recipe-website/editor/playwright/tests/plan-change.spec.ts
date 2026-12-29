import type { APIRequestContext, Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { expectNoViolations } from "../support/a11y";
import { signIn } from "../support/helpers";
import { expectHydrated } from "../support/hydration";

/*
 * "Change of plan" and "Chop once" (docs/plan-changes.md): a planned dish moved
 * to the next day with what was on it, undone, and swapped for another of the
 * cook's recipes; and what two dishes want chopped the same way, once. The
 * week is long past, so no day of it is today.
 */

const PLAN = "change-week";
/** Sunday 6 December 2026. */
const SUNDAY = Date.UTC(2026, 11, 6);

const recipe = (name: string, onion: string) => ({
  name,
  slug: name.toLowerCase().replace(/ /g, "-"),
  tags: ["main"],
  recipeYield: "4 servings",
  ingredients: [onion, "1 lb rice"],
  instructions: [{ text: "Cook it." }],
});

async function writePlan(request: APIRequestContext, token: string) {
  const headers = { authorization: `Bearer ${token}` };
  for (const data of [
    recipe("Change Chili", "1 onion, chopped"),
    recipe("Change Tacos", "3 onions, chopped"),
    recipe("Change Stew", "1 lb beef"),
  ]) {
    const response = await request.post("/api/recipes", { headers, data });
    expect(response.status()).toBe(201);
  }
  const dinner = (slug: string, day: number, label: string) => ({
    recipe: slug,
    label,
    day,
    meal: "dinner",
    portions: 4,
  });
  const plan = await request.post("/api/groups", {
    headers,
    data: {
      name: "Change Week",
      slug: PLAN,
      date: SUNDAY,
      items: [
        dinner("change-chili", 1, "Sun · Dinner"),
        dinner("change-tacos", 2, "Mon · Dinner"),
      ],
    },
  });
  expect(plan.status()).toBe(201);
}

const days = (page: Page) =>
  page.getByTestId("plan-days").getByTestId("plan-day");

test.describe("Meal plan: change of plan and chop once", () => {
  test.beforeEach(async ({ resetData, request, createApiToken }) => {
    await resetData("drinks-bar");
    await writePlan(request, await createApiToken());
  });

  test("a dinner moves a day on, back, and makes way for another", async ({
    page,
  }) => {
    await page.goto(`/group/${PLAN}?mode=plan`);
    await expectHydrated(
      page.getByRole("button", { name: "Sign In", exact: true }),
    );
    await signIn(page);
    const dialog = page.getByTestId("plan-change");
    const said = page.getByTestId("plan-change-said");
    const openChoices = async (name: string) => {
      const menu = page.getByRole("button", { name: `Move or remove ${name}` });
      await expectHydrated(menu);
      await menu.click();
      await page.getByRole("button", { name: "Change of plan…" }).click();
    };

    await openChoices("Change Chili");
    await expect(dialog).toContainText("Planned for Sunday.");
    await expectNoViolations(page);
    await dialog.getByRole("button", { name: /^Move to Monday/ }).click();
    await expect(said).toHaveText(
      "Monday is Change Chili now. Tuesday is Change Tacos now. The plan runs a day longer.",
    );
    await expect(days(page)).toHaveCount(2);
    await expect(days(page).nth(1)).toContainText("Tue, Dec 8");
    await expect(days(page).nth(1)).toContainText("Change Tacos");

    /* The answer stays on the page, with its Undo. */
    await dialog.getByRole("button", { name: "Done" }).click();
    await expect(dialog).toHaveCount(0);
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(said).toHaveText("The plan is as it was.");
    await expect(days(page).nth(0)).toContainText("Sun, Dec 6");

    /* Something else: the one other recipe of its kind. */
    await openChoices("Change Chili");
    await dialog.getByRole("button", { name: /^Suggest three/ }).click();
    await dialog
      .getByTestId("plan-instead")
      .filter({ hasText: "Change Stew" })
      .click();
    await expect(said).toHaveText("Change Stew instead of Change Chili.");
    await expect(days(page).nth(0)).toContainText("Change Stew");
  });

  test("what two dishes want chopped is one tick, for a guest too", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/group/${PLAN}?mode=plan`);
    const panel = page.getByRole("region", { name: "Chop once" });
    await expect(panel).toContainText("1 for Sunday, 3 for Monday");
    await expect(panel).toContainText("Keeps 5 days in the fridge");
    const tick = panel.getByRole("checkbox", {
      name: "Chop 4 onions on Sunday",
    });
    await expectHydrated(tick);
    await tick.click();
    await expect(tick).toBeChecked();
    await page.reload();
    await expect(tick).toBeChecked();
    /* A guest has nothing to change. */
    await expect(
      page.getByRole("button", { name: /^Move or remove/ }),
    ).toHaveCount(0);
    await expectNoViolations(page);

    await page.goto(`/group/${PLAN}?mode=cook`);
    await expect(page.getByRole("button", { name: /Chop once/ })).toContainText(
      "1 for several dishes",
    );
    await expect(page.getByTestId("plan-change-open")).toHaveCount(0);
  });
});
