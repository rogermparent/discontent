import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { test, expect } from "../support/test";
import {
  fillMarkdownField,
  fillSignInForm,
  markdownEditorReady,
} from "../support/helpers";
import { expectHydrated } from "../support/hydration";
import { fixturePath, readContentJson } from "../support/tasks";

/**
 * A form left open while its recipe or plan changed elsewhere: Save writes
 * nothing, says what changed, and joins the two on request. The change comes
 * through the API, as another device's or an agent's would.
 */
test.describe("Saving over a newer version", () => {
  let headers: { authorization: string };

  const itemName = (page: Page) => page.locator('input[name="name"]');

  test.beforeEach(async ({ resetData, createApiToken }) => {
    await resetData("three-recipes-groups");
    headers = { authorization: `Bearer ${await createApiToken()}` };
  });

  async function openRecipe(page: Page) {
    await page.goto("/recipe/first-recipe/edit");
    await fillSignInForm(page);
    await markdownEditorReady(page, "description");
  }

  test("a recipe's save keeps both changes", async ({ page, request }) => {
    await openRecipe(page);
    const changed = await request.put("/api/recipe/first-recipe", {
      headers,
      data: { description: "Written on another device." },
    });
    expect(changed.ok()).toBe(true);

    await itemName(page).fill("Renamed here");
    await page.getByRole("button", { name: "Save", exact: true }).click();

    const panel = page.getByTestId("changed-since-opened");
    await expect(panel).toBeVisible();
    await expect(panel.getByTestId("merge-description")).toContainText(
      "Written on another device.",
    );
    await expect(itemName(page)).toHaveValue("Renamed here");
    expect(
      await readContentJson("recipes/data/first-recipe/recipe.json"),
    ).not.toHaveProperty("name", "Renamed here");

    await panel.getByRole("button", { name: "Keep both changes" }).click();
    await expect(page.getByTestId("recipe-form-merged")).toBeVisible();
    await markdownEditorReady(page, "description");
    await page.getByRole("button", { name: "Save", exact: true }).click();

    await expect(page).toHaveURL(/\/recipe\/first-recipe$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Renamed here" }),
    ).toBeVisible();
    await expect(
      page.getByText("Written on another device.").first(),
    ).toBeVisible();
  });

  test("a recipe deleted meanwhile can be saved as a new one", async ({
    page,
    request,
  }) => {
    await openRecipe(page);
    const gone = await request.delete("/api/recipe/first-recipe", { headers });
    expect(gone.ok()).toBe(true);

    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.getByRole("button", { name: "Save as a new recipe" }).click();

    await expect(page).toHaveURL(/\/recipe\/first-recipe$/);
    /* By name: the app's own title is a level-1 heading too. */
    await expect(
      page.getByRole("heading", { level: 1, name: "First Recipe" }),
    ).toBeVisible();
  });

  test("a plan's save keeps a dish added elsewhere", async ({
    page,
    request,
  }) => {
    await page.goto("/group/week-of-may-4/edit");
    await fillSignInForm(page);
    const submit = page.getByRole("button", { name: "Submit", exact: true });
    await expectHydrated(submit);
    const added = await request.post("/api/group/week-of-may-4/items", {
      headers,
      data: { recipe: "third-recipe", label: "Thu · Dinner" },
    });
    expect(added.ok()).toBe(true);

    await itemName(page).fill("First week of May");
    await submit.click();
    const panel = page.getByTestId("changed-since-opened");
    await expect(panel).toBeVisible();
    await panel.getByRole("button", { name: "Keep both changes" }).click();
    await expect(page.getByTestId("group-form-merged")).toBeVisible();
    await submit.click();

    await expect(page).toHaveURL(/\/group\/week-of-may-4$/);
    const stored = (await readContentJson(
      "groups/data/week-of-may-4/group.json",
    )) as { name: string; items: { recipe?: string }[] };
    expect(stored.name).toBe("First week of May");
    expect(stored.items.map((item) => item.recipe)).toContain("third-recipe");
  });
});

