import { test, expect } from "@playwright/test";
import { expectNoViolations } from "../support/a11y";

/*
 * The guests' drinks menu on the public site, as a phone opens it from the
 * code: over `export-pwa`'s two drinks (Lemonade, Simple Syrup) and one the
 * site doesn't have.
 */
const MENU =
  "/menu#t=Friday+night&d=lemonade,simple-syrup,house-punch:House+Punch&a=Beer,+wine";

test.use({ viewport: { width: 393, height: 852 } });

test.describe("The guests' drinks menu", () => {
  test("shows the drinks on the link, and is all a guest's phone gets", async ({
    page,
    context,
  }) => {
    const asked: string[] = [];
    context.on("request", (request) =>
      asked.push(new URL(request.url()).pathname),
    );
    await page.goto(MENU);
    await expect(
      page.getByRole("heading", { level: 1, name: "Friday night" }),
    ).toBeVisible();
    const drinks = page.getByRole("list").first().getByRole("listitem");
    await expect(drinks).toHaveCount(3);
    await expect(drinks.nth(0)).toContainText("Lemonade");
    await expect(drinks.nth(0)).toContainText(
      "Lemon juice, Simple Syrup, sugar",
    );
    await expect(drinks.nth(2)).toContainText("House Punch");
    await expect(drinks.nth(2)).toContainText("Ask what’s in it");
    await expect(page.getByText("Beer, wine")).toBeVisible();

    /* No way to the rest of the site, and none of it on the phone. */
    await expect(page.getByRole("link")).toHaveCount(0);
    expect(asked.filter((path) => path !== "/favicon.ico").sort()).toEqual([
      "/menu",
      "/menu/drink/house-punch.json",
      "/menu/drink/lemonade.json",
      "/menu/drink/simple-syrup.json",
      "/menu/menu.js",
    ]);
    expect(
      await page.evaluate(async () => [
        (await navigator.serviceWorker.getRegistrations()).length,
        (await caches.keys()).length,
      ]),
    ).toEqual([0, 0]);
    await expectNoViolations(page);
  });

  test("a guest's picks go on one screen to show, and Back returns", async ({
    page,
  }) => {
    await page.goto(MENU);
    await page.getByRole("button", { name: "I’d like this: Lemonade" }).click();
    await page.getByRole("button", { name: "One more Lemonade" }).click();
    await page.getByRole("button", { name: "Show my 2 drinks" }).click();
    await expect(page.getByRole("heading", { name: "I’d like" })).toBeFocused();
    await expect(page.getByRole("listitem")).toHaveText("2 ×Lemonade");
    await expectNoViolations(page);
    await page.goBack();
    await expect(
      page.getByRole("heading", { level: 1, name: "Friday night" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Show my 2 drinks" }),
    ).toBeVisible();
  });

  test("only drinks have a file, and any site may ask for one", async ({
    request,
  }) => {
    const lemonade = await request.get("/menu/drink/lemonade.json");
    expect(await lemonade.json()).toEqual({
      name: "Lemonade",
      in: ["lemon juice", "Simple Syrup", "sugar"],
    });
    expect((await request.get("/menu/drink/onion-soup.json")).status()).toBe(
      404,
    );
  });
});
