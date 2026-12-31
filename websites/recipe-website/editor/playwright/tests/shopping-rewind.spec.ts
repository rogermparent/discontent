import type { Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { expectNoViolationsScrolled } from "../support/a11y";
import { fillSignInForm } from "../support/helpers";
import { expectHydrated } from "../support/hydration";

/*
 * Rewind on the shopping list (docs/shopping-rewind.md): the list as it was
 * after any of its changes, and lines put back from there.
 */

const strip = (page: Page) =>
  page.getByRole("slider", { name: "Go back in time" });
const rows = (page: Page) => page.getByTestId("rewind-row");

test.describe("Rewind on the shopping list", () => {
  let token: string;
  test.beforeEach(
    async ({ resetData, initializeContentGit, createApiToken }) => {
      await resetData("shopping");
      await initializeContentGit();
      token = await createApiToken();
    },
  );

  /** Three things to buy, milk ticked, then all of it cleared by mistake. */
  async function clearedByMistake(page: Page) {
    const send = async (method: string, data?: object, query = "") => {
      const response = await page.request.fetch(`/api/shopping${query}`, {
        method,
        headers: { authorization: `Bearer ${token}` },
        ...(data ? { data } : {}),
      });
      expect(response.ok(), await response.text()).toBe(true);
    };
    await send("POST", { items: ["6 eggs", "1 gallon milk"] });
    await send("POST", { items: ["paper towels"] });
    await send("PATCH", { names: ["milk"] });
    await send("DELETE", undefined, "?scope=all");
  }

  test("an emptied list is seen as it was, and put back @mobile", async ({
    page,
    getContentGitLog,
  }) => {
    await clearedByMistake(page);
    await page.goto("/shopping");
    await fillSignInForm(page);
    const way = page.getByRole("link", { name: "See what was on it" });
    await expect(way).toBeVisible();
    await way.click();
    await expect(page.getByRole("heading", { name: "Rewind" })).toBeVisible();
    await expectHydrated(strip(page));
    await expect(rows(page)).toHaveCount(0);
    await expectNoViolationsScrolled(page);

    /* One dot back: what was there just before. */
    await strip(page).focus();
    await page.keyboard.press("ArrowLeft");
    await expect(rows(page)).toHaveCount(3);
    await expect(page.getByTestId("rewind-moment")).toContainText("Ticked");
    await expectNoViolationsScrolled(page);

    const commits = (await getContentGitLog()).length;
    await page.getByRole("button", { name: "Put back all 2" }).click();
    await expect(
      page.getByText("2 lines are on the list again."),
    ).toBeVisible();
    await expect(strip(page)).toHaveAttribute("aria-valuetext", "Now");
    await expect(rows(page)).toHaveCount(2);
    expect((await getContentGitLog()).length).toBe(commits + 1);

    await page.getByRole("link", { name: "Back to the shopping list" }).click();
    await expect(page.getByTestId("shopping-row")).toHaveCount(2);
  });

  test("the strip is dragged, and one line put back", async ({ page }) => {
    await clearedByMistake(page);
    await page.goto("/shopping/rewind");
    await fillSignInForm(page);
    await expectHydrated(strip(page));
    const box = (await page.getByTestId("rewind-strip").boundingBox())!;
    await page.mouse.move(box.x + box.width - 25, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 22, box.y + box.height / 2, { steps: 5 });
    await page.mouse.up();
    await expect(rows(page)).toHaveCount(2);
    await page.getByRole("button", { name: "Put back 6 eggs" }).click();
    await expect(page.getByText("6 eggs is on the list again.")).toBeVisible();
    await expect(rows(page)).toHaveCount(1);
  });

  test("its button is on the list's Plan side, and fits @mobile", async ({
    page,
  }) => {
    const response = await page.request.post("/api/shopping", {
      headers: { authorization: `Bearer ${token}` },
      data: { items: ["6 eggs", "1 gallon milk"] },
    });
    expect(response.ok(), await response.text()).toBe(true);
    await page.goto("/shopping");
    await fillSignInForm(page);
    await expect(page.getByTestId("shopping-page")).toHaveAttribute(
      "data-ready",
      "true",
    );
    await page
      .getByRole("group", { name: "Mode" })
      .getByRole("button", { name: "Plan" })
      .click();
    const button = page.getByRole("link", { name: "Rewind", exact: true });
    await button.scrollIntoViewIfNeeded();
    await expect(button).toBeVisible();
    const box = (await button.boundingBox())!;
    const width = page.viewportSize()!.width;
    expect(box.height).toBeGreaterThanOrEqual(40);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await button.click();
    await expect(page.getByRole("heading", { name: "Rewind" })).toBeVisible();
    await expect(rows(page)).toHaveCount(2);
  });
});
