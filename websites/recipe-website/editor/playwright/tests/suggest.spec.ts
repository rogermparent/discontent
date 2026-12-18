import type { APIRequestContext } from "@playwright/test";
import { test, expect, type Page } from "../support/test";
import { signIn } from "../support/helpers";
import { expectHydrated } from "../support/hydration";
import { expectMode, expectNoViolations } from "../support/a11y";
import { snapshotPage } from "../support/visual";

/*
 * 66b: `/suggest`, the Suggestions page (Roger: "all suggestions features
 * should just be on their own page maybe along with the week plan sharing a
 * UI to construct a suggestion request prompt"). Choices compose one ask
 * the curator reads; "Ask the curator" opens `/curator` with it filled in
 * and its intent picked — never started. Beside it, what the homepage's
 * Tonight row offered (a quick dinner) and the way to What can I make?.
 *
 * The curator's rule: signed in, a model set up (else a 404). A test model
 * is on only so the page exists — no model is asked anything.
 */

const FIRST_VISIT = 30_000;

async function useModel(page: Page, on: boolean) {
  const response = await page.request.get(
    on
      ? `/settings/test-llm?url=${encodeURIComponent("http://127.0.0.1:9")}`
      : "/settings/test-llm",
  );
  expect(response.ok()).toBe(true);
}

/** One quick Korean main: Tonight's quick dinner, whatever the day. */
async function withQuickDinner(
  request: APIRequestContext,
  token: string,
): Promise<void> {
  const headers = { authorization: `Bearer ${token}` };
  for (const data of [
    { label: "Course" },
    { label: "Mains", slug: "main", parent: "course" },
    { label: "Cuisine" },
    { label: "Korean", parent: "cuisine" },
  ]) {
    const created = await request.post("/api/taxonomies/tag", {
      headers,
      data,
    });
    expect(created.status(), JSON.stringify(data)).toBe(201);
  }
  const created = await request.post("/api/recipes", {
    headers,
    data: {
      name: "Weeknight Stir Fry",
      slug: "stir-fry",
      tags: ["main", "quick", "korean"],
      totalTime: 20,
    },
  });
  expect(created.status()).toBe(201);
}

async function openSuggest(page: Page) {
  await page.goto("/");
  await signIn(page);
  await expect(page.getByRole("button", { name: "Sign Out" })).toBeAttached();
  await page.goto("/suggest");
  await expect(
    page.getByRole("heading", { level: 1, name: "Suggestions" }),
  ).toBeVisible({ timeout: FIRST_VISIT });
  await expectHydrated(page.getByTestId("suggest-ask"));
}

const ask = (page: Page) => page.getByLabel("The ask");
/** A "What to suggest" choice: its whole label, the target. */
const what = (page: Page, name: string) =>
  page
    .getByTestId("suggest-what")
    .locator("label")
    .filter({ has: page.getByText(name, { exact: true }) });

