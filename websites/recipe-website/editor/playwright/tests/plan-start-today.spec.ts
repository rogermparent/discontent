import type { APIRequestContext } from "@playwright/test";
import { test, expect, type Page } from "../support/test";
import { expectHydrated } from "../support/hydration";
import { signIn } from "../support/helpers";
import { expectNoViolations } from "../support/a11y";

/*
 * Make-ahead work on real days: the plan page lists what to start on which
 * day, counting back from the day it is eaten, and says "Start this today" at
 * the top; the signed-in homepage says today's across the plans.
 *
 * The dates are counted from the real today, not a frozen clock: the homepage
 * reads the days around the server's own (`readHomePrep`), which a spec can't
 * freeze.
 */

const DAY = 86_400_000;
const NAMES = {
  days: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
  months: [
    ..."Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" "),
  ] as string[],
};

/** The browser's today plus `n` days: as a key, and as the pages write it. */
async function dayOf(page: Page, n: number) {
  const [year, month, day] = await page.evaluate(() => {
    const now = new Date();
    return [now.getFullYear(), now.getMonth(), now.getDate()];
  });
  const date = new Date(Date.UTC(year, month, day) + n * DAY);
  return {
    key: date.toISOString().slice(0, 10),
    text: `${NAMES.days[date.getUTCDay()]} ${date.getUTCDate()} ${NAMES.months[date.getUTCMonth()]}`,
  };
}

const RECIPES = [
  {
    name: "Roast Turkey",
    slug: "prep-turkey",
    ingredients: ["1 (14 lb) whole turkey", "2 tablespoons kosher salt"],
    instructions: [
      { text: "Rub the turkey with the salt and refrigerate overnight." },
      { text: "Roast at 325°F until done." },
    ],
  },
  {
    name: "Butter Rolls",
    slug: "prep-rolls",
    ingredients: ["3 cups bread flour", "1 cup milk"],
    instructions: [
      { text: "Knead the dough." },
      { text: "Cover and chill for at least 2 hours or up to 3 days." },
      { text: "Bake for 20 minutes." },
    ],
  },
  {
    name: "Shrimp Skewers",
    slug: "prep-shrimp",
    ingredients: ["2 pounds shrimp, peeled", "1 lemon"],
    instructions: [{ text: "Thread and grill for 5 minutes." }],
  },
  {
    name: "Green Salad",
    slug: "prep-salad",
    ingredients: ["1 head lettuce"],
    instructions: [{ text: "Toss and serve." }],
  },
];

async function writeRecipes(request: APIRequestContext, token: string) {
  const headers = { authorization: `Bearer ${token}` };
  for (const data of RECIPES) {
    const response = await request.post("/api/recipes", { headers, data });
    expect(response.status()).toBe(201);
  }
}

async function writePlan(
  request: APIRequestContext,
  token: string,
  data: Record<string, unknown>,
) {
  const response = await request.post("/api/groups", {
    headers: { authorization: `Bearer ${token}` },
    data: { items: RECIPES.map(({ slug }) => slug), ...data },
  });
  expect(response.status()).toBe(201);
}

const today = (page: Page) => page.getByTestId("start-today");
const days = (page: Page) => page.getByTestId("plan-prep-days");
const tasks = (page: Page) => today(page).getByTestId("prep-task");

async function openPlan(page: Page, slug: string) {
  await page.goto(`/group/${slug}?mode=plan`);
  await expectHydrated(page.getByRole("button", { name: "Plan", exact: true }));
}

