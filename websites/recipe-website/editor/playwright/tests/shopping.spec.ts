import type { Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { fillSignInForm } from "../support/helpers";
import { clickAndAwaitAction } from "../support/hydration";

/*
 * `/shopping` (epic 35, 35d) against the `shopping` fixture: Buttermilk
 * Pancakes, Spanish Omelette and Onion Soup — eggs, onions and flour overlap
 * — and the meal plan "Week of Oct 19", which lists the pancakes at ×2 and
 * the nested plan "Weeknight Dinners" (the omelette and the soup). Its
 * twelve lines merge to ten rows: eggs 2×2 + 6 = 10, onions 2 + 4 = 6. The
 * shared on-hand list holds olive oil (and salt is a staple).
 *
 * 42g split the page into Plan (at home) and Shop (in the store): a wide
 * screen opens in Plan, so the desktop tests here run there — the list by
 * store and aisle, the Checked fold, Settings, Export; a phone
 * opens in Shop. `shopping-modes.spec.ts` covers what is new in each.
 */

const rows = (page: Page) => page.getByTestId("shopping-row");
const list = (page: Page) => page.getByTestId("shopping-list");

/**
 * The page is hydrated: under `next dev` (CI) a click that lands before
 * React owns the page is swallowed — the add box's submit never runs.
 */
async function listReady(page: Page) {
  await expect(page.getByTestId("shopping-page")).toHaveAttribute(
    "data-ready",
    "true",
    { timeout: 30_000 },
  );
}

/** Signed in, on `/shopping` (the page sends a guest to sign in first). */
async function openList(page: Page) {
  await page.goto("/shopping");
  await fillSignInForm(page);
  await expect(
    page.getByRole("heading", { name: "Shopping list" }),
  ).toBeVisible();
  await listReady(page);
}

async function addPlan(page: Page) {
  await page.goto("/group/week-of-oct-19");
  /* Hydrated, or the click submits the form natively under `next dev`. */
  await expect(page.getByTestId("add-group-to-shopping")).toHaveAttribute(
    "data-ready",
    "true",
    { timeout: 30_000 },
  );
  await page.getByRole("button", { name: "Add to shopping list" }).click();
  await expect(page.getByTestId("shopping-add-result")).toContainText(
    "12 items added",
  );
  await page.getByRole("link", { name: "Open the list" }).click();
  await expect(list(page)).toContainText("10 eggs");
  await listReady(page);
}

test.describe("Shopping list", () => {
  test.beforeEach(async ({ resetData, initializeContentGit }) => {
    await resetData("shopping");
    await initializeContentGit();
  });

  test("a guest is sent to sign in, and the API answers 401", async ({
    page,
    request,
  }) => {
    expect((await request.get("/api/shopping")).status()).toBe(401);
    await page.goto("/shopping");
    await expect(page.getByLabel("Password")).toBeVisible();
    /* And the add buttons are not offered to a guest. */
    await page.goto("/group/week-of-oct-19");
    await expect(
      page.getByRole("heading", { name: "Week of Oct 19" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Add to shopping list" }),
    ).toHaveCount(0);
  });

  test("an empty list says where to go next", async ({ page }) => {
    await openList(page);
    const next = page.getByRole("navigation", { name: "Where to go next" });
    await expect(
      next.getByRole("link", { name: "Find a recipe" }),
    ).toHaveAttribute("href", "/search");
    await next.getByRole("link", { name: "Pick a meal plan" }).click();
    await expect(page).toHaveURL(/\/groups$/);
    await expect(
      page.getByRole("link", { name: "Week of Oct 19" }).first(),
    ).toBeVisible();
  });

  test("adds a meal plan from its page, merged by aisle, in one commit", async ({
    page,
    getContentGitLog,
  }) => {
    await openList(page);
    await expect(list(page)).toContainText("The list is empty.");
    await addPlan(page);

    await expect(
      list(page).getByRole("heading", { name: "Produce" }),
    ).toBeVisible();
    await expect(page.getByLabel("10 eggs", { exact: true })).toBeVisible();
    await expect(page.getByLabel("6 onions", { exact: true })).toBeVisible();
    await expect(
      page.getByLabel("4 cups all purpose flour", { exact: true }),
    ).toBeVisible();
    await expect(page.getByTestId("shopping-counts")).toHaveText(
      /^10 to buy · 0 checked/,
    );
    /* Where the eggs came from: two recipes, one at ×2 through the plan. */
    const eggs = rows(page).filter({ hasText: "10 eggs" });
    await eggs.getByText("from 2 recipes").click();
    await expect(eggs.getByTestId("shopping-sources")).toContainText(
      "Buttermilk Pancakes ×2 · week-of-oct-19",
    );
    expect((await getContentGitLog())[0]).toBe(
      "Update shopping list: +Week of Oct 19 (12 items)",
    );
  });

  test("ticks commit after a quiet spell, and Clear checked removes them", async ({
    page,
    getContentGitLog,
  }) => {
    await openList(page);
    await addPlan(page);

    await page.getByLabel("10 eggs", { exact: true }).check();
    await page.getByLabel("6 onions", { exact: true }).check();
    /* Optimistic: counted at once, committed together a moment later. */
    await expect(page.getByTestId("shopping-counts")).toHaveText(
      /^8 to buy · 2 checked/,
    );
    /* One commit, or two if the ticks straddled a flush. */
    await expect
      .poll(async () => (await getContentGitLog()).slice(0, 2).join(" | "), {
        timeout: 15_000,
      })
      .toMatch(/✓egg[\s\S]*✓onion|✓onion[\s\S]*✓egg/);

    /* A reload reads it back from the server. */
    await page.reload();
    await listReady(page);
    const checked = page.getByTestId("shopping-checked");
    await expect(checked).toContainText("Checked (2)");
    await checked.getByText("Checked (2)").click();
    await checked.getByRole("button", { name: "Clear checked" }).click();
    await checked.getByRole("button", { name: "Clear 4" }).click();
    await expect(checked).toHaveCount(0);
    await expect
      .poll(async () => (await getContentGitLog())[0], { timeout: 15_000 })
      .toBe("Update shopping list: −egg −onion");
    await expect(page.getByTestId("shopping-counts")).toHaveText(
      /^8 to buy · 0 checked/,
    );
  });

  test("exports the list as text: for another app, or to share", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await openList(page);
    await addPlan(page);
    await page.getByRole("button", { name: "Export", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Export the list" });
    const text = dialog.getByLabel("The list as text");

    /* One item per line first: no headings, ready for another list app. */
    await expect(text).toHaveValue(/^6 onions\n1 lb potatoes\n10 eggs\n/);
    await expect(text).not.toHaveValue(/:|- |\n\n/);
    await dialog.getByRole("button", { name: "Copy", exact: true }).click();
    await expect(dialog.getByRole("status")).toHaveText("Copied 10 lines.");
    const copied = () => page.evaluate(() => navigator.clipboard.readText());
    expect(await copied()).toBe(await text.inputValue());
    expect((await copied()).split("\n")).toHaveLength(10);

    await dialog.getByLabel("To share").check();
    await expect(text).toHaveValue(
      /^Shopping list\n\nProduce:\n- 6 onions\n- 1 lb potatoes\n\nDairy & eggs:\n- 10 eggs\n/,
    );
    await dialog.getByRole("button", { name: "Copy", exact: true }).click();
    await expect(dialog.getByRole("status")).toHaveText("Copied 10 lines.");
    expect(await copied()).toBe(await text.inputValue());

    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Export", exact: true }),
    ).toBeFocused();
  });

  test("a browser that won't copy leaves the text selected", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", { value: undefined });
    });
    await openList(page);
    await addPlan(page);
    await page.getByRole("button", { name: "Export", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Export the list" });
    await dialog.getByRole("button", { name: "Copy", exact: true }).click();
    await expect(dialog.getByRole("status")).toContainText(
      "This browser would not copy.",
    );
    const text = dialog.getByLabel("The list as text");
    await expect(text).toBeFocused();
    expect(
      await text.evaluate(
        (box: HTMLTextAreaElement) => box.selectionEnd - box.selectionStart,
      ),
    ).toBe((await text.inputValue()).length);
  });

  test("with every switch off, the list is the lines as written", async ({
    page,
    getContentGitLog,
  }) => {
    await openList(page);
    await addPlan(page);
    await page.getByRole("button", { name: "Settings" }).click();
    const sheet = page.getByTestId("shopping-settings");
    for (const name of [
      "Merge",
      "Quantities",
      "Aisles",
      "Stores",
      "On hand",
      "Sources",
    ]) {
      await sheet.getByLabel(new RegExp(`^${name}`)).uncheck();
    }
    await clickAndAwaitAction(
      sheet.getByRole("button", { name: "Save settings" }),
    );
    await expect(sheet).toHaveCount(0);
    await expect(rows(page)).toHaveCount(12);
    await expect(rows(page).locator("label")).toHaveText([
      "2 cups all-purpose flour",
      "2 large eggs",
      "1 1/2 cups buttermilk",
      "2 tablespoons sugar",
      "1 teaspoon salt",
      "6 eggs",
      "2 onions, thinly sliced",
      "1 lb potatoes",
      "1/4 cup olive oil",
      "4 onions",
      "2 tablespoons butter",
      "6 cups beef stock",
    ]);
    await expect(list(page).getByRole("heading")).toHaveCount(0);
    expect((await getContentGitLog())[0]).toBe("Update shopping list settings");
  });

  test("stores split the list, and on hand folds olive oil away", async ({
    page,
  }) => {
    await openList(page);
    await addPlan(page);
    await page.getByRole("button", { name: "Settings" }).click();
    const sheet = page.getByTestId("shopping-settings");
    await sheet.getByLabel(/^Stores/).check();
    await sheet.getByLabel(/^On hand/).check();
    await clickAndAwaitAction(
      sheet.getByRole("button", { name: "Save settings" }),
    );

    /* Olive oil (on the shared list) and salt (a staple). */
    await expect(page.getByTestId("shopping-probably-have")).toContainText(
      "Probably on hand (2)",
    );
    await expect(page.getByTestId("shopping-counts")).toHaveText(
      /^8 to buy · 2 probably on hand · 0 checked/,
    );
    const stores = page.getByRole("group", { name: "Store" });
    await expect(
      stores.getByRole("button", { name: /Market Basket/ }),
    ).toBeVisible();
    await stores.getByRole("button", { name: /Market Basket/ }).click();
    /* Produce defaults to Market Basket. */
    await expect(list(page)).toContainText("6 onions");
    await expect(list(page)).not.toContainText("10 eggs");
    await stores.getByRole("button", { name: /Hannaford/ }).click();
    await expect(list(page)).toContainText("10 eggs");
    await expect(list(page)).not.toContainText("6 onions");
  });

  test("a party's gin is in fluid ounces, with the bottles to buy", async ({
    page,
  }) => {
    await openList(page);
    await page.getByTestId("shopping-add").fill("48 oz gin\n8 oz cream cheese");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    const gin = rows(page).filter({ hasText: "gin" });
    await expect(gin.locator("label")).toHaveText("48 fl oz gin");
    await expect(gin.getByTestId("shopping-row-note")).toHaveText(
      "2 bottles, 750 ml each",
    );
    await expect(
      rows(page).filter({ hasText: "cream cheese" }).locator("label"),
    ).toHaveText("8 oz cream cheese");
  });

  test("a recipe page adds at the scale the reader set", async ({
    page,
    getContentGitLog,
  }) => {
    await openList(page);
    await page.goto("/recipe/onion-soup?scale=2");
    await page.getByRole("button", { name: "Add ×2 to list" }).click();
    await expect(page.getByTestId("shopping-add-result")).toContainText(
      "3 items added",
    );
    expect((await getContentGitLog())[0]).toBe(
      "Update shopping list: +Onion Soup ×2 (3 items)",
    );
    await page.goto("/shopping");
    await expect(page.getByLabel("8 onions", { exact: true })).toBeVisible();
  });

  test("a recipe's sub-recipe goes on the list as its lines (38d)", async ({
    page,
    getContentGitLog,
  }) => {
    await openList(page);
    /* Lemonade: "1 batch [Simple Syrup](/recipe/simple-syrup)". */
    await page.goto("/recipe/lemonade");
    await page.getByRole("button", { name: "Add to list" }).click();
    await expect(page.getByTestId("shopping-add-result")).toContainText(
      "5 items added",
    );
    expect((await getContentGitLog())[0]).toBe(
      "Update shopping list: +Lemonade (5 items)",
    );
    await page.goto("/shopping");
    await listReady(page);
    /* The syrup's sugar and water merge with the lemonade's own (a bare
     * sugar is granulated, 46g) — and water, from the tap, is left off the
     * list (50a), there with its reason. */
    await expect(
      page.getByLabel("¾ cup granulated sugar", { exact: true }),
    ).toBeVisible();
    await expect(page.getByTestId("shopping-left-off-row")).toHaveText(
      /^4½ cups water\s*tap water · always left off/,
    );
    /* The linking line itself is no row (the notes name the syrup). */
    await expect(list(page)).not.toContainText("batch Simple Syrup");
    const sugar = rows(page).filter({ hasText: "¾ cup granulated sugar" });
    await expect(sugar.getByTestId("shopping-row-note")).toHaveText(
      "partly for Simple Syrup",
    );
    await sugar.getByText("from Lemonade").click();
    await expect(sugar.getByTestId("shopping-sources")).toContainText(
      "1/2 cup sugar (for Simple Syrup)",
    );

    /* 39c: undo the expansion — the syrup's two lines go, in one commit (the page counts one: its water is left off, 50a). */
    const subRecipes = page.getByTestId("shopping-subrecipes");
    await subRecipes.getByText("Sub-recipes (1)").click();
    const syrup = subRecipes.getByTestId("shopping-subrecipe");
    await expect(syrup).toContainText(
      "for Simple Syrup · 1 line · in Lemonade",
    );
    const removeThese = syrup.getByRole("button", {
      name: "Remove these lines for Simple Syrup",
    });
    await removeThese.click();
    /* The question takes focus, and Cancel gives it back. */
    const question = syrup.getByRole("group", {
      name: "Remove what Simple Syrup added to 1 line?",
    });
    await expect(
      question.getByRole("button", { name: "Cancel" }),
    ).toBeFocused();
    await question.getByRole("button", { name: "Cancel" }).click();
    await expect(removeThese).toBeFocused();
    await removeThese.click();
    await question.getByRole("button", { name: "Remove", exact: true }).click();
    /* The lemonade's own sugar and water stay, no longer noted. */
    await expect(
      page.getByLabel("¼ cup granulated sugar", { exact: true }),
    ).toBeVisible();
    await expect(page.getByTestId("shopping-left-off-row")).toHaveText(
      /^4 cups water\s*tap water/,
    );
    await expect(page.getByTestId("shopping-row-note")).toHaveCount(0);
    await expect(subRecipes).toHaveCount(0);
    await expect
      .poll(async () => (await getContentGitLog())[0], { timeout: 15_000 })
      .toBe("Update shopping list: -for Simple Syrup (2 items)");
    expect((await getContentGitLog())[1]).toBe(
      "Update shopping list: +Lemonade (5 items)",
    );
  });

  test("holds ticks on the device until Done shopping, then saves them in one commit (38d)", async ({
    page,
    getContentGitLog,
  }) => {
    await openList(page);
    await addPlan(page);
    await page.getByRole("button", { name: "Settings" }).click();
    const sheet = page.getByTestId("shopping-settings");
    await sheet.getByLabel(/^Hold ticks/).check();
    await clickAndAwaitAction(
      sheet.getByRole("button", { name: "Save settings" }),
    );
    await expect(sheet).toHaveCount(0);
    const done = page.getByTestId("shopping-done");
    await expect(
      done.getByRole("button", { name: "Done shopping" }),
    ).toBeDisabled();

    await page.getByLabel("10 eggs", { exact: true }).check();
    await page.getByLabel("6 onions", { exact: true }).check();
    await expect(page.getByTestId("shopping-counts")).toHaveText(
      /^8 to buy · 2 checked · 2 lines not saved yet/,
    );
    /* Past the 1.5 s quiet spell, nothing is committed. */
    await page.waitForTimeout(3000);
    expect((await getContentGitLog())[0]).toBe("Update shopping list settings");

    /* A reload keeps them: they live in this browser. */
    await page.reload();
    await listReady(page);
    await expect(done).toContainText("2 lines ticked on this device");
    await expect(page.getByTestId("shopping-checked")).toContainText(
      "Checked (2)",
    );

    /* A failed save keeps them and says so. */
    await page.route("**/api/shopping", (route) =>
      route.request().method() === "PATCH"
        ? route.fulfill({ status: 503, body: "{}" })
        : route.continue(),
    );
    await done.getByRole("button", { name: "Done shopping" }).click();
    await expect(
      page
        .getByRole("alert")
        .filter({ hasText: "kept on this device — press Done shopping" }),
    ).toBeVisible();
    await expect(done).toContainText("2 lines ticked on this device");
    await page.unroute("**/api/shopping");

    await done.getByRole("button", { name: "Done shopping" }).click();
    await expect(done).toContainText("Saved 2 lines.");
    const log = await getContentGitLog();
    expect(log[0]).toBe("Update shopping list: ✓egg ✓onion");
    expect(log[1]).toBe("Update shopping list settings");
  });

  test("drops a held tick over a week old, and says so (39-D3)", async ({
    page,
    getContentGitLog,
  }) => {
    await openList(page);
    await addPlan(page);
    await page.getByRole("button", { name: "Settings" }).click();
    const sheet = page.getByTestId("shopping-settings");
    await sheet.getByLabel(/^Hold ticks/).check();
    await clickAndAwaitAction(
      sheet.getByRole("button", { name: "Save settings" }),
    );
    await expect(sheet).toHaveCount(0);
    await page.getByLabel("10 eggs", { exact: true }).check();
    await page.getByLabel("6 onions", { exact: true }).check();
    await expect(page.getByTestId("shopping-counts")).toHaveText(
      /2 lines not saved yet/,
    );

    /*
     * Eight days on: the eggs' tick (two items) ages by hand, the onions'
     * not. Held ticks live in the outbox in IndexedDB (64d).
     */
    const eggs = (
      (await (await page.request.get("/api/shopping")).json()).items as {
        id: string;
        text: string;
      }[]
    )
      .filter((item) => /egg/.test(item.text))
      .map((item) => item.id);
    const eggIds = await page.evaluate(
      (ids) =>
        new Promise<string[]>((resolve, reject) => {
          const open = indexedDB.open("recipe-shopping");
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const db = open.result;
            const tx = db.transaction("outbox", "readwrite");
            const store = tx.objectStore("outbox");
            const aged: string[] = [];
            const old = Date.now() - 8 * 24 * 60 * 60_000;
            store.openCursor().onsuccess = (event) => {
              const cursor = (event.target as IDBRequest<IDBCursorWithValue>)
                .result;
              if (!cursor) return;
              const entry = cursor.value as { id: string; tickAt?: number };
              if (ids.includes(entry.id) && entry.tickAt) {
                cursor.update({ ...entry, tickAt: old });
                aged.push(entry.id);
              }
              cursor.continue();
            };
            tx.oncomplete = () => {
              db.close();
              resolve(aged);
            };
            tx.onerror = () => reject(tx.error);
          };
        }),
      eggs,
    );
    expect(eggIds).toHaveLength(2);
    await page.reload();
    await listReady(page);
    const notice = page.getByTestId("shopping-expired-ticks");
    await expect(notice).toContainText(
      "Dropped a tick this device kept for over a week — tick again what you bought.",
    );
    await expect(page.getByTestId("shopping-counts")).toHaveText(
      /^9 to buy · 1 checked · 1 line not saved yet/,
    );
    await expect(page.getByLabel("10 eggs", { exact: true })).not.toBeChecked();
    await notice.getByRole("button", { name: "Dismiss" }).click();
    /* The live region stays mounted, empty, for the next notice. */
    await expect(notice).toHaveText("");
    await expect(notice.getByRole("button")).toHaveCount(0);

    /* Done shopping saves only the tick that was still worth sending. */
    await page
      .getByTestId("shopping-done")
      .getByRole("button", { name: "Done shopping" })
      .click();
    await expect(page.getByTestId("shopping-done")).toContainText(
      "Saved 1 line.",
    );
    expect((await getContentGitLog())[0]).toBe("Update shopping list: ✓onion");
  });

  test("works at phone width: add, tick, no sideways scroll @mobile", async ({
    page,
    getContentGitLog,
  }) => {
    await openList(page);
    /* 42g: a phone opens in Shop, whose Add lives in the bottom bar. */
    await expect(page.getByTestId("shopping-page")).toHaveAttribute(
      "data-mode",
      "shop",
    );
    await page.getByRole("button", { name: "Add an item" }).click();
    const add = page.getByTestId("shopping-add");
    await expect(add).toBeFocused();
    await add.fill("paper towels\n2 lemons");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.getByLabel("2 lemons", { exact: true })).toBeVisible();
    await expect(add).toHaveValue("");

    const box = await rows(page).first().boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);

    await page.getByLabel("2 lemons", { exact: true }).check();
    await expect
      .poll(async () => (await getContentGitLog())[0], { timeout: 15_000 })
      .toBe("Update shopping list: ✓lemon");
    /* In the store a ticked line stays where it is, struck through (42g). */
    await expect(page.getByLabel("2 lemons", { exact: true })).toBeChecked();
    await expect(page.getByTestId("shopping-checked")).toHaveCount(0);
    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