test.describe("Suggestions (66b)", () => {
  test.beforeEach(async ({ page, request, resetData, createApiToken }) => {
    await resetData("one-recipe");
    await withQuickDinner(request, await createApiToken());
    await useModel(page, true);
  });

  test.afterEach(async ({ page }) => {
    await useModel(page, false);
  });

  test("a guest is sent to sign in; without a model it is not there", async ({
    page,
  }) => {
    await page.goto("/suggest");
    await expect(page).toHaveURL(/\/login/);
    await useModel(page, false);
    await page.goto("/");
    await signIn(page);
    const response = await page.goto("/suggest");
    expect(response?.status()).toBe(404);
  });

  test("builds a week's ask from the choices and lands on /curator filled in", async ({
    page,
  }) => {
    await openSuggest(page);

    /* The footer's Manage column links it, after the curator. */
    await expect(
      page.getByRole("contentinfo").getByRole("link", { name: "Suggestions" }),
    ).toHaveAttribute("href", "/suggest");

    /* Tonight's ideas: the quick dinner, the way to Make. */
    const quick = page.getByTestId("suggest-quick");
    await expect(quick).toContainText("Weeknight Stir Fry");
    await expect(quick).toContainText("20 m · Korean");
    await expect(page.getByTestId("suggest-make")).toHaveAttribute(
      "href",
      "/make",
    );

    /* A week of dinners for My days' one person, by default. */
    await expect(ask(page)).toHaveValue("Plan 5 dinners this week for 1");
    await expect(page.getByTestId("suggest-intent")).toHaveText(
      "Runs as: Plan meals",
    );
    const people = page.getByTestId("suggest-people");
    await people.getByRole("button", { name: "More people" }).click();
    await page
      .getByTestId("suggest-count")
      .getByRole("button", { name: "Fewer dinners" })
      .click();
    await page.getByRole("button", { name: "fish twice" }).click();
    await expect(
      page.getByRole("button", { name: "fish twice" }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(ask(page)).toHaveValue(
      "Plan 4 dinners this week for 2, fish twice",
    );

    await page.getByTestId("suggest-go").click();
    await page.waitForURL(/\/curator\?/, { timeout: FIRST_VISIT });
    expect(new URL(page.url()).search).toBe(
      "?prompt=Plan%204%20dinners%20this%20week%20for%202%2C%20fish%20twice&intent=plan",
    );
    await expect(
      page.getByLabel("What should the curator do?", { exact: true }),
    ).toHaveValue("Plan 4 dinners this week for 2, fish twice");
    /* Its intent picked: Plan meals, pressed — and nothing run (66c: a
     * hand-off only fills in). */
    const plan = page
      .getByTestId("curator-intents")
      .locator('[data-intent="plan"]');
    await expect(plan).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("curator-run")).toHaveCount(0);
    /* Edited, the ask is no longer the one handed off: the pick lets go
     * and the guess is the page's again (66a's review, kept in 66c). */
    const prompt = page.getByLabel("What should the curator do?", {
      exact: true,
    });
    await expectHydrated(prompt);
    await prompt.fill("tag my soups as winter");
    await expect(plan).toHaveAttribute("aria-pressed", "false");
  });

  test("a few new dishes with wishes, and an ask typed over", async ({
    page,
  }) => {
    await openSuggest(page);
    await what(page, "A few new dishes").click();
    await expect(ask(page)).toHaveValue(
      "Find 3 new recipes I don't already have",
    );
    await page.getByLabel("Weeknight").check();
    const field = page.getByTestId("suggest-wish-field");
    await field.fill("white beans");
    await field.press("Enter");
    await field.fill("smoked paprika");
    await page.getByRole("button", { name: "Add wish" }).click();
    /* Added as musts; the toggle makes one nice to have. */
    await page.getByRole("button", { name: "Must for smoked paprika" }).click();
    await expect(
      page.getByRole("button", { name: "Must for smoked paprika" }),
    ).toHaveAttribute("aria-pressed", "false");
    await expect(ask(page)).toHaveValue(
      "Find 3 new weeknight recipes I don't already have, made with white beans, maybe with smoked paprika",
    );
    await expect(page.getByTestId("suggest-intent")).toHaveText(
      "Runs as: Find new recipes online",
    );
    /* A must the curator won't hold says so, and goes when removed. */
    await field.fill("a sauce that's creamy");
    await field.press("Enter");
    await expect(page.getByTestId("suggest-wish-nice")).toHaveCount(1);
    await expect(page.getByTestId("suggest-wish-nice")).toContainText(
      "read as nice to have",
    );
    await page
      .getByRole("button", { name: "Remove a sauce that's creamy" })
      .click();
    await expect(page.getByTestId("suggest-wish-nice")).toHaveCount(0);

    /* Typed over: the choices stop rewriting it, until taken up again. */
    await ask(page).fill("Find 2 bean soups I don't already have");
    await page.getByLabel("Weeknight").uncheck();
    await expect(ask(page)).toHaveValue(
      "Find 2 bean soups I don't already have",
    );
    await expect(page.getByTestId("suggest-go")).toHaveAttribute(
      "href",
      "/curator?prompt=Find%202%20bean%20soups%20I%20don't%20already%20have&intent=online",
    );
    await expect(page.getByTestId("suggest-paused")).toContainText(
      "The choices above are paused",
    );
    await expect(page.getByTestId("suggest-choices")).toHaveAttribute(
      "data-paused",
      "true",
    );
    await page.getByRole("button", { name: "Use my choices again" }).click();
    await expect(ask(page)).toHaveValue(
      "Find 3 new recipes I don't already have, made with white beans, maybe with smoked paprika",
    );
    /* The typed text is set aside, not lost. */
    await page.getByRole("button", { name: "Back to my text" }).click();
    await expect(ask(page)).toHaveValue(
      "Find 2 bean soups I don't already have",
    );
    await page.getByRole("button", { name: "Use my choices again" }).click();

    /* Tonight: what's on hand, or else my recipes. */
    await what(page, "Tonight").click();
    await expect(ask(page)).toHaveValue("What can I make for dinner tonight?");
    await page.getByLabel("Use what I have").uncheck();
    await expect(ask(page)).toHaveValue(
      "Which of my recipes would work for dinner tonight?",
    );
    await expect(page.getByTestId("suggest-go")).toHaveAttribute(
      "href",
      /&intent=mine$/,
    );
  });

  for (const mode of ["light", "dark"] as const) {
    test(`has no WCAG2AA violations in ${mode} mode`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: mode });
      await openSuggest(page);
      await expectMode(page, mode);
      await expectNoViolations(page);
      await what(page, "A few new dishes").click();
      await page.getByTestId("suggest-wish-field").fill("kale");
      await page.getByRole("button", { name: "Add wish" }).click();
      await expect(page.getByTestId("suggest-wishes")).toBeVisible();
      await expectNoViolations(page);
    });
  }

  test("the page", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openSuggest(page);
    await snapshotPage(page, "suggest.png");
  });
});

