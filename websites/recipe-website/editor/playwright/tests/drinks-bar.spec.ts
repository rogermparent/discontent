import type { Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { signIn } from "../support/helpers";
import { expectNoViolations } from "../support/a11y";
import { expectHydrated } from "../support/hydration";

/** Axe with the chrome released, as `drinks-round.spec` does (41f's Tf2): the
 * pinned tab bar covers whatever straddles the fold. */
async function expectAccessible(page: Page) {
  await page.evaluate(() => {
    document.documentElement.dataset.stickyChrome = "off";
  });
  await expectNoViolations(page);
}

/*
 * `/drinks/bar`: guests order from their own phones and the host calls them
 * ready, over `drinks-bar`. The guest is a browser of its own, talking to the
 * bar's own server and not to the editor's.
 */
test.describe("The bar at home", () => {
  test.beforeEach(async ({ resetData }) => {
    await resetData("drinks-bar");
  });

  test("is the signed-in host's", async ({ page, request }) => {
    await page.goto("/drinks/bar");
    await expect(page).toHaveURL(/\/login/);
    expect((await request.get("/api/bar")).status()).toBe(401);
  });

  test("a guest orders, the host calls it ready, and the guest hears", async ({
    page,
    browser,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await signIn(page);
    /* Left open by a run before this one. */
    await page.request.post("/api/bar", { data: { action: "close" } });
    await page.goto("/drinks/menu");
    const find = page.getByLabel("Find a drink");
    await expectHydrated(find);
    await find.fill("vodka sour");
    await page.getByRole("button", { name: "Add Vodka Sour" }).click();
    await page.getByLabel("Title", { exact: true }).fill("Friday");

    await page.goto("/drinks");
    await page.getByRole("link", { name: "Take orders" }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Take orders at the bar" }),
    ).toBeVisible();
    await expect(page.getByText("Vodka Sour")).toBeVisible();
    await expectAccessible(page);
    await page.getByRole("button", { name: "Open the bar" }).click();
    await expect(
      page.getByRole("img", { name: "QR code to order at the bar" }),
    ).toBeVisible();
    const code = await page
      .getByTestId("bar-code")
      .getByRole("link", { name: /^http:/ })
      .getAttribute("href");

    const phone = await browser.newContext({
      viewport: { width: 393, height: 852 },
    });
    const guest = await phone.newPage();
    await guest.goto(code!);
    await expect(
      guest.getByRole("heading", { level: 1, name: "Friday" }),
    ).toBeVisible();
    await expect(guest.getByRole("link")).toHaveCount(0);
    await guest
      .getByRole("button", { name: "I’d like this: Vodka Sour" })
      .click();
    await guest.getByRole("button", { name: "One more Vodka Sour" }).click();
    await guest.getByRole("button", { name: "Order my 2 drinks" }).click();
    await guest.getByLabel("Your name, if you like").fill("Sam");
    await guest.getByRole("button", { name: "Send it to the bar" }).click();
    await expect(guest.getByRole("list", { name: "Your orders" })).toHaveText(
      "You’re next2 × Vodka Sour",
    );
    await expect(guest.getByRole("heading", { name: "Friday" })).toBeVisible();
    await expectNoViolations(guest);

    await expect(
      page.getByRole("heading", { level: 1, name: "1 order to make" }),
    ).toBeVisible();
    const order = page.getByTestId("bar-order");
    await expect(order).toContainText("2 × Vodka Sour");
    await expect(order).toContainText("Sam, just now");
    await expectAccessible(page);
    await order.getByRole("button", { name: /^Ready/ }).click();
    await expect(
      page.getByRole("region", { name: "Called ready" }),
    ).toContainText("2 × Vodka Sour");
    await expect(
      guest.getByRole("list", { name: "Your orders" }),
    ).toContainText("Ready! Come and get it");
    await expectNoViolations(guest);

    /* What the code opens is the menu, and none of the editor. */
    const { origin } = new URL(code!);
    for (const path of ["/", "/recipe/vodka-sour", "/api/bar"]) {
      expect((await guest.request.get(origin + path)).status()).toBe(404);
    }

    await page.getByRole("button", { name: "Close the bar" }).click();
    await page.getByRole("button", { name: "Close it" }).click();
    await expect(
      page.getByRole("button", { name: "Open the bar" }),
    ).toBeVisible();
    await expect(guest.request.get(code!)).rejects.toThrow();
    await phone.close();
  });
});
