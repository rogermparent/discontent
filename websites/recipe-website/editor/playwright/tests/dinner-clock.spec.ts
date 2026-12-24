import type { APIRequestContext } from "@playwright/test";
import { test, expect, type Page } from "../support/test";
import { expectHydrated } from "../support/hydration";
import { expectNoViolations } from "../support/a11y";

/*
 * "Eat at" on a meal plan: a time makes one list of every dish's steps, with
 * when to start each. The browser's clock is set, since the list is about now;
 * the plan's date is that day's, so the page counts to the same dinner.
 *
 * Every dish here is made up.
 */

const DAY = "2026-12-26";
const at = (hours: number, minutes = 0) =>
  new Date(2026, 11, 26, hours, minutes);

const RECIPES = [
  {
    name: "Maple Ham",
    slug: "clock-ham",
    prepTime: 10,
    cookTime: 120,
    ingredients: ["1 (8 lb) smoked ham", "1/2 cup maple syrup"],
    instructions: [
      { text: "Preheat the oven to 325°F." },
      { text: "Score the ham and brush it with the maple syrup." },
      {
        text: "Cover and bake for 2 hours, until the internal temperature is 140°F.",
      },
      { text: "Let the ham rest for 15 minutes before carving." },
    ],
  },
  {
    name: "Mashed Potatoes",
    slug: "clock-potatoes",
    ingredients: ["3 pounds potatoes", "1/2 cup butter"],
    instructions: [
      { text: "Peel the potatoes and cut them into chunks." },
      { text: "Boil for 20 minutes, until tender." },
      { text: "Mash with the butter." },
    ],
  },
  {
    name: "Butter Rolls",
    slug: "clock-rolls",
    ingredients: ["3 cups bread flour", "1 cup milk"],
    instructions: [
      { text: "Knead the dough." },
      { text: "Cover and chill for at least 2 hours or up to 3 days." },
      { text: "Preheat the oven to 375°F." },
      { text: "Shape the rolls." },
      { text: "Bake for 20 to 25 minutes." },
    ],
  },
  {
    name: "Rib Roast",
    slug: "clock-roast",
    ingredients: ["1 rib roast"],
    instructions: [{ text: "Roast at 325°F for 15 minutes per pound." }],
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

const clock = (page: Page) => page.getByTestId("dinner-clock");
const field = (page: Page) => clock(page).getByLabel("Eat at", { exact: true });
const list = (page: Page) => clock(page).getByTestId("dinner-list");
const rows = (page: Page) => list(page).getByRole("listitem");
const clash = (page: Page) => clock(page).getByTestId("dinner-oven-clash");
const late = (page: Page) => clock(page).getByTestId("dinner-late");

/** The list's own lines: "4:15 PM Maple Ham", as they are read down. */
async function schedule(page: Page): Promise<string[]> {
  return list(page).evaluateAll((lists) =>
    lists.flatMap((each) =>
      [...each.children].map((row) => {
        const time = row.querySelector("p")!.innerText.replace(/\s+/g, " ");
        const what =
          row.querySelector("a")?.textContent ??
          row.children[1].textContent!.replace(/\s+/g, " ");
        return `${time.trim()} | ${what.trim()}`;
      }),
    ),
  );
}

async function openCook(page: Page, slug: string, now: Date) {
  await page.clock.setFixedTime(now);
  await page.goto(`/group/${slug}?mode=cook`);
  await expectHydrated(field(page));
}

test.describe("Eat at", () => {
  test.beforeEach(async ({ resetData, request, createApiToken }) => {
    await resetData("three-recipes");
    const token = await createApiToken();
    for (const recipe of RECIPES) {
      await write(request, token, "/api/recipes", recipe);
    }
    await write(request, token, "/api/groups", {
      name: "Boxing Day Dinner",
      slug: "boxing-day",
      date: DAY,
      items: RECIPES.map(({ slug }) => slug),
    });
  });

  test("a time makes one list for every dish, back from the table", async ({
    page,
  }) => {
    await openCook(page, "boxing-day", at(14));
    await expect(clock(page)).toContainText(
      "Set a time for one list of all 3 dishes’ steps, with when to start each.",
    );
    await field(page).fill("18:30");
    await expect(page.getByTestId("dinner-first")).toHaveText(
      "Start at about 4:00 PM, in 2 h. Tick a step when you start it.",
    );

    /* The rolls' dough is the day before's, as Make ahead has it. */
    await expect(page.getByTestId("dinner-ahead")).toHaveText(
      "Butter Rolls: steps 1–2 are done before the day: chill at least 2 h (keeps 3 days). Put them on today’s list",
    );
    /* A roast by the pound with no cook time is never given a few minutes. */
    await expect(page.getByTestId("dinner-untimed")).toHaveText(
      "Rib Roast isn’t on the list: step 1 cooks by the pound, and the recipe gives no cook time. Work it out from the weight.",
    );
    await expect(rows(page).last()).toContainText("Eat");
    await expect(clock(page)).toContainText(
      "Go by the thermometer, 140°F, not the clock.",
    );

    /* It is there after a reload, and in Plan's rail. */
    await page.reload();
    await expect(field(page)).toHaveValue("18:30");
    await page.goto("/group/boxing-day?mode=plan");
    await expect(clock(page)).toContainText("Start at about 4:00 PM.");
    await clock(page).getByRole("button", { name: "See the list" }).click();
    await expect(rows(page).last()).toContainText("Eat");
    await expectNoViolations(page);
  });

  test("two heats in one oven are said, and one tap moves a dish", async ({
    page,
  }) => {
    await openCook(page, "boxing-day", at(14));
    await field(page).fill("18:30");
    await expect(clash(page)).toContainText(
      "Two dishes want the oven at different heats.",
    );
    await expect(clash(page).getByRole("listitem")).toHaveText([
      /^Maple Ham: 325°F, about 4:1\d PM to 6:1\d PM$/,
      /^Butter Rolls: 375°F, (about )?\d:\d\d PM to 6:\d\d PM$/,
    ]);
    await clash(page)
      .getByRole("button", { name: /^Have .* ready \d+ min early$/ })
      .click();
    await expect(clash(page)).toHaveCount(0);
    /* The oven is turned up once the ham is out. */
    await expect(page.getByTestId("dinner-dial")).toHaveCount(2);
    await expect(page.getByTestId("dinner-dial").last()).toContainText(
      "Change the oven to 375°F for Butter Rolls",
    );
  });

  test("late, everything moves later and nothing gets shorter", async ({
    page,
  }) => {
    await openCook(page, "boxing-day", at(14));
    await field(page).fill("18:30");
    const before = await schedule(page);

    /* Half past four, and the ham was never started. */
    await page.clock.setFixedTime(at(16, 30));
    await page.reload();
    await expect(late(page)).toContainText("6:30 PM is too soon.");
    await expect(late(page)).toContainText(
      "with every cooking and resting time kept whole.",
    );
    const move = late(page).getByRole("button", { name: /^Move dinner to / });
    const to = (await move.innerText()).replace("Move dinner to ", "");
    await move.click();
    await expect(late(page)).toHaveCount(0);
    await expect(rows(page).last()).toContainText("Eat");
    const after = await schedule(page);
    expect(after.at(-1)!.replace(/\u202f/g, " ")).toBe(
      `${to.replace(/\u202f/g, " ")} | Eat`,
    );
    expect(after).toHaveLength(before.length);

    /* Started: it is on the go, and the timer is the recipe's own. */
    await expect(rows(page).first()).toContainText("start now");
    await clock(page)
      .getByRole("button", { name: /^Started: Maple Ham/ })
      .first()
      .click();
    const going = page.getByTestId("dinner-going");
    await expect(going.first()).toContainText("Maple Ham");
    await going
      .getByRole("button", { name: /^Start timer: 2 hours/ })
      .first()
      .click();
    await expect(page.getByTestId("timer-tray")).toContainText("2 hours");

    /* A slip of the finger is put back. */
    await going
      .getByRole("button", { name: /^Not started after all: Maple Ham/ })
      .first()
      .click();
    await expect(
      clock(page).getByRole("button", { name: /^Started: Maple Ham/ }),
    ).not.toHaveCount(0);
  });

  test("a dish can be left out, or eaten later than the rest", async ({
    page,
  }) => {
    await openCook(page, "boxing-day", at(14));
    await field(page).fill("18:30");
    await clock(page).getByText("Dishes", { exact: true }).click();
    await clock(page)
      .getByRole("combobox", { name: "Maple Ham" })
      .selectOption("Leave it out");
    await clock(page)
      .getByRole("combobox", { name: "Butter Rolls" })
      .selectOption("30 min after");
    await expect(clash(page)).toHaveCount(0);
    const lines = (await schedule(page)).map((line) =>
      line.replace(/\u202f/g, " "),
    );
    expect(lines.some((line) => line.includes("Maple Ham"))).toBe(false);
    expect(lines.at(-1)).toMatch(/Butter Rolls|Eat/);
    await clock(page).getByRole("button", { name: "Clear" }).click();
    await expect(list(page)).toHaveCount(0);
  });

  test("a phone in Cook has it first, with no sideways scroll @mobile", async ({
    page,
  }) => {
    await openCook(page, "boxing-day", at(16, 5));
    await field(page).fill("18:30");
    await expect(rows(page).last()).toContainText("Eat");
    const sideways = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(sideways).toBeLessThanOrEqual(0);
    /* Tall enough not to scroll, as plan-page.spec's own sweep (42-Tg5). */
    await page.setViewportSize({ width: 393, height: 4000 });
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await expectNoViolations(page);
    }
  });
});
