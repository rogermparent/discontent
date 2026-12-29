import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { test, expect, type Page } from "../support/test";
import { signIn } from "../support/helpers";
import { expectNoViolations } from "../support/a11y";
import { expectPageFits } from "../support/pageWidth";
import { workerDir } from "../support/workers";

/*
 * "Use first" on `/make` (docs/use-first.md): the saved list's fresh things
 * that have been there longest, against `make-food` (Pancakes use milk,
 * Chicken Fried Rice scallions). The day is the list's own file, written
 * here as an older day than the page could give it.
 */

const FAR = { timeout: 20_000 };
const panel = (page: Page) => page.getByTestId("make-use-first");

const daysAgo = (days: number) =>
  new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

test.describe("Use first @mobile", () => {
  test.beforeEach(async ({ page, resetData }) => {
    await resetData("make-food");
    const shelf = resolve(workerDir("content"), "inventory");
    await mkdir(shelf, { recursive: true });
    await writeFile(
      resolve(shelf, "on-hand.json"),
      JSON.stringify({
        items: ["milk", "scallions", "strawberries", "whisky"],
      }),
    );
    await writeFile(
      resolve(shelf, "since.json"),
      JSON.stringify({
        since: {
          milk: daysAgo(5),
          scallions: daysAgo(4),
          strawberries: daysAgo(9),
          whisky: daysAgo(300),
        },
      }),
    );
    await page.goto("/");
  });

  test("what to use first, its recipes, and used up with Undo", async ({
    page,
  }) => {
    await signIn(page);
    await page.goto("/make");
    await expect(panel(page)).toBeVisible(FAR);
    await expect(panel(page)).toContainText(
      "Clemson Extension says 5 to 7 days",
    );
    await expect(panel(page)).toContainText("Here longer than usual");
    await expect(panel(page)).not.toContainText("whisky");
    await expect(
      panel(page).getByRole("link", { name: "Pancakes" }),
    ).toBeVisible();
    await expect(
      panel(page).getByRole("link", { name: "Chicken Fried Rice" }),
    ).toBeVisible();
    /* Tabbed to, the lowest button stops above the phone's bottom bar. */
    const last = panel(page).getByRole("button").last();
    await page.evaluate(() => window.scrollTo(0, 0));
    await last.focus();
    const bottomBar = await page.getByTestId("phone-tab-bar").boundingBox();
    const button = (await last.boundingBox())!;
    expect(button.y + button.height).toBeLessThanOrEqual(bottomBar!.y);
    await expect(last).toBeInViewport({ ratio: 1 });
    /* With the chrome released (41f's Tf2): the pinned bar covers whatever
     * straddles the fold until it is scrolled, which target-size counts. */
    await page.evaluate(() => {
      document.documentElement.dataset.stickyChrome = "off";
    });
    await expectNoViolations(page);
    await expectPageFits(page, "/make");

    await panel(page).getByRole("button", { name: "Used up the milk" }).click();
    await expect(
      panel(page).getByRole("button", { name: "milk", exact: true }),
    ).toHaveCount(0, FAR);
    await page
      .getByTestId("make-toast")
      .getByRole("button", { name: "Undo" })
      .click();
    await expect(
      panel(page).getByRole("button", { name: "milk", exact: true }),
    ).toBeVisible(FAR);

    await panel(page)
      .getByRole("button", { name: "Got more strawberries" })
      .click();
    await expect(panel(page)).not.toContainText("strawberries", FAR);
    await page.reload();
    await expect(panel(page)).toContainText("milk", FAR);
    await expect(panel(page)).not.toContainText("strawberries");
  });

  test("milk bought again counts from today", async ({ page }) => {
    await signIn(page);
    const added = await page.request.post("/api/shopping", {
      data: { items: ["1 cup milk"] },
    });
    expect(added.ok()).toBe(true);
    await page.goto("/shopping");
    const shopping = page.getByTestId("shopping-page");
    await expect(shopping).toHaveAttribute("data-ready", "true", FAR);
    await expect(shopping).toHaveAttribute("data-mode", "shop");
    await page.getByLabel("1 cup milk", { exact: true }).click();
    await page
      .getByTestId("shopping-done")
      .getByRole("button", { name: "Done shopping" })
      .click();
    /* On the shelf already: nothing to ask, and it goes once Undo is past. */
    await expect(page.getByTestId("shopping-put-away")).toHaveCount(0);
    const since = async () =>
      JSON.parse(
        await readFile(
          resolve(workerDir("content"), "inventory/since.json"),
          "utf8",
        ),
      ).since.milk;
    await expect.poll(since, { timeout: 30_000 }).not.toBe(daysAgo(5));
    await page.goto("/make");
    await expect(panel(page)).toContainText("scallions", FAR);
    await expect(panel(page)).not.toContainText("milk");
  });

  test("a guest sees none of it", async ({ page }) => {
    await page.goto("/make");
    await expect(page.getByRole("main").getByTestId("make-ticker")).toHaveText(
      /can make/i,
      FAR,
    );
    await expect(panel(page)).toHaveCount(0);
    expect(await page.content()).not.toContain("strawberries");
  });
});
