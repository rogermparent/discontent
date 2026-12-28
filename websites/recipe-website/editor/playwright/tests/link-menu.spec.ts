import type { BrowserContext, Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { signIn } from "../support/helpers";
import { expectNoViolations } from "../support/a11y";
import {
  asApp,
  hold,
  linkMenu,
  menuRow,
  shellReady,
  tab,
  tabs,
} from "../support/appWindow";
import { expectHydrated } from "../support/hydration";

/*
 * 70i: the installed app's own menu on a link, held down on a phone and
 * right-clicked on a desktop. Which links it takes from the browser is
 * `test/linkMenu.test.tsx`'s.
 *
 * `three-recipes-groups`: "Week of May 4" (three rows, not the third recipe)
 * and "Weeknight Favourites" (which has it).
 */

async function openRecipes(
  context: BrowserContext,
  page: Page,
  signedIn = false,
) {
  await asApp(context);
  await page.goto("/recipes");
  if (signedIn) {
    await signIn(page);
    await expect(
      page.getByRole("button", { name: "Sign Out", exact: true }),
    ).toBeVisible();
    await page.goto("/recipes");
  }
  await shellReady(page);
}

const recipe = (page: Page, name: string) =>
  page
    .getByRole("main")
    .getByRole("link", { name: new RegExp(name) })
    .first();
const rows = (page: Page) => linkMenu(page).getByRole("button");
const notice = (page: Page) => page.getByTestId("shell-notice");

test.beforeEach(async ({ resetData }) => {
  await resetData("three-recipes-groups");
});

test.describe("70i: the menu on a link", () => {
  test("a right-click opens it at the pointer, and a tab opens behind", async ({
    page,
    context,
  }) => {
    await openRecipes(context, page);
    await recipe(page, "Third Recipe").click({ button: "right" });
    await expect(linkMenu(page)).toHaveAccessibleName("Third Recipe");
    /* A guest: nothing that edits. */
    await expect(rows(page)).toHaveText([
      "Open in new tab",
      "Open in new window",
      "Start cooking",
      "Save",
      "Copy link",
    ]);
    await expect(rows(page).first()).toBeFocused();
    await expectNoViolations(page);
    await menuRow(page, "Open in new tab").click();
    await expect(linkMenu(page)).toHaveCount(0);
    await expect(notice(page)).toContainText(
      "Opened behind this page: Third Recipe",
    );
    await expect(page).toHaveURL(/\/recipes$/);
    await expect(tabs(page)).toHaveCount(2);
    await tab(page, /^Third Recipe/).click();
    await expect(page).toHaveURL(/\/recipe\/third-recipe$/);
  });

  test("the keyboard opens it, walks it and gets its link back", async ({
    page,
    context,
  }) => {
    await openRecipes(context, page);
    const link = recipe(page, "Third Recipe");
    await link.focus();
    await page.keyboard.press("Shift+F10");
    await expect(rows(page).first()).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(menuRow(page, "Copy link")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(linkMenu(page)).toHaveCount(0);
    await expect(link).toBeFocused();
  });

  test("copies a link, and ⌘K copies this page's", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await openRecipes(context, page);
    const copied = () => page.evaluate(() => navigator.clipboard.readText());
    await recipe(page, "Third Recipe").click({ button: "right" });
    await menuRow(page, "Copy link").click();
    await expect(notice(page)).toContainText("Link copied");
    expect(new URL(await copied()).pathname).toBe("/recipe/third-recipe");

    await page.keyboard.press("ControlOrMeta+k");
    await page.getByRole("option", { name: "Copy link to this page" }).click();
    await expect
      .poll(async () => new URL(await copied()).pathname)
      .toBe("/recipes");
  });

  test("saves a recipe, cooks it, and offers to carry on", async ({
    page,
    context,
    resetData,
  }) => {
    await resetData("shopping");
    await openRecipes(context, page);
    await recipe(page, "Onion Soup").click({ button: "right" });
    await menuRow(page, "Save").click();
    await expect(notice(page)).toContainText("Saved Onion Soup");
    await recipe(page, "Onion Soup").click({ button: "right" });
    await expect(menuRow(page, "Take off Saved")).toBeVisible();
    await menuRow(page, "Start cooking").click();
    /* Cold `next dev` compiles the recipe page on this click. */
    const view = page.getByRole("dialog", { name: /Cook view/ });
    await expect(view).toBeVisible({ timeout: 30_000 });
    await page.goto("/recipes");
    await shellReady(page);
    await recipe(page, "Onion Soup").click({ button: "right" });
    await expect(menuRow(page, "Carry on cooking")).toBeVisible();
  });

  test("an owner edits or features the recipe from its link", async ({
    page,
    context,
  }) => {
    await openRecipes(context, page, true);
    await recipe(page, "Third Recipe").click({ button: "right" });
    await expect(rows(page)).toHaveText([
      "Open in new tab",
      "Open in new window",
      "Start cooking",
      "Save",
      "Add to a plan…",
      "Add to shopping list",
      "Edit",
      "Feature on the homepage",
      "Share…",
    ]);
    await expectNoViolations(page);
    await menuRow(page, "Edit").click();
    await expect(page).toHaveURL(/\/recipe\/third-recipe\/edit$/, {
      timeout: 30_000,
    });
  });

  test("an owner's Share… has a link to each site", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await openRecipes(context, page, true);
    await recipe(page, "Third Recipe").click({ button: "right" });
    /* The last of ten rows: a menu taller than the room scrolls to it. */
    await menuRow(page, "Share…").click();
    /* No public site is set here: it says where to set it. */
    const site = page.getByTestId("link-menu-share-public");
    await expect(site).toContainText("Needs your public site’s address");
    await expect(site.getByRole("button", { name: "Copy" })).toBeDisabled();
    const editor = page.getByTestId("link-menu-share-editor");
    await expect(editor).toContainText("Opens on this computer only.");
    await expectNoViolations(page);
    await editor.getByRole("button", { name: "Copy" }).click();
    await expect(notice(page)).toContainText("Link copied");
    await expect(linkMenu(page)).toHaveCount(0);
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      new URL("/recipe/third-recipe", page.url()).href,
    );
  });

  test("an owner adds the recipe to a plan without opening it", async ({
    page,
    context,
    initializeContentGit,
    getContentGitLog,
  }) => {
    await initializeContentGit();
    await openRecipes(context, page, true);
    await recipe(page, "Third Recipe").click({ button: "right" });
    await menuRow(page, "Add to a plan…").click();
    const groups = page.getByTestId("link-menu-group-row");
    await expect(groups).toHaveCount(2);
    await expect(groups.nth(1)).toContainText("Already in it");
    await page.keyboard.press("ArrowDown");
    await expect(groups.first()).toBeFocused();
    await expectNoViolations(page);
    await groups.first().click();
    await expect(notice(page)).toContainText("Added to Week of May 4");
    await expect(linkMenu(page)).toHaveCount(0);
    await expect(page).toHaveURL(/\/recipes$/);
    expect(await getContentGitLog()).toHaveLength(2);
    await notice(page).getByRole("link", { name: "Open" }).click();
    /* Cold `next dev` compiles the group page on this click. */
    await expect(page).toHaveURL(/\/group\/week-of-may-4$/, {
      timeout: 30_000,
    });
    await expect(page.getByTestId("group-item")).toHaveCount(4);

    /* Only a recipe has it. */
    await page
      .getByRole("banner")
      .getByRole("link", { name: "Drinks", exact: true })
      .click({ button: "right" });
    await expect(menuRow(page, "Copy link")).toBeVisible();
    await expect(menuRow(page, "Add to a plan…")).toHaveCount(0);
  });

  test("an owner adds a recipe to the shopping list, asked only with several", async ({
    page,
    context,
    resetData,
    initializeContentGit,
    getContentGitLog,
  }) => {
    await resetData("shopping");
    await initializeContentGit();
    await openRecipes(context, page, true);
    const itemsOn = async (list: string) => {
      const response = await page.request.get(`/api/shopping?list=${list}`);
      return ((await response.json()) as { items: unknown[] }).items.length;
    };
    const ask = async () => {
      await recipe(page, "Onion Soup").click({ button: "right" });
      await menuRow(page, "Add to shopping list").click();
    };

    await ask();
    await expect(notice(page)).toContainText(
      /\d+ items? added to the shopping list\./,
    );
    await expect(linkMenu(page)).toHaveCount(0);
    await expect(page).toHaveURL(/\/recipes$/);
    /* Once, however often the menu rendered meanwhile. */
    expect(await getContentGitLog()).toHaveLength(2);
    const once = await itemsOn("main");
    expect(once).toBeGreaterThan(0);

    const made = await page.request.post("/api/shopping/lists", {
      data: { name: "Party" },
    });
    const { id } = ((await made.json()) as { list: { id: string } }).list;

    /* At the scale the recipe was left at. */
    await page.goto("/recipe/onion-soup");
    const scale = page.getByLabel("Multiply");
    await expectHydrated(scale);
    await scale.fill("2");
    await page.goto("/recipes");
    await shellReady(page);

    await ask();
    const lists = page.getByTestId("link-menu-shopping-row");
    /* The one used last comes first. */
    await expect(lists).toHaveText([/^Main list/, /^Party/]);
    await expectNoViolations(page);
    await lists.nth(1).click();
    await expect(notice(page)).toContainText('added to "Party". At 2×.');
    expect(await itemsOn("main")).toBe(once);
    expect(await itemsOn(id)).toBe(once);
    await notice(page).getByRole("link", { name: "Open" }).click();
    await expect(page).toHaveURL(new RegExp(`/shopping\\?list=${id}$`), {
      timeout: 30_000,
    });
  });

  test("a browser tab keeps the browser's menu", async ({ page }) => {
    await page.goto("/recipes");
    await expectHydrated(
      page.getByRole("button", { name: /^Search \d+ recipes/ }),
    );
    await page.evaluate(() =>
      window.addEventListener("contextmenu", (event) => {
        document.title = `cancelled: ${event.defaultPrevented}`;
      }),
    );
    await recipe(page, "Third Recipe").click({ button: "right" });
    await expect(page).toHaveTitle("cancelled: false");
    await expect(linkMenu(page)).toHaveCount(0);
  });
});

