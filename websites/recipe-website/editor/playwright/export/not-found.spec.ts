import { test, expect } from "@playwright/test";
import { expectNoViolations } from "../support/a11y";

/*
 * The public site's one `404.html`, served for every wrong address: it knows
 * which one only once it runs.
 */
test.describe("A wrong address on the public site", () => {
  test("names what is missing and searches for it, in the site's colours", async ({
    page,
  }) => {
    const complaints: string[] = [];
    page.on("pageerror", (error) => complaints.push(error.message));
    /* The site is dark by default; the suite's browser asks for light. */
    const response = await page.goto("/recipe/onion-soop");
    expect(response?.status()).toBe(404);
    const screen = page.getByTestId("not-found-screen");
    await expect(
      screen.getByRole("heading", { name: "We can’t find that recipe" }),
    ).toBeVisible();
    const field = screen.getByRole("searchbox", { name: "Search recipes" });
    await expect(field).toHaveValue("onion soop");
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    const [painted, wanted] = await page.evaluate(() => {
      const probe = document.createElement("div");
      probe.style.background = "var(--background)";
      document.body.append(probe);
      const colour = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return [getComputedStyle(document.body).backgroundColor, colour];
    });
    expect(painted).toBe(wanted);
    await expectNoViolations(page);
    /* The file and the running page agreed: no hydration error (#418). */
    expect(complaints).toEqual([]);

    await field.fill("onion soup");
    await field.press("Enter");
    await expect(page).toHaveURL(/\/search\?q=onion(\+|%20)soup$/);
    await expect(
      page.getByRole("link", { name: "Onion Soup" }).first(),
    ).toBeVisible();
  });

  test("leads out with no script at all", async ({ browser, baseURL }) => {
    const context = await browser.newContext({
      baseURL,
      javaScriptEnabled: false,
    });
    const page = await context.newPage();
    await page.goto("/recipe/not-a-recipe");
    const screen = page.getByTestId("not-found-screen");
    await expect(
      screen.getByRole("heading", { name: "We can’t find that page" }),
    ).toBeVisible();
    await screen.getByRole("link", { name: "Recipes", exact: true }).click();
    await expect(page).toHaveURL(/\/recipes$/);
    await context.close();
  });
});