/** Two tabs on one item: the first one saved wins, the other asks. */
test.describe("Saving a page, a tag or a feature over a newer version", () => {
  const submit = (page: Page) =>
    page.getByRole("button", { name: "Submit", exact: true });

  /** The edit page in two tabs, both read before either is saved. */
  async function twoTabs(page: Page, path: string): Promise<Page> {
    await page.goto(path);
    await fillSignInForm(page);
    await expectHydrated(submit(page));
    const other = await page.context().newPage();
    await other.goto(path);
    await expectHydrated(submit(other));
    return other;
  }

  async function keepBoth(page: Page) {
    const panel = page.getByTestId("changed-since-opened");
    await expect(panel).toBeVisible();
    await panel.getByRole("button", { name: "Keep both changes" }).click();
    await expect(page.getByTestId("form-merged")).toBeVisible();
    await submit(page).click();
  }

  test("a page's save keeps both changes", async ({ page, resetData }) => {
    await resetData("about-page");
    const other = await twoTabs(page, "/pages/edit/about");
    await other.getByLabel("Content").fill("Written in the other tab.");
    await submit(other).click();
    await expect(other).not.toHaveURL(/\/edit\//);

    await page.getByLabel("Name").fill("About this site");
    await submit(page).click();
    await expect(page.getByTestId("merge-content")).toContainText(
      "Written in the other tab.",
    );
    expect(await readContentJson("pages/data/about/page.json")).toMatchObject({
      content: "Written in the other tab.",
    });
    await keepBoth(page);
    await expect(page).not.toHaveURL(/\/edit\//);
    expect(await readContentJson("pages/data/about/page.json")).toMatchObject({
      name: "About this site",
      content: "Written in the other tab.",
    });
  });

  test("a tag's save keeps both changes and the picture picked", async ({
    page,
    resetData,
  }) => {
    await resetData("christmas-cookies");
    const other = await twoTabs(page, "/tags/cookies/edit");
    await fillMarkdownField(other, "description", "From the other tab.");
    await submit(other).click();
    await other.waitForURL((url) => url.pathname === "/tags/cookies");

    await page.getByLabel("Label", { exact: true }).fill("All cookies");
    await page.getByLabel("Image", { exact: true }).setInputFiles({
      name: "recipe-6-test-image.png",
      mimeType: "image/png",
      buffer: readFileSync(fixturePath("images", "recipe-6-test-image.png")),
    });
    await submit(page).click();
    await keepBoth(page);
    await page.waitForURL((url) => url.pathname === "/tags/cookies");
    expect(
      await readContentJson("taxonomies/tag/data/cookies/term.json"),
    ).toMatchObject({
      label: "All cookies",
      description: "From the other tab.",
      image: "recipe-6-test-image.png",
    });
  });

  test("a feature's save asks when both changed the note", async ({
    page,
    resetData,
  }) => {
    await resetData("one-featured-recipe");
    const slug = "2026-01-06-16-19-07";
    const file = `featured-recipes/data/${slug}/featured-recipe.json`;
    const other = await twoTabs(page, `/featured-recipe/${slug}/edit`);
    await fillMarkdownField(other, "note", "Theirs.");
    await submit(other).click();
    await expect(other).not.toHaveURL(/\/edit$/);

    await fillMarkdownField(page, "note", "Mine.");
    await submit(page).click();
    const panel = page.getByTestId("changed-since-opened");
    await expect(
      panel.getByRole("button", { name: "Keep both changes" }),
    ).toBeDisabled();
    expect(await readContentJson(file)).toHaveProperty("note", "Theirs.");
    await panel.getByLabel("Yours").check();
    await keepBoth(page);
    await expect(page).not.toHaveURL(/\/edit$/);
    expect(await readContentJson(file)).toHaveProperty("note", "Mine.");
  });
});