test.describe("Start this today", () => {
  let token: string;
  test.beforeEach(async ({ resetData, request, createApiToken }) => {
    await resetData("three-recipes");
    token = await createApiToken();
    await writeRecipes(request, token);
  });

  test("the plan lists each day's make-ahead work, back from the meal", async ({
    page,
    request,
  }) => {
    await page.goto("/");
    const eat = await dayOf(page, 1);
    await writePlan(request, token, {
      name: "Big Dinner",
      slug: "big-dinner",
      date: eat.key,
    });
    await openPlan(page, "big-dinner");

    /* The turkey thaws four days, ending the day its salt goes on. */
    await expect(days(page).getByRole("heading")).toHaveText([
      (await dayOf(page, -4)).text,
      `${(await dayOf(page, 0)).text} · today`,
    ]);
    await expect(days(page).getByTestId("prep-task")).toHaveText([
      "If frozen, move the whole turkey to the fridgeRoast Turkey · about 4 days for 14 lb",
      "Chill overnightRoast Turkey · step 1",
      "Chill at least 2 h (keeps 3 days)Butter Rolls · step 2",
      "If frozen, move the shrimp to the fridgeShrimp Skewers · about a day",
    ]);
    const panel = page.getByRole("region", { name: "Make ahead" });
    await expect(panel).toContainText(
      "Always thaw in the fridge. Thawing times are the USDA Kitchen Companion’s: about 24 hours for every 4 to 5 lb.",
    );
    await expect(panel).not.toContainText("the day before");

    /* Today's, at the top: what is sure before what is only if frozen. */
    await expect(tasks(page)).toHaveText([
      /^Chill overnight/,
      /^Chill at least 2 h/,
      /^If frozen, move the shrimp/,
    ]);

    /* One tick, shown in both places and after a reload. */
    await tasks(page)
      .nth(1)
      .getByRole("checkbox", { name: /Chill at least 2 h/ })
      .click();
    await expect(
      days(page).getByRole("checkbox", { checked: true }),
    ).toHaveCount(1);
    await page.reload();
    await expect(tasks(page).nth(1).getByRole("checkbox")).toBeChecked();
    await expectNoViolations(page);
  });

  test("a plan with no date says what is missing; one that is over says nothing", async ({
    page,
    request,
  }) => {
    await writePlan(request, token, {
      name: "Some Day",
      slug: "some-day",
      date: Date.now() - DAY - 1,
    });
    await openPlan(page, "some-day");
    await expect(page.getByTestId("plan-no-day")).toHaveText(
      "The plan has no date, so it can’t say which day to start.",
    );
    await expect(today(page)).toHaveCount(0);

    await writePlan(request, token, {
      name: "Last Week",
      slug: "last-week",
      date: (await dayOf(page, -7)).key,
    });
    await openPlan(page, "last-week");
    await expect(
      page.getByRole("region", { name: "Make ahead" }),
    ).toContainText("the day before");
    await expect(days(page)).toHaveCount(0);
    await expect(page.getByTestId("plan-no-day")).toHaveCount(0);
  });

  test("the homepage says today's for the signed-in editor, with each plan", async ({
    page,
    request,
  }) => {
    await page.goto("/");
    const eat = await dayOf(page, 1);
    await writePlan(request, token, {
      name: "Big Dinner",
      slug: "big-dinner",
      date: eat.key,
    });
    await writePlan(request, token, {
      name: "Next Week",
      slug: "next-week",
      date: (await dayOf(page, 8)).key,
    });

    /* Somebody else's to-do list is nothing to a guest. */
    await page.reload();
    await expect(
      page.getByRole("heading", { name: "What are you making?" }),
    ).toBeVisible();
    await expect(today(page)).toHaveCount(0);

    await expectHydrated(
      page.getByRole("button", { name: "Sign In", exact: true }),
    );
    await signIn(page);
    await page.goto("/");
    await expect(
      page.getByRole("region", { name: "Start this today" }),
    ).toBeVisible();
    await expect(today(page)).toContainText(`For Big Dinner, ${eat.text}`);
    await expect(today(page)).not.toContainText("Next Week");
    await expect(tasks(page)).toHaveText([
      "Chill overnightRoast Turkey · step 1",
      "Chill at least 2 h (keeps 3 days)Butter Rolls · step 2",
      "If frozen, move the shrimp to the fridgeShrimp Skewers · about a day",
    ]);

    /* The plan's tick is this one. */
    const first = tasks(page).nth(0).getByRole("checkbox");
    await expectHydrated(first);
    await first.click();
    await expect(first).toBeChecked();
    await openPlan(page, "big-dinner");
    await expect(tasks(page).nth(0).getByRole("checkbox")).toBeChecked();
  });

  test("a phone in Cook has it above the list @mobile", async ({
    page,
    request,
  }) => {
    await page.goto("/");
    await writePlan(request, token, {
      name: "Big Dinner",
      slug: "big-dinner",
      date: (await dayOf(page, 1)).key,
    });
    await page.goto("/group/big-dinner");
    await expect(
      page.getByRole("button", { name: "Cook", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(tasks(page)).toHaveCount(3);
    await expect(
      page.getByRole("button", { name: /Make ahead/ }),
    ).toContainText("start today");
    const sideways = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(sideways).toBeLessThanOrEqual(0);
    await expectNoViolations(page);
  });
});
