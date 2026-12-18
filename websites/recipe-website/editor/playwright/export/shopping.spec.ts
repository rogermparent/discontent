import { test, expect, type Page } from "@playwright/test";
import { expectHydrated } from "../support/hydration";
import { waitForWorker } from "./support";

/**
 * 66d2: the reader site's shopping lists, kept in the browser — added from a
 * recipe and from a plan with the editor's rules, ticked, kept across a
 * reload and between tabs, and working with the network gone.
 */

function row(page: Page, text: string) {
  return page
    .getByTestId("shopping-list")
    .getByTestId("shopping-row")
    .filter({ hasText: text });
}

async function openShopping(page: Page) {
  await page.goto("/shopping");
  await expect(page.getByTestId("shopping-counts")).toBeVisible();
  await expectHydrated(page.getByTestId("shopping-add"));
}

async function addLine(page: Page, text: string) {
  await page.getByTestId("shopping-add").fill(text);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(row(page, text)).toHaveCount(1);
}

test.describe("Shopping lists in the browser (66d2)", () => {
  test("a recipe added from its page: merged, ticked, and kept over a reload", async ({
    page,
  }) => {
    await page.goto("/recipe/lemonade");
    const add = page.getByRole("button", { name: "Add to list" });
    await expectHydrated(add);
    await add.click();
    const said = page.getByTestId("shopping-add-result");
    /* Its own lines and Simple Syrup's, opened (38d). */
    await expect(said).toContainText("5 items added to the shopping list.");
    await said.getByRole("link", { name: "Open the list" }).click();
    await expect(page).toHaveURL(/\/shopping$/);

    /* ½ cup (Simple Syrup) + ¼ cup sugar: one line, as the editor merges. */
    await expect(row(page, "sugar")).toHaveCount(1);
    await expect(row(page, "sugar")).toContainText("¾ cup granulated sugar");
    await expect(row(page, "lemon juice")).toContainText("Lemonade");
    /* Water is from the tap (the built-in rule). */
    await expect(page.getByTestId("shopping-left-off")).toContainText("water");

    await expectHydrated(row(page, "lemon juice").getByRole("checkbox"));
    /* A click, not check(): the row moves to Checked once the store has it. */
    await row(page, "lemon juice").getByRole("checkbox").click();
    await expect(page.getByTestId("shopping-checked")).toContainText(
      "lemon juice",
    );

    await page.reload();
    await expect(page.getByTestId("shopping-checked")).toContainText(
      "lemon juice",
    );
    await expect(row(page, "sugar")).toHaveCount(1);
    await expect(page.getByTestId("shopping-counts")).toContainText(
      "1 to buy · 1 checked",
    );
  });

  test("a whole plan at a scale: nested plans, each recipe's scale", async ({
    page,
  }) => {
    await page.goto("/group/week-of-oct-19");
    const panel = page.getByTestId("plan-browser-shopping");
    const scale = panel.getByLabel("Scale the plan");
    await expectHydrated(scale);
    await scale.fill("2");
    await panel.getByRole("button", { name: "Add to shopping list" }).click();
    await expect(panel.getByTestId("shopping-add-result")).toContainText(
      "items added to the shopping list.",
    );

    await openShopping(page);
    /* The sub-plan's dinners came too. */
    await expect(row(page, "beef stock")).toContainText("Onion Soup");
    await expect(row(page, "potatoes")).toContainText("Spanish Omelette");
    /* Pancakes ×2 in the plan, ×2 again: 2 cups × 4. */
    await expect(row(page, "flour")).toContainText("8 cups");
  });

  test("offline: the page opens, and a line added offline is kept", async ({
    page,
    context,
  }) => {
    await page.goto("/");
    await waitForWorker(page);
    await openShopping(page);
    await addLine(page, "2 lemons");

    await context.setOffline(true);
    try {
      await openShopping(page);
      await expect(row(page, "2 lemons")).toHaveCount(1);
      await addLine(page, "foil");
      await page.reload();
      await expect(row(page, "foil")).toHaveCount(1);
      await expect(row(page, "2 lemons")).toHaveCount(1);
    } finally {
      await context.setOffline(false);
    }
  });

  test("lists of their own, and another tab sees each change", async ({
    page,
    context,
  }) => {
    await openShopping(page);
    await page.getByRole("button", { name: "New list" }).click();
    await page.getByLabel("New list's name").fill("Party");
    await page.getByRole("button", { name: "Make the list" }).click();
    await expect(
      page.getByRole("button", { name: /Party/, pressed: true }),
    ).toBeVisible();
    await expect(page).toHaveURL(/\?list=[0-9a-z]+$/);
    await addLine(page, "balloons");

    const other = await context.newPage();
    await openShopping(other);
    await expect(row(other, "balloons")).toHaveCount(0);
    await other.getByRole("button", { name: /Party/ }).click();
    await expect(row(other, "balloons")).toHaveCount(1);

    /* A change in one tab shows in the other, unasked. */
    await addLine(page, "candles");
    await expect(row(other, "candles")).toHaveCount(1);
    await row(other, "candles").getByRole("checkbox").click();
    await expect(page.getByTestId("shopping-checked")).toContainText("candles");

    /* The main list kept its own lines. */
    await page.getByRole("button", { name: /Main list/ }).click();
    await expect(row(page, "balloons")).toHaveCount(0);
  });
});
