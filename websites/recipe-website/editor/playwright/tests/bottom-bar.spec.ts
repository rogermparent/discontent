import type { Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { expectNoViolations } from "../support/a11y";
import { asApp, shellReady } from "../support/appWindow";
import { fillSignInForm } from "../support/helpers";
import { expectHydrated } from "../support/hydration";
import { expectPageFits } from "../support/pageWidth";

/*
 * The phone's bottom bar holds the four pages picked on this device
 * (docs/bottom-bar.md), with how many things are left to buy on Shopping.
 * What the bar is before anyone picks is `header.spec.ts`'s.
 */

const bar = (page: Page) => page.getByTestId("phone-tab-bar");
const count = (page: Page) => bar(page).getByTestId("tab-count");
const picker = (page: Page) => page.getByTestId("phone-bar-picker");
const box = (page: Page, name: string) =>
  picker(page).getByRole("checkbox", { name, exact: true });

/** Untick each `out` and tick each `into` in its place. */
async function swap(page: Page, out: string[], into: string[]) {
  await expectHydrated(box(page, out[0]));
  for (const [at, name] of out.entries()) {
    await box(page, name).click();
    await expect(box(page, name)).not.toBeChecked();
    await box(page, into[at]).click();
    await expect(box(page, into[at])).toBeChecked();
  }
}

async function openMenuPicker(page: Page) {
  const open = page.getByRole("button", { name: "Open menu" });
  await expectHydrated(open);
  await open.click();
  await page
    .getByRole("dialog")
    .getByText("Bottom bar", { exact: true })
    .click();
  await expect(picker(page)).toBeVisible();
}

test.describe("The phone's bottom bar @mobile", () => {
  test("a guest swaps a page from the menu, and never sees Shopping", async ({
    page,
    resetData,
  }) => {
    await resetData("three-recipes");
    await page.goto("/");
    await openMenuPicker(page);
    await expect(picker(page).getByRole("checkbox")).toHaveCount(5);
    await expect(box(page, "Shopping")).toHaveCount(0);
    await expect(box(page, "Plans")).toBeDisabled();
    await expectPageFits(page, "the menu with the picker open");
    await swap(page, ["Drinks"], ["Plans"]);
    /* The menu's rows stay where they are while it is open. */
    await expect(
      page.getByRole("dialog").getByRole("link", { name: "Plans" }),
    ).toBeVisible();
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await expectNoViolations(page, { include: ['[role="dialog"]'] });
    }

    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const picked = ["Recipes", "Plans", "Make", "Saved"];
    await expect(bar(page).getByRole("link")).toHaveText(picked);
    await bar(page).getByRole("link", { name: "Plans" }).click();
    await expect(page).toHaveURL(/\/groups$/);
    await page.reload();
    await expect(bar(page).getByRole("link")).toHaveText(picked);

    /* What left the bar is in the menu now. */
    await page.getByRole("button", { name: "Open menu" }).click();
    const menu = page.getByRole("dialog");
    await expect(menu.getByRole("link", { name: "Drinks" })).toBeVisible();
    await expect(menu.getByRole("link", { name: "Plans" })).toHaveCount(0);
  });

  test("Settings puts Plans and Shopping there, with what is left to buy", async ({
    page,
    context,
    resetData,
    initializeContentGit,
  }) => {
    test.slow();
    await resetData("shopping");
    await initializeContentGit();
    /* The installed app: its Tabs stay the fifth. */
    await asApp(context);
    await page.goto("/settings/bottom-bar");
    await fillSignInForm(page);
    await shellReady(page);
    await expect(
      page.getByRole("heading", { name: "Bottom bar" }),
    ).toBeVisible();
    await swap(page, ["Drinks", "Saved"], ["Plans", "Shopping"]);
    const tabs = bar(page).getByRole("link");
    await expect(tabs).toHaveText(["Recipes", "Plans", "Shopping", "Make"]);
    await expect(bar(page).getByTestId("phone-tabs")).toBeVisible();
    await expect(count(page)).toHaveCount(0);
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      /* The app's own Tabs button is `app-tabs.spec.ts`'s: axe wants its
       * number ("1 Tabs") in the name it has had since 70e. */
      await expectNoViolations(page, {
        disable: ["target-size"],
        exclude: ['[data-testid="phone-tabs"]'],
      });
    }

    const added = await page.request.post("/api/shopping", {
      data: { group: "week-of-oct-19" },
    });
    expect(added.ok()).toBe(true);
    /* A number under a minute old isn't asked for again by itself. */
    await page.evaluate(() =>
      localStorage.removeItem("app-state:v1:shopping-left:"),
    );
    await page.goto("/recipes");
    await expect(count(page)).toHaveText("10");
    await expectPageFits(page, "/recipes with a count on Shopping");
    /* Inside its tab, clear of the words. */
    const tab = (await tabs.nth(2).boundingBox())!;
    const bubble = (await count(page).boundingBox())!;
    expect(bubble.x + bubble.width).toBeLessThanOrEqual(tab.x + tab.width);
    expect(bubble.y).toBeGreaterThanOrEqual(tab.y);

    await bar(page)
      .getByRole("link", { name: /^Shopping ?, 10 left to buy$/ })
      .click();
    await expect(page).toHaveURL(/\/shopping/);
    await expect(page.getByTestId("shopping-progress")).toContainText(
      "10 left",
    );
    await page.getByLabel("10 eggs", { exact: true }).click();
    await expect(page.getByTestId("shopping-progress")).toContainText("9 left");
    await expect(count(page)).toHaveText("9");
    await bar(page).getByRole("link", { name: "Plans" }).click();
    await expect(page).toHaveURL(/\/groups$/);
    await expect(count(page)).toHaveText("9");

    /* Signed out, the pick stays and Shopping gives up its place. */
    await context.clearCookies();
    await page.goto("/recipes");
    await expect(tabs).toHaveText(["Recipes", "Drinks", "Plans", "Make"]);
    await expect(count(page)).toHaveCount(0);
  });
});
