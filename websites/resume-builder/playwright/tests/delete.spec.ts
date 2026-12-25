import { deleteOpenResume } from "../support/helpers";
import { test, expect } from "../support/test";

test.describe("Resume Delete Operations", () => {
  test.describe("Delete Operations", () => {
    test.beforeEach(async ({ resetData }) => {
      await resetData("one-resume");
    });

    test("should delete resume and redirect to homepage", async ({
      page,
      baseURL,
    }) => {
      await page.goto("/resume/acme-corp-engineer");
      await deleteOpenResume(page);

      await expect(page).toHaveURL(baseURL + "/");
    });

    test("should ask first, and keep the resume on Cancel", async ({
      page,
      request,
    }) => {
      await page.goto("/resume/acme-corp-engineer");
      await page.getByRole("button", { name: "Delete", exact: true }).click();
      await expect(page.getByRole("alertdialog")).toContainText("Acme Corp");
      await page.getByRole("button", { name: "Cancel" }).click();

      await expect(page.getByRole("alertdialog")).toHaveCount(0);
      await expect(page).toHaveURL(/\/resume\/acme-corp-engineer$/);
      const response = await request.get("/resume/acme-corp-engineer");
      expect(response.status()).toBe(200);
    });

    test("should show empty state after deleting the only resume", async ({
      page,
    }) => {
      await page.goto("/resume/acme-corp-engineer");
      await deleteOpenResume(page);

      await expect(page.getByText("There are no resumes yet.")).toBeVisible();
    });

    test("should not show deleted resume on homepage", async ({ page }) => {
      await page.goto("/resume/acme-corp-engineer");
      await deleteOpenResume(page);

      await expect(page.getByText("Acme Corp")).toHaveCount(0);
    });

    test("should return 404 after deleting resume", async ({
      page,
      baseURL,
      request,
    }) => {
      await page.goto("/resume/acme-corp-engineer");
      await deleteOpenResume(page);

      await expect(page).toHaveURL(baseURL + "/");

      const response = await request.get("/resume/acme-corp-engineer");
      expect(response.status()).toBe(404);
    });
  });
});
