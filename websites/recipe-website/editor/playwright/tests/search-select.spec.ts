import AxeBuilder from "@axe-core/playwright";
import { WCAG_TAGS } from "../support/a11y";
import { test, expect, type Page } from "../support/test";
import { searchFor, signIn } from "../support/helpers";
import { expectHydrated } from "../support/hydration";

/*
 * 65j: `/search`'s Select mode — pick results, then "Make a group" of them
 * (the group form's own action) or "Add to a group" (the plan page's write).
 *
 * `christmas-cookies` has three Linzers (Roger's ask: "making a group of
 * linzers"); `three-recipes-groups` has "Weeknight Favourites" (first,
 * third) to add to.
 */

const SEARCH_TIMEOUT = 20_000;

const ticker = (page: Page) =>
  page.getByRole("main").getByTestId("search-ticker");
const toggle = (page: Page) => page.getByTestId("search-select-toggle");
const bar = (page: Page) => page.getByTestId("search-select-bar");
const check = (page: Page, name: string) =>
  page.getByRole("checkbox", { name: `Select ${name}`, exact: true });

async function openSearch(page: Page, query: string, count: RegExp) {
  await page.goto("/search");
  await signIn(page);
  await page.goto("/search");
  await expectHydrated(page.getByLabel("Search recipes"));
  await searchFor(page, query);
  await expect(ticker(page)).toHaveText(count, { timeout: SEARCH_TIMEOUT });
}

