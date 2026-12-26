import { test, expect } from "../support/test";
import { fillSignInForm, markdownEditorReady } from "../support/helpers";
import { expectHydrated } from "../support/hydration";

/*
 * 52b: renaming a recipe from the edit page rewrites the links to it in the
 * same save, and the page it lands on says which recipes it touched.
 * `linked-recipes`: Creme Fraiche and Yogurt Potato Bread each link
 * `/recipe/kefir` from an ingredient line. Kefir goes on the shopping list
 * first, so the form's save repoints its items too (Db4, the form's
 * `onRename`).
 */
test.describe("Renaming a recipe rewrites the links to it (52b)", () => {
  test.beforeEach(async ({ resetData }) => {
    await resetData("linked-recipes");
  });

  test("the save names the recipes whose links moved, and they now resolve", async ({
    page,
    baseURL,
  }) => {
    await page.goto("/recipe/kefir/edit");
    await fillSignInForm(page);
    const added = await page.request.post("/api/shopping", {
      data: { recipe: "kefir" },
    });
    expect(added.ok()).toBe(true);
    await markdownEditorReady(page, "description");
    await expectHydrated(
      page.getByRole("button", { name: "Save", exact: true }),
    );
    await expect(page.getByLabel("Page address")).toBeVisible();
    await page.getByLabel("Page address").clear();
    await page.getByLabel("Page address").fill("milk-kefir");
    await page.getByRole("button", { name: "Save", exact: true }).click();

    /* The save writes several recipes and the lists; dev compiles the page too. */
    await expect(page).toHaveURL(
      new RegExp(`^${baseURL}/recipe/milk-kefir\\?renamed=kefir&`),
      { timeout: 20_000 },
    );
    const notice = page.getByTestId("rename-notice");
    await expect(notice).toContainText("Renamed from kefir.");
    await expect(notice).toContainText("Links to it now point here in");
    await expect(
      notice.getByRole("link", { name: "Creme Fraiche", exact: true }),
    ).toHaveAttribute("href", "/recipe/creme-fraiche");
    await expect(
      notice.getByRole("link", { name: "Yogurt Potato Bread", exact: true }),
    ).toBeVisible();
    await expect(notice).toContainText(
      /Also updated: \d+ shopping-list items?\./,
    );
    /* The list's items now name the new slug. */
    const { items } = (await (
      await page.request.get("/api/shopping")
    ).json()) as {
      items: { recipe?: string }[];
    };
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((item) => item.recipe === "milk-kefir")).toBe(true);

    /* The linking recipe's line now goes to the renamed page. */
    await notice
      .getByRole("link", { name: "Creme Fraiche", exact: true })
      .click();
    await expect(page).toHaveURL(baseURL + "/recipe/creme-fraiche");
    /* No link to the old page is left; the ingredient line's goes to the new one. */
    await expect(page.locator('main a[href="/recipe/kefir"]')).toHaveCount(0);
    const line = page
      .locator('main a[href="/recipe/milk-kefir"]')
      .filter({ hasText: "kefir" })
      .first();
    await expect(line).toBeVisible();
    /* Markdown links open in a new tab (the component library's `Markdown`). */
    const opened = page.waitForEvent("popup");
    await line.click();
    const linked = await opened;
    await expect(linked).toHaveURL(baseURL + "/recipe/milk-kefir");
    await expect(
      linked.getByRole("heading", { level: 1, name: "Kefir" }),
    ).toBeVisible();
    /* A bare visit says nothing. */
    await expect(linked.getByTestId("rename-notice")).toHaveCount(0);
  });

  /*
   * The former-slug redirects: the old address keeps working. The rename
   * stores `kefir` in the recipe's `formerSlugs`, and `/recipe/kefir`
   * answers a permanent redirect (308) to the new page — its sub-pages and
   * the JSON API's GET too.
   */
  test("the old URL redirects permanently to the renamed recipe", async ({
    page,
    baseURL,
  }) => {
    await page.goto("/recipe/kefir/edit");
    await fillSignInForm(page);
    await markdownEditorReady(page, "description");
    await expectHydrated(
      page.getByRole("button", { name: "Save", exact: true }),
    );
    await page.getByLabel("Page address").clear();
    await page.getByLabel("Page address").fill("milk-kefir");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`^${baseURL}/recipe/milk-kefir`), {
      timeout: 20_000,
    });

    const page308 = await page.request.get("/recipe/kefir?pick=x", {
      maxRedirects: 0,
    });
    expect(page308.status()).toBe(308);
    expect(page308.headers()["location"]).toMatch(
      /\/recipe\/milk-kefir\?pick=x$/,
    );
    const api308 = await page.request.get("/api/recipe/kefir", {
      maxRedirects: 0,
    });
    expect(api308.status()).toBe(308);
    expect(api308.headers()["location"]).toBe("/api/recipe/milk-kefir");
    /*
     * Neither 308 may be cached: a former slug can come back (a rename
     * back, or another recipe taking it), and a cached /a → /b beside the
     * server's /b → /a would loop. The pages are force-dynamic, so Next
     * marks them uncacheable; the API says no-store itself.
     */
    expect(page308.headers()["cache-control"]).toMatch(/no-store|no-cache/);
    expect(api308.headers()["cache-control"]).toBe("no-store");

    await page.goto("/recipe/kefir");
    await expect(page).toHaveURL(baseURL + "/recipe/milk-kefir");
    await expect(
      page.getByRole("heading", { level: 1, name: "Kefir" }),
    ).toBeVisible();
    await page.goto("/recipe/kefir/edit");
    await expect(page).toHaveURL(baseURL + "/recipe/milk-kefir/edit");

    /* A slug no recipe ever had is still a 404. */
    const missing = await page.request.get("/recipe/never-a-recipe", {
      maxRedirects: 0,
    });
    expect(missing.status()).toBe(404);
  });
});
