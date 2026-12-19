import { test, expect, type Page } from "../support/test";
import { expectHydrated } from "../support/hydration";

/*
 * The bookmark button is a client control on a server-rendered page: a
 * click before it hydrates is lost (40f), so each press waits for React.
 */
async function press(page: Page, title: "Bookmark" | "Remove Bookmark") {
  const button = page.getByTitle(title, { exact: true });
  await expectHydrated(button);
  await button.click();
}

test.describe("Bookmarks", () => {
  test.beforeEach(async ({ page, resetData }) => {
    await resetData("two-pages");
    await page.goto("/");
    await page.evaluate(() => {
      localStorage.removeItem("recipe_bookmarks");
    });
  });

  test.describe("Bookmarks Page", () => {
    test("should show empty state when no bookmarks exist", async ({
      page,
    }) => {
      await page.goto("/bookmarks");

      await expect(
        page.getByRole("heading", { name: "Saved", exact: true }),
      ).toBeVisible();
      await expect(page.getByText("Nothing saved yet")).toBeVisible();
      await expect(
        page.getByRole("link", { name: "Browse recipes", exact: true }),
      ).toHaveAttribute("href", "/recipes");
    });

    test("should navigate to recipes from empty state", async ({ page }) => {
      await page.goto("/bookmarks");

      await page
        .getByRole("link", { name: "Browse recipes", exact: true })
        .click();
      await expect(page).toHaveURL(/\/recipes$/);
    });
  });

  test.describe("Bookmarking from Recipe Detail", () => {
    test("should bookmark a recipe", async ({ page }) => {
      await page.goto("/recipe/recipe-6");

      await expect(
        page.getByRole("heading", { level: 1, name: "Recipe 6" }),
      ).toBeVisible();

      await expect(page.getByTitle("Bookmark", { exact: true })).toBeVisible();
      await expect(page.getByTitle("Remove Bookmark")).toHaveCount(0);

      await press(page, "Bookmark");

      await expect(page.getByTitle("Remove Bookmark")).toBeVisible();
      await expect(page.getByTitle("Bookmark", { exact: true })).toHaveCount(0);
    });

    test("should remove a bookmark", async ({ page }) => {
      await page.goto("/recipe/recipe-6");

      await press(page, "Bookmark");
      await expect(page.getByTitle("Remove Bookmark")).toBeVisible();

      await press(page, "Remove Bookmark");

      await expect(page.getByTitle("Bookmark", { exact: true })).toBeVisible();
      await expect(page.getByTitle("Remove Bookmark")).toHaveCount(0);
    });

    test("should persist bookmark after page reload", async ({ page }) => {
      await page.goto("/recipe/recipe-6");

      await press(page, "Bookmark");
      await expect(page.getByTitle("Remove Bookmark")).toBeVisible();

      await page.reload();

      await expect(page.getByTitle("Remove Bookmark")).toBeVisible();
    });

    test("should persist bookmark when navigating between recipes", async ({
      page,
    }) => {
      await page.goto("/recipe/recipe-6");

      await press(page, "Bookmark");
      await expect(page.getByTitle("Remove Bookmark")).toBeVisible();

      await page.goto("/recipe/recipe-5");
      await expect(
        page.getByRole("heading", { level: 1, name: "Recipe 5" }),
      ).toBeVisible();

      await expect(page.getByTitle("Bookmark", { exact: true })).toBeVisible();

      await page.goto("/recipe/recipe-6");

      await expect(page.getByTitle("Remove Bookmark")).toBeVisible();
    });
  });

  test.describe("Bookmarks Page with Bookmarked Recipes", () => {
    test("should display bookmarked recipes", async ({ page }) => {
      await page.goto("/recipe/recipe-6");
      await press(page, "Bookmark");
      await expect(page.getByTitle("Remove Bookmark")).toBeVisible();

      await page.goto("/bookmarks");

      await expect(
        page.getByRole("heading", { name: "Saved", exact: true }),
      ).toBeVisible();
      await expect(page.getByText("Recipe 6", { exact: true })).toBeVisible();
      await expect(page.getByText("Nothing saved yet")).toHaveCount(0);
    });

    test("should display multiple bookmarked recipes", async ({ page }) => {
      await page.goto("/recipe/recipe-6");
      await press(page, "Bookmark");
      await expect(page.getByTitle("Remove Bookmark")).toBeVisible();

      await page.goto("/recipe/recipe-3");
      await press(page, "Bookmark");
      await expect(page.getByTitle("Remove Bookmark")).toBeVisible();

      await page.goto("/bookmarks");

      await expect(
        page.getByRole("heading", { name: "Saved", exact: true }),
      ).toBeVisible();
      await expect(page.getByText("Recipe 6", { exact: true })).toBeVisible();
      await expect(page.getByText("Recipe 3", { exact: true })).toBeVisible();
    });

    test("should navigate to recipe detail from bookmarks page", async ({
      page,
    }) => {
      await page.goto("/recipe/recipe-6");
      await press(page, "Bookmark");
      await expect(page.getByTitle("Remove Bookmark")).toBeVisible();

      await page.goto("/bookmarks");
      await page.getByText("Recipe 6", { exact: true }).click();

      await expect(page).toHaveURL(/\/recipe\/recipe-6/);
      await expect(
        page.getByRole("heading", { level: 1, name: "Recipe 6" }),
      ).toBeVisible();
    });

    test("should update bookmarks page when recipe is unbookmarked", async ({
      page,
    }) => {
      await page.goto("/recipe/recipe-6");
      await press(page, "Bookmark");
      await expect(page.getByTitle("Remove Bookmark")).toBeVisible();

      await page.goto("/recipe/recipe-3");
      await press(page, "Bookmark");
      await expect(page.getByTitle("Remove Bookmark")).toBeVisible();

      await page.goto("/bookmarks");
      await expect(page.getByText("Recipe 6", { exact: true })).toBeVisible();
      await expect(page.getByText("Recipe 3", { exact: true })).toBeVisible();

      await page.goto("/recipe/recipe-6");
      await press(page, "Remove Bookmark");
      await expect(page.getByTitle("Bookmark", { exact: true })).toBeVisible();

      await page.goto("/bookmarks");
      await expect(page.getByText("Recipe 3", { exact: true })).toBeVisible();
      await expect(page.getByText("Recipe 6", { exact: true })).toHaveCount(0);
    });

    test("should show empty state after removing all bookmarks", async ({
      page,
    }) => {
      await page.goto("/recipe/recipe-6");
      await press(page, "Bookmark");
      await expect(page.getByTitle("Remove Bookmark")).toBeVisible();

      await page.goto("/bookmarks");
      await expect(page.getByText("Recipe 6", { exact: true })).toBeVisible();

      await page.goto("/recipe/recipe-6");
      await press(page, "Remove Bookmark");
      await expect(page.getByTitle("Bookmark", { exact: true })).toBeVisible();

      await page.goto("/bookmarks");
      await expect(page.getByText("Nothing saved yet")).toBeVisible();
      await expect(page.getByText("Recipe 6", { exact: true })).toHaveCount(0);
    });
  });

  /*
   * 68b (r02): a bookmark is a snapshot in this browser, read against the
   * current recipes on `/bookmarks` — a rename followed by the recipe's
   * date, a deleted recipe marked with Remove rather than shown as it was.
   */
  test.describe("Saved follows the current recipes (68b)", () => {
    test("a renamed recipe is followed, a deleted one marked", async ({
      page,
      request,
      createApiToken,
    }) => {
      const token = await createApiToken();
      const headers = { authorization: `Bearer ${token}` };
      for (const name of ["Saved Naan", "Saved Soup"]) {
        const created = await request.post("/api/recipes", {
          headers,
          data: { name },
        });
        expect(created.status()).toBe(201);
      }
      for (const slug of ["saved-naan", "saved-soup"]) {
        await page.goto(`/recipe/${slug}`);
        await press(page, "Bookmark");
        await expect(page.getByTitle("Remove Bookmark")).toBeVisible();
      }

      /* Seen current once, each with a date of its own: what a rename is
       * followed from (68b review: dates are no identity in the real
       * content, so a bookmark not yet seen never follows one). */
      const stored = () =>
        page.evaluate(
          () =>
            JSON.parse(localStorage.getItem("recipe_bookmarks") ?? "[]") as {
              slug: string;
              dateShared?: boolean;
            }[],
        );
      await page.goto("/bookmarks");
      await expect
        .poll(async () =>
          (await stored()).map((entry) => [entry.slug, entry.dateShared]),
        )
        .toEqual([
          ["saved-naan", false],
          ["saved-soup", false],
        ]);

      const renamed = await request.put("/api/recipe/saved-naan", {
        headers,
        data: { slug: "garlic-naan", name: "Garlic Naan" },
      });
      expect(renamed.status()).toBe(200);
      const deleted = await request.delete("/api/recipe/saved-soup", {
        headers,
      });
      expect(deleted.status()).toBe(200);

      await page.goto("/bookmarks");
      const list = page.getByTestId("recipe-list");
      await expect(
        list.getByRole("link", { name: /Garlic Naan/ }),
      ).toHaveAttribute("href", "/recipe/garlic-naan");
      await expect(list.getByText("Saved Naan", { exact: true })).toHaveCount(
        0,
      );
      const missing = page.getByTestId("bookmark-missing");
      await expect(missing).toHaveCount(1);
      await expect(missing).toContainText("Saved Soup");
      await expect(missing).toContainText("No longer in your recipes");
      /* Its page is gone: the card links nowhere. */
      await expect(missing.getByRole("link")).toHaveCount(0);

      /* The new slug is what is stored: the button there says saved. */
      const slugs = async () => (await stored()).map((entry) => entry.slug);
      await expect.poll(slugs).toEqual(["garlic-naan", "saved-soup"]);

      await missing.getByRole("button", { name: "Remove Saved Soup" }).click();
      await expect(missing).toHaveCount(0);
      /* Focus goes to the card left, not to the document. */
      await expect(
        list.getByRole("link", { name: /Garlic Naan/ }),
      ).toBeFocused();
      await expect(
        list.getByText("Garlic Naan", { exact: true }),
      ).toBeVisible();
      await expect.poll(slugs).toEqual(["garlic-naan"]);

      await page.goto("/recipe/garlic-naan");
      await expect(page.getByTitle("Remove Bookmark")).toBeVisible();
    });
  });

  test.describe("Bookmark Button on Recipe Lists", () => {
    test("should show bookmark button on hover in recipe list", async ({
      page,
    }) => {
      /* `/recipes`: the homepage's New this week is a compact list with no
       * bookmark button since 42f. */
      await page.goto("/recipes");

      await expect(
        page
          .getByText("Recipe 6", { exact: true })
          .locator("xpath=ancestor::li[1]")
          .getByTitle("Bookmark", { exact: true }),
      ).toBeAttached();
    });
  });

  test.describe("Header Navigation", () => {
    test("should have the Saved link in header", async ({ page }) => {
      await page.goto("/");

      // Scope to the banner: "Saved" also appears in the footer's Browse
      // column, so an unscoped query would match two links. The label moved
      // from "Bookmarks" in the usability pass (U2); the URL did not.
      await expect(
        page.getByRole("banner").getByRole("link", { name: "Saved" }),
      ).toHaveAttribute("href", "/bookmarks");
    });

    test("should navigate to bookmarks page from header", async ({ page }) => {
      await page.goto("/");

      await page
        .getByRole("banner")
        .getByRole("link", { name: "Saved" })
        .click();

      await expect(page).toHaveURL(/\/bookmarks/);
      await expect(
        page.getByRole("heading", { name: "Saved", exact: true }),
      ).toBeVisible();
    });
  });
});
