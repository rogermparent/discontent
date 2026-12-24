import type { Locator, Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { expectNoViolations } from "../support/a11y";
import { fillSignInForm } from "../support/helpers";
import { stubWakeLock } from "../support/wakeLock";

/*
 * Shop keeps the screen on, and Done shopping offers what was bought for the
 * shelf (docs/shopping-shelf.md), against the `shopping` fixture: "Week of
 * Oct 19" has 10 eggs, 6 onions, 1 lb potatoes and ¼ cup olive oil among its
 * ten rows, and olive oil is on the shared shelf already.
 */

const bar = (page: Page) => page.getByTestId("shopping-done");
const sheet = (page: Page) => page.getByTestId("shopping-put-away");
const shelved = (page: Page) => page.getByTestId("shopping-shelved");

async function openShop(page: Page) {
  await page.goto("/shopping");
  await fillSignInForm(page);
  await expect(
    page.getByRole("heading", { name: "Shopping list" }),
  ).toBeAttached();
  const added = await page.request.post("/api/shopping", {
    data: { group: "week-of-oct-19" },
  });
  expect(added.ok()).toBe(true);
  await page.reload();
  const shopping = page.getByTestId("shopping-page");
  await expect(shopping).toHaveAttribute("data-ready", "true", {
    timeout: 30_000,
  });
  await expect(shopping).toHaveAttribute("data-mode", "shop");
}

/** Four rows bought, and Done shopping pressed. */
async function buyFour(page: Page) {
  for (const line of [
    "10 eggs",
    "6 onions",
    "1 lb potatoes",
    "¼ cup olive oil",
  ]) {
    await page.getByLabel(line, { exact: true }).click();
  }
  await expect(page.getByTestId("shopping-progress")).toContainText(
    "4 of 10 ticked",
  );
  await bar(page).getByRole("button", { name: "Done shopping" }).click();
  await expect(sheet(page)).toBeVisible();
}

/** How far the page is wider than the phone. */
const sideways = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );

/** The shared shelf, as the editor has it. */
async function onHand(page: Page): Promise<string[]> {
  return (await (await page.request.get("/api/inventory")).json()).items;
}

