import { test, expect, type Page } from "@playwright/test";
import { expectNoViolations } from "../support/a11y";
import {
  asApp,
  linkMenu,
  menuRow,
  shellReady,
  tab,
  tabRows,
  tabs,
} from "../support/appWindow";
import { expectHydrated } from "../support/hydration";
import { expectPageFits } from "../support/pageWidth";
import { expectCached, serveBuild, waitForWorker } from "./support";

/**
 * 70f: the reader site has the editor's shell (`common/shell/`): the
 * installed app's tabs, resuming from the icon, and kitchen timers above the
 * pages. How the shell itself behaves is the editor's specs' (`app-window`,
 * `app-tabs`, `app-resume`); these are what is the static site's own: files
 * from a host, a service worker, no sign-in, lists in the browser.
 */

const link = (page: Page, name: string) =>
  page.getByRole("banner").getByRole("link", { name, exact: true });
const strip = (page: Page) => page.getByTestId("tab-strip");
const button = (page: Page, name: RegExp) =>
  strip(page).getByRole("button", { name });
const soup = (page: Page) =>
  page.getByRole("heading", { level: 1, name: "Onion Soup" });

test.beforeEach(() => serveBuild("a"));

test.describe("The installed app's shell on the export (70f)", () => {
  test("the manifest brings a launch to the window that is open", async ({
    request,
  }) => {
    const manifest = await (await request.get("/manifest.webmanifest")).json();
    expect(manifest.launch_handler).toEqual({
      client_mode: ["focus-existing", "auto"],
    });
  });

  test("links open as tabs, each with a history of its own", async ({
    page,
    context,
  }) => {
    await asApp(context);
    await page.goto("/");
    await shellReady(page);
    await link(page, "Plans").click({ button: "middle" });
    await expect(tabs(page)).toHaveCount(2);
    await expect(page).toHaveURL(/\/$/);
    await link(page, "Drinks").click();
    await expect(page).toHaveURL(/\/drinks$/);

    await tab(page, /^Plans/).click();
    await expect(page).toHaveURL(/\/groups$/);
    await expect(button(page, /^Back/)).toBeDisabled();
    await tab(page, /^Drinks/).click();
    await expect(page).toHaveURL(/\/drinks$/);
    await button(page, /^Back to /).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(tabs(page)).toHaveCount(2);
    /* The export is dark where the editor's own check is light. */
    await expectNoViolations(page);
  });

  test("the app's menu on a recipe has nothing that edits (70i)", async ({
    page,
    context,
  }) => {
    await asApp(context);
    await page.goto("/recipes");
    await shellReady(page);
    await page
      .getByRole("main")
      .getByRole("link", { name: /Onion Soup/ })
      .first()
      .click({ button: "right" });
    await expect(linkMenu(page).getByRole("button")).toHaveText([
      "Open in new tab",
      "Open in new window",
      "Start cooking",
      "Save",
      "Copy link",
    ]);
    await expectNoViolations(page);
    await menuRow(page, "Open in new tab").click();
    await expect(tabs(page)).toHaveCount(2);
    await expect(page).toHaveURL(/\/recipes$/);
    await tab(page, /^Onion Soup/).click();
    await expect(soup(page)).toBeVisible();
  });

  test("a plan's recipe opens beside it", async ({ page, context }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await asApp(context);
    await page.goto("/group/weeknight-dinners");
    await shellReady(page);
    await strip(page).getByRole("button", { name: "Side by side" }).click();
    await page
      .getByRole("main")
      .getByRole("link", { name: /Onion Soup/ })
      .first()
      .click();
    await expect(soup(page)).toBeVisible();
    await expect(page).toHaveURL(/\/group\/weeknight-dinners$/);
    await expectPageFits(page, "a plan with a recipe beside it");
    await expectNoViolations(page);
  });

  test("a page that sends the reader on is no step of the tab's", async ({
    page,
    context,
  }) => {
    await asApp(context);
    await page.goto("/");
    await shellReady(page);
    await link(page, "Drinks").click();
    await expect(page).toHaveURL(/\/drinks$/);
    /* As a renamed recipe's old address does (`MovedPage`). */
    await page.evaluate(() => location.replace("/groups"));
    await expect(page).toHaveURL(/\/groups$/);
    await expect.poll(() => tabRows(page)).toEqual(["Plans | This page"]);
    await button(page, /^Back to /).click();
    await expect(page).toHaveURL(/\/$/);
  });

  test("the icon brings the tabs and the timer back, with the network gone", async ({
    page,
    context,
  }) => {
    await asApp(context);
    await page.goto("/recipe/onion-soup");
    await shellReady(page);
    await waitForWorker(page);
    /* Again, through the worker, which keeps it. */
    await page.reload();
    await expect(soup(page)).toBeVisible();
    await expectCached(page, "pages-v1", "/recipe/onion-soup");
    const start = page.getByRole("button", {
      name: /^Start timer: 20 minutes/,
    });
    await expectHydrated(start);
    await start.click();
    await expect(page.getByTestId("timer-tray")).toBeVisible();
    await link(page, "Drinks").click({ button: "middle" });
    await expect(tabs(page)).toHaveCount(2);
    /* The app keeps every recipe by itself, a few seconds after it opens. */
    await expectCached(page, "library-v1", "/__library__/about");

    await context.setOffline(true);
    try {
      await page.close({ runBeforeUnload: true });
      const again = await context.newPage();
      /* The start page goes to the saved one with a load of its own. */
      await again.goto("/", { waitUntil: "commit" });
      await expect(again).toHaveURL(/\/recipe\/onion-soup$/);
      await expect(soup(again)).toBeVisible();
      await expect(tabs(again)).toHaveCount(2);
      await expect(
        again.getByTestId("timer-tray").getByRole("timer"),
      ).toHaveText(/^19:\d\d$/);

      /* A page never opened here: drawn from what the app keeps. */
      await tab(again, /^Drinks/).click();
      /* Onion Soup is a kept copy too: wait for the page that is drawn. */
      await expect(again.locator("[data-kept-app]")).toBeAttached();
      await expect(again.locator("[data-kept-note]")).toContainText(
        /^Your kept copy, from .+ today\./,
      );
      await expect(again.getByTestId("offline-page")).toHaveCount(0);
      await expect
        .poll(() => tabRows(again))
        .toEqual(["Onion Soup | /recipe/onion-soup", "Drinks | This page"]);
      await tab(again, /^Onion Soup/).click();
      await expect(soup(again)).toBeVisible();
    } finally {
      await context.setOffline(false);
    }
  });

  test("a line typed on the shopping list isn't dropped unasked", async ({
    page,
    context,
  }) => {
    await asApp(context);
    await page.goto("/shopping");
    await shellReady(page);
    await expect(page.getByTestId("shopping-counts")).toBeVisible();
    const line = page.getByTestId("shopping-add");
    await expectHydrated(line);
    await link(page, "Drinks").click({ button: "middle" });
    await line.fill("2 lemons");
    await tab(page, /^Drinks/).click();
    const question = page.getByRole("alertdialog", {
      name: "Leave this page?",
    });
    await question.getByRole("button", { name: "Stay here" }).click();
    await expect(question).toHaveCount(0);
    await expect(line).toHaveValue("2 lemons");

    /* On the list, it is kept: nothing to ask. */
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(line).toHaveValue("");
    await tab(page, /^Drinks/).click();
    await expect(page).toHaveURL(/\/drinks$/);
  });

  test("a browser tab has no tabs and keeps nothing but its timers", async ({
    page,
  }) => {
    await page.goto("/recipe/onion-soup");
    const start = page.getByRole("button", {
      name: /^Start timer: 20 minutes/,
    });
    await expectHydrated(start);
    await expect(strip(page)).toBeHidden();
    await start.click();
    await link(page, "Drinks").click();
    await expect(page).toHaveURL(/\/drinks$/);
    const tray = page.getByTestId("timer-tray");
    await expect(tray).toContainText("Step 1 · 20 minutes");
    await expect(tray.getByRole("link", { name: "Onion Soup" })).toBeVisible();
    expect(
      await page.evaluate(() =>
        [...Object.keys(localStorage), ...Object.keys(sessionStorage)].filter(
          (key) => key.startsWith("recipe-shell"),
        ),
      ),
    ).toEqual([]);
    await page.reload();
    await expect(tray).toContainText("Step 1 · 20 minutes");
  });
});

