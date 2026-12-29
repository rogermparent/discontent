import { mkdtemp, pathExists, remove } from "fs-extra";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { deleteWithConfirm, fillSignInForm } from "../support/helpers";
import { expectHydrated } from "../support/hydration";
import { expectNoViolations } from "../support/a11y";

/** `/history`: starting one, putting back what a save lost, the backup. */
test.describe("History", () => {
  test.beforeEach(async ({ page, resetData }) => {
    await resetData("about-page");
    await page.goto("/history");
    await fillSignInForm(page);
    const start = page.getByRole("button", { name: "Keep history" });
    await expectHydrated(start);
    await start.click();
    await expect(page.getByTestId("history-row")).toContainText("Page added");
  });

  const rows = (page: Page) => page.getByTestId("history-row");
  const putBack = async (page: Page) => {
    const button = page.getByRole("button", { name: "Put it back" });
    await expectHydrated(button);
    await button.click();
    await expect(
      page.getByRole("status").filter({ hasText: "Put back." }),
    ).toBeVisible();
  };

  test("a page saved over gets its old name back @mobile", async ({ page }) => {
    await page.goto("/pages/edit/about");
    await expect(
      page.getByRole("link", { name: "Earlier versions" }),
    ).toHaveCount(0);
    await page.getByLabel("Name").fill("Colophon");
    await page.getByRole("button", { name: "Submit", exact: true }).click();
    /* The page itself: the form's own address ends in "about" too. */
    await expect(page).toHaveURL((url) => url.pathname === "/about");

    await page.goto("/pages/edit/about");
    await page.getByRole("link", { name: "Earlier versions" }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Earlier versions" }),
    ).toBeVisible();
    await rows(page)
      .first()
      .getByText(/^Name.* changed$/)
      .click();
    await expect(rows(page).first()).toContainText("Colophon");
    await expectNoViolations(page);

    await page.getByRole("link", { name: /^Put back/ }).click();
    await expect(page.getByTestId("put-back-name")).toContainText("Colophon");
    await expectNoViolations(page);
    await putBack(page);
    await expect(rows(page)).toHaveCount(3);
    await page.goto("/pages/edit/about");
    await expect(page.getByLabel("Name")).toHaveValue("About");
  });

  test("a deleted page comes back", async ({ page }) => {
    await page.goto("/about");
    await deleteWithConfirm(page, "page");
    await expect(page).toHaveURL(/\/pages$/);
    await page.goto("/history");
    await page.getByRole("link", { name: /^Bring it back/ }).click();
    await putBack(page);
    await page.goto("/about");
    await expect(page.getByText("About Us")).toBeVisible();
  });

  test("a menu's change is in the list", async ({ page, getContentGitLog }) => {
    await page.goto("/menus/edit/header");
    const append = page
      .getByRole("button", { name: "Append", exact: true })
      .last();
    await expectHydrated(append);
    await append.click();
    await page.getByLabel("Name").fill("Talks");
    await page.getByLabel("Href").fill("/talks");
    await page.getByRole("button", { name: "Submit", exact: true }).click();
    await expect(page.getByText("Menu Editor")).toBeVisible();
    expect(await getContentGitLog()).toContain("Update menu: header");
    await page.goto("/history");
    await expect(rows(page).first()).toContainText("Header menu");
  });

  test("the copy goes to the folder that is named, and nowhere else", async ({
    page,
  }) => {
    const disk = await mkdtemp(join(tmpdir(), "portfolio-backup-"));
    try {
      const backup = page.getByTestId("backup");
      const place = backup.getByLabel("Where the copy goes");
      const send = backup.getByRole("button", { name: "Back up here" });
      await expectHydrated(send);
      await place.fill(join(disk, "missing", "copy"));
      await send.click();
      await expect(backup.getByRole("alert")).toContainText(
        "Is the disk connected?",
      );
      expect(await pathExists(join(disk, "missing"))).toBe(false);

      await place.fill(join(disk, "copy"));
      await send.click();
      await expect(backup).toContainText("Everything is backed up");
      expect(await pathExists(join(disk, "copy", "HEAD"))).toBe(true);
      await expectNoViolations(page);

      await backup.getByRole("button", { name: "Stop backing up" }).click();
      await expect(backup).toContainText("This computer has the only copy.");
    } finally {
      await remove(disk);
    }
  });
});
