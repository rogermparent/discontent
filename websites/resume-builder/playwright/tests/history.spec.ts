import { deleteOpenResume } from "../support/helpers";
import { test, expect } from "../support/test";

/** `/history`: a resume saved over, and one deleted, both come back. */
test.describe("History", () => {
  test("keeps every save, and puts back what one lost", async ({
    page,
    resetData,
  }) => {
    await resetData("one-resume");
    await page.goto("/");
    await page.getByRole("link", { name: "History" }).click();
    const rows = page.getByTestId("history-row");
    /* Pressed again if the first press came before the page was ready. */
    await expect(async () => {
      await page
        .getByRole("button", { name: "Keep history" })
        .click({ timeout: 1_000 })
        .catch(() => undefined);
      await expect(rows).toHaveCount(1, { timeout: 3_000 });
    }).toPass({ timeout: 20_000 });

    const putBack = async () => {
      const done = page.getByRole("status").filter({ hasText: "Put back." });
      await expect(async () => {
        await page
          .getByRole("button", { name: "Put it back" })
          .click({ timeout: 1_000 })
          .catch(() => undefined);
        await expect(done).toBeVisible({ timeout: 3_000 });
      }).toPass({ timeout: 20_000 });
    };

    await page.goto("/resume/acme-corp-engineer/edit");
    await page.getByLabel("Company").fill("Other Corp");
    await page.getByRole("button", { name: "Submit" }).click();
    await expect(page).toHaveURL(/\/resume\/acme-corp-engineer$/);

    await page.goto("/resume/acme-corp-engineer/edit");
    await page.getByRole("link", { name: "Earlier versions" }).click();
    await page.getByRole("link", { name: /^Put back/ }).click();
    await expect(page.getByTestId("put-back-company")).toContainText(
      "Acme Corp",
    );
    await putBack();
    await page.goto("/resume/acme-corp-engineer");
    await expect(page.getByText("Resume for Acme Corp")).toBeVisible();

    await deleteOpenResume(page);
    await expect(page).toHaveURL(/:\d+\/$/);
    await page.goto("/history");
    await page.getByRole("link", { name: /^Bring it back/ }).click();
    await putBack();
    await page.goto("/resume/acme-corp-engineer");
    await expect(page.getByText("Resume for Acme Corp")).toBeVisible();
  });
});
