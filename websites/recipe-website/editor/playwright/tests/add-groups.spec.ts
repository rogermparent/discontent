import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { fillSignInForm, markdownEditorReady } from "../support/helpers";
import { expectHydrated } from "../support/hydration";
import { WCAG_TAGS } from "../support/a11y";

/*
 * 62n: "Add groups from the source". `uploads/groups-tart.html`, served by
 * this editor, is a WP Recipe Maker card whose recipe data (JSON-LD)
 * flattens its groups: an import with no model brings the lines in flat,
 * and the card's "For the crust" / "For the filling" (and its step groups)
 * go in as headings around them — marked, kept or undone, written only by
 * Create or Save. The model stays off (the suite pins it): this is the
 * card's path, read by code.
 */

const SLUG = "grouped-lemon-tart";
const FLOUR = '<Multiplyable baseNumber="1 1/4" /> cups all-purpose flour';

async function axeClean(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(results.violations).toEqual([]);
}

test.describe("Add groups from the source (62n)", () => {
  test.beforeEach(async ({ resetData }) => {
    await resetData("importable-uploads");
  });

  test("on the new-recipe form, an import's flat lines get the card's groups, marked, and Create stores them", async ({
    page,
    request,
    baseURL,
  }) => {
    await page.goto("/new-recipe");
    await fillSignInForm(page);
    await markdownEditorReady(page, "description");
    const importButton = page.getByRole("button", {
      name: "Import",
      exact: true,
    });
    await expectHydrated(importButton);
    await page
      .getByLabel("Import from URL", { exact: true })
      .fill(new URL("/uploads/groups-tart.html", baseURL!).href);
    await importButton.click();

    const form = page.locator("#recipe-form");
    /* An import job: under `next dev` its first run compiles first. */
    await expect(form.locator('[name="name"]')).toHaveValue(
      "Grouped Lemon Tart",
      { timeout: 30_000 },
    );
    /* The import came in flat, as the page's recipe data has it. */
    await expect(
      form.locator('[name="ingredients[0].ingredient"]'),
    ).toHaveValue(FLOUR);
    /* A step's own fields, not a group's (a step has a `name` too). */
    await expect(form.locator('[name="instructions[0].text"]')).toHaveCount(1);
    await expect(
      form.locator('[name="instructions[0].instructions[0].text"]'),
    ).toHaveCount(0);

    /* Where the import's result shows: what the card groups, at hand. */
    const strip = page.getByTestId("add-groups");
    await expect(strip).toContainText(
      "For the crust, For the filling, Crust, Filling",
    );
    await strip
      .getByRole("button", { name: "Add groups from the source", exact: true })
      .click();

    const summary = page.getByTestId("add-groups-summary");
    await expect(summary).toContainText(
      "ingredients — For the crust, For the filling; steps — Crust, Filling",
    );
    await expect(page.getByTestId("groups-mark-ingredients")).toContainText(
      "For the crust, For the filling",
    );
    await expect(page.getByTestId("groups-mark-instructions")).toContainText(
      "Crust, Filling",
    );
    /* Headings around the lines; every line as it was. */
    await expect(
      form.locator('[name="ingredients[0].ingredient"]'),
    ).toHaveValue("For the crust:");
    await expect(form.locator('[name="ingredients[0].type"]')).toHaveValue(
      "heading",
    );
    await expect(
      form.locator('[name="ingredients[1].ingredient"]'),
    ).toHaveValue(FLOUR);
    await expect(
      form.locator('[name="ingredients[4].ingredient"]'),
    ).toHaveValue("For the filling:");
    await expect(form.locator('[name="instructions[0].name"]')).toHaveValue(
      "Crust",
    );
    await expect(form.locator('[name="instructions[1].name"]')).toHaveValue(
      "Filling",
    );
    await expect(
      form.locator('[name="instructions[1].instructions[1].text"]'),
    ).toHaveCount(1);

    await axeClean(page);

    await page
      .getByRole("button", { name: "Create recipe", exact: true })
      .click();
    await expect(page).toHaveURL(new RegExp(`/recipe/${SLUG}$`), {
      timeout: 15_000,
    });
    const stored = await (await request.get(`/api/recipe/${SLUG}`)).json();
    expect(stored.ingredients).toHaveLength(8);
    expect(stored.ingredients[0]).toEqual({
      ingredient: "For the crust:",
      type: "heading",
    });
    expect(stored.ingredients[1].ingredient).toBe(FLOUR);
    expect(stored.ingredients[4]).toEqual({
      ingredient: "For the filling:",
      type: "heading",
    });
    expect(
      stored.instructions.map(
        (entry: { name?: string; instructions?: unknown[] }) => [
          entry.name,
          entry.instructions?.length,
        ],
      ),
    ).toEqual([
      ["Crust", 2],
      ["Filling", 2],
    ]);
  });

  test("on the edit page, the source is read again: Keep one list, Undo the other, and Save stores only what was kept", async ({
    page,
    request,
    baseURL,
    createApiToken,
  }) => {
    const token = await createApiToken();
    const created = await request.post("/api/recipes", {
      headers: { authorization: `Bearer ${token}` },
      data: {
        name: "Grouped Lemon Tart",
        slug: SLUG,
        source: { url: new URL("/uploads/groups-tart.html", baseURL!).href },
        ingredients: [
          "1 1/4 cups all-purpose flour",
          "1/2 cup cold butter (cubed)",
          "2 tablespoons sugar",
          "3 large eggs",
          "1/2 cup lemon juice",
          "3/4 cup sugar",
        ],
        instructions: [
          "Rub the butter into the flour and sugar.",
          "Press into the tin and bake 15 minutes.",
          "Whisk the eggs, juice and sugar.",
          "Pour into the crust and bake 20 minutes.",
        ],
      },
    });
    expect(created.status()).toBe(201);

    await page.goto(`/recipe/${SLUG}/edit`);
    await fillSignInForm(page);
    await markdownEditorReady(page, "description");
    const strip = page.getByTestId("add-groups");
    const button = strip.getByRole("button", {
      name: "Add groups from the source",
      exact: true,
    });
    await expectHydrated(button);
    await button.click();

    /* A job: the page read again, its card by code. */
    const summary = page.getByTestId("add-groups-summary");
    await expect(summary).toBeVisible({ timeout: 30_000 });
    await expect(summary).toContainText("WP Recipe Maker");
    const form = page.locator("#recipe-form");
    await expect(
      form.locator('[name="ingredients[0].ingredient"]'),
    ).toHaveValue("For the crust:");

    /* Keep the ingredients' groups; undo the steps'. */
    await page
      .getByTestId("groups-mark-ingredients")
      .getByRole("button", { name: "Keep the ingredients groups" })
      .click();
    await expect(page.getByTestId("groups-mark-ingredients")).toHaveCount(0);
    await page
      .getByTestId("groups-mark-instructions")
      .getByRole("button", { name: "Undo the steps groups" })
      .click();
    await expect(page.getByTestId("groups-mark-instructions")).toHaveCount(0);
    /* Both lists settled: the summary says how, with nothing to undo. */
    await expect(page.getByTestId("add-groups-marked")).toHaveText(
      "Kept: the ingredient groups. Undone: the step groups. Save writes what you kept.",
    );
    await expect(summary.getByRole("button")).toHaveCount(0);
    await expect(
      form.locator('[name="instructions[0].instructions[0].text"]'),
    ).toHaveCount(0);
    await expect(form.locator('[name="instructions[3].text"]')).toHaveCount(1);
    await expect(
      form.locator('[name="ingredients[0].ingredient"]'),
    ).toHaveValue("For the crust:");

    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/recipe/${SLUG}$`), {
      timeout: 15_000,
    });
    const stored = await (await request.get(`/api/recipe/${SLUG}`)).json();
    expect(stored.ingredients[0]).toEqual({
      ingredient: "For the crust:",
      type: "heading",
    });
    expect(stored.ingredients).toHaveLength(8);
    expect(
      stored.instructions.every(
        (entry: { instructions?: unknown }) => !entry.instructions,
      ),
    ).toBe(true);
    expect(stored.instructions).toHaveLength(4);
  });
});
