import type { Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { fillSignInForm, markdownEditorReady } from "../support/helpers";
import { expectHydrated } from "../support/hydration";

/*
 * 50e, 62a: an import lists the recipes its page links to. The cake's
 * purée line links its poached pears (`uploads/linked-cake.html` →
 * `linked-pears.html`) and its butter line a technique page
 * (`linked-butter.html`), all hand-written. With "List linked recipes" on
 * (the default) the form fills with the cake and the panel lists both,
 * ticked; **Import 2 selected** runs them as one job — the pears imported
 * ("Also imported: Linked Poached Pears"), the butter page "not a recipe"
 * without a model reading it — and the cake's two pear lines are rewritten
 * in the form, each marked in Ingredients to keep or undo before Save.
 * Off, nothing is listed.
 */

async function importCake(
  page: Page,
  baseURL: string,
  { list = true }: { list?: boolean } = {},
) {
  await page.goto("/new-recipe");
  await fillSignInForm(page);
  await markdownEditorReady(page, "description");
  const importButton = page.getByRole("button", {
    name: "Import",
    exact: true,
  });
  await expectHydrated(importButton);
  const box = page.getByRole("checkbox", {
    name: "List linked recipes",
    exact: true,
  });
  await expect(box).toBeChecked();
  if (!list) {
    await box.click();
    await expect(box).not.toBeChecked();
  }
  await page
    .getByLabel("Import from URL", { exact: true })
    .fill(new URL("/uploads/linked-cake.html", baseURL).href);
  await importButton.click();
  await expect(page.locator('#recipe-form [name="name"]')).toHaveValue(
    "Linked Pear Cake",
    { timeout: 30_000 },
  );
}

/** The pick list, both rows ticked; Import runs them and waits for the end. */
async function importPicked(page: Page) {
  const pick = page.getByTestId("linked-pick");
  await expect(pick).toContainText("Linked recipes · 2");
  const rows = pick.getByTestId("linked-items").getByRole("listitem");
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText(
    "1. poach the pears as instructed here",
  );
  await expect(rows.first()).toContainText("on “2 cups (600g) pear puree”");
  await expect(rows.nth(1)).toContainText("2. at room temperature");
  /* The crème fraîche is offered instead of a line: not listed. */
  await expect(pick).not.toContainText("crème fraîche");
  await expect(
    page.getByRole("checkbox", {
      name: "1. poach the pears as instructed here",
      exact: true,
    }),
  ).toBeChecked();
  const run = pick.getByRole("button", {
    name: "Import 2 selected",
    exact: true,
  });
  await expectHydrated(run);
  await run.click();
  await expect(pick.getByTestId("linked-progress")).toContainText("· done", {
    timeout: 60_000,
  });
  return pick;
}

test.describe("Linked recipes on import (50e, 62a)", () => {
  test.beforeEach(async ({ resetData }) => {
    await resetData("importable-uploads");
  });

  test("lists the linked recipes, imports the ticked ones as one job, and marks the lines it linked", async ({
    page,
    baseURL,
  }) => {
    await importCake(page, baseURL!);
    /* Listed, not imported: nothing is written until Import. */
    expect(
      (await page.request.get("/api/recipe/linked-poached-pears")).status(),
    ).toBe(404);
    await expect(page.getByTestId("linked-line-mark")).toHaveCount(0);

    const pick = await importPicked(page);
    const results = pick.getByTestId("linked-results");
    await expect(results).toContainText(
      "1. poach the pears as instructed here — imported linked-poached-pears",
    );
    await expect(results).toContainText(
      "2. at room temperature — not a recipe",
    );
    await expect(results).toContainText("not sent to a model");

    const panel = page.getByTestId("import-progress");
    const imported = panel.getByTestId("import-linked-imported");
    await expect(imported).toContainText("Also imported:");
    await expect(
      imported.getByRole("link", { name: "Linked Poached Pears" }),
    ).toHaveAttribute("href", "/recipe/linked-poached-pears");

    const marks = page.getByTestId("linked-line-mark");
    await expect(marks).toHaveCount(2);
    await expect(marks.first()).toContainText(
      "The import linked this line to Linked Poached Pears — the page links it here.",
    );
    await expect(marks.nth(1)).toContainText("the line names what it makes");

    /* Undo puts the line back as the page wrote it; Keep keeps the link. */
    await page
      .getByRole("button", {
        name: "Undo the link on ingredient 2",
        exact: true,
      })
      .click();
    await expect(marks).toHaveCount(1);
    await expect(
      page.locator('input[name="ingredients[1].ingredient"]'),
    ).toHaveValue(/Pear Poaching Liquid \(strained\)$/);
    await page
      .getByRole("button", {
        name: "Keep the link on ingredient 1",
        exact: true,
      })
      .click();
    await expect(marks).toHaveCount(0);
    await expect(
      page.locator('input[name="ingredients[0].ingredient"]'),
    ).toHaveValue(/\[pear puree\]\(\/recipe\/linked-poached-pears\)$/);

    /* The pears were written by the pick list's job, as a recipe of their own. */
    const pears = await page.request.get("/api/recipe/linked-poached-pears");
    expect(pears.ok()).toBe(true);
    expect((await pears.json()).name).toBe("Linked Poached Pears");
  });

  test("imports only the ticked rows: an unticked one is neither read nor linked", async ({
    page,
    baseURL,
  }) => {
    await importCake(page, baseURL!);
    const pick = page.getByTestId("linked-pick");
    await expect(pick).toContainText("Linked recipes · 2");
    const pears = page.getByRole("checkbox", {
      name: "1. poach the pears as instructed here",
      exact: true,
    });
    await expectHydrated(pears);
    await expect(pears).toBeChecked();
    await pears.click();
    await expect(pears).not.toBeChecked();
    const run = pick.getByRole("button", {
      name: "Import 1 selected",
      exact: true,
    });
    await run.click();
    await expect(pick.getByTestId("linked-progress")).toContainText("· done", {
      timeout: 60_000,
    });
    const results = pick.getByTestId("linked-results");
    await expect(results).toContainText(
      "2. at room temperature — not a recipe",
    );
    await expect(results).not.toContainText("poach the pears");
    /* The pears were not imported, and no line of the cake links them. */
    expect(
      (await page.request.get("/api/recipe/linked-poached-pears")).status(),
    ).toBe(404);
    await expect(page.getByTestId("linked-line-mark")).toHaveCount(0);
    await expect(
      page.locator('input[name="ingredients[0].ingredient"]'),
    ).toHaveValue(/pear puree$/);
  });

  test("marks a linked recipe already here, and links it without importing it again", async ({
    page,
    baseURL,
    request,
    createApiToken,
  }) => {
    const token = await createApiToken();
    const here = await request.post("/api/recipes", {
      headers: { authorization: `Bearer ${token}` },
      data: {
        name: "Linked Poached Pears",
        slug: "linked-poached-pears",
        source: { url: new URL("/uploads/linked-pears.html", baseURL).href },
        ingredients: ["1 bottle white wine", "6 whole pears, peeled"],
      },
    });
    expect(here.status()).toBe(201);

    await importCake(page, baseURL!);
    const pick = page.getByTestId("linked-pick");
    await expect(
      pick
        .getByTestId("linked-items")
        .getByRole("listitem")
        .first()
        .getByTestId("linked-item-existing"),
    ).toContainText("already here as linked-poached-pears");

    await importPicked(page);
    await expect(pick.getByTestId("linked-results")).toContainText(
      "1. poach the pears as instructed here — already here — linked linked-poached-pears",
    );
    await expect(
      page.getByTestId("import-progress").getByTestId("import-linked-existing"),
    ).toContainText("Linked to your Linked Poached Pears");
    await expect(page.getByTestId("linked-line-mark")).toHaveCount(2);
    await expect(
      page.locator('input[name="ingredients[0].ingredient"]'),
    ).toHaveValue(/\[pear puree\]\(\/recipe\/linked-poached-pears\)$/);
    /* Not imported a second time under the site's suffix. */
    expect(
      (
        await page.request.get("/api/recipe/linked-poached-pears-localhost")
      ).status(),
    ).toBe(404);
  });

  test("saves the pears under the site's suffix when another source has their slug, and Change the address moves them and the lines (e06)", async ({
    page,
    baseURL,
    request,
    createApiToken,
  }) => {
    const token = await createApiToken();
    const other = await request.post("/api/recipes", {
      headers: { authorization: `Bearer ${token}` },
      data: {
        name: "Linked Poached Pears",
        slug: "linked-poached-pears",
        source: { url: "https://www.example.com/poached-pears/" },
        ingredients: ["4 pears", "1 cup sugar"],
      },
    });
    expect(other.status()).toBe(201);

    await importCake(page, baseURL!);
    await importPicked(page);
    const panel = page.getByTestId("import-progress");
    /* The test server is localhost: that is the suffix. */
    await expect(
      panel
        .getByTestId("import-linked-imported")
        .getByRole("link", { name: "Linked Poached Pears" }),
    ).toHaveAttribute("href", "/recipe/linked-poached-pears-localhost");
    const renamed = panel.getByTestId("import-linked-renamed");
    await expect(renamed).toContainText(
      "Linked Poached Pears is saved as linked-poached-pears-localhost: linked-poached-pears is your Linked Poached Pears, from example.com.",
    );
    const first = page.locator('input[name="ingredients[0].ingredient"]');
    await expect(first).toHaveValue(
      /\[pear puree\]\(\/recipe\/linked-poached-pears-localhost\)$/,
    );

    await renamed
      .getByRole("button", { name: "Change the address", exact: true })
      .click();
    await renamed
      .getByLabel("New address for Linked Poached Pears", { exact: true })
      .fill("zoe-poached-pears");
    await renamed.getByRole("button", { name: "Rename", exact: true }).click();
    await expect(renamed).toContainText(
      "Linked Poached Pears is at zoe-poached-pears now — this recipe’s lines link it there.",
    );
    /* Both lines follow, and stay marked to keep or undo. */
    await expect(first).toHaveValue(
      /\[pear puree\]\(\/recipe\/zoe-poached-pears\)$/,
    );
    await expect(
      page.locator('input[name="ingredients[1].ingredient"]'),
    ).toHaveValue(/\(\/recipe\/zoe-poached-pears\) \(strained\)$/);
    await expect(page.getByTestId("linked-line-mark")).toHaveCount(2);

    expect((await page.request.get("/api/recipe/zoe-poached-pears")).ok()).toBe(
      true,
    );
    /* The old slug is a former slug now: it redirects (308), not 404. */
    const old = await page.request.get(
      "/api/recipe/linked-poached-pears-localhost",
      { maxRedirects: 0 },
    );
    expect(old.status()).toBe(308);
    expect(old.headers()["location"]).toBe("/api/recipe/zoe-poached-pears");
    const sallys = await page.request.get("/api/recipe/linked-poached-pears");
    expect((await sallys.json()).source.url).toBe(
      "https://www.example.com/poached-pears/",
    );
  });

  test("lists nothing with the switch off", async ({ page, baseURL }) => {
    await importCake(page, baseURL!, { list: false });
    await expect(page.getByTestId("import-progress")).toHaveAttribute(
      "data-status",
      "done",
    );
    await expect(page.getByTestId("linked-pick")).toHaveCount(0);
    await expect(page.getByTestId("import-linked")).toHaveCount(0);
    await expect(page.getByTestId("linked-line-mark")).toHaveCount(0);
    await expect(
      page.locator('input[name="ingredients[0].ingredient"]'),
    ).toHaveValue(/pear puree$/);
    const pears = await page.request.get("/api/recipe/linked-poached-pears");
    expect(pears.status()).toBe(404);
  });
});
