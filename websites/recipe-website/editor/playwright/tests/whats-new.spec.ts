import type { Page } from "@playwright/test";
import { expectNoViolations } from "../support/a11y";
import { signIn } from "../support/helpers";
import { test, expect } from "../support/test";

/*
 * What changed, told once after an update (docs/whats-new.md). The lines are
 * this build's own (`whats-new/`, and main's titles where there is history),
 * so none is named here. An update is played by taking the newest off what
 * the device was told, and a reload.
 */
const KEY = "app-state:v1:news-seen:";

const notice = (page: Page) => page.getByTestId("whats-new");
const lines = (page: Page) => notice(page).getByTestId("whats-new-line");

const seen = (page: Page) =>
  page.evaluate((key) => {
    const entry = JSON.parse(localStorage.getItem(key) ?? "null") as {
      value: { seen: string[] };
    } | null;
    return entry?.value.seen ?? [];
  }, KEY);

/** This device as it was before the newest `count` changes. */
async function beforeLast(page: Page, count: number) {
  await expect
    .poll(async () => (await seen(page)).length)
    .toBeGreaterThan(count);
  await page.evaluate(
    ([key, skip]) => {
      const entry = JSON.parse(localStorage.getItem(key)!);
      entry.value.seen = entry.value.seen.slice(skip);
      entry.value.at = Date.now() - 2 * 24 * 60 * 60_000;
      localStorage.setItem(key, JSON.stringify(entry));
    },
    [KEY, count] as const,
  );
}

test.describe("What's new", () => {
  test.beforeEach(async ({ page, resetData }) => {
    await resetData("three-recipes");
    await page.goto("/");
    await signIn(page);
    await page.goto("/");
  });

  test("a new device is told nothing; Settings has the list", async ({
    page,
  }) => {
    await expect.poll(async () => (await seen(page)).length).toBeGreaterThan(0);
    await expect(notice(page)).toHaveCount(0);

    await page.goto("/settings");
    await page
      .getByRole("complementary", { name: "Settings" })
      .getByRole("link", { name: "What’s new" })
      .click();
    await expect(page).toHaveURL(/\/settings\/whats-new$/);
    await expect(
      page.getByTestId("whats-new-list").getByTestId("whats-new-line"),
    ).toHaveCount((await seen(page)).length);
  });

  test("two lines after an update, the rest a tap away, and Got it ends it", async ({
    page,
  }) => {
    await beforeLast(page, 5);
    await page.reload();
    await expect(notice(page).getByRole("heading")).toHaveText(/^New since /);
    await expect(lines(page)).toHaveCount(2);
    await expectNoViolations(page);

    await notice(page).getByRole("button", { name: "3 more" }).click();
    await expect(lines(page)).toHaveCount(5);

    await notice(page).getByRole("button", { name: "Got it" }).click();
    await expect(notice(page)).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole("banner")).toBeVisible();
    await page.waitForTimeout(500);
    await expect(notice(page)).toHaveCount(0);
  });

  test("covers nothing, and fits a phone @mobile", async ({ page }) => {
    await beforeLast(page, 3);
    await page.reload();
    await expect(notice(page)).toBeVisible();
    const box = (await notice(page).boundingBox())!;
    const main = (await page.getByRole("main").boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(main.y + 1);
    expect(box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  });

  test("waits while a recipe is open or being cooked", async ({
    page,
    createApiToken,
  }) => {
    const made = await page.request.post("/api/recipes", {
      headers: { authorization: `Bearer ${await createApiToken()}` },
      data: {
        name: "Pan Gravy",
        slug: "news-pan-gravy",
        ingredients: ["2 cups stock"],
        instructions: [{ text: "Pour the stock in." }, { text: "Strain it." }],
      },
    });
    expect(made.status()).toBe(201);
    await beforeLast(page, 2);
    await page.goto("/recipe/news-pan-gravy?cook=1");
    await expect(
      page.getByRole("dialog", { name: /^Cook view/ }),
    ).toBeVisible();
    await expect(notice(page)).toHaveCount(0);

    /* On the go: not at home either. */
    await page.goto("/");
    const strip = page.getByTestId("cooking-strip");
    await expect(strip).toBeVisible();
    await expect(notice(page)).toHaveCount(0);

    /* Done cooking: with the next page, not into this one. */
    await strip.getByRole("button", { name: /^Done cooking/ }).click();
    await expect(strip).toHaveCount(0);
    await expect(notice(page)).toHaveCount(0);
    await page.goto("/recipes");
    await expect(lines(page)).toHaveCount(2);
  });
});
