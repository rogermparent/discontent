import { mkdir, writeFile } from "node:fs/promises";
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
