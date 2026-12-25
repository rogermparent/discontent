import { test, expect } from "../support/test";
import { fillSignInForm } from "../support/helpers";
import { expectNoViolations } from "../support/a11y";
import { expectHydrated } from "../support/hydration";

/*
 * A shopping list's link (the public site's "Send a link to tick") shared into
 * the installed editor: `/share` opens the page that adds it.
 */
const LINK =
  "https://recipes.example.com/list#t=Cabin&a=Produce&i=4+lemons&i=2+onions&n=2";

test.describe("A shopping list shared into the editor", () => {
  test.beforeEach(async ({ resetData, initializeContentGit }) => {
    await resetData("shopping");
    await initializeContentGit();
  });

  test("is looked over, then added in one commit, through a sign-in", async ({
    page,
    getContentGitLog,
  }) => {
    /* Tall enough not to scroll, as plan-page.spec's own sweep: axe calls a
     * footer link under the pinned bottom bar too small to press. */
    await page.setViewportSize({ width: 390, height: 2400 });
    await page.goto(`/share?title=Cabin&url=${encodeURIComponent(LINK)}`);
    await fillSignInForm(page);
    await expect(page).toHaveURL(/\/shopping\/receive\?add=/);
    await expect(page.getByText("2 lines from “Cabin”.")).toBeVisible();
    const onions = page.getByLabel("2 onions");
    await expectHydrated(onions);
    await onions.uncheck();
    await expectNoViolations(page);
    await page
      .getByRole("button", { name: "Add 1 to the shopping list" })
      .click();
    const said = page.getByTestId("shopping-add-result");
    await expect(said).toContainText("1 item added to the shopping list.");
    expect((await getContentGitLog())[0]).toContain("shopping list");
    await said.getByRole("link", { name: "Open the list" }).click();
    await expect(page.getByTestId("shopping-list")).toContainText("lemons");
  });
});
