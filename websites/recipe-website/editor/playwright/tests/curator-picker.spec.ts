import type { APIRequestContext } from "@playwright/test";
import { test, expect, type Page } from "../support/test";
import { signIn } from "../support/helpers";
import { expectHydrated } from "../support/hydration";
import { expectNoViolations } from "../support/a11y";

/*
 * 68s (Roger's f02): with no model set up, `/curator` is no longer a 404.
 * Its Ask step is the Build it panel's A week of dinners, and "Pick
 * dinners" runs 67b's no-AI picker over the recipes' tags, times and
 * ingredients — on the server, as a run — whose plan is held on the same
 * plan card a model's plan is: nothing saves until Approve. No model is
 * set up, so none is asked: the whole run is real.
 */

const FIRST_VISIT = 30_000;
const RUN = 30_000;

/** No model: the test-llm route with no URL clears it. */
async function noModel(request: APIRequestContext) {
  const response = await request.get("/settings/test-llm");
  expect(response.ok()).toBe(true);
}

/** Three dinners, two of them fish, and a dessert that is no dinner. */
async function withDinners(request: APIRequestContext, token: string) {
  const headers = { authorization: `Bearer ${token}` };
  for (const data of [
    { label: "Course" },
    { label: "Mains", slug: "main", parent: "course" },
    { label: "Desserts", slug: "dessert", parent: "course" },
  ]) {
    const created = await request.post("/api/taxonomies/tag", {
      headers,
      data,
    });
    expect(created.status(), JSON.stringify(data)).toBe(201);
  }
  for (const data of [
    {
      name: "Lemon Salmon",
      slug: "lemon-salmon",
      tags: ["main", "seafood"],
      recipeYield: "4 servings",
      totalTime: 30,
    },
    {
      name: "Shrimp Tacos",
      slug: "shrimp-tacos",
      tags: ["main", "seafood"],
      recipeYield: "2 servings",
      totalTime: 25,
    },
    {
      name: "Black Bean Chili",
      slug: "black-bean-chili",
      tags: ["main", "beans"],
      recipeYield: "8 servings",
      totalTime: 60,
    },
    {
      name: "Sugar Cookies",
      slug: "sugar-cookies",
      tags: ["dessert"],
      recipeYield: "36 cookies",
    },
  ]) {
    const created = await request.post("/api/recipes", { headers, data });
    expect(created.status(), data.slug).toBe(201);
  }
}

const picker = (page: Page) => page.getByTestId("curator-picker");
const pick = (page: Page) =>
  page.getByRole("button", { name: "Pick dinners", exact: true });

/** Step a panel stepper to `target`, whatever it opened on. */
async function stepTo(
  page: Page,
  testId: string,
  noun: string,
  target: number,
) {
  const stepper = picker(page).getByTestId(testId);
  const value = async () =>
    Number(await stepper.locator("output").textContent());
  for (let now = await value(); now !== target; now = await value()) {
    await stepper
      .getByRole("button", {
        name: `${now > target ? "Fewer" : "More"} ${noun}`,
      })
      .click();
    await expect(stepper.locator("output")).not.toHaveText(String(now));
  }
}

async function openPicker(page: Page, path = "/curator") {
  await page.goto("/");
  await signIn(page);
  await expect(page.getByRole("button", { name: "Sign Out" })).toBeAttached();
  await page.goto(path, { timeout: FIRST_VISIT });
  await expectHydrated(pick(page));
}

