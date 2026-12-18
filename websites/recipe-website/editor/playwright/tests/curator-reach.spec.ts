import { test, expect, type Page } from "../support/test";
import { fillSignInForm, signIn } from "../support/helpers";
import { expectHydrated } from "../support/hydration";
import { expectMode, expectNoViolations } from "../support/a11y";

/*
 * 65f (Roger: "make curator easier to get to since I use it a lot as an
 * entry point", on the editor, mostly from the installed app on a phone):
 * a "Curator" link in the masthead at every width, the phone's included;
 * "Ask the curator" at the top of the homepage, which opens `/curator`
 * with the ask filled in (⌘K's hand-off, `?prompt=`); and the manifest's
 * shortcuts (`pwa-manifest.spec`).
 *
 * The curator's rule stands: signed in, with a model set up (the page is a
 * 404 without one). A test model is on only so it is offered — no model is
 * asked anything: an ask is filled in, never started.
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

async function signedIn(page: Page) {
  await page.goto("/");
  await signIn(page);
  await expect(page.getByRole("button", { name: "Sign Out" })).toBeAttached();
}

const mastheadCurator = (page: Page) =>
  page
    .getByRole("banner")
    .getByRole("link", { name: "Curator", exact: true })
    .filter({ visible: true });

test.describe("The curator within reach (65f)", () => {
  test.beforeEach(async ({ page, resetData }) => {
    await resetData("one-recipe");
    await useModel(page, true);
  });

  test.afterEach(async ({ page }) => {
    await useModel(page, false);
  });

  test("the masthead links it for the owner, marked on its page", async ({
    page,
  }) => {
    /* A guest: no link, as in the footer. */
    await page.goto("/");
    await expect(
      page.getByRole("banner").getByRole("link", { name: "Curator" }),
    ).toHaveCount(0);

    await signedIn(page);
    const link = mastheadCurator(page);
    await expect(link).toHaveCount(1);
    await expect(link).toHaveAttribute("href", "/curator");
    await expect(link).not.toHaveAttribute("aria-current", "page");
    /* On the desktop row it is the row's control height (36 px, as the
     * search field and Appearance), not the phone's 44 px — taller, its
     * edge crowded what scrolls under the sticky masthead (fill-uses'
     * axe target spacing, 65f review). */
    const appearance = page
      .getByRole("banner")
      .getByRole("button", { name: "Appearance" })
      .filter({ visible: true });
    const [mine, theirs, banner] = await Promise.all([
      link.boundingBox(),
      appearance.boundingBox(),
      page.getByRole("banner").boundingBox(),
    ]);
    expect(mine!.height).toBe(theirs!.height);
    expect(mine!.y).toBe(theirs!.y);
    expect(
      banner!.y + banner!.height - (mine!.y + mine!.height),
    ).toBeGreaterThanOrEqual(10);

    await link.click();
    await expect(page).toHaveURL(/\/curator$/, { timeout: FIRST_VISIT });
    await expect(mastheadCurator(page)).toHaveAttribute("aria-current", "page");
  });

  test("a guest sent to sign in comes back to the curator", async ({
    page,
  }) => {
    await page.goto("/curator", { timeout: FIRST_VISIT });
    await expect(page).toHaveURL(/\/login\?redirectTo=%2Fcurator$/);
    await fillSignInForm(page);
    await expect(page).toHaveURL(/\/curator$/, { timeout: FIRST_VISIT });
    await expect(mastheadCurator(page)).toHaveAttribute("aria-current", "page");
  });

  test("no model, no link: the page would be a 404", async ({ page }) => {
    await signedIn(page);
    await useModel(page, false);
    await page.goto("/");
    await expect(
      page.getByRole("banner").getByRole("link", { name: "Curator" }),
    ).toHaveCount(0);
    await expect(page.getByTestId("home-curator")).toHaveCount(0);
  });

  test("the homepage's field opens the curator with the ask filled in", async ({
    page,
  }) => {
    /* A guest's homepage has no field. */
    await page.goto("/");
    await expect(page.getByTestId("home-curator")).toHaveCount(0);

    await signedIn(page);
    const section = page.getByTestId("home-curator");
    await expect(
      section.getByRole("link", { name: "Waiting on you" }),
    ).toHaveAttribute("href", "/curator?show=waiting");

    const field = section.getByRole("textbox", { name: "Ask the curator" });
    await expectHydrated(field);
    await field.fill("find two pork shoulder braises");
    await field.press("Enter");
    await expect(page).toHaveURL(
      /\/curator\?prompt=find(\+|%20)two(\+|%20)pork(\+|%20)shoulder(\+|%20)braises$/,
      { timeout: FIRST_VISIT },
    );
    /* Filled in, not started: the person starts it there. */
    await expect(
      page.getByLabel("What should the curator do?", { exact: true }),
    ).toHaveValue("find two pork shoulder braises", { timeout: FIRST_VISIT });

    /* The button does the same. */
    await page.goto("/");
    const again = page
      .getByTestId("home-curator")
      .getByRole("textbox", { name: "Ask the curator" });
    await expectHydrated(again);
    await again.fill("import https://example.com/stew");
    await page
      .getByTestId("home-curator")
      .getByRole("button", { name: "Open in the curator" })
      .click();
    await expect(
      page.getByLabel("What should the curator do?", { exact: true }),
    ).toHaveValue("import https://example.com/stew", { timeout: FIRST_VISIT });
  });

  /* The field and the masthead link in both modes (the owner's theme). */
  for (const mode of ["light", "dark"] as const) {
    test(`the homepage with them has no WCAG2AA violations in ${mode} mode`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: mode });
      await signedIn(page);
      await expectMode(page, mode);
      await expect(page.getByTestId("home-curator")).toBeVisible();
      await expect(mastheadCurator(page)).toBeVisible();
      await expectNoViolations(page);
    });
  }
});

