import { test, expect } from "../support/test";
import { fillSignInForm } from "../support/helpers";
import { expectHydrated } from "../support/hydration";
import { commitInContent, writeContentExportStamp } from "../support/tasks";

/*
 * Epic 39, D6: the Export page says how stale the static export is, counted
 * from the commit the last finished Build read. Export stays manual (28-D8);
 * the Build itself is not run here (it builds the whole static site).
 */
test.describe("Export page (39-D6)", () => {
  test("says how many commits the export is behind", async ({
    page,
    resetData,
    initializeContentGit,
  }) => {
    await resetData();
    await initializeContentGit();
    await page.goto("/export");
    await fillSignInForm(page);

    const hint = page.getByTestId("export-staleness");
    await expect(hint).toHaveText(
      "No export recorded yet: the next Build that finishes is.",
    );
    await expect(page.getByRole("button", { name: "Build" })).toBeVisible();

    await writeContentExportStamp("2026-10-16T12:00:00.000Z");
    await page.reload();
    await expect(hint).toContainText("Up to date: the last export (");
    await expect(hint.locator("time")).toHaveAttribute(
      "datetime",
      "2026-10-16T12:00:00.000Z",
    );

    await commitInContent("notes/one.txt");
    await page.reload();
    await expect(hint).toContainText("1 commit since the last export (");
    await commitInContent("notes/two.txt");
    await page.reload();
    await expect(hint).toContainText("2 commits since the last export (");
  });

  /*
   * 40c: the "Share my saved inventory" box is the Radix checkbox now. It
   * still submits by name, stays ticked after Save (the form's reset goes to
   * the saved value, not the one it mounted with), and survives a reload.
   */
  test("saves the share-inventory box, ticked and unticked", async ({
    page,
    resetData,
  }) => {
    await resetData();
    await page.goto("/export");
    await fillSignInForm(page);
    const card = page.getByTestId("share-inventory");
    const box = card.getByRole("checkbox", {
      name: "Share my saved inventory on the export",
      exact: true,
    });
    await expect(box).not.toBeChecked();

    /* A click before hydration is lost (40f's `expectHydrated`). */
    await expectHydrated(box);
    await box.check();
    await card.getByRole("button", { name: "Save", exact: true }).click();
    await expect(card.getByRole("status")).toHaveText("Settings saved.");
    await expect(box).toBeChecked();
    await page.reload();
    await expect(box).toBeChecked();

    await expectHydrated(box);
    await box.uncheck();
    await card.getByRole("button", { name: "Save", exact: true }).click();
    await expect(card.getByRole("status")).toHaveText("Settings saved.");
    await expect(box).not.toBeChecked();
    await page.reload();
    await expect(box).not.toBeChecked();
  });

  /* What a shared link's picture hangs on: refused with the reason while the
   * typed address stays, kept once it is one visitors can open. */
  test("saves the site address, and refuses one on this machine", async ({
    page,
    resetData,
  }) => {
    await resetData();
    await page.goto("/export");
    await fillSignInForm(page);
    const card = page.getByTestId("site-address");
    const address = card.getByRole("textbox", { name: "Address" });
    const save = card.getByRole("button", { name: "Save", exact: true });
    await expect(address).toHaveValue("");

    await expectHydrated(address);
    await address.fill("http://localhost:3000");
    await save.click();
    await expect(card.getByRole("status")).toContainText(
      "only works on this network",
    );
    await expect(address).toHaveValue("http://localhost:3000");
    await expect(address).toHaveAttribute("aria-invalid", "true");

    await address.fill("recipes.example.com");
    await save.click();
    await expect(card.getByRole("status")).toHaveText("Settings saved.");
    await page.reload();
    await expect(address).toHaveValue("https://recipes.example.com");
  });

  /* For Share's link to the editor (`docs/send-recipe.md`). */
  test("keeps the editor's own address apart from the site's", async ({
    page,
    resetData,
  }) => {
    await resetData();
    await page.goto("/export");
    await fillSignInForm(page);
    const card = page.getByTestId("editor-address");
    const address = card.getByRole("textbox", { name: "Address" });
    await expectHydrated(address);
    await address.fill("https://cook.example.net");
    await card.getByRole("button", { name: "Save", exact: true }).click();
    await expect(card.getByRole("status")).toHaveText("Settings saved.");

    const site = page.getByTestId("site-address");
    await site
      .getByRole("textbox", { name: "Address" })
      .fill("https://cook.example.net");
    await site.getByRole("button", { name: "Save", exact: true }).click();
    await expect(site.getByRole("status")).toContainText(
      "this editor’s own address",
    );
    await page.reload();
    await expect(address).toHaveValue("https://cook.example.net");
    await expect(site.getByRole("textbox", { name: "Address" })).toHaveValue(
      "",
    );
  });
});
