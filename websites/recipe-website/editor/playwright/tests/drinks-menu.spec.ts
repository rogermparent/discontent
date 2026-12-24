import type { Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { signIn } from "../support/helpers";
import { expectNoViolations } from "../support/a11y";
import { expectHydrated } from "../support/hydration";

/*
 * `/drinks/menu`: the host makes a drinks menu and gets a code guests scan,
 * over `drinks-bar`. The menu itself is the public site's page
 * (`export/menu.spec.ts`); here that site is made up.
 */
const SITE = "https://recipes.example.com";

/** A public site that has these drinks. */
async function publicSite(page: Page, slugs: string[]) {
  await page.route(`${SITE}/menu/drink/*.json`, (route) => {
    const slug = /([^/]+)\.json$/.exec(route.request().url())![1];
    return route.fulfill({
      status: slugs.includes(slug) ? 200 : 404,
      headers: { "access-control-allow-origin": "*" },
      json: slugs.includes(slug) ? { name: slug, in: [] } : null,
    });
  });
}

test.describe("A drinks menu for guests", () => {
  test.beforeEach(async ({ resetData }) => {
    await resetData("drinks-bar");
  });

  test("is the signed-in host's: a reader isn't offered it", async ({
    page,
  }) => {
    await page.goto("/drinks");
    await expect(page.getByTestId("drinks-shelf")).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Make a menu they can scan" }),
    ).toHaveCount(0);
    await page.goto("/drinks/menu");
    await expect(page).toHaveURL(/\/login/);
  });

  test("picks drinks and gives a code for the public site", async ({
    page,
  }) => {
    await publicSite(page, ["vodka-sour"]);
    await page.goto("/");
    await signIn(page);
    await page.goto("/drinks");
    await page.getByRole("link", { name: "Make a menu they can scan" }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Drinks menu for guests" }),
    ).toBeVisible();

    const find = page.getByLabel("Find a drink");
    await expectHydrated(find);
    await find.fill("vodka");
    await page.getByRole("button", { name: "Add Vodka Sour" }).click();
    await find.fill("");
    await page.getByRole("button", { name: "Zero-proof", exact: true }).click();
    await page
      .getByRole("button", { name: "Add Lavender Gnista Tonic" })
      .click();
    await page.getByLabel("Title", { exact: true }).fill("Friday");

    await page
      .getByLabel("Your public site's address")
      .fill("recipes.example.com");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(
      page.getByRole("img", { name: "QR code for Friday" }),
    ).toBeVisible();
    await expect(page.getByTestId("menu-live")).toContainText(
      "Guests will see only the name of Lavender Gnista Tonic",
    );
    await expect(
      page.getByRole("link", { name: "See it as a guest" }),
    ).toHaveAttribute(
      "href",
      `${SITE}/menu#t=Friday&d=vodka-sour,lavender-gnista-tonic:Lavender+Gnista+Tonic`,
    );
    await expectNoViolations(page);

    /* Kept in this browser. */
    await page.reload();
    await expect(
      page.getByRole("list", { name: "On the menu" }).getByRole("listitem"),
    ).toHaveCount(2);

    /* Only the card prints. */
    await page.emulateMedia({ media: "print" });
    await expect(page.getByTestId("menu-card")).toBeVisible();
    await expect(page.getByLabel("Title", { exact: true })).toBeHidden();
  });
});
