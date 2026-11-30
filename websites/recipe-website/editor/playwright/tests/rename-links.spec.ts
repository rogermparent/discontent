import { test, expect } from "../support/test";
import { fillSignInForm, markdownEditorReady } from "../support/helpers";
import { expectHydrated } from "../support/hydration";

/*
 * 52b: renaming a recipe from the edit page rewrites the links to it in the
 * same save, and the page it lands on says which recipes it touched.
 * `linked-recipes`: Creme Fraiche and Yogurt Potato Bread each link
 * `/recipe/kefir` from an ingredient line.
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
    await markdownEditorReady(page, "description");
    await expectHydrated(
      page.getByRole("button", { name: "Save", exact: true }),
    );
    await expect(page.getByLabel("Slug")).toBeVisible();
    await page.getByLabel("Slug").clear();
    await page.getByLabel("Slug").fill("milk-kefir");
    await page.getByRole("button", { name: "Save", exact: true }).click();

    await expect(page).toHaveURL(
      new RegExp(`^${baseURL}/recipe/milk-kefir\\?renamed=kefir&`),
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
    await line.click();
    await expect(page).toHaveURL(baseURL + "/recipe/milk-kefir");
    await expect(
      page.getByRole("heading", { level: 1, name: "Kefir" }),
    ).toBeVisible();
    /* A bare visit says nothing. */
    await expect(page.getByTestId("rename-notice")).toHaveCount(0);
  });
});
