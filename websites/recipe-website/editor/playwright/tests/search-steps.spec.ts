import AxeBuilder from "@axe-core/playwright";
import { WCAG_TAGS } from "../support/a11y";
import { test, expect, type Page } from "../support/test";
import { searchFor } from "../support/helpers";
import { expectHydrated } from "../support/hydration";

/*
 * 71a: `/search`'s "Also look in steps and notes" (Roger's 51 c01). The
 * index holds names, tags, ingredients and descriptions; with this on, what
 * only a step or a note says is a band under the results.
 *
 * `linked-recipes`: no field says "oven", and three recipes' steps do, one
 * of them "Dutch oven"; "jar" is in Kefir's own fields and in the steps of
 * two more.
 */

const SEARCH_TIMEOUT = 20_000;

const main = (page: Page) => page.getByRole("main");
const ticker = (page: Page) => main(page).getByTestId("search-ticker");
const toggle = (page: Page) => main(page).getByTestId("search-text-toggle");
const band = (page: Page) => main(page).getByTestId("search-text-band");

async function openSearch(page: Page) {
  await page.goto("/search");
  await expectHydrated(page.getByLabel("Search recipes"));
}

test.describe("Search: steps and notes", () => {
  test.beforeEach(async ({ resetData }) => {
    await resetData("linked-recipes");
  });

  test("a word only the steps say: nothing, then found with where", async ({
    page,
  }) => {
    const asked: string[] = [];
    page.on("request", (request) => {
      if (new URL(request.url()).pathname === "/search/text") {
        asked.push(request.url());
      }
    });
    await openSearch(page);
    /* Nothing to look for yet: no switch. */
    await expect(toggle(page)).toHaveCount(0);

    await searchFor(page, "oven");
    const none = main(page).getByTestId("search-no-results");
    await expect(none).toContainText("Nothing mentions oven", {
      timeout: SEARCH_TIMEOUT,
    });
    await expect(toggle(page)).not.toBeChecked();
    /* 1.4 MB on a real site: never fetched until asked. */
    expect(asked).toEqual([]);

    await none.getByRole("button", { name: "Look in steps and notes" }).click();
    await expect(toggle(page)).toBeChecked();
    await expect(toggle(page)).toBeFocused();
    await expect(band(page).getByRole("listitem")).toHaveCount(3);
    await expect(ticker(page)).toHaveText(/^3 results/i);
    expect(asked).toHaveLength(1);

    /* The words together: only the one that says them so. */
    await searchFor(page, "dutch oven");
    await expect(ticker(page)).toHaveText(/^1 result/i);
    const card = band(page).getByRole("listitem");
    await expect(card.getByRole("heading")).toHaveText("Pork Carnitas");
    await expect(card.getByTestId("card-found")).toContainText(/^Step 2 /);
    await expect(card.getByTestId("card-found").locator("mark")).toHaveText([
      "Dutch",
      "oven",
    ]);
    expect(asked).toHaveLength(1);

    /* Remembered on this device. */
    await page.reload();
    await expect(toggle(page)).toBeChecked();
    await expect(ticker(page)).toHaveText(/^1 result/i, {
      timeout: SEARCH_TIMEOUT,
    });
  });

  test("beside the index's results: a band under them, and off it goes", async ({
    page,
  }) => {
    await openSearch(page);
    await searchFor(page, "jar");
    await expect(ticker(page)).toHaveText(/^1 result/i, {
      timeout: SEARCH_TIMEOUT,
    });
    await toggle(page).click();
    await expect(ticker(page)).toHaveText(/^3 results/i);
    const list = main(page).getByTestId("recipe-list");
    await expect(list.getByRole("heading")).toHaveText(["Kefir"]);
    await expect(band(page).getByRole("listitem")).toHaveCount(2);

    /* The count goes to the band. */
    await main(page).getByTestId("search-text-jump").click();
    await expect(
      band(page).getByRole("heading", { name: "In steps and notes" }),
    ).toBeFocused();

    const { violations } = await new AxeBuilder({ page })
      .include("main")
      .withTags(WCAG_TAGS)
      .analyze();
    expect(violations).toEqual([]);

    await toggle(page).click();
    await expect(band(page)).toHaveCount(0);
    await expect(ticker(page)).toHaveText(/^1 result/i);
  });

  test("says when the steps did not load, and tries again", async ({
    page,
  }) => {
    let fail = true;
    await page.route("**/search/text", (route) =>
      fail ? route.fulfill({ status: 500, body: "down" }) : route.continue(),
    );
    await openSearch(page);
    await searchFor(page, "jar");
    await toggle(page).click();
    await expect(
      main(page).getByText("Steps and notes didn't load."),
    ).toBeVisible({ timeout: SEARCH_TIMEOUT });
    /* The ordinary results stay. */
    await expect(ticker(page)).toHaveText(/^1 result/i);
    fail = false;
    await main(page).getByRole("button", { name: "Try again" }).click();
    await expect(ticker(page)).toHaveText(/^3 results/i, {
      timeout: SEARCH_TIMEOUT,
    });
  });
});
