import type { Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { fillSignInForm } from "../support/helpers";

/*
 * One shopping list open on two phones (`docs/shopping-live.md`): each shows
 * what the other ticks without being touched, and a tick made out of range
 * arrives and is never drawn undone. Each phone is a browser context of its
 * own, so nothing passes between them but the editor.
 */

const chip = (page: Page) => page.getByTestId("shopping-sync");
const line = (page: Page, text: string) =>
  page.getByLabel(text, { exact: true });

async function openList(page: Page) {
  await page.goto("/shopping");
  await fillSignInForm(page);
  await expect(page.getByTestId("shopping-page")).toHaveAttribute(
    "data-ready",
    "true",
    { timeout: 30_000 },
  );
}

/** In how many frames `text`'s box is drawn ticked and unticked from now on. */
async function watchBox(page: Page, text: string) {
  await page.evaluate((name) => {
    const seen = { ticked: 0, undone: 0 };
    (window as unknown as { seen: typeof seen }).seen = seen;
    const look = () => {
      for (const box of document.querySelectorAll<HTMLInputElement>(
        "input[type=checkbox]",
      )) {
        if (box.labels?.[0]?.textContent?.trim() !== name) continue;
        seen[box.checked ? "ticked" : "undone"] += 1;
      }
      requestAnimationFrame(look);
    };
    look();
  }, text);
  return () =>
    page.evaluate(
      () =>
        (window as unknown as { seen: { ticked: number; undone: number } })
          .seen,
    );
}

test.describe("One shopping list on two phones", () => {
  test.beforeEach(async ({ resetData, initializeContentGit }) => {
    await resetData("shopping");
    await initializeContentGit();
  });

  test("each shows what the other ticks, and a tick made out of range arrives", async ({
    page,
    context,
    browser,
  }) => {
    test.slow();
    await openList(page);
    const added = await page.request.post("/api/shopping", {
      data: { items: ["paper towels", "saffron", "birthday candles"] },
    });
    expect(added.ok()).toBe(true);
    /* The lines themselves are heard: nobody reloads. */
    await expect(line(page, "saffron")).toBeVisible({ timeout: 10_000 });

    const other = await browser.newContext();
    try {
      const second = await other.newPage();
      await openList(second);

      await line(page, "paper towels").check();
      await expect(line(second, "paper towels")).toBeChecked({
        timeout: 10_000,
      });
      /* …and it says so, and that the list is open on both. */
      await expect(second.getByTestId("shopping-just-now")).toContainText(
        "Just ticked elsewhere: paper towels",
      );
      await expect(page.getByTestId("shopping-just-now")).not.toContainText(
        "ticked elsewhere",
      );
      await expect(page.getByTestId("shopping-screens")).toContainText("2");
      /* What is ticked is folded away under the list. */
      await second.locator("summary", { hasText: "Checked (1)" }).click();
      await line(second, "paper towels").uncheck();
      await expect(line(page, "paper towels")).not.toBeChecked({
        timeout: 10_000,
      });

      /* The first goes out of range, ticks, and the second shops on. */
      await context.setOffline(true);
      await expect(chip(page)).toContainText("Offline");
      await line(page, "saffron").check();
      const drawn = await watchBox(page, "saffron");
      await line(second, "birthday candles").check();
      await expect
        .poll(async () => {
          const { items } = (await (
            await second.request.get("/api/shopping")
          ).json()) as { items: { text: string; checked?: boolean }[] };
          return items.find((item) => item.text === "birthday candles")
            ?.checked;
        })
        .toBe(true);
      await expect(line(second, "saffron")).not.toBeChecked();

      await context.setOffline(false);
      await expect(line(page, "birthday candles")).toBeChecked({
        timeout: 15_000,
      });
      await expect(line(second, "saffron")).toBeChecked({ timeout: 15_000 });
      await expect(line(page, "saffron")).toBeChecked();
      const { ticked, undone } = await drawn();
      expect(ticked).toBeGreaterThan(0);
      expect(undone).toBe(0);
    } finally {
      await context.setOffline(false);
      await other.close();
    }
  });
});
