import type { APIRequestContext, Locator, Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { expectMode, expectNoViolations } from "../support/a11y";
import { signIn } from "../support/helpers";
import { expectHydrated } from "../support/hydration";

/*
 * 48e: the homepage's canvas B — the next holiday as its menu by course,
 * Then (a holiday's plans) and New in the collection by batch and cuisine —
 * as a reader and as an editor. 66a: no Tonight; each holiday lists its
 * plans of the latest year, and a plan with a date set is its own entry in
 * date order among the holidays.
 *
 * `drinks-bar` plus, through the API (`withFeast`): a `course` root (Mains,
 * Sides, Breads, Desserts — Hand Pies is already a dessert), Thanksgiving
 * under `holidays` with a description naming its classics, its menu (a
 * roast turkey, cornbread stuffing, a pumpkin pie and the newer pie bars,
 * honey rolls, mulled cider), a quick Korean stir fry, warm drinks under
 * `drink`, a "Christmas Baking" plan tagged `christmas` from November 2025
 * (last year: "Plan from 2025"), and "Cookie Swap Prep", dated 5 December
 * 2026 and filed under no holiday (between Thanksgiving and Christmas).
 *
 * The browser's clock is Monday 9 November 2026, noon (the canvas's day):
 * Halloween is past, Thanksgiving in 17 days, Christmas in 46.
 */

const NOV_9 = new Date(2026, 10, 9, 12);
const MINUTE = 60_000;

async function withFeast(
  request: APIRequestContext,
  token: string,
): Promise<void> {
  const headers = { authorization: `Bearer ${token}` };
  for (const data of [
    { label: "Course" },
    { label: "Mains", slug: "main", parent: "course" },
    { label: "Sides", slug: "side", parent: "course" },
    { label: "Breads", slug: "bread", parent: "course" },
    { label: "Desserts", slug: "dessert", parent: "course" },
    { label: "Cuisine" },
    { label: "Korean", parent: "cuisine" },
    { label: "Warm drinks", slug: "warm-drinks", parent: "drink" },
    {
      label: "Thanksgiving",
      parent: "holidays",
      description: "The whole table: turkey, stuffing, rolls and pumpkin pie.",
    },
  ]) {
    const created = await request.post("/api/taxonomies/tag", {
      headers,
      data,
    });
    expect(created.status(), JSON.stringify(data)).toBe(201);
  }
  const now = Date.now();
  /* Oldest first: the classics, then the newest imports, then tonight's. */
  for (const [index, data] of [
    {
      name: "Roast Turkey",
      slug: "roast-turkey",
      tags: ["main", "thanksgiving"],
    },
    {
      name: "Cornbread Stuffing",
      slug: "cornbread-stuffing",
      tags: ["side", "thanksgiving"],
    },
    {
      name: "Pumpkin Pie",
      slug: "pumpkin-pie",
      tags: ["dessert", "thanksgiving"],
    },
    {
      name: "Cranberry Pie Bars",
      slug: "pie-bars",
      tags: ["dessert", "thanksgiving"],
    },
    {
      name: "Honey Butter Rolls",
      slug: "honey-rolls",
      tags: ["bread", "thanksgiving"],
    },
    {
      name: "Mulled Cider",
      slug: "mulled-cider",
      tags: ["drink", "warm-drinks", "thanksgiving"],
      totalTime: 65,
    },
    {
      name: "Weeknight Stir Fry",
      slug: "stir-fry",
      tags: ["main", "quick", "korean"],
      totalTime: 20,
    },
  ].entries()) {
    const created = await request.post("/api/recipes", {
      headers,
      data: { ...data, date: now - (10 - index) * MINUTE },
    });
    expect(created.status(), data.name).toBe(201);
  }
  const plan = await request.post("/api/groups", {
    headers,
    data: {
      name: "Christmas Baking",
      slug: "christmas-baking",
      tags: ["christmas"],
      items: ["pie-bars", "honey-rolls"],
      /* Last year's, at noon: a stamp-like time, in 2025. */
      date: Date.UTC(2025, 10, 1, 12),
    },
  });
  expect(plan.status()).toBe(201);
  /* A day set, as the curator writes one: midnight UTC. */
  const dated = await request.post("/api/groups", {
    headers,
    data: {
      name: "Cookie Swap Prep",
      slug: "cookie-swap-prep",
      items: ["pie-bars"],
      date: "2026-12-05",
    },
  });
  expect(dated.status()).toBe(201);
}

const nextUp = (page: Page) => page.getByTestId("next-feast");
const course = (page: Page, slug: string) =>
  nextUp(page).locator(`[data-testid="feast-course"][data-course="${slug}"]`);
const then = (page: Page) =>
  page.getByRole("region", { name: "Then", exact: true });
const datedPlan = (page: Page) => page.getByTestId("dated-plan");

/** The browser's day has taken over: the countdown is up. */
async function counted(page: Page) {
  await expect(nextUp(page).getByTestId("next-countdown")).toHaveText(
    "in 17 days",
    { timeout: 20_000 },
  );
}

test.describe("Homepage — the next feast and the plans", () => {
  test.beforeEach(async ({ page, request, resetData, createApiToken }) => {
    await resetData("drinks-bar");
    await withFeast(request, await createApiToken());
    await page.clock.setFixedTime(NOV_9);
  });

  test("a reader: Thanksgiving by course, a dated plan, then Christmas's plan from 2025", async ({
    page,
  }) => {
    await page.goto("/");
    await counted(page);

    await expect(page.getByTestId("today-countdown")).toHaveText(
      "· 17 days to Thanksgiving",
    );

    /* 66a: no Tonight, no Make tile — the band goes straight to the
     * holidays. */
    await expect(
      page.getByRole("region", { name: "Tonight", exact: true }),
    ).toHaveCount(0);
    await expect(page.getByTestId("make-tile")).toHaveCount(0);

    /* Next up: Thanksgiving's menu by course, each led by its classic —
     * the turkey, the stuffing and the pie, not the newest imports. */
    await expect(nextUp(page)).toContainText("Thanksgiving");
    await expect(nextUp(page)).toContainText("5 dishes · 1 drink");
    await expect(
      nextUp(page).locator('time[datetime="2026-11-26"]'),
    ).toHaveText("Thu 26 Nov");
    await expect(nextUp(page).getByTestId("feast-course")).toHaveText([
      /Mains · 1\s*Roast Turkey/,
      /Sides · 1\s*Cornbread Stuffing/,
      /Breads · 1\s*Honey Butter Rolls/,
      /Desserts · 2\s*Pumpkin Pie/,
      /Drinks · 1\s*Mulled Cider/,
    ]);
    await expect(course(page, "main").getByRole("link")).toHaveAttribute(
      "href",
      "/recipe/roast-turkey",
    );
    await expect(
      nextUp(page).getByRole("link", { name: "Open the menu" }),
    ).toHaveAttribute("href", "/holidays/thanksgiving");
    /* Planning is the editor's. */
    await expect(page.getByTestId("feast-plan-prompt")).toHaveCount(0);

    /* Then, in date order: the dated plan (5 December), then Christmas. */
    await expect(
      page
        .locator(
          '[data-testid="next-feast"], [data-testid="dated-plan"], [data-testid="then-feast"]',
        )
        .evaluateAll((nodes) =>
          nodes.map((node) => node.getAttribute("data-testid")),
        ),
    ).resolves.toEqual(["next-feast", "dated-plan", "then-feast"]);
    await expect(datedPlan(page)).toHaveCount(1);
    await expect(datedPlan(page)).toContainText("Plan");
    await expect(
      datedPlan(page).getByRole("link", { name: "Cookie Swap Prep" }),
    ).toHaveAttribute("href", "/group/cookie-swap-prep");
    await expect(datedPlan(page).getByTestId("plan-countdown")).toHaveText(
      "in 26 days",
    );
    await expect(
      datedPlan(page).locator('time[datetime="2026-12-05"]'),
    ).toHaveText("Sat 5 Dec");
    await expect(datedPlan(page)).toContainText("1 recipe");

    /* Christmas with its plan of the latest year, 2025's; the plan isn't
     * "On the plan" again. */
    const christmas = then(page).getByTestId("then-feast");
    await expect(christmas).toHaveCount(1);
    await expect(christmas).toContainText("Christmas");
    await expect(christmas.getByTestId("then-countdown")).toHaveText(
      "in 46 days",
    );
    await expect(christmas.getByTestId("feast-plans")).toContainText(
      "Plan from Christmas 2025",
    );
    await expect(christmas.getByTestId("feast-plan")).toHaveText(
      /Christmas Baking\s*· 2 recipes$/,
    );
    await expect(
      christmas.getByRole("link", { name: /^Christmas Baking/ }),
    ).toHaveAttribute("href", "/group/christmas-baking");
    await expect(
      christmas
        .getByRole("list", { name: "On Christmas Baking" })
        .getByRole("link"),
    ).toHaveCount(2);
    await expect(
      christmas.getByRole("link", { name: "Put it on the shopping list" }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("region", { name: "On the plan", exact: true }),
    ).toHaveCount(0);
    await expect(
      then(page).getByRole("link", { name: "All holidays" }),
    ).toHaveAttribute("href", "/holidays");

    /* New in the collection: tonight's batch says what it is; the
     * cuisine it brings is named. */
    const fresh = page.getByRole("region", {
      name: "New in the collection",
      exact: true,
    });
    await expect(fresh.getByTestId("fresh-batch").first()).toContainText(
      "Thanksgiving",
    );
    await expect(fresh.getByTestId("fresh-cuisines")).toContainText(
      "Korean 1 new",
    );
    await expect(
      fresh.getByTestId("fresh-cuisines").getByRole("link"),
    ).toHaveAttribute("href", "/tags/korean");

    /* Ask is the editor's (43q): a reader has the plain search field. */
    await expect(page.getByTestId("home-ask-switch")).toHaveCount(0);
  });

  test("a recipe shows once: a course's lead nowhere else", async ({
    page,
  }) => {
    await page.goto("/");
    await counted(page);
    const main = page.getByRole("main");
    /* The turkey leads Mains ("Mains · 1 Roast Turkey") and is in no other
     * section. */
    await expect(main.getByRole("link", { name: /Roast Turkey/ })).toHaveCount(
      1,
    );
  });

  test("an editor: start a plan from the menu, filled in, and the plan's shopping list", async ({
    page,
  }) => {
    await page.goto("/");
    await signIn(page);
    await page.goto("/");
    await counted(page);

    const prompt = page.getByTestId("feast-plan-prompt");
    await expect(prompt).toContainText("No Thanksgiving plan yet.");
    /* No model in the suite: no Ask beside the field, no curator hand-off. */
    await expect(page.getByTestId("home-ask-switch")).toHaveCount(0);
    await expect(
      prompt.getByRole("link", { name: "Ask the curator" }),
    ).toHaveCount(0);
    await expect(
      then(page).getByRole("link", { name: "Put it on the shopping list" }),
    ).toHaveAttribute("href", "/group/christmas-baking#plan-shopping-heading");
    /* 67a (a05): Christmas's only plan is last year's, so a 2026 one can
     * be started beside it, named for its year. Thanksgiving has none:
     * its prompt, not this. */
    await expect(
      then(page).getByRole("link", { name: "Start a 2026 plan" }),
    ).toHaveAttribute(
      "href",
      /^\/group\/new\?name=Christmas\+2026&tags=christmas(&|$)/,
    );
    await expect(page.getByTestId("feast-plan-start-year")).toHaveCount(1);

    const start = prompt.getByRole("link", {
      name: "Start a plan from the menu",
    });
    await expect(start).toHaveAttribute(
      "href",
      /^\/group\/new\?name=Thanksgiving&tags=thanksgiving&recipe=roast-turkey&/,
    );
    await expectHydrated(start);
    await start.click();
    await expect(page).toHaveURL(/\/group\/new\?/);
    await expect(page.getByLabel("Name", { exact: true })).toHaveValue(
      "Thanksgiving",
    );
    /* A row per course card, each labelled with its course. */
    await expect(page.getByTestId("group-item-row")).toHaveCount(5);
    await expect(page.getByText("Selected: Roast Turkey")).toBeVisible();
    await expect(page.getByText("Selected: Pumpkin Pie")).toBeVisible();
  });

  test("67a: this year's plan first, a later year's marked, last year's folded", async ({
    page,
    request,
    createApiToken,
  }) => {
    const headers = { authorization: `Bearer ${await createApiToken()}` };
    for (const data of [
      {
        name: "Christmas Dinner",
        slug: "christmas-dinner",
        tags: ["christmas"],
        items: ["roast-turkey", "honey-rolls", "pumpkin-pie"],
        /* This year's, saved in October. */
        date: Date.UTC(2026, 9, 1, 12),
      },
      {
        name: "Christmas Eve Supper",
        slug: "christmas-eve-supper",
        tags: ["christmas"],
        items: ["stir-fry"],
        /* A mistyped year: Christmas Eve 2027. */
        date: "2027-12-24",
      },
    ]) {
      const created = await request.post("/api/groups", { headers, data });
      expect(created.status(), data.name).toBe(201);
    }
    await page.goto("/");
    await signIn(page);
    await page.goto("/");
    await counted(page);

    const christmas = then(page).getByTestId("then-feast");
    const plans = christmas.getByTestId("feast-plans");
    /* This year's: the eyebrow names no year. */
    await expect(plans.locator("#home-plans-christmas")).toHaveText("Plans");
    await expect(
      plans.getByRole("list").first().getByTestId("feast-plan"),
    ).toHaveText([
      /^Christmas Dinner\s*· 3 recipes$/,
      /^Christmas Eve Supper\s*· 1 recipe$/,
    ]);
    /* The 2027 plan says so, and its link is described by the note. */
    const note = plans.getByTestId("feast-plan-later");
    await expect(note).toHaveText("Dated Fri 24 Dec 2027 — check the date?");
    await expect(
      christmas.getByRole("link", { name: /^Christmas Eve Supper/ }),
    ).toHaveAccessibleDescription("Dated Fri 24 Dec 2027 — check the date?");
    /* The lead's pictures are this year's plan's. */
    await expect(
      christmas
        .getByRole("list", { name: "On Christmas Dinner" })
        .getByRole("link"),
    ).toHaveCount(3);

    /* Last year's folded under the list, one row; open, its plan. */
    const folded = plans.getByTestId("feast-plans-folded");
    await expect(folded.locator("summary")).toHaveText(
      "A plan from Christmas 2025",
    );
    /* In the page, closed: attached and not visible, then open. */
    const baking = folded.getByRole("link", {
      name: /^Christmas Baking/,
      includeHidden: true,
    });
    await expect(baking).toHaveCount(1);
    await expect(baking).not.toBeVisible();
    await folded.locator("summary").click();
    await expect(baking).toBeVisible();
    await expect(baking).toHaveAttribute("href", "/group/christmas-baking");

    /* A 2026 plan exists: no "Start a 2026 plan". */
    await expect(page.getByTestId("feast-plan-start-year")).toHaveCount(0);
    await expectNoViolations(page);
  });

  test("Thanksgiving's plan leads with its recipes, the menu's as smaller ideas", async ({
    page,
    request,
    createApiToken,
  }) => {
    const created = await request.post("/api/groups", {
      headers: { authorization: `Bearer ${await createApiToken()}` },
      data: {
        name: "Thanksgiving Dinner",
        slug: "thanksgiving-dinner",
        kind: "meal-plan",
        tags: ["thanksgiving"],
        date: "2026-11-26",
        items: [
          { recipe: "roast-turkey", label: "Carved at 5" },
          "stir-fry",
          "pumpkin-pie",
        ],
      },
    });
    expect(created.status()).toBe(201);
    for (const size of [
      { width: 1280, height: 900 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(size);
      await page.goto("/");
      await counted(page);
      /* Its recipes in its own order, each with its label or its course. */
      const dishes = nextUp(page).getByTestId("lead-dish");
      await expect(dishes).toHaveText([
        /Carved at 5\s*Roast Turkey/,
        /Mains\s*Weeknight Stir Fry/,
        /Desserts\s*Pumpkin Pie/,
      ]);
      await expect(nextUp(page).getByTestId("feast-course")).toHaveCount(0);
      /* The ideas are the menu's, none of them on the plan. */
      const ideas = nextUp(page).getByTestId("feast-suggestions");
      await expect(ideas.getByRole("listitem").getByRole("link")).toHaveCount(
        4,
      );
      await expect(ideas).toContainText(
        "Cornbread Stuffing · Honey Butter Rolls · Cranberry Pie Bars · Mulled Cider",
      );
      const box = async (locator: Locator) => (await locator.boundingBox())!;
      const dish = await box(dishes.first().locator("div").first());
      const idea = await box(ideas.getByRole("listitem").first());
      expect(idea.y).toBeGreaterThan(dish.y);
      expect(idea.width).toBeLessThanOrEqual(dish.width);
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        ),
      ).toBeLessThanOrEqual(0);
      await expect(
        nextUp(page).getByRole("link", { name: "Open the plan" }),
      ).toHaveAttribute("href", "/group/thanksgiving-dinner");
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    for (const mode of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: mode });
      await page.goto("/");
      await expectMode(page, mode);
      await counted(page);
      await expectNoViolations(page);
    }
  });

  for (const mode of ["light", "dark"] as const) {
    test(`has no WCAG 2.2 AA violations in ${mode} mode, as a reader and an editor`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: mode });
      await page.goto("/");
      await expectMode(page, mode);
      await counted(page);
      await expectNoViolations(page);
      await signIn(page);
      await page.goto("/");
      await counted(page);
      await expect(page.getByTestId("feast-plan-prompt")).toBeVisible();
      await expectNoViolations(page);
    });
  }

  test("fits a phone, its holiday and plan links ≥ 24 px", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await counted(page);
    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    /* On a phone the courses are rows, and "Open the whole menu" a button. */
    await expect(
      nextUp(page).getByRole("link", { name: "Open the whole menu" }),
    ).toBeVisible();
    const boxes = await page
      .locator(
        '[data-testid="next-feast"], [data-testid="dated-plan"], [data-testid="then-feast"]',
      )
      .getByRole("link")
      .evaluateAll((links) =>
        links
          .filter((link) => (link as HTMLElement).offsetParent !== null)
          .map((link) => {
            const { width, height } = link.getBoundingClientRect();
            return { name: link.textContent || link.ariaLabel, width, height };
          }),
      );
    expect(boxes.length).toBeGreaterThan(0);
    for (const box of boxes) {
      expect(
        Math.min(box.width, box.height),
        String(box.name),
      ).toBeGreaterThanOrEqual(24);
    }
  });
});