test.describe("Search — Select to a group", () => {
  test("search linzer, select three, Make a group: the group holds them in order", async ({
    page,
    resetData,
    initializeContentGit,
    baseURL,
  }) => {
    await resetData("christmas-cookies");
    await initializeContentGit();
    await openSearch(page, "linzer", /^3 results/);

    /* The shown order is the order the group takes. */
    const names = await page
      .getByTestId("recipe-list")
      .locator("> li")
      .getByRole("heading")
      .allTextContents();
    expect(names).toHaveLength(3);

    await toggle(page).click();
    await expect(toggle(page)).toHaveAttribute("aria-pressed", "true");
    await expect(page).toHaveURL(/#select$/);
    await expect(bar(page)).toContainText("0 selected");

    /* Picked out of order: the group still follows the page. */
    await check(page, names[2]).click();
    await check(page, names[0]).click();
    /* A click on the card itself toggles too, and opens nothing. */
    await page
      .getByTestId("recipe-list")
      .locator("> li")
      .nth(1)
      .getByRole("heading")
      .click();
    await expect(page).toHaveURL(/\/search\?q=linzer#select=/);
    await expect(bar(page)).toContainText("3 selected");
    await expect(check(page, names[1])).toBeChecked();

    await page.getByTestId("search-select-make").click();
    const dialog = page.getByTestId("make-group-dialog");
    await expect(dialog.getByLabel("Name", { exact: true })).toHaveValue(
      "Linzer",
    );
    await expect(dialog.getByTestId("make-group-slug-hint")).toContainText(
      "/group/linzer",
    );
    await expect(dialog.getByRole("listitem")).toHaveText(names);
    await dialog.getByTestId("make-group-create").click();

    await expect(page).toHaveURL(baseURL + "/group/linzer", {
      timeout: 30_000,
    });
    const items = page.getByTestId("group-item");
    await expect(items).toHaveCount(3);
    for (const [index, name] of names.entries()) {
      await expect(items.nth(index)).toContainText(name);
    }
  });

  test("a taken slug is said before Create, and a new slug makes the group", async ({
    page,
    resetData,
    initializeContentGit,
    baseURL,
  }) => {
    await resetData("three-recipes-groups");
    await initializeContentGit();
    await openSearch(page, "recipe", /^3 results/);
    await toggle(page).click();
    await page.getByRole("button", { name: "Select all shown" }).click();
    await expect(bar(page)).toContainText("3 selected");

    await page.getByTestId("search-select-make").click();
    const dialog = page.getByTestId("make-group-dialog");
    await dialog.getByLabel("Name", { exact: true }).fill("Week of May 4");
    await expect(dialog.getByTestId("make-group-slug-hint")).toContainText(
      'A group with slug "week-of-may-4" already exists',
    );
    await expect(dialog.getByTestId("make-group-create")).toBeDisabled();
    await dialog.getByLabel("Slug", { exact: true }).fill("week-of-may-11");
    await dialog.getByTestId("make-group-create").click();
    await expect(page).toHaveURL(baseURL + "/group/week-of-may-11", {
      timeout: 30_000,
    });
    await expect(page.getByTestId("group-item")).toHaveCount(3);
  });

  test("Add to a group appends and skips what is already in it", async ({
    page,
    resetData,
    initializeContentGit,
  }) => {
    await resetData("three-recipes-groups");
    await initializeContentGit();
    await openSearch(page, "recipe", /^3 results/);
    await toggle(page).click();
    await check(page, "First Recipe").click();
    await check(page, "Second Recipe").click();

    await page.getByTestId("search-select-add-trigger").click();
    const picker = page.getByTestId("search-select-add");
    await expect(picker).toContainText("Add 2 recipes to");
    await picker
      .getByTestId("search-select-add-row")
      .filter({ hasText: "Weeknight Favourites" })
      .click();
    const result = page.getByTestId("search-select-add-result");
    await expect(result).toContainText(
      "Added 1 to Weeknight Favourites · 1 already in it",
    );
    /* The selection stays, for another group. */
    await expect(bar(page)).toContainText("2 selected");

    await result.getByRole("link", { name: "Open" }).click();
    await expect(page).toHaveURL(/\/group\/weeknight-favourites$/, {
      timeout: 30_000,
    });
    const items = page.getByTestId("group-item");
    await expect(items).toHaveCount(3);
    await expect(items.nth(2)).toContainText("Second Recipe");
  });

  test("the selection survives a reload in the hash and a new search", async ({
    page,
    resetData,
  }) => {
    await resetData("three-recipes-groups");
    await page.goto("/search");
    await signIn(page);
    await page.goto("/search?q=recipe#select=first-recipe,second-recipe");
    await expect(ticker(page)).toHaveText(/^3 results/, {
      timeout: SEARCH_TIMEOUT,
    });
    await expect(bar(page)).toContainText("2 selected");
    await expect(check(page, "First Recipe")).toBeChecked();

    /* 71d: "first" shows First Recipe alone; Second Recipe stays picked. */
    await searchFor(page, "first");
    await expect(ticker(page)).toHaveText(/^1 result /, {
      timeout: SEARCH_TIMEOUT,
    });
    await expect(page.getByTestId("search-select-count")).toHaveText(
      "2 selected · 1 not in this search",
    );
    await expect(page).toHaveURL(
      /\/search\?q=first#select=first-recipe,second-recipe$/,
    );

    /* Space on a focused checkbox toggles it. */
    await check(page, "First Recipe").focus();
    await page.keyboard.press("Space");
    await expect(check(page, "First Recipe")).not.toBeChecked();
    await expect(bar(page)).toContainText("1 selected");

    /* Off: no checkboxes, no hash. */
    await toggle(page).click();
    await expect(page.getByTestId("search-select-check")).toHaveCount(0);
    await expect(bar(page)).toHaveCount(0);
    expect(new URL(page.url()).hash).toBe("");
  });

  test("71d: picks from two searches make one group", async ({
    page,
    resetData,
    initializeContentGit,
    baseURL,
  }) => {
    await resetData("christmas-cookies");
    await initializeContentGit();
    await openSearch(page, "apricot", /^1 result /);
    await toggle(page).click();
    await check(page, "Apricot Linzer Cookies").click();
    await searchFor(page, "shortbread");
    await expect(ticker(page)).toHaveText(/^1 result /, {
      timeout: SEARCH_TIMEOUT,
    });
    await check(page, "Shortbread").click();
    const count = page.getByTestId("search-select-count");
    await expect(count).toHaveText("2 selected · 1 not in this search");

    /* A search that finds nothing keeps them too. */
    await searchFor(page, "zzzzqq");
    await expect(ticker(page)).toHaveText(/^0 results/, {
      timeout: SEARCH_TIMEOUT,
    });
    await expect(count).toHaveText("2 selected · 2 not in this search");

    await page.getByTestId("search-select-make").click();
    const dialog = page.getByTestId("make-group-dialog");
    await expect(dialog.getByRole("listitem")).toHaveText([
      "Apricot Linzer Cookies",
      "Shortbread",
    ]);
    await dialog.getByLabel("Name", { exact: true }).fill("Two bakes");
    await dialog.getByTestId("make-group-create").click();
    await expect(page).toHaveURL(baseURL + "/group/two-bakes", {
      timeout: 30_000,
    });
    await expect(page.getByTestId("group-item")).toHaveCount(2);
  });

  test("71d: a tag page's Select opens its list on /search with Select on, over this tab's last search", async ({
    page,
    resetData,
  }) => {
    await resetData("christmas-cookies");
    await openSearch(page, "linzer", /^3 results/);
    await page.goto("/tags/cookies");
    const select = page.getByTestId("term-select");
    await expect(select).toHaveAttribute(
      "href",
      "/search?q=tag%3Acookies#select",
    );
    await expectHydrated(select);
    await select.click();
    await expect(ticker(page)).toHaveText(/^8 results/, {
      timeout: SEARCH_TIMEOUT,
    });
    await expect(toggle(page)).toHaveAttribute("aria-pressed", "true");
    await expect(page).toHaveURL(/\/search\?q=tag(?::|%3A)cookies#select$/);
    await check(page, "Shortbread").click();
    await expect(bar(page)).toContainText("1 selected");
  });

  test("71d: Re-read tags reads the picks, and saves only what is ticked", async ({
    page,
    resetData,
    initializeContentGit,
  }) => {
    await resetData("christmas-cookies");
    await initializeContentGit();
    await openSearch(page, "chili", /^1 result /);
    await toggle(page).click();
    await check(page, "Weeknight Chili").click();
    await searchFor(page, "shortbread");
    await expect(ticker(page)).toHaveText(/^1 result /, {
      timeout: SEARCH_TIMEOUT,
    });
    await check(page, "Shortbread").click();

    await page.getByTestId("search-select-reread").click();
    const dialog = page.getByTestId("reread-tags-dialog");
    const status = dialog.getByTestId("reread-tags-status");
    await expect(status).toHaveText("1 of 2 recipes reads differently.", {
      timeout: 30_000,
    });
    await expect(dialog.getByTestId("reread-tags-recipe")).toContainText(
      "Weeknight Chili",
    );
    /* Taking a tag off is never ticked for you. */
    const off = dialog.getByRole("checkbox", { name: "Take off quick" });
    await expect(off).not.toBeChecked();
    await expect(off).toHaveAccessibleDescription("Its time is 35 min.");
    const save = dialog.getByTestId("reread-tags-save");
    await expect(save).toBeDisabled();
    await off.click();
    await expect(save).toHaveText("Save 1 change");
    await save.click();
    await expect(status).toHaveText("Changed the tags of 1 recipe.", {
      timeout: 30_000,
    });
    await dialog.getByRole("button", { name: "Close" }).first().click();
    await expect(dialog).toHaveCount(0);
    /* The picks stay. */
    await expect(bar(page)).toContainText("2 selected");
    await page.goto("/recipe/weeknight-chili");
    await expect(
      page.getByLabel("Tags", { exact: true }).getByRole("link"),
    ).toHaveText(["dinner"]);
  });

  test("signed out, there is no Select", async ({ page, resetData }) => {
    await resetData("christmas-cookies");
    await page.goto("/search?q=linzer#select=linzer-cookies");
    await expect(ticker(page)).toHaveText(/^3 results/, {
      timeout: SEARCH_TIMEOUT,
    });
    await expect(toggle(page)).toHaveCount(0);
    await expect(page.getByTestId("search-select-check")).toHaveCount(0);
    await expect(bar(page)).toHaveCount(0);
    await page.goto("/tags/cookies");
    await expect(page.getByTestId("term-recipes")).toBeVisible();
    await expect(page.getByTestId("term-select")).toHaveCount(0);
  });

  test("axe finds nothing with Select on and a pick made", async ({
    page,
    resetData,
  }) => {
    await resetData("christmas-cookies");
    await openSearch(page, "linzer", /^3 results/);
    await toggle(page).click();
    await check(page, "Linzer Cookies").click();
    await expect(bar(page)).toContainText("1 selected");
    /* The bar's buttons fade in as the pick enables them: axe read Make a
       group part-way, at 4.27:1 (CI, 71d). */
    await page.evaluate(() =>
      Promise.all(
        document
          .getAnimations()
          .map((animation) => animation.finished.then(() => undefined)),
      ).then(() => undefined),
    );
    const results = await new AxeBuilder({ page })
      .withTags(WCAG_TAGS)
      .analyze();
    expect(results.violations).toEqual([]);

    /* And with the dialog open. */
    await page.getByTestId("search-select-make").click();
    const open = page.getByTestId("make-group-dialog");
    await expect(open).toBeVisible();
    /*
     * After the dialog's fade and zoom and the overlay's fade-in have run:
     * mid-animation axe reads the text blended with the overlay below it
     * (CI, 65j: muted text 3.45:1, Create 4.2:1), not the at-rest tokens.
     */
    await page.evaluate(() =>
      Promise.all(
        [
          ...document.querySelectorAll<HTMLElement>(
            '[data-testid="make-group-dialog"], [data-dialog-overlay]',
          ),
        ].flatMap((element) =>
          element
            .getAnimations({ subtree: true })
            .map((animation) => animation.finished.then(() => undefined)),
        ),
      ).then(() => undefined),
    );
    const dialog = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(dialog.violations).toEqual([]);
  });
});

test.describe("Search — Select on a phone @mobile", () => {
  test("a long press on a card starts selecting with it", async ({
    page,
    resetData,
  }) => {
    await resetData("christmas-cookies");
    await openSearch(page, "linzer", /^3 results/);
    const card = page
      .getByTestId("recipe-list")
      .locator("> li")
      .first()
      .getByRole("link");
    const name = await card.getByRole("heading").textContent();
    const box = await card.boundingBox();
    if (!box || !name) throw new Error("no card to press");
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;

    /* A held touch: start, wait past the long press, end. */
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x, y }],
    });
    await page.waitForTimeout(800);
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });

    await expect(toggle(page)).toHaveAttribute("aria-pressed", "true");
    await expect(check(page, name)).toBeChecked();
    await expect(bar(page)).toContainText("1 selected");
    /* The press opened nothing. */
    await expect(page).toHaveURL(/\/search\?q=linzer#select=/);
  });
});