test.describe("On a phone (70f)", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const tabsButton = (page: Page) => page.getByTestId("phone-tabs");

  test("the bottom bar has Tabs, with a sheet of them", async ({
    page,
    context,
  }) => {
    await asApp(context);
    await page.goto("/");
    await shellReady(page);
    await expect(strip(page)).toBeHidden();
    await expect(tabsButton(page)).toHaveAttribute(
      "aria-label",
      "Tabs, 1 open",
    );
    await page
      .getByTestId("phone-tab-bar")
      .getByRole("link", { name: "Drinks" })
      .click();
    await expect(page).toHaveURL(/\/drinks$/);
    await tabsButton(page).click();
    const sheet = page.getByRole("dialog", { name: "Tabs" });
    await sheet.getByRole("button", { name: "New tab" }).click();
    await expect(sheet).toHaveCount(0);
    await expect(page).toHaveURL(/\/$/);
    await expect(tabsButton(page)).toHaveAttribute(
      "aria-label",
      "Tabs, 2 open",
    );
    await expectPageFits(page, "a phone with the Tabs button");
    await tabsButton(page).click();
    await expect(sheet.getByTestId("tab-list")).toBeVisible();
    await expectNoViolations(page);
    await sheet.getByRole("button", { name: /^Drinks/ }).click();
    await expect(page).toHaveURL(/\/drinks$/);
  });

  test("a phone's browser has the four links and no Tabs", async ({ page }) => {
    await page.goto("/");
    const bar = page.getByTestId("phone-tab-bar");
    await expect(bar.getByRole("link")).toHaveCount(4);
    await expect(tabsButton(page)).toHaveCount(0);
  });

  test("a reader puts Shopping in the bar, with their own list's count", async ({
    page,
  }) => {
    await page.goto("/");
    const open = page.getByRole("button", { name: "Open menu" });
    await expectHydrated(open);
    await open.click();
    await page
      .getByRole("dialog")
      .getByText("Bottom bar", { exact: true })
      .click();
    const picker = page.getByTestId("phone-bar-picker");
    await picker.getByRole("checkbox", { name: "Drinks" }).click();
    await picker.getByRole("checkbox", { name: "Shopping" }).click();
    await page.keyboard.press("Escape");
    const bar = page.getByTestId("phone-tab-bar");
    await expect(bar.getByRole("link")).toHaveText([
      "Recipes",
      "Shopping",
      "Make",
      "Saved",
    ]);

    await page.goto("/recipe/lemonade");
    const add = page.getByRole("button", { name: "Add to list" });
    await expectHydrated(add);
    await expect(bar.getByTestId("tab-count")).toHaveCount(0);
    await add.click();
    /* Sugar and lemon juice: water is left off, as on the list. */
    await expect(bar.getByTestId("tab-count")).toHaveText("2");
    await bar.getByRole("link", { name: /^Shopping/ }).click();
    await expect(page.getByTestId("shopping-counts")).toContainText("2 to buy");
    await expectPageFits(page, "/shopping with a count in the bar");
  });
});
