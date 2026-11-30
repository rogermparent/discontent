import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { fillSignInForm } from "../support/helpers";
import { expectHydrated } from "../support/hydration";
import { WCAG_TAGS } from "../support/a11y";

/*
 * 52d: "Refresh from the recipes", against the `shopping` fixture. A line
 * keeps the words it was added with; after its recipe changes, the page
 * hints that some lines changed, and Refresh reads them again — the same
 * item (its tick kept, its scale kept), a line gone from the recipe off
 * the list — in one commit, and says what it did, each changed line from
 * → to. A refresh that would drop lines asks first, in the page; one that
 * drops none is one click.
 */

interface Item {
  id: string;
  text: string;
  scale?: string;
  checked?: boolean;
}

const page$ = (page: Page) => page.getByTestId("shopping-page");

async function ready(page: Page) {
  await expect(page$(page)).toHaveAttribute("data-ready", "true", {
    timeout: 30_000,
  });
}

async function items(page: Page): Promise<Item[]> {
  const response = await page.request.get("/api/shopping");
  expect(response.ok()).toBe(true);
  return ((await response.json()) as { items: Item[] }).items;
}

test.describe("Shopping list: refresh from the recipes", () => {
  test.beforeEach(async ({ resetData, initializeContentGit }) => {
    await resetData("shopping");
    await initializeContentGit();
  });

  test("a changed line is rewritten in place, a gone one leaves, one commit", async ({
    page,
    getContentGitLog,
  }) => {
    await page.goto("/shopping");
    await fillSignInForm(page);
    await ready(page);

    /* Pancakes ×2 on the list, the buttermilk ticked. */
    expect(
      (
        await page.request.post("/api/shopping", {
          data: { recipe: "buttermilk-pancakes", scale: "2" },
        })
      ).ok(),
    ).toBe(true);
    const before = await items(page);
    const byText = (text: string) => before.find((item) => item.text === text)!;
    const sugar = byText("2 tablespoons sugar");
    const eggs = byText("2 large eggs");
    const milk = byText("1 1/2 cups buttermilk");
    expect(
      (
        await page.request.patch("/api/shopping", {
          data: { check: [milk.id] },
        })
      ).ok(),
    ).toBe(true);

    /* Then the recipe changes: more sugar, no eggs. */
    const put = await page.request.put("/api/recipe/buttermilk-pancakes", {
      data: {
        ingredients: [
          "2 cups all-purpose flour",
          "1 1/2 cups buttermilk",
          "3 tablespoons sugar",
          "1 teaspoon salt",
        ],
      },
    });
    expect(put.ok()).toBe(true);

    await page.reload();
    await ready(page);
    const panel = page.getByTestId("shopping-refresh");
    await expect(page.getByTestId("shopping-refresh-hint")).toHaveText(
      "Some lines changed in their recipes since they were added.",
    );
    const refresh = panel.getByRole("button", {
      name: "Refresh from the recipes",
    });
    await expectHydrated(refresh);
    const logBefore = (await getContentGitLog())[0];
    await refresh.click();

    /* The eggs would leave: it asks first, focus on Cancel. */
    const confirm = page.getByTestId("shopping-refresh-confirm");
    await expect(confirm).toContainText(
      "1 line will leave the list: its recipe no longer has it.",
    );
    await expect(confirm.getByRole("listitem")).toHaveText(["2 large eggs"]);
    const cancel = confirm.getByRole("button", { name: "Cancel" });
    await expect(cancel).toBeFocused();
    const group = page.getByRole("group", { name: "1 line will leave" });
    await expect(group).toBeVisible();
    const confirmAxe = await new AxeBuilder({ page })
      .include('[data-testid="shopping-refresh"]')
      .withTags(WCAG_TAGS)
      .analyze();
    expect(confirmAxe.violations).toEqual([]);

    /* Cancel writes nothing, and puts focus back on the button. */
    await cancel.click();
    await expect(confirm).toHaveCount(0);
    await expect(refresh).toBeFocused();
    expect((await getContentGitLog())[0]).toBe(logBefore);
    expect(await items(page)).toHaveLength(before.length);

    await refresh.click();
    await confirm
      .getByRole("button", { name: "Refresh and remove it" })
      .click();
    await expect(confirm).toHaveCount(0);

    const status = page.getByTestId("shopping-refresh-status");
    await expect(status).toContainText("1 line updated, 1 gone.");
    await expect(status).toContainText(
      "Updated: 2 tablespoons sugar → 3 tablespoons sugar",
    );
    await expect(status).toContainText("Gone from its recipe: 2 large eggs");
    await expect(page.getByTestId("shopping-refresh-hint")).toHaveCount(0);
    await expect(page.getByTestId("shopping-list")).not.toContainText("eggs");

    const after = await items(page);
    expect(after.find((item) => item.id === sugar.id)).toMatchObject({
      text: "3 tablespoons sugar",
      scale: "2",
    });
    expect(after.find((item) => item.id === milk.id)).toMatchObject({
      checked: true,
    });
    expect(after.some((item) => item.id === eggs.id)).toBe(false);
    expect(after).toHaveLength(before.length - 1);
    expect((await getContentGitLog())[0]).toBe(
      "Refresh shopping list: 1 line updated, 1 gone",
    );

    const results = await new AxeBuilder({ page })
      .include('[data-testid="shopping-refresh"]')
      .withTags(WCAG_TAGS)
      .analyze();
    expect(results.violations).toEqual([]);

    /* Nothing left to do: a second refresh says so and commits nothing. */
    await refresh.click();
    await expect(status).toContainText("Already up to date");
    await expect(page.getByTestId("shopping-refresh-confirm")).toHaveCount(0);
    expect((await getContentGitLog())[0]).toBe(
      "Refresh shopping list: 1 line updated, 1 gone",
    );
  });

  test("a refresh that drops nothing is one click", async ({
    page,
    getContentGitLog,
  }) => {
    await page.goto("/shopping");
    await fillSignInForm(page);
    await ready(page);
    expect(
      (
        await page.request.post("/api/shopping", {
          data: { recipe: "buttermilk-pancakes" },
        })
      ).ok(),
    ).toBe(true);
    const before = await items(page);
    const sugar = before.find((item) => item.text === "2 tablespoons sugar")!;
    /* The sugar's words change; every line stays. */
    const put = await page.request.put("/api/recipe/buttermilk-pancakes", {
      data: {
        ingredients: [
          "2 cups all-purpose flour",
          "2 large eggs",
          "1 1/2 cups buttermilk",
          "2 tablespoons granulated sugar",
          "1 teaspoon salt",
        ],
      },
    });
    expect(put.ok()).toBe(true);

    await page.reload();
    await ready(page);
    await expect(page.getByTestId("shopping-refresh-hint")).toHaveText(
      "A line changed in its recipe since it was added.",
    );
    const refresh = page
      .getByTestId("shopping-refresh")
      .getByRole("button", { name: "Refresh from the recipes" });
    await expectHydrated(refresh);
    await refresh.click();
    const status = page.getByTestId("shopping-refresh-status");
    await expect(status).toContainText("1 line updated, 0 gone.");
    await expect(status).toContainText(
      "Updated: 2 tablespoons sugar → 2 tablespoons granulated sugar",
    );
    await expect(page.getByTestId("shopping-refresh-confirm")).toHaveCount(0);
    expect((await getContentGitLog())[0]).toBe(
      "Refresh shopping list: 1 line updated, 0 gone",
    );
    expect(
      (await items(page)).find((item) => item.id === sugar.id),
    ).toMatchObject({ text: "2 tablespoons granulated sugar" });
  });
});
