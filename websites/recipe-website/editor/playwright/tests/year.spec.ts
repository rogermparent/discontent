import { test, expect } from "../support/test";
import { expectMode, expectNoViolations } from "../support/a11y";
import { fillSignInForm } from "../support/helpers";
import { expectHydrated } from "../support/hydration";
import { expectPageFits } from "../support/pageWidth";

/*
 * `/year/<year>`, a look back at one year of the book, against
 * `year-in-kitchen`: three recipes in 2025 and twenty-one in 2026 (two new
 * cuisines and an old one, a new drink and an old one, six made-up sites),
 * and plans for Thanksgiving, Christmas and the New Year's Day after, one
 * with no holiday, and one saved on 2 January for the Christmas before.
 *
 * No screenshot baseline: the assertions read the page's words.
 */

test.describe("The year in the kitchen", () => {
  test.beforeEach(async ({ resetData }) => {
    await resetData("year-in-kitchen");
  });

  test("counts New Year's Eve in the owner's time zone", async ({
    page,
    request,
    createApiToken,
    writeSettings,
  }) => {
    /* 8 pm on 31 December in New York; January already in UTC. */
    const created = await request.post("/api/recipes", {
      headers: { authorization: `Bearer ${await createApiToken()}` },
      data: { name: "Midnight Fondue", date: Date.UTC(2027, 0, 1, 1) },
    });
    expect(created.status()).toBe(201);

    await writeSettings({ timeZone: "UTC" });
    await page.goto("/year/2026");
    await fillSignInForm(page);
    const lead = page.getByTestId("year-lead");
    await expect(lead).toContainText("21 recipes joined the book");

    await page.goto("/settings");
    const card = page.getByTestId("time-zone");
    const field = card.getByLabel("Time zone");
    await expect(field).toHaveValue("UTC");
    const save = card.getByRole("button", { name: "Save time zone" });
    await expectHydrated(save);
    await field.fill("Mars/Olympus");
    await save.click();
    await expect(card.getByRole("status")).toContainText("isn’t a time zone");
    await field.fill("America/New_York");
    await save.click();
    await expect(card.getByRole("status")).toHaveText("Settings saved.");
    await expect(field).toHaveValue("America/New_York");

    await page.goto("/year/2026");
    await expect(lead).toContainText("22 recipes joined the book");
    await expect(
      page.getByTestId("year-months").getByRole("listitem").nth(11),
    ).toContainText("2");
  });

  test("is for whoever is signed in", async ({ page }) => {
    await page.goto("/holidays");
    await expect(
      page.getByRole("heading", { level: 1, name: "Holidays" }),
    ).toBeVisible();
    await expect(page.getByTestId("year-look-back")).toHaveCount(0);

    await page.goto("/year/2026");
    await expect(page).toHaveURL(/\/login\?redirectTo=/);
    await expect(page.getByText("21 recipes")).toHaveCount(0);
    await fillSignInForm(page);
    await expect(page).toHaveURL(/\/year\/2026$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "2026 in the kitchen" }),
    ).toBeVisible();

    await page.goto("/holidays");
    await expect(page.getByTestId("year-look-back")).toHaveAttribute(
      "href",
      "/year",
    );
  });

  test("says what was collected and planned, and no more", async ({ page }) => {
    await page.goto("/year/2026");
    await fillSignInForm(page);

    await expect(page.getByTestId("year-lead")).toHaveText(
      "21 recipes joined the book: 17 dishes and 4 drinks, from 6 sites. " +
        "4 plans were made, including ones for Thanksgiving, Christmas and " +
        "New Year’s Day.",
    );
    await expect(
      page.getByText("collected and planned, not what was cooked"),
    ).toBeVisible();

    const months = page.getByTestId("year-months").getByRole("listitem");
    await expect(months).toHaveCount(12);
    await expect(months.nth(9)).toContainText("October");
    await expect(months.nth(9)).toContainText("8");
    /* September has nothing, so nothing to follow. */
    await expect(months.nth(8).getByRole("link")).toHaveCount(0);

    const sources = page.getByTestId("year-sources").getByRole("listitem");
    await expect(sources).toHaveCount(6);
    await expect(sources.first()).toContainText("The Daily Crumb");
    await expect(sources.first()).toContainText("6");
    await expect(sources.first().getByRole("link")).toHaveAttribute(
      "href",
      "/search?q=source%3Adailycrumb.example",
    );
    await expect(page.getByTestId("year-sources-rest")).toHaveText(
      "1 recipe names no site.",
    );

    /* Mexican was there in 2025; Margarita too. */
    const cuisines = page.getByTestId("year-cuisines").getByRole("listitem");
    await expect(cuisines).toHaveText([/^Thai/, /^American/, /^Italian/]);
    await expect(cuisines.first()).toContainText("First: Green Curry");
    await expect(
      page.getByTestId("year-new-drinks").getByRole("listitem"),
    ).toHaveText([/^Negroni/]);

    /* The plan saved on 2 January was 2025's Christmas. */
    const plans = page.getByTestId("year-plans");
    await expect(plans.getByRole("term")).toHaveText([
      "Thanksgiving",
      "Christmas",
      "New Year’s Day 2027",
      "Other plans",
    ]);
    await expect(plans).not.toContainText("Christmas Leftovers");
    await expect(plans).not.toContainText("Bakes to Repeat");

    const times = page.getByTestId("year-section-times");
    await expect(times.getByRole("listitem")).toHaveText([
      /Longest72 hrThree-Day Brisket/,
      /Quickest10 minTomato Toast/,
    ]);
  });

  test("goes from a month to its photos, and to the year before", async ({
    page,
  }) => {
    await page.goto("/year/2026");
    await fillSignInForm(page);

    await page
      .getByTestId("year-months")
      .getByRole("link", { name: /October/ })
      .click();
    await expect(page).toHaveURL(/#photos-october$/);
    const october = page
      .getByTestId("year-photo-month")
      .filter({ has: page.getByRole("heading", { name: "October" }) });
    await expect(october.getByRole("heading")).toBeInViewport();
    await expect(october).toContainText("6 of 8");
    const photo = october.locator("img").first();
    await expect(photo).toBeVisible();
    await expect
      .poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0);

    await page
      .getByRole("navigation", { name: "Other years" })
      .getByRole("link", { name: "2025" })
      .click();
    await expect(page).toHaveURL(/\/year\/2025$/);
    await expect(page.getByTestId("year-lead")).toContainText(
      "3 recipes joined the book",
    );
    /* No photos that year, so no section for them. */
    await expect(page.getByTestId("year-section-photos")).toHaveCount(0);
  });

  test("answers 404 for a year with nothing in it", async ({ page }) => {
    await page.goto("/year/2026");
    await fillSignInForm(page);
    for (const path of ["/year/2019", "/year/26", "/year/soon"]) {
      const response = await page.goto(path);
      expect(response?.status(), path).toBe(404);
    }
  });

  test("/year opens a year with a page", async ({ page }) => {
    await page.goto("/year");
    await fillSignInForm(page);
    await expect(page).toHaveURL(/\/year\/\d{4}$/);
    await expect(page.getByTestId("year-lead")).toBeVisible();
  });

  test("the public site's switch is off, and saves", async ({ page }) => {
    await page.goto("/export");
    await fillSignInForm(page);
    const card = page.getByTestId("share-year");
    const box = card.getByRole("checkbox", {
      name: "Put the year pages on the public site",
    });
    await expect(box).not.toBeChecked();
    await expectHydrated(box);
    await box.check();
    await card.getByRole("button", { name: "Save", exact: true }).click();
    await expect(card.getByRole("status")).toHaveText("Settings saved.");
    await page.reload();
    await expect(box).toBeChecked();
    /* The switch above it is its own. */
    await expect(
      page.getByTestId("share-inventory").getByRole("checkbox"),
    ).not.toBeChecked();
  });

  test("is found by name in the palette, and never offered", async ({
    page,
  }) => {
    await page.goto("/login?redirectTo=/recipes");
    await fillSignInForm(page);
    await expect(page).toHaveURL(/\/recipes$/);
    await expectHydrated(page.getByRole("button", { name: /search/i }).first());
    await page.keyboard.press("ControlOrMeta+k");
    const palette = page.getByRole("dialog");
    await expect(
      palette.getByRole("option", { name: "Plans", exact: true }),
    ).toBeVisible();
    const row = palette.getByRole("option", {
      name: "Your year in the kitchen",
    });
    await expect(row).toHaveCount(0);
    await palette.getByRole("combobox").fill("looking back");
    await expect(row).toBeVisible();
    await row.click();
    await expect(page).toHaveURL(/\/year\/\d{4}$/);
  });

  for (const mode of ["light", "dark"] as const) {
    test(`has no accessibility violations (${mode})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: mode });
      await page.goto("/year/2026");
      await fillSignInForm(page);
      await expect(page.getByTestId("year-photo-month").last()).toBeVisible();
      await expectMode(page, mode);
      await expectNoViolations(page);
      await page.setViewportSize({ width: 390, height: 844 });
      await expectPageFits(page, "/year/2026");
      /* The pinned tab bar covers whatever straddles the fold, which axe's
       * target-size counts: that rule alone runs with the chrome released. */
      await expectNoViolations(page, { disable: ["target-size"] });
      await page.evaluate(() => {
        document.documentElement.dataset.stickyChrome = "off";
      });
      await expectNoViolations(page, { only: ["target-size"] });
    });
  }
});
