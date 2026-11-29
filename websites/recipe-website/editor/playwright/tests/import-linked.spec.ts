import type { Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { fillSignInForm, markdownEditorReady } from "../support/helpers";
import { expectHydrated } from "../support/hydration";

/*
 * 50e: an import follows the recipes its page links to. The cake's purée
 * line links its poached pears (`uploads/linked-cake.html` →
 * `linked-pears.html`, both hand-written): with "Follow linked recipes" on
 * (the default) the pears are imported in the same job — the panel says
 * "Also imported: Linked Poached Pears" — and the cake's two pear lines are
 * rewritten to link them, each marked in Ingredients to keep or undo. Off,
 * the cake comes alone.
 */

async function importCake(
  page: Page,
  baseURL: string,
  { follow = true }: { follow?: boolean } = {},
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
    name: "Follow linked recipes",
    exact: true,
  });
  await expect(box).toBeChecked();
  if (!follow) {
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

test.describe("Linked recipes on import (50e)", () => {
  test.beforeEach(async ({ resetData }) => {
    await resetData("importable-uploads");
  });

  test("imports the linked poached pears and marks the lines it linked", async ({
    page,
    baseURL,
  }) => {
    await importCake(page, baseURL!);
    const panel = page.getByTestId("import-progress");
    const imported = panel.getByTestId("import-linked-imported");
    await expect(imported).toContainText("Also imported:");
    await expect(
      imported.getByRole("link", { name: "Linked Poached Pears" }),
    ).toHaveAttribute("href", "/recipe/linked-poached-pears");
    /* The crème fraîche is offered instead of a line: not followed. */
    await expect(panel).not.toContainText("crème fraîche");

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

    /* The pears were written in the same job, as a recipe of their own. */
    const pears = await page.request.get("/api/recipe/linked-poached-pears");
    expect(pears.ok()).toBe(true);
    expect((await pears.json()).name).toBe("Linked Poached Pears");
  });

  test("saves the pears under the site's suffix when another source has their slug, and Change the slug moves them and the lines (e06)", async ({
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
      .getByRole("button", { name: "Change the slug", exact: true })
      .click();
    await renamed
      .getByLabel("New slug for Linked Poached Pears", { exact: true })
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
    expect(
      (
        await page.request.get("/api/recipe/linked-poached-pears-localhost")
      ).status(),
    ).toBe(404);
    const sallys = await page.request.get("/api/recipe/linked-poached-pears");
    expect((await sallys.json()).source.url).toBe(
      "https://www.example.com/poached-pears/",
    );
  });

  test("imports the cake alone with the switch off", async ({
    page,
    baseURL,
  }) => {
    await importCake(page, baseURL!, { follow: false });
    await expect(page.getByTestId("import-progress")).toHaveAttribute(
      "data-status",
      "done",
    );
    await expect(page.getByTestId("import-linked")).toHaveCount(0);
    await expect(page.getByTestId("linked-line-mark")).toHaveCount(0);
    await expect(
      page.locator('input[name="ingredients[0].ingredient"]'),
    ).toHaveValue(/pear puree$/);
    const pears = await page.request.get("/api/recipe/linked-poached-pears");
    expect(pears.status()).toBe(404);
  });
});
