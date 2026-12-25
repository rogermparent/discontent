import { test, expect, type Page } from "@playwright/test";
import { expectHydrated } from "../support/hydration";
import { stubWakeLock } from "../support/wakeLock";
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
  test("the screen can be kept on while shopping", async ({ page }) => {
    await stubWakeLock(page);
    await openShopping(page);
    const keep = page.getByRole("button", { name: "Keep screen on" });
    await expect(keep).toHaveAttribute("aria-pressed", "false");
    await keep.click();
    await expect(keep).toHaveAttribute("data-held", "true");
  });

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
    /* Focus lands on the list just made (WCAG 2.4.3). */
    await expect(page.getByTestId("shopping-list-name")).toBeFocused();
    await expect(page).toHaveURL(/\?list=[0-9a-z]+$/);
    await addLine(page, "balloons");

    /* Another tab opens on the list last used here, as the editor does. */
    const other = await context.newPage();
    await openShopping(other);
    await expect(
      other.getByRole("button", { name: /Party/, pressed: true }),
    ).toBeVisible();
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

  test("?list= opens that list and survives a reload; Rename and Delete keep focus", async ({
    page,
  }) => {
    await openShopping(page);
    await page.getByRole("button", { name: "New list" }).click();
    await page.getByLabel("New list's name").fill("Picnic");
    await page.getByRole("button", { name: "Make the list" }).click();
    await expect(page).toHaveURL(/\?list=[0-9a-z]+$/);
    const picnic = page.url();
    await addLine(page, "plates");

    /* Back to the main list: the link drops ?list=, and it is the last used. */
    await page.getByRole("button", { name: /Main list/ }).click();
    await expect(page).toHaveURL(/\/shopping$/);
    await page.reload();
    await expect(
      page.getByRole("button", { name: /Main list/, pressed: true }),
    ).toBeVisible();

    /* The link to Picnic opens Picnic, and a reload keeps it. */
    await page.goto(picnic);
    await expect(
      page.getByRole("button", { name: /Picnic/, pressed: true }),
    ).toBeVisible();
    await page.reload();
    await expect(
      page.getByRole("button", { name: /Picnic/, pressed: true }),
    ).toBeVisible();
    await expect(row(page, "plates")).toHaveCount(1);

    await expectHydrated(page.getByRole("button", { name: "Rename" }));
    await page.getByRole("button", { name: "Rename" }).click();
    await page.getByLabel("The list's name").fill("Beach picnic");
    await page.getByRole("button", { name: "Rename" }).click();
    await expect(page.getByTestId("shopping-list-name")).toHaveText(
      "Beach picnic",
    );
    await expect(page.getByTestId("shopping-list-name")).toBeFocused();

    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await page.getByRole("button", { name: "Delete list" }).click();
    await expect(page.getByTestId("shopping-list-name")).toHaveText(
      "Main list",
    );
    await expect(page.getByTestId("shopping-list-name")).toBeFocused();
    await expect(page).toHaveURL(/\/shopping$/);
  });

  test("offline: Add to list from a recipe page and from a plan page", async ({
    page,
    context,
  }) => {
    await page.goto("/");
    await waitForWorker(page);
    /* Visited online, so the worker keeps them. */
    await page.goto("/recipe/lemonade");
    await expectHydrated(page.getByRole("button", { name: "Add to list" }));
    await page.goto("/group/week-of-oct-19");
    await expectHydrated(
      page
        .getByTestId("plan-browser-shopping")
        .getByRole("button", { name: "Add to shopping list" }),
    );
    await openShopping(page);

    await context.setOffline(true);
    try {
      await page.goto("/recipe/lemonade");
      const add = page.getByRole("button", { name: "Add to list" });
      await expectHydrated(add);
      await add.click();
      await expect(page.getByTestId("shopping-add-result")).toContainText(
        "5 items added to the shopping list.",
      );

      await page.goto("/group/week-of-oct-19");
      const panel = page.getByTestId("plan-browser-shopping");
      const button = panel.getByRole("button", {
        name: "Add to shopping list",
      });
      await expectHydrated(button);
      await button.click();
      await expect(panel.getByTestId("shopping-add-result")).toContainText(
        "items added to the shopping list.",
      );

      await openShopping(page);
      await expect(row(page, "lemon juice")).toContainText("Lemonade");
      await expect(row(page, "beef stock")).toContainText("Onion Soup");
    } finally {
      await context.setOffline(false);
    }
  });

  test("where IndexedDB won't open, the lists live in localStorage", async ({
    page,
    context,
  }) => {
    /* A private window or an old browser: IndexedDB refuses to open. */
    await context.addInitScript(() => {
      IDBFactory.prototype.open = () => {
        throw new DOMException("Not here", "SecurityError");
      };
    });
    await openShopping(page);
    await expect(page.getByTestId("shopping-counts")).toContainText(
      "kept in this browser",
    );
    await addLine(page, "string");
    await page.reload();
    await expect(row(page, "string")).toHaveCount(1);
    const stored = await page.evaluate(() =>
      window.localStorage.getItem("recipe-shopping-lists"),
    );
    expect(stored).toContain("string");
  });

  test("on paper: the list by aisle with boxes to tick, dark on white, and nothing to press", async ({
    page,
  }) => {
    /* The dialog itself can't be driven: say when it is asked for. */
    await page.addInitScript(() => {
      window.print = () => {
        document.documentElement.dataset.printed = "true";
      };
    });
    await openShopping(page);
    const print = page.getByRole("button", { name: "Print", exact: true });
    await expect(print).toHaveCount(0);
    await addLine(page, "2 lemons");
    await addLine(page, "foil");
    await row(page, "foil").getByRole("checkbox").click();
    await expect(page.getByTestId("shopping-checked")).toContainText("foil");
    await print.click();
    await expect(page.locator("html")).toHaveAttribute("data-printed", "true");

    await page.emulateMedia({ media: "print" });
    await expect(page.getByTestId("shopping-list-name")).toBeVisible();
    await expect(row(page, "2 lemons")).toBeVisible();
    await expect(row(page, "2 lemons").getByRole("checkbox")).toBeVisible();
    /* What is ticked is bought: it stays off the paper. */
    await expect(page.getByTestId("shopping-checked")).toBeHidden();
    await expect(page.getByTestId("shopping-add")).toBeHidden();
    await expect(
      page.getByRole("navigation", { name: "Your lists" }),
    ).toHaveCount(0);
    await expect(page.locator("main").getByRole("button")).toHaveCount(0);
    /* The site is dark by default; the paper isn't. */
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    await expect(page.locator("body")).toHaveCSS(
      "background-color",
      "rgb(255, 255, 255)",
    );
    await expect(row(page, "2 lemons").locator("label")).toHaveCSS(
      "color",
      "rgb(0, 0, 0)",
    );
  });
});
