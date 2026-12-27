import { test, expect, type Page } from "../support/test";
import { expectHydrated } from "../support/hydration";
import { fillSignInForm, palette } from "../support/helpers";
import { expectPageFits } from "../support/pageWidth";

/*
 * One width for every page and pop-up (Roger, 2026-12-22): going from the
 * homepage to `/shopping` opened zoomed in, and opening the search moved the
 * page sideways.
 */

async function signInAt(page: Page, path: string) {
  await page.goto(path);
  await fillSignInForm(page);
  await expect(page).not.toHaveURL(/\/login/);
}

/** Where the masthead and the page's content sit, to the pixel. */
const place = (page: Page) =>
  page.evaluate(() =>
    ["header > div", "main"].map((selector) => {
      const box = document.querySelector(selector)!.getBoundingClientRect();
      return [Math.round(box.left), Math.round(box.width)];
    }),
  );

const PAGES = {
  reading: [
    "/",
    "/recipes",
    "/recipe/onion-soup",
    "/search",
    "/search?q=onion",
    "/tags",
    "/drinks",
    "/holidays",
    "/in-season",
    "/make",
    "/bookmarks",
    "/featured-recipes",
  ],
  editing: [
    "/recipe/onion-soup/edit",
    "/recipe/onion-soup/copy",
    "/new-recipe",
    "/import/batch",
    "/books",
    "/group/new",
    "/group/week-of-oct-19/edit",
    "/featured-recipe/new",
    "/tags/new",
    "/menus",
    "/pages",
    "/pages/new",
  ],
  planning: [
    "/groups",
    "/group/week-of-oct-19",
    "/shopping",
    "/jobs",
    "/duplicates",
  ],
  settings: [
    "/git",
    "/export",
    "/settings",
    "/settings/account",
    "/settings/account/password",
    "/settings/bottom-bar",
    "/settings/conversions",
    "/settings/maintenance",
    "/settings/my-days",
    "/settings/notifications",
    "/settings/people",
    "/settings/theme",
    "/settings/tools",
    "/settings/whats-new",
  ],
};

test.describe("Page width on a phone @mobile", () => {
  /* In four tests, so none runs long; every too-wide page is reported. */
  for (const [area, paths] of Object.entries(PAGES)) {
    test(`${area}: every page is as wide as the screen`, async ({
      page,
      resetData,
    }) => {
      test.slow();
      await resetData("shopping");
      await signInAt(page, "/shopping");
      for (const path of paths) {
        await test.step(path, async () => {
          await page.goto(path);
          await expect(page.getByRole("banner")).toBeVisible();
          await page
            .waitForLoadState("networkidle", { timeout: 3_000 })
            .catch(() => undefined);
          await expectPageFits(page, path);
        });
      }
    });
  }

  test("a shopping list with many aisles keeps the homepage's width", async ({
    page,
    resetData,
    initializeContentGit,
  }) => {
    await resetData("shopping");
    await initializeContentGit();
    await signInAt(page, "/shopping");
    const added = await page.request.post("/api/shopping", {
      data: {
        items: [
          "1 onion",
          "1 lb chicken thighs",
          "1 loaf sandwich bread",
          "1 cup milk",
          "1 cup all-purpose flour",
          "1 tsp ground cumin",
          "1 bag frozen peas",
          "1 bottle white wine",
          "1 can black beans",
        ],
      },
    });
    expect(added.ok()).toBe(true);
    await page.goto("/");
    await expectPageFits(page, "the homepage");
    const home = await place(page);

    await page.goto("/shopping");
    const rail = page.getByTestId("shopping-rail").locator("> div");
    await expect(rail).toBeVisible();
    await expectPageFits(page, "/shopping");
    /* The rail is what scrolls: longer than the screen, inside it. */
    expect(
      await rail.evaluate((each) => each.scrollWidth - each.clientWidth),
    ).toBeGreaterThan(100);
    expect((await place(page))[0]).toEqual(home[0]);
  });

  test("the search opens in place, and the page stays put", async ({
    page,
    resetData,
  }) => {
    await resetData("shopping");
    await signInAt(page, "/shopping");
    const trigger = page
      .getByRole("banner")
      .getByRole("button", { name: /^Search/ });
    await expectHydrated(trigger);
    await expectStill(page, () => trigger.click());
  });

  test("the recipe picker opens in place, and fits", async ({
    page,
    resetData,
  }) => {
    await resetData("shopping");
    await signInAt(page, "/shopping");
    await page.goto("/featured-recipe/new");
    const trigger = page.getByRole("button", { name: "Select Recipe" });
    await expectHydrated(trigger);
    await expectStill(page, () => trigger.click());
    const picker = page.getByRole("dialog");
    await expect(picker.getByRole("listitem").first()).toBeVisible({
      timeout: 20_000,
    });
    for (const part of [picker, page.getByTestId("recipe-picker-results")]) {
      expect(
        await part.evaluate((each) => each.scrollWidth - each.clientWidth),
      ).toBeLessThanOrEqual(0);
    }
    await expectPageFits(page, "the page under the picker");
  });
});

/** Open a dialog: it never leaves the centre, and the page never moves. */
async function expectStill(page: Page, open: () => Promise<void>) {
  const before = await place(page);
  /* The dialog's centre, each frame from the first it is there. */
  await page.evaluate(() => {
    const seen: number[] = [];
    (window as unknown as { dialogCentres: number[] }).dialogCentres = seen;
    const look = () => {
      const dialog = document.querySelector('[role="dialog"]');
      if (dialog) {
        const box = dialog.getBoundingClientRect();
        seen.push(box.left + box.width / 2);
      }
      if (seen.length < 30) requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  await open();
  await expect(page.getByRole("dialog")).toBeVisible();
  const centres = () =>
    page.evaluate(
      () => (window as unknown as { dialogCentres: number[] }).dialogCentres,
    );
  await expect.poll(async () => (await centres()).length).toBe(30);
  const seen = await centres();
  expect(Math.max(...seen) - Math.min(...seen)).toBeLessThan(2);
  expect(await place(page)).toEqual(before);
}

test("on a desktop with a scrollbar, an open dialog moves nothing", async ({
  page,
  resetData,
}) => {
  await resetData("two-pages");
  await page.goto("/");
  /*
   * Playwright's headless browser draws no scrollbar, so stand in for one:
   * the scroll lock swaps the bar for a margin of its width on the body.
   */
  await page.addStyleTag({
    content: "html body[data-scroll-locked]{margin-right:15px !important}",
  });
  const trigger = page
    .getByRole("banner")
    .getByRole("button", { name: /^Search/ });
  await expectHydrated(trigger);
  await trigger.click();
  /* By name: the first time, "Opening search" is there a moment before it,
   * and locks nothing. */
  await expect(palette(page)).toBeVisible();
  const body = await page.evaluate(() => {
    const box = document.body.getBoundingClientRect();
    return document.documentElement.clientWidth - box.right;
  });
  expect(body).toBe(15);
});