test.describe("Suggestions @mobile", () => {
  test.beforeEach(async ({ page, request, resetData, createApiToken }) => {
    await resetData("one-recipe");
    await withQuickDinner(request, await createApiToken());
    await useModel(page, true);
  });

  test.afterEach(async ({ page }) => {
    await useModel(page, false);
  });

  test("fits the phone, thumb-sized, and hands off", async ({ page }) => {
    await openSuggest(page);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    /* The builder comes first, the ideas after it. */
    const builder = await page.getByTestId("suggest-builder").boundingBox();
    const ideas = await page.getByTestId("suggest-ideas").boundingBox();
    expect(builder && ideas && builder.y < ideas.y).toBe(true);
    for (const target of [
      what(page, "Whole days"),
      page
        .getByTestId("suggest-people")
        .getByRole("button", { name: "More people" }),
      page.getByRole("button", { name: "lots of greens" }),
      page.getByTestId("suggest-go"),
      page.getByTestId("suggest-make"),
    ]) {
      const box = await target.boundingBox();
      expect(box?.height).toBeGreaterThanOrEqual(44);
    }
    await what(page, "Whole days").click();
    await expect(ask(page)).toHaveValue("Plan 5 days for 1");
    await page.getByRole("button", { name: "lots of greens" }).click();
    /* The whole page from the top: an element shot scrolls it under the
     * sticky masthead and the tab bar, which then move between frames. */
    await page.evaluate(() => window.scrollTo(0, 0));
    await snapshotPage(page, "suggest-phone.png");
    await page.getByTestId("suggest-go").click();
    await expect(
      page.getByLabel("What should the curator do?", { exact: true }),
    ).toHaveValue("Plan 5 days for 1, lots of greens", {
      timeout: FIRST_VISIT,
    });
  });
});