test.describe("70i: a link held down on a phone @mobile", () => {
  const tabsButton = (page: Page) => page.getByTestId("phone-tabs");
  const shows = (page: Page) => () => expect(linkMenu(page)).toBeVisible();

  test("the sheet opens a tab behind; lifting the finger opens nothing", async ({
    page,
    context,
  }) => {
    await openRecipes(context, page);
    await hold(page, recipe(page, "Third Recipe"), shows(page));
    await expect(linkMenu(page)).toHaveAccessibleName("Third Recipe");
    await expect(linkMenu(page)).toHaveAccessibleDescription(
      "/recipe/third-recipe",
    );
    await expect(page).toHaveURL(/\/recipes$/);
    await expect(menuRow(page, "Open in new window")).toHaveCount(0);
    await expectNoViolations(page);
    await menuRow(page, "Open in new tab").click();
    await expect(notice(page)).toContainText("Third Recipe");
    await expect(tabsButton(page)).toHaveAttribute(
      "aria-label",
      "Tabs, 2 open",
    );
    await expect(page).toHaveURL(/\/recipes$/);
    /* A tap is still a tap. */
    await recipe(page, "Second Recipe").tap();
    await expect(page).toHaveURL(/\/recipe\/second-recipe$/);
  });

  test("an owner's sheet adds a recipe to a plan", async ({
    page,
    context,
    initializeContentGit,
  }) => {
    await initializeContentGit();
    await openRecipes(context, page, true);
    await hold(page, recipe(page, "Third Recipe"), shows(page));
    await menuRow(page, "Add to a plan…").click();
    await page.getByTestId("link-menu-group-row").first().click();
    await expect(notice(page)).toContainText("Added to Week of May 4");
    await expect(page).toHaveURL(/\/recipes$/);
  });

  test("a search result held down still starts selecting", async ({
    page,
    context,
  }) => {
    await openRecipes(context, page, true);
    await page.goto("/search?q=recipe");
    const card = page
      .getByTestId("recipe-list")
      .locator("> li")
      .first()
      .getByRole("link");
    await expectHydrated(card);
    await hold(page, card, () =>
      expect(page.getByTestId("search-select-bar")).toBeVisible(),
    );
    await expect(linkMenu(page)).toHaveCount(0);
  });
});
