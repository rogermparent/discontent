import type { BrowserContext, Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { signIn } from "../support/helpers";
import { expectNoViolations } from "../support/a11y";
import {
  asApp,
  shellReady,
  tab,
  tabRows,
  tabs,
  type Launcher,
} from "../support/appWindow";
import { expectHydrated } from "../support/hydration";
import { expectPageFits } from "../support/pageWidth";
import { fixturePath } from "../support/tasks";

/*
 * 70e: the installed app's tabs: a strip under the masthead, and on a phone
 * a sheet from the bottom bar. Which address belongs to which tab is
 * `test/appShell.test.ts`'s; the one window and its launches are
 * `app-window.spec.ts`'s.
 */

async function open(context: BrowserContext, page: Page, path: string) {
  await asApp(context);
  await page.goto(path);
  await shellReady(page);
}

const link = (page: Page, name: string) =>
  page.getByRole("banner").getByRole("link", { name, exact: true });
const strip = (page: Page) => page.getByTestId("tab-strip");
const button = (page: Page, name: RegExp) =>
  strip(page).getByRole("button", { name });
const question = (page: Page) =>
  page.getByRole("alertdialog", { name: "Leave this page?" });

test.beforeEach(async ({ resetData }) => {
  await resetData("three-recipes");
});

test.describe("70e: the tab strip", () => {
  test("each tab has its own back and forward", async ({ page, context }) => {
    await open(context, page, "/");
    await expect(button(page, /^Back/)).toBeDisabled();
    await link(page, "Drinks").click();
    await expect(page).toHaveURL(/\/drinks$/);
    await link(page, "Plans").click({ modifiers: ["Shift"] });
    await expect(page).toHaveURL(/\/groups$/);
    /* The new tab has been nowhere yet; the browser's Back is a switch. */
    await expect(button(page, /^Back/)).toBeDisabled();

    await tab(page, /^Drinks/).click();
    await expect(page).toHaveURL(/\/drinks$/);
    await button(page, /^Back to /).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(tabs(page)).toHaveCount(2);
    await button(page, /^Forward to Drinks/).click();
    await expect(page).toHaveURL(/\/drinks$/);
    await expect(button(page, /^Forward/)).toBeDisabled();
    expect((await tabRows(page))[1]).toMatch(/\| \/groups$/);

    /* It lasts through a reload, and where the browser's entry is gone. */
    await page.reload();
    await expect(tabs(page)).toHaveCount(2);
    await button(page, /^Back to /).click();
    await expect(page).toHaveURL(/\/$/);
  });

  test("closing the live tab shows the next one, and reopening brings it back", async ({
    page,
    context,
  }) => {
    await open(context, page, "/");
    /* The only tab can't be closed. */
    await expect(button(page, /^Close/)).toHaveCount(0);
    await link(page, "Drinks").click({ button: "middle" });
    await link(page, "Plans").click({ button: "middle" });
    await tab(page, /^Drinks/).click();
    await expect(page).toHaveURL(/\/drinks$/);

    await button(page, /^Close Drinks/).click();
    await expect(page).toHaveURL(/\/groups$/);
    await expect(tabs(page)).toHaveCount(2);

    await button(page, /^All tabs$/).click();
    await page.getByTestId("tab-reopen").click();
    await expect(page).toHaveURL(/\/drinks$/);
    await expect
      .poll(() => tabRows(page))
      .toEqual([
        expect.stringMatching(/\| \/$/),
        expect.stringMatching(/^Drinks.*\| This page$/),
        expect.stringMatching(/\| \/groups$/),
      ]);

    /* A middle click closes one, as in a browser. */
    await tab(page, /^Plans/).click({ button: "middle" });
    await expect(tabs(page)).toHaveCount(2);
    await expect(page).toHaveURL(/\/drinks$/);
  });

  test("a new tab is a page of its own, and Alt with a number or W works", async ({
    page,
    context,
  }) => {
    await open(context, page, "/");
    await button(page, /^New tab$/).click();
    await expect(tabs(page)).toHaveCount(2);
    await link(page, "Drinks").click();
    await expect(page).toHaveURL(/\/drinks$/);
    await page.keyboard.press("Alt+1");
    await expect(page).toHaveURL(/\/$/);
    await page.keyboard.press("Alt+9");
    await expect(page).toHaveURL(/\/drinks$/);
    await page.keyboard.press("Alt+w");
    await expect(page).toHaveURL(/\/$/);
    await expect(tabs(page)).toHaveCount(1);
    await page.keyboard.press("Alt+w");
    await expect(tabs(page)).toHaveCount(1);
  });

  test("Ctrl+Tab goes round the tabs, and Ctrl+Shift+Tab back", async ({
    page,
    context,
  }) => {
    await open(context, page, "/");
    /* With one tab there is nowhere to go. */
    await page.keyboard.press("Control+Tab");
    await expect(page).toHaveURL(/\/$/);
    await link(page, "Drinks").click({ button: "middle" });
    await link(page, "Plans").click({ button: "middle" });
    await expect(tabs(page)).toHaveCount(3);

    await page.keyboard.press("Control+Tab");
    await expect(page).toHaveURL(/\/drinks$/);
    await page.keyboard.press("Control+Tab");
    await expect(page).toHaveURL(/\/groups$/);
    await page.keyboard.press("Control+Tab");
    await expect(page).toHaveURL(/\/$/);
    await page.keyboard.press("Control+Shift+Tab");
    await expect(page).toHaveURL(/\/groups$/);

    /* Pressed twice at once it goes two on, and there and back stays. */
    await page.keyboard.press("Control+Tab");
    await page.keyboard.press("Control+Tab");
    await expect(page).toHaveURL(/\/drinks$/);
    await expect(tab(page, /^Drinks/)).toHaveAttribute("aria-current", "page");
    await page.keyboard.press("Control+Tab");
    await page.keyboard.press("Control+Shift+Tab");
    await page.waitForLoadState("networkidle");
    await expect(page).toHaveURL(/\/drinks$/);
    await expect(tab(page, /^Drinks/)).toHaveAttribute("aria-current", "page");
    await expect(tabs(page)).toHaveCount(3);

    /* Tab alone still moves the focus, not the tab. */
    const search = page.getByRole("button", { name: /^Search \d+ recipes/ });
    await expectHydrated(search);
    await search.focus();
    await page.keyboard.press("Tab");
    await expect(search).not.toBeFocused();
    await expect(page).toHaveURL(/\/drinks$/);
  });

  test("Ctrl+Tab from a form keeps what was typed, and asks where it can't", async ({
    page,
    context,
  }) => {
    await asApp(context);
    await page.goto("/");
    await signIn(page);
    await expect(
      page.getByRole("button", { name: "Sign Out", exact: true }),
    ).toBeVisible();
    await page.goto("/new-recipe");
    await shellReady(page);
    await link(page, "Drinks").click({ button: "middle" });
    /* The start page it signed in on, the form, and Drinks. */
    await expect(tabs(page)).toHaveCount(3);
    const name = page.getByLabel("Name", { exact: true }).first();
    await expectHydrated(name);
    await name.pressSequentially("Half a recipe");
    /* From the field itself, at once. */
    await page.keyboard.press("Control+Tab");
    await expect(page).toHaveURL(/\/drinks$/);
    await page.keyboard.press("Control+Shift+Tab");
    await expect(page).toHaveURL(/\/new-recipe$/);
    await expect(name).toHaveValue("Half a recipe");

    /* A picked photo can't be kept (70d). */
    await expectHydrated(name);
    await page
      .locator('input[type="file"][name="image"]')
      .setInputFiles(fixturePath("images", "recipe-6-test-image.png"));
    await expect(page.locator("[data-holds-work]")).not.toHaveCount(0);
    await name.focus();
    await page.keyboard.press("Control+Tab");
    await expect(question(page)).toBeVisible();
    /* While it asks, the keys do nothing. */
    await page.keyboard.press("Control+Tab");
    await question(page).getByRole("button", { name: "Stay here" }).click();
    await expect(question(page)).toHaveCount(0);
    await expect(page).toHaveURL(/\/new-recipe$/);
    await expect(name).toHaveValue("Half a recipe");
  });

  test("leaving a form with a picked photo asks; an untouched one doesn't", async ({
    page,
    context,
  }) => {
    await asApp(context);
    await page.goto("/");
    await signIn(page);
    await expect(
      page.getByRole("button", { name: "Sign Out", exact: true }),
    ).toBeVisible();
    await page.goto("/new-recipe");
    await shellReady(page);
    await link(page, "Drinks").click({ button: "middle" });
    await tab(page, /^Drinks/).click();
    await expect(page).toHaveURL(/\/drinks$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/new-recipe$/);

    const name = page.getByLabel("Name", { exact: true }).first();
    await expectHydrated(name);
    await name.fill("Half a recipe");
    /* Typing is kept as a draft (70d); a picked photo can't be. */
    await page
      .locator('input[type="file"][name="image"]')
      .setInputFiles(fixturePath("images", "recipe-6-test-image.png"));
    await expect(page.locator("[data-holds-work]")).not.toHaveCount(0);
    await strip(page)
      .locator("[data-current]")
      .getByRole("button", { name: /^Close/ })
      .click();
    await question(page).getByRole("button", { name: "Stay here" }).click();
    await expect(question(page)).toHaveCount(0);
    await expect(name).toHaveValue("Half a recipe");
    await page.keyboard.press("Alt+9");
    await expect(question(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(/\/new-recipe$/);
    await expect(name).toHaveValue("Half a recipe");

    /* Opening behind it asks nothing. */
    await link(page, "Plans").click({ button: "middle" });
    await expect(page.getByTestId("shell-notice")).toContainText("Plans");
    await expect(question(page)).toHaveCount(0);

    await tab(page, /^Drinks/).click();
    await question(page)
      .getByRole("button", { name: "Leave", exact: true })
      .click();
    await expect(page).toHaveURL(/\/drinks$/);
  });

  test("another window's tabs are listed, and open here too", async ({
    page,
    context,
  }) => {
    await open(context, page, "/drinks");
    await button(page, /^All tabs$/).click();
    const list = page.getByRole("dialog", { name: "All tabs" });
    const opened = context.waitForEvent("page");
    await list.getByRole("button", { name: /in new window$/ }).click();
    const second = await opened;
    await shellReady(second);
    await link(second, "Plans").click();
    await expect(second).toHaveURL(/\/groups$/);

    await page.bringToFront();
    await button(page, /^All tabs$/).click();
    const others = page.getByTestId("tab-list-others");
    await expect(others.getByRole("button")).toHaveCount(1);
    await others.getByRole("button", { name: /^Plans/ }).click();
    await expect(page).toHaveURL(/\/groups$/);
    await expect(tabs(page)).toHaveCount(2);

    await second.close({ runBeforeUnload: true });
    await button(page, /^All tabs$/).click();
    await expect(list).toBeVisible();
    await expect(others).toHaveCount(0);
  });

  test("a closed app comes back with each tab's own history", async ({
    page,
    context,
  }) => {
    await open(context, page, "/");
    await link(page, "Drinks").click();
    await expect(page).toHaveURL(/\/drinks$/);
    await expect(button(page, /^Back to /)).toBeEnabled();
    await page.close({ runBeforeUnload: true });
    const again = await context.newPage();
    await again.goto("/");
    await expect(again).toHaveURL(/\/drinks$/);
    await button(again, /^Back to /).click();
    await expect(again).toHaveURL(/\/$/);
    await button(again, /^Forward to /).click();
    await expect(again).toHaveURL(/\/drinks$/);
    await expect(tabs(again)).toHaveCount(1);
  });

  test("it takes its room, pins under the masthead and passes axe", async ({
    page,
    context,
  }) => {
    await open(context, page, "/");
    for (const name of ["Drinks", "Plans", "Saved"]) {
      await link(page, name).click({ button: "middle" });
    }
    await expect(tabs(page)).toHaveCount(4);
    const edges = () =>
      page.evaluate(() => {
        const box = (selector: string) =>
          document.querySelector(selector)!.getBoundingClientRect();
        return {
          masthead: Math.round(box("header").bottom),
          strip: Math.round(box("[data-tab-strip]").top),
        };
      });
    expect(await edges()).toEqual({ masthead: 56, strip: 56 });
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect.poll(edges).toEqual({ masthead: 56, strip: 56 });
    await expectNoViolations(page);
    await page.setViewportSize({ width: 660, height: 800 });
    await expect(strip(page)).toBeVisible();
    await expectPageFits(page, "a narrow window with four tabs");
  });

  /* The browser alone can hide its title bar, and says where its buttons
   * are: here the stand-in says it has, and the strip is as high as it is
   * anywhere (`docs/title-bar.md`). */
  test("with the window's title bar the tabs are its top, and nothing is under them", async ({
    page,
    context,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await open(context, page, "/recipe/first-recipe");
    await link(page, "Drinks").click({ button: "middle" });
    await expect(tabs(page)).toHaveCount(2);
    const give = (given: boolean) =>
      page.evaluate(
        (to) =>
          (window as unknown as { launcher: Launcher }).launcher.titleBar(to),
        given,
      );
    const tops = () =>
      page.evaluate(() => {
        const box = (selector: string) =>
          document.querySelector(selector)!.getBoundingClientRect();
        return {
          strip: Math.round(box("[data-tab-strip]").top),
          under: Math.round(box("header").top - box("[data-tab-strip]").bottom),
        };
      });
    await give(true);
    await expect.poll(tops).toEqual({ strip: 0, under: 0 });
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect.poll(tops).toEqual({ strip: 0, under: 0 });
    await expectNoViolations(page);

    /* What covers the window leaves its title bar alone. */
    await page.getByRole("button", { name: "Cook view" }).click();
    const cook = page.getByTestId("focus-view");
    await expect(cook).toBeVisible();
    expect((await cook.boundingBox())!.y).toBe(
      (await strip(page).boundingBox())!.height,
    );
    await page.keyboard.press("Escape");
    await expect(cook).toHaveCount(0);

    /* Tiled narrow, it is still the window's top. */
    await page.setViewportSize({ width: 420, height: 800 });
    await expect(tabs(page)).toHaveCount(2);
    await expect.poll(tops).toEqual({ strip: 0, under: 0 });
    await expectPageFits(page, "a narrow window with its title bar");

    await page.setViewportSize({ width: 1280, height: 800 });
    await give(false);
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect
      .poll(async () => (await strip(page).boundingBox())!.y)
      .toBe(56);
  });

  test("a browser tab has no strip", async ({ page }) => {
    await page.goto("/");
    await expectHydrated(
      page.getByRole("button", { name: /^Search \d+ recipes/ }),
    );
    await expect(strip(page)).toBeHidden();
    await expect(tabs(page)).toHaveCount(0);
  });
});

test.describe("70e: the phone's Tabs sheet @mobile", () => {
  const bar = (page: Page) => page.getByTestId("phone-tab-bar");
  const sheet = (page: Page) => page.getByRole("dialog", { name: "Tabs" });
  const tabsButton = (page: Page) => bar(page).getByTestId("phone-tabs");
  /** Once the sheet before has slid away. */
  const openSheet = async (page: Page) => {
    await expect(sheet(page)).toHaveCount(0);
    await tabsButton(page).click();
    await expect(sheet(page)).toBeVisible();
  };

  test("opens tabs, switches, steps back, closes and reopens", async ({
    page,
    context,
  }) => {
    await open(context, page, "/");
    await expect(strip(page)).toBeHidden();
    await expect(tabsButton(page)).toHaveAttribute(
      "aria-label",
      "Tabs, 1 open",
    );
    await bar(page).getByRole("link", { name: "Drinks" }).click();
    await expect(page).toHaveURL(/\/drinks$/);

    await openSheet(page);
    await sheet(page).getByRole("button", { name: "New tab" }).click();
    await expect(sheet(page)).toHaveCount(0);
    await expect(page).toHaveURL(/\/$/);
    await expect(tabsButton(page)).toHaveAttribute(
      "aria-label",
      "Tabs, 2 open",
    );

    await openSheet(page);
    await expect(sheet(page).getByTestId("tab-list")).toBeVisible();
    await expectNoViolations(page);
    await sheet(page)
      .getByRole("button", { name: /^Drinks/ })
      .click();
    await expect(page).toHaveURL(/\/drinks$/);

    await openSheet(page);
    const back = sheet(page).getByRole("button", { name: /^Back/ });
    await expect(back).toHaveAccessibleName(/^Back to /);
    await back.click();
    await expect(page).toHaveURL(/\/$/);

    await openSheet(page);
    await sheet(page)
      .getByRole("button", { name: /^Close / })
      .last()
      .click();
    await expect(tabsButton(page)).toHaveAttribute(
      "aria-label",
      "Tabs, 1 open",
    );
    await sheet(page).getByTestId("tab-reopen").click();
    await expect(tabsButton(page)).toHaveAttribute(
      "aria-label",
      "Tabs, 2 open",
    );
    await expectPageFits(page, "a phone with the Tabs button");
  });

  test("a phone's browser has the four links and no Tabs", async ({ page }) => {
    await page.goto("/");
    await expect(bar(page).getByRole("link")).toHaveCount(4);
    await expect(tabsButton(page)).toHaveCount(0);
  });
});