test.describe("Curator with no model: the picker (68s)", () => {
  test.beforeEach(async ({ request, resetData, createApiToken }) => {
    await resetData("one-recipe");
    await noModel(request);
    await withDinners(request, await createApiToken());
  });

  test("picks a week of dinners from the recipes, held for your OK", async ({
    page,
    request,
  }) => {
    await openPicker(page);
    /* One muted line says why; no ask box, no other kind, no Whole days. */
    await expect(page.getByTestId("curator-picker-note")).toHaveText(
      "No model is set up, so these are picked from your recipes' tags, times and ingredients.",
    );
    await expect(
      page.getByLabel("What should the curator do?", { exact: true }),
    ).toHaveCount(0);
    await expect(page.getByTestId("curator-intents")).toHaveCount(0);
    await expect(page.getByText("Whole days", { exact: true })).toHaveCount(0);
    await expect(
      picker(page).getByRole("button", { name: "Close Build it" }),
    ).toHaveCount(0);

    /* Two dinners for 2, fish twice: the ask it makes is said. */
    await stepTo(page, "curator-build-count", "dinners", 2);
    await stepTo(page, "curator-build-people", "people", 2);
    await picker(page).getByRole("button", { name: "fish twice" }).click();
    await expect(page.getByTestId("curator-picker-ask")).toHaveText(
      "Asks: Plan 2 dinners this week for 2, fish twice",
    );
    await expectNoViolations(page);

    await pick(page).click();
    await expect(page).toHaveURL(/\/curator\?run=[0-9A-Z]{26}$/, {
      timeout: FIRST_VISIT,
    });
    await expect(page.getByTestId("curator-status")).toHaveText("Finished", {
      timeout: RUN,
    });

    /* The plan card a model's plan has: held, both fish, each scaled. */
    const card = page.getByTestId("curator-plan-card");
    await expect(card.getByTestId("curator-plan-title")).toHaveText(
      "2 dinners for 2",
    );
    await expect(card.getByTestId("curator-chip")).toHaveText("Held");
    await expect(page.getByTestId("curator-suggested")).toHaveText(
      "suggested by the no-AI picker",
    );
    const items = card.getByTestId("curator-plan-item");
    await expect(items).toHaveCount(2);
    await expect(
      card
        .locator('[data-slug="lemon-salmon"]')
        .getByTestId("curator-plan-scale"),
    ).toHaveText("×1/2");
    await expect(
      card
        .locator('[data-slug="shrimp-tacos"]')
        .getByTestId("curator-plan-scale"),
    ).toHaveCount(0);
    await expect(items.first()).toContainText("Dinner 1");

    /* No follow-up and no other kind to try: each needs a model. */
    await expect(page.getByTestId("curator-follow-up")).toHaveCount(0);
    await expect(page.getByTestId("curator-rebuild")).toBeVisible();

    /* Nothing is written until Approve. */
    expect((await request.get("/api/group/2-dinners-for-2")).status()).toBe(
      404,
    );
    const approve = card.getByRole("button", {
      name: "Approve 2 dinners for 2",
    });
    await expectHydrated(approve);
    await approve.click();
    const field = card.getByLabel("Name the new plan", { exact: true });
    await expect(field).toHaveValue("2 dinners for 2");
    await field.press("Enter");
    await expect(card.getByTestId("curator-chip")).toHaveText("Saved", {
      timeout: RUN,
    });
    const saved = await request.get("/api/group/2-dinners-for-2");
    expect(saved.ok()).toBe(true);
    const body = (await saved.json()) as {
      items: { recipe?: string; scale?: string; note?: string }[];
    };
    expect(body.items.map((item) => item.recipe).sort()).toEqual([
      "lemon-salmon",
      "shrimp-tacos",
    ]);
    expect(
      body.items.find((item) => item.recipe === "lemon-salmon"),
    ).toMatchObject({ scale: "1/2", note: "2 servings" });
    await expectNoViolations(page);
  });

  test("Change and run again comes back to the picker on the run's choices", async ({
    page,
  }) => {
    await openPicker(page, "/suggest");
    await picker(page).getByRole("button", { name: "fish twice" }).click();
    await pick(page).click();
    await expect(page.getByTestId("curator-status")).toHaveText("Finished", {
      timeout: RUN,
    });
    await page
      .getByRole("button", { name: "Change and run again", exact: true })
      .click();
    await expect(page).toHaveURL(/\/curator$/);
    await expectHydrated(pick(page));
    await expect(
      picker(page).getByRole("button", { name: "fish twice" }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("curator-picker-ask")).toHaveText(
      /^Asks: Plan \d+ dinners? this week for \d+, fish twice$/,
    );
  });
});