test.describe("The curator within reach @mobile", () => {
  test.beforeEach(async ({ page, resetData }) => {
    await resetData("one-recipe");
    await useModel(page, true);
  });

  test.afterEach(async ({ page }) => {
    await useModel(page, false);
  });

  test("one tap from the top bar, no menu opened, thumb-sized", async ({
    page,
  }) => {
    await signedIn(page);
    /* The desktop row is hidden; the link is the phone's own. */
    await expect(
      page.getByRole("banner").getByRole("navigation", { name: "Site" }),
    ).toBeHidden();
    const link = mastheadCurator(page);
    await expect(link).toBeVisible();
    const box = await link.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);
    expect(box?.width).toBeGreaterThanOrEqual(44);
    /* The row still fits the phone. */
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);

    await link.click();
    await expect(page).toHaveURL(/\/curator$/, { timeout: FIRST_VISIT });
  });

  /* 65f review: the narrowest phone with a job running and a link waiting
   * — both live chips beside the three icons — still fits: the wordmark
   * gives way, not the row. */
  test("fits 360 px with the live chips showing", async ({ page }) => {
    await page.route("**/api/jobs/live", (route) =>
      route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({ running: 2, queued: 1, needsYou: 1 }),
      }),
    );
    await page.setViewportSize({ width: 360, height: 780 });
    await signedIn(page);
    await expect(
      page.getByTestId("jobs-live-chip").filter({ visible: true }),
    ).toBeVisible();
    await expect(
      page.getByTestId("links-need-you-chip").filter({ visible: true }),
    ).toBeVisible();
    const link = mastheadCurator(page);
    await expect(link).toBeVisible();
    const fit = await page.evaluate(() => {
      const row = document.querySelector("header")!.firstElementChild!;
      return {
        page: document.documentElement.scrollWidth - window.innerWidth,
        row: row.scrollWidth - row.clientWidth,
      };
    });
    expect(fit.page).toBeLessThanOrEqual(0);
    expect(fit.row).toBeLessThanOrEqual(0);
    const box = await link.boundingBox();
    expect(box!.x + box!.width).toBeLessThanOrEqual(360);
    expect(box?.width).toBeGreaterThanOrEqual(44);
  });

  test("the homepage's field fits the phone and hands off", async ({
    page,
  }) => {
    await signedIn(page);
    const section = page.getByTestId("home-curator");
    const field = section.getByRole("textbox", { name: "Ask the curator" });
    await expect(field).toBeVisible();
    const send = section.getByRole("button", { name: "Open in the curator" });
    const box = await send.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);
    const waiting = section.getByRole("link", { name: "Waiting on you" });
    expect((await waiting.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(
      44,
    );

    await expectHydrated(field);
    await field.fill("plan dinners for the week");
    await field.press("Enter");
    await expect(
      page.getByLabel("What should the curator do?", { exact: true }),
    ).toHaveValue("plan dinners for the week", { timeout: FIRST_VISIT });
  });
});
