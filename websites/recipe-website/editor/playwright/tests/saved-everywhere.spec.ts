import type { Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { signIn } from "../support/helpers";
import { expectHydrated } from "../support/hydration";

/*
 * Saved recipes follow the person (docs/saved-everywhere.md): two browser
 * contexts, so nothing passes between them but the editor. What happens when both
 * change at once, or one is away, is `test/savedEverywhere.test.ts`'s.
 */

async function press(page: Page, title: "Bookmark" | "Remove Bookmark") {
  const button = page.getByTitle(title, { exact: true });
  await expectHydrated(button);
  await button.click();
}

const saved = (page: Page, name: string) =>
  page.getByRole("main").getByText(name, { exact: true });

test.beforeEach(async ({ resetData }) => {
  await resetData("two-pages");
});

test("a recipe saved on one device is on the other, and so is taking it out", async ({
  page,
  browser,
}) => {
  test.slow();
  /* Each has saved one before they meet: the first signed out. */
  await page.goto("/recipe/recipe-6");
  await press(page, "Bookmark");
  await expect(page.getByTitle("Remove Bookmark")).toBeVisible();
  await signIn(page);
  await page.goto("/bookmarks");
  await expect(saved(page, "Recipe 6")).toBeVisible();

  const other = await browser.newContext();
  try {
    const second = await other.newPage();
    await second.goto("/recipe/recipe-5");
    await press(second, "Bookmark");
    await expect(second.getByTitle("Remove Bookmark")).toBeVisible();
    await signIn(second);
    await second.goto("/bookmarks");
    await expect(saved(second, "Recipe 6")).toBeVisible();
    await expect(saved(second, "Recipe 5")).toBeVisible();

    await page.goto("/bookmarks");
    await expect(saved(page, "Recipe 5")).toBeVisible();
    await expect(saved(page, "Recipe 6")).toBeVisible();

    await page.goto("/recipe/recipe-6");
    const told = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/saved") &&
        Boolean(response.request().postDataJSON()?.content),
    );
    await press(page, "Remove Bookmark");
    await told;
    await second.goto("/bookmarks");
    await expect(saved(second, "Recipe 6")).toHaveCount(0);
    await expect(saved(second, "Recipe 5")).toBeVisible();

    /* Signing out takes the list along. */
    const signOut = second.getByRole("button", {
      name: "Sign Out",
      exact: true,
    });
    await expectHydrated(signOut);
    await signOut.click();
    await expect(
      second.getByRole("button", { name: "Sign In", exact: true }),
    ).toBeVisible();
    await second.goto("/bookmarks");
    await expect(second.getByText("Nothing saved yet")).toBeVisible();
  } finally {
    await other.close();
  }
});
