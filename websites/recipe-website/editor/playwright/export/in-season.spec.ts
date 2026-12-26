import { test, expect } from "@playwright/test";
import { expectNoViolations } from "../support/a11y";
import { serveBuild } from "./support";

/**
 * `/in-season` on the public site: static, so the month is the reader's own
 * and not the build's; build B is given another region
 * (`SITE_PRODUCE_REGION`; `serve-export.mjs`).
 */
test.describe("In season on the public site", () => {
  test.afterEach(() => serveBuild("a"));

  test("is for the reader's month", async ({ page, request }) => {
    serveBuild("a");
    await page.clock.setFixedTime(new Date(2026, 6, 10, 12));
    await page.goto("/");
    await page
      .getByRole("contentinfo")
      .getByRole("link", { name: "In season" })
      .click();
    await expect(page).toHaveURL(/\/in-season$/);
    await expect(
      page.getByRole("heading", { name: /^In season in/ }),
    ).toHaveText("In season in July");
    await expect(page.getByTestId("in-season-region")).toHaveText(
      "New England",
    );
    await expect(page.getByRole("link", { name: "Change region" })).toHaveCount(
      0,
    );
    await expectNoViolations(page);
    expect(await (await request.get("/sitemap.xml")).text()).toContain(
      "/in-season<",
    );
  });

  test("goes by the region the Build was given", async ({ page }) => {
    serveBuild("b");
    await page.goto("/in-season");
    await expect(page.getByTestId("in-season-region")).toHaveText(
      "Pacific Northwest",
    );
  });
});
