import { test, expect } from "@playwright/test";
import { expectNoViolations } from "../support/a11y";
import { serveBuild } from "./support";

/**
 * The year pages on the public site: none by default (build A), and one for
 * each year, linked from Holidays, once the owner turns them on (build B,
 * `SITE_YEAR_PAGES`; `serve-export.mjs`).
 */
test.describe("The year pages on the public site", () => {
  test.afterEach(() => serveBuild("a"));

  test("aren't there by default", async ({ page, request }) => {
    serveBuild("a");
    const response = await page.goto("/year/2026");
    expect(response?.status()).toBe(404);
    await expect(page.getByTestId("year-lead")).toHaveCount(0);
    await page.goto("/holidays");
    await expect(
      page.getByRole("heading", { level: 1, name: "Holidays" }),
    ).toBeVisible();
    await expect(page.getByTestId("year-look-back")).toHaveCount(0);
    expect(await (await request.get("/sitemap.xml")).text()).not.toContain(
      "/year/",
    );
  });

  test("are there once turned on", async ({ page, request }) => {
    serveBuild("b");
    expect(await (await request.get("/sitemap.xml")).text()).toContain(
      "/year/2026<",
    );
    await page.goto("/holidays");
    await page.getByTestId("year-look-back").click();
    await expect(page).toHaveURL(/\/year\/2026$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "2026 in the kitchen" }),
    ).toBeVisible();
    await expect(page.getByTestId("year-lead")).toContainText(
      "recipes joined the book",
    );
    await expectNoViolations(page);
  });
});
