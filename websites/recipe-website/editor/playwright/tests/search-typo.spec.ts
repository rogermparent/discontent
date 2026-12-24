import { expectNoViolations } from "../support/a11y";
import { test, expect, type Page } from "../support/test";
import {
  fillSignInForm,
  markdownEditorReady,
  openPalette,
  palette,
  paletteIndexReady,
  paletteInput,
  searchFor,
  signIn,
} from "../support/helpers";
import { expectHydrated } from "../support/hydration";

/*
 * A search whose words are nowhere in the book shows the closest word's
 * recipes, and says so. `search-corpus`: "molasses" and "cinnamon" are in
 * Ginger Cookies alone, "chicken" in Weeknight Skillet alone.
 */

const SEARCH_TIMEOUT = 20_000;

const main = (page: Page) => page.getByRole("main");
const ticker = (page: Page) => main(page).getByTestId("search-ticker");
const note = (page: Page) => main(page).getByTestId("search-correction");
const names = (page: Page) =>
  main(page).getByTestId("recipe-list").getByRole("heading");

async function openSearch(page: Page) {
  await page.goto("/search");
  await expectHydrated(page.getByLabel("Search recipes"));
}

test.describe("Search: a typo", () => {
  test.beforeEach(async ({ resetData }) => {
    await resetData("search-corpus");
  });

  test("shows the closest word's recipes, and the typed word on asking", async ({
    page,
  }) => {
    await openSearch(page);
    await searchFor(page, "cinnimon");
    await expect(note(page)).toContainText(
      "Showing cinnamon. Nothing here says “cinnimon”, steps and notes aside.",
      { timeout: SEARCH_TIMEOUT },
    );
    await expect(names(page)).toHaveText(["Ginger Cookies"]);
    await expect(ticker(page)).toHaveText(/^1 result · “cinnamon”/i);
    /* The field and the address keep what was typed. */
    await expect(page.getByLabel("Search recipes")).toHaveValue("cinnimon");
    await expect(page).toHaveURL(/[?&]q=cinnimon$/);
    await expect(main(page).getByTestId("card-why").locator("mark")).toHaveText(
      "cinnamon",
    );
    await expectNoViolations(page, { include: ["main"] });

    await note(page)
      .getByRole("button", { name: "Search for “cinnimon” anyway" })
      .click();
    await expect(note(page)).toHaveCount(0);
    await expect(
      main(page).getByRole("heading", { name: "Nothing mentions cinnimon" }),
    ).toBeFocused();

    /* Another word is another search. */
    await searchFor(page, "chiken");
    await expect(note(page)).toContainText("Showing chicken.");
    await expect(names(page)).toHaveText(["Weeknight Skillet"]);
  });

  test("keeps the filters, and says so to the owner in their words", async ({
    page,
  }) => {
    await page.goto("/");
    await signIn(page);
    await page.goto("/search?q=sugr%20tag%3Afrench");
    /* "sugr" is a short word missing a letter: too close to call. */
    await expect(
      main(page).getByRole("heading", {
        name: "Nothing matches sugr tag:french",
      }),
    ).toBeVisible({ timeout: SEARCH_TIMEOUT });

    await searchFor(page, "craem tag:french");
    await expect(note(page)).toContainText(
      "Showing cream. Nothing in your book says “craem”",
    );
    await expect(names(page)).toHaveText(["Crème Brûlée"]);
    /* Opened, it is remembered as the book spells it. */
    await names(page).first().click();
    await expect(page).toHaveURL(/\/recipe\/creme-brulee$/);
    await page.goto("/search");
    await searchFor(page, "");
    await expect(
      main(page).getByRole("button", {
        name: "Search again for cream tag:french",
        exact: true,
      }),
    ).toBeVisible();
  });

  test("leaves a search that finds something as it is", async ({ page }) => {
    await openSearch(page);
    /* A word on its way, a doubled letter (the engine's own business), a
     * second word that is known, a name's own word. */
    for (const [query, found] of [
      ["cinna", ["Ginger Cookies"]],
      ["cinammon", ["Ginger Cookies"]],
      ["cinnimon molasses", ["Ginger Cookies", "Weeknight Skillet"]],
      ["truffle", ["Chocolate Truffle Cake"]],
    ] as const) {
      await searchFor(page, query);
      await expect(names(page)).toHaveText([...found], {
        timeout: SEARCH_TIMEOUT,
      });
      await expect(note(page)).toHaveCount(0);
      await expect(ticker(page)).toContainText(`“${query}”`);
    }
  });

  test("⌘K shows them too, but never over a page of that name", async ({
    page,
  }) => {
    await page.goto("/");
    await openPalette(page);
    await paletteIndexReady(page);
    await paletteInput(page).fill("cinnimon");
    await expect(palette(page).getByTestId("palette-searching")).toHaveText(
      "Showing “cinnamon”. Nothing here says “cinnimon”, steps and notes aside.",
    );
    await expect(
      page.getByTestId("palette-recipes-group").getByRole("option").first(),
    ).toContainText("Ginger Cookies");
    await paletteInput(page).fill("holid");
    await expect(page.getByTestId("palette-recipes-group")).toHaveCount(0);
    await paletteInput(page).fill("chiken");
    await expect(
      page.getByTestId("palette-recipes-group").getByRole("option").first(),
    ).toContainText("Weeknight Skillet");
    await paletteInput(page).press("Enter");
    await expect(page).toHaveURL(/\/recipe\/weeknight-skillet$/);
  });

  test("the featured-recipe picker finds it too", async ({ page }) => {
    await page.goto("/featured-recipe/new");
    await fillSignInForm(page);
    await markdownEditorReady(page, "note");
    await page
      .getByRole("button", { name: "Select Recipe", exact: true })
      .click();
    const picker = page.getByRole("dialog");
    await searchFor(page, "chiken", picker);
    await expect(picker.getByTestId("search-correction")).toContainText(
      "Showing chicken.",
      { timeout: SEARCH_TIMEOUT },
    );
    await picker.getByRole("button", { name: /Weeknight Skillet/ }).click();
    await expect(picker).toHaveCount(0);
    await expect(main(page)).toContainText(/weeknight[- ]skillet/i);
  });
});

test.describe("Search: a word only the steps say", () => {
  test("is no typo once they are read", async ({ page, resetData }) => {
    /* A step says "optionally"; an ingredient only "optional". */
    await resetData("linked-recipes");
    await openSearch(page);
    await searchFor(page, "optionally");
    await expect(note(page)).toContainText("Showing optional.", {
      timeout: SEARCH_TIMEOUT,
    });
    await main(page).getByTestId("search-text-toggle").click();
    await expect(
      main(page).getByTestId("search-text-band").getByRole("listitem"),
    ).toHaveCount(1);
    await expect(note(page)).toHaveCount(0);

    /* One neither says: said without the aside. */
    await searchFor(page, "potatos");
    await expect(note(page)).toContainText("Nothing here says “potatos”.");
    await expect(names(page).first()).toBeVisible();
  });
});
