import { test, expect, type Page } from "../support/test";
import {
  openPalette,
  paletteIndexReady,
  paletteInput,
} from "../support/helpers";

/*
 * 67r (Roger: "when the curator imports recipes, the index doesn't pick
 * them up"): the browser keeps its search documents for the tab's whole
 * life, so a recipe written after the tab loaded them — by the curator, the
 * form, the API or a sync — used to be missing from `/search` and ⌘K until
 * a full reload. The tab now asks `GET /search/version` when it comes back
 * into view (and on focus and route changes, throttled), and fetches the
 * documents again when the stamp moved: the results stay on screen and
 * change in place.
 */

const SEARCH_TIMEOUT = 20_000;

/* Inside the visible <main>, as in `search-live.spec.ts` (42s-T1). */
const ticker = (page: Page) =>
  page.getByRole("main").getByTestId("search-ticker");
const cardNamed = (page: Page, name: string) =>
  page
    .getByTestId("recipe-list")
    .locator("> li")
    .filter({ has: page.getByRole("heading", { name }) });

test.describe("Search follows new content (67r)", () => {
  test.beforeEach(async ({ resetData }) => {
    await resetData("search-corpus");
  });

  test("the stamp moves on a write and not on a read", async ({
    request,
    createApiToken,
  }) => {
    const read = async () => {
      const response = await request.get("/search/version");
      expect(response.ok()).toBe(true);
      expect(response.headers()["cache-control"]).toContain("no-store");
      return ((await response.json()) as { version: string }).version;
    };
    const before = await read();
    expect(before).toMatch(/^[0-9a-f]{16}$/);
    await request.get("/search/all");
    expect(await read()).toBe(before);

    const token = await createApiToken();
    const created = await request.post("/api/recipes", {
      headers: { authorization: `Bearer ${token}` },
      data: { name: "Stamp Mover" },
    });
    expect(created.status()).toBe(201);
    expect(await read()).not.toBe(before);
  });

  test("a recipe written behind the tab's back reaches /search and ⌘K when the tab is shown, with no reload", async ({
    page,
    request,
    createApiToken,
  }) => {
    const token = await createApiToken();
    await page.goto("/search");
    await expect(ticker(page)).toHaveText(/ALL 67 RECIPES/i, {
      timeout: SEARCH_TIMEOUT,
    });
    /* Free text builds the in-memory index from the corpus as loaded. */
    await page.getByLabel("Search recipes").fill("monkey bread");
    await expect(ticker(page)).toHaveText(/RESULT/i, {
      timeout: SEARCH_TIMEOUT,
    });
    await expect(cardNamed(page, "Curator Monkey Bread")).toHaveCount(0);
    /* Gone if the page reloads. */
    await page.evaluate(() => {
      (window as unknown as { __sameTab?: boolean }).__sameTab = true;
    });

    const created = await request.post("/api/recipes", {
      headers: { authorization: `Bearer ${token}` },
      data: {
        name: "Curator Monkey Bread",
        ingredients: ["1 lb pizza dough", "1/2 cup butter", "1 cup sugar"],
        instructions: ["Roll the dough in butter and sugar, then bake."],
      },
    });
    expect(created.status()).toBe(201);

    /* The installed app brought back to the front. */
    await page.evaluate(() =>
      document.dispatchEvent(new Event("visibilitychange")),
    );
    /* The same query, answered again from the refetched corpus. */
    await expect(cardNamed(page, "Curator Monkey Bread")).toBeVisible({
      timeout: SEARCH_TIMEOUT,
    });

    await openPalette(page);
    await paletteIndexReady(page);
    await paletteInput(page).fill("monkey bread");
    await expect(
      page.getByRole("option", { name: /Curator Monkey Bread/ }),
    ).toBeVisible({ timeout: SEARCH_TIMEOUT });

    expect(
      await page.evaluate(
        () => (window as unknown as { __sameTab?: boolean }).__sameTab,
      ),
    ).toBe(true);
  });
});