test.describe("Shop awake, then put it away @mobile", () => {
  test.beforeEach(async ({ page, resetData, initializeContentGit }) => {
    await resetData("shopping");
    await initializeContentGit();
    await stubWakeLock(page);
  });

  test.afterEach(async ({ context }) => {
    await context.setOffline(false);
  });

  test("the screen stays on in Shop until it is turned off", async ({
    page,
  }) => {
    /* Locks held: requests less releases (StrictMode asks twice in dev). */
    const held = () =>
      page.evaluate(() => {
        const log = (window as unknown as { __wakeLog: string[] }).__wakeLog;
        return log.reduce((n, each) => n + (each === "release" ? -1 : 1), 0);
      });
    await openShop(page);
    const pill = page.getByTestId("shop-screen");
    await expect(pill).toHaveText("Screen stays on");
    await expect.poll(held).toBe(1);
    /* It fits beside Plan, Shop and Export, its words whole. */
    await expect(pill).toBeInViewport({ ratio: 1 });
    expect(
      await pill
        .locator("span")
        .evaluate((words) => words.scrollWidth - words.clientWidth),
    ).toBeLessThanOrEqual(0);
    const middle = async (locator: Locator) => {
      const box = (await locator.boundingBox())!;
      return box.y + box.height / 2;
    };
    expect(
      Math.abs(
        (await middle(pill)) -
          (await middle(page.getByTestId("shopping-mode"))),
      ),
    ).toBeLessThanOrEqual(2);
    const phone = page.viewportSize()!;
    for (const width of [phone.width, 360]) {
      await page.setViewportSize({ ...phone, width });
      expect(await sideways(page)).toBeLessThanOrEqual(0);
    }
    await page.setViewportSize(phone);

    await pill.click();
    await expect(pill).toHaveText("Screen can sleep");
    await expect.poll(held).toBe(0);
    /* This device remembers. */
    await page.reload();
    await expect(pill).toHaveText("Screen can sleep");
    await pill.click();
    await expect.poll(held).toBe(1);
    /* At home there is no need. */
    await page
      .getByRole("group", { name: "Mode" })
      .getByRole("button", { name: "Plan" })
      .click();
    await expect(pill).toHaveCount(0);
    await expect.poll(held).toBe(0);
  });

  test("what was bought goes on the shelf in one change, and comes off again", async ({
    page,
    getContentGitLog,
  }) => {
    await openShop(page);
    await buyFour(page);
    await expect(sheet(page)).toContainText("You bought 4 things.");
    await expect(sheet(page)).toContainText("At home already: olive oil.");
    /* All of it in reach of a thumb, with no scrolling. */
    for (const name of ["Add 3 things", "Not this time"]) {
      await expect(sheet(page).getByRole("button", { name })).toBeInViewport({
        ratio: 1,
      });
    }
    await expectNoViolations(page);
    /* Made into soup before it reached the shelf. */
    await sheet(page)
      .getByLabel(/^onions/)
      .uncheck();
    await sheet(page).getByRole("button", { name: "Add 2 things" }).click();

    await expect(sheet(page)).toHaveCount(0);
    await expect(shelved(page)).toContainText("2 things went on your shelf.");
    await expect(shelved(page).locator("p")).toBeFocused();
    await expect(
      shelved(page).getByRole("button", { name: "Dismiss" }),
    ).toBeInViewport({ ratio: 1 });
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    await expectNoViolations(page);
    await expect
      .poll(() => onHand(page), { timeout: 15_000 })
      .toEqual(["eggs", "olive oil", "potatoes"]);
    const added = (await getContentGitLog()).filter((subject) =>
      subject.startsWith("Update inventory: +"),
    );
    expect(added).toHaveLength(1);

    await shelved(page).getByRole("button", { name: "Take them off" }).click();
    await expect(shelved(page)).toContainText("Taken off your shelf again.");
    await expect
      .poll(() => onHand(page), { timeout: 15_000 })
      .toEqual(["olive oil"]);
  });

  test("What can I make? knows what was bought", async ({ page }) => {
    await openShop(page);
    await buyFour(page);
    await sheet(page).getByRole("button", { name: "Add 3 things" }).click();
    await shelved(page).getByRole("link", { name: "What can I make?" }).click();
    await expect(page).toHaveURL(/\/make/);
    await expect(page.getByTestId("make-shelf")).toContainText("potatoes", {
      timeout: 30_000,
    });
  });

  test("out of range, it waits on the phone and goes when the editor is back", async ({
    page,
    context,
  }) => {
    await openShop(page);
    await context.setOffline(true);
    await expect(page.getByTestId("shopping-sync")).toContainText("Offline");
    await buyFour(page);
    await sheet(page).getByRole("button", { name: "Add 3 things" }).click();
    await expect(shelved(page)).toContainText(
      "3 things will go on your shelf when the editor is back.",
    );
    expect(await onHand(page)).toEqual(["olive oil"]);

    await context.setOffline(false);
    await expect
      .poll(() => onHand(page), { timeout: 20_000 })
      .toEqual(["eggs", "olive oil", "onions", "potatoes"]);
  });

  test("Not this time puts nothing there, and leaves Undo", async ({
    page,
  }) => {
    await openShop(page);
    await buyFour(page);
    await sheet(page).getByRole("button", { name: "Not this time" }).click();
    await expect(sheet(page)).toHaveCount(0);
    await expect(shelved(page)).toHaveCount(0);
    const undo = bar(page).getByRole("button", { name: "Undo" });
    await expect(undo).toBeFocused();
    await undo.click();
    await expect(page.getByTestId("shopping-progress")).toContainText(
      "4 of 10 ticked",
    );
    expect(await onHand(page)).toEqual(["olive oil"]);
  });
});
