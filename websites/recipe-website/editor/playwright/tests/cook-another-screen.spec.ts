import type { APIRequestContext, Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { signIn } from "../support/helpers";
import { expectMode, expectNoViolations } from "../support/a11y";

/*
 * Carry on cooking on another screen (docs/cook-another-screen.md): two browser
 * contexts, so nothing passes between them but the editor. What happens when
 * both change at once, or one is away, is `test/cookElsewhere.test.ts`'s.
 */

const TART = {
  name: "Lemon Tart",
  slug: "elsewhere-lemon-tart",
  ingredients: ["2 cups flour", "3 lemons"],
  instructions: [
    { text: "Rub the butter into the flour." },
    { text: "Bake for 40 minutes." },
    { text: "Whisk the lemons in." },
    { text: "Cool it." },
  ],
};

async function writeTart(request: APIRequestContext, token: string) {
  const made = await request.post("/api/recipes", {
    headers: { authorization: `Bearer ${token}` },
    data: TART,
  });
  expect(made.status()).toBe(201);
}

const cookView = (page: Page) =>
  page.getByRole("dialog", { name: `Cook view: ${TART.name}` });
const offer = (page: Page) =>
  page.getByRole("region", { name: "Cooking on another screen" });

test.beforeEach(async ({ resetData, request, createApiToken }) => {
  await resetData("two-pages");
  await writeTart(request, await createApiToken());
});

test("a dish is carried on on another screen, and one Stop is for both", async ({
  page,
  browser,
}) => {
  test.slow();
  await page.goto("/");
  await signIn(page);
  await page.goto(`/recipe/${TART.slug}?scale=2&cook=1`);
  const first = cookView(page);
  await first.getByTestId("cook-done").click();
  await first.getByRole("button", { name: "Start timer: 40 minutes" }).click();
  await expect(first.getByTestId("cook-progress")).toHaveText("Step 2 of 4");

  const other = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  try {
    const second = await other.newPage();
    await second.goto("/");
    await signIn(second);
    const card = offer(second);
    await expect(card).toContainText("Lemon Tart is going on your", {
      timeout: 40_000,
    });
    await expect(card).toContainText("step 2 of 4 · 2× · timer rings at");
    for (const mode of ["light", "dark"] as const) {
      await second.emulateMedia({ colorScheme: mode, reducedMotion: "reduce" });
      await expectMode(second, mode);
      await expectNoViolations(second, {
        include: ["[data-testid=cooking-elsewhere]"],
      });
    }

    await card.getByRole("link", { name: "Carry on here" }).click();
    const view = cookView(second);
    await expect(view.getByTestId("cook-progress")).toHaveText("Step 2 of 4");
    await expect(view.getByLabel("Multiply")).toHaveValue("2");
    await expect(view.getByRole("timer")).toHaveText(/^3\d:\d\d$/);
    await expect(view.getByTestId("also-cooking")).toBeVisible();
    await expect(offer(second)).toHaveCount(0);

    /* On from here: the first screen follows, untouched. */
    await view.getByTestId("cook-done").click();
    await expect(first.getByTestId("cook-progress")).toHaveText("Step 3 of 4", {
      timeout: 40_000,
    });
    await view.getByRole("button", { name: /^Cancel Step 2/ }).click();
    await expect(first.getByRole("timer")).toHaveCount(0, { timeout: 15_000 });
  } finally {
    await other.close();
  }
});
