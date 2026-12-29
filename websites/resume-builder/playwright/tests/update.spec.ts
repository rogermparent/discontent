import { readJson, writeJson } from "fs-extra";
import { resolve } from "node:path";
import { test, expect } from "../support/test";

test.describe("Resume Update Operations", () => {
  test.describe("Update Operations", () => {
    test.beforeEach(async ({ page, resetData }) => {
      await resetData("one-resume");
      await page.goto("/resume/acme-corp-engineer");
    });

    test("should display edit form pre-populated with company and job", async ({
      page,
    }) => {
      await page.getByRole("link", { name: "Edit" }).click();

      await expect(page.getByLabel("Company")).toHaveValue("Acme Corp");
      await expect(page.getByLabel("Job")).toHaveValue("Software Engineer");
    });

    test("should display edit form with slug pre-populated", async ({
      page,
    }) => {
      await page.getByRole("link", { name: "Edit" }).click();

      await expect(page.getByLabel("Slug")).toHaveValue("acme-corp-engineer");
    });

    test("should update company field", async ({ page }) => {
      await page.getByRole("link", { name: "Edit" }).click();

      await page.getByLabel("Company").clear();
      await page.getByLabel("Company").fill("New Company");

      await page.getByRole("button", { name: "Submit" }).click();

      await expect(page.getByText("New Company")).toBeVisible();
    });

    test("should update job field", async ({ page }) => {
      await page.getByRole("link", { name: "Edit" }).click();

      await page.getByLabel("Job").clear();
      await page.getByLabel("Job").fill("Senior Engineer");

      await page.getByRole("button", { name: "Submit" }).click();

      await expect(
        page.locator("#resume").getByText("Senior Engineer"),
      ).toBeVisible();
    });

    test("should update applicant fields", async ({ page }) => {
      await page.getByRole("link", { name: "Edit" }).click();

      await page.getByText("Applicant").click();
      await page.getByLabel("Name").clear();
      await page.getByLabel("Name").fill("Updated Name");
      await page.getByLabel("Email").clear();
      await page.getByLabel("Email").fill("updated@example.com");

      await page.getByRole("button", { name: "Submit" }).click();

      await expect(
        page.locator("#resume").getByText("Updated Name"),
      ).toBeVisible();
      await expect(page.getByText("updated@example.com")).toBeVisible();
    });

    test("should update slug and redirect to new URL", async ({
      page,
      request,
    }) => {
      await page.getByRole("link", { name: "Edit" }).click();

      await page.getByText("Advanced").click();
      await page.getByLabel("Slug").clear();
      await page.getByLabel("Slug").fill("new-slug-for-resume");

      await page.getByRole("button", { name: "Submit" }).click();

      await expect(page).toHaveURL(/\/resume\/new-slug-for-resume/);

      const response = await request.get("/resume/acme-corp-engineer");
      expect(response.status()).toBe(404);
    });

    test("should keep the address when the slug is left blank", async ({
      page,
    }) => {
      await page.getByRole("link", { name: "Edit" }).click();
      await page.getByLabel("Company").fill("New Company");
      await page.getByText("Advanced").click();
      await page.getByLabel("Slug").clear();
      await page.getByRole("button", { name: "Submit" }).click();

      await expect(page.getByText("New Company")).toBeVisible();
      await expect(page).toHaveURL(/\/resume\/acme-corp-engineer$/);
    });

    test("should keep the edit if the new slug is taken", async ({ page }) => {
      await page.goto("/new-resume");
      await page.getByLabel("Company").fill("Other Corp");
      await page.getByLabel("Job").fill("Engineer");
      await page.getByRole("button", { name: "Submit" }).click();
      await expect(page).toHaveURL(/\/resume\/other-corp-engineer/);

      await page.getByRole("link", { name: "Edit" }).click();
      await page.getByLabel("Job").fill("Renamed Engineer");
      await page.getByText("Advanced").click();
      await page.getByLabel("Slug").fill("acme-corp-engineer");
      await page.getByRole("button", { name: "Submit" }).click();

      await expect(
        page.getByText('another resume is already at "acme-corp-engineer"'),
      ).toBeVisible();
      await expect(page.getByLabel("Job")).toHaveValue("Renamed Engineer");
    });

    test("should not save over a newer version until told to", async ({
      page,
    }) => {
      await page.getByRole("link", { name: "Edit" }).click();
      await page.getByLabel("Company").fill("Typed Here");

      /* A tool, another tab or a pull changes it while the form is open. */
      const path = resolve(
        __dirname,
        "../../test-content/resumes/data/acme-corp-engineer/resume.json",
      );
      const opened = await readJson(path);
      await writeJson(path, { ...opened, company: "Changed Elsewhere" });

      await page.getByRole("button", { name: "Submit" }).click();
      await expect(
        page.getByText("This resume changed since you opened it"),
      ).toBeVisible();
      expect((await readJson(path)).company).toBe("Changed Elsewhere");
      await expect(page.getByLabel("Company")).toHaveValue("Typed Here");

      await page.getByRole("button", { name: "Submit" }).click();
      await expect(page).toHaveURL(/\/resume\/acme-corp-engineer$/);
      expect((await readJson(path)).company).toBe("Typed Here");
    });

    test("should cancel edit and return to view page without saving", async ({
      page,
    }) => {
      await page.getByRole("link", { name: "Edit" }).click();

      await page.getByLabel("Company").clear();
      await page.getByLabel("Company").fill("Should Not Be Saved");

      await page.getByRole("link", { name: "Cancel" }).click();

      await expect(page).toHaveURL(/\/resume\/acme-corp-engineer$/);
      await expect(page.getByText("Acme Corp")).toBeVisible();
      await expect(page.getByText("Should Not Be Saved")).toHaveCount(0);
    });

    test("should show 404 for editing non-existent resume", async ({
      request,
    }) => {
      const response = await request.get("/resume/non-existent-resume/edit");
      expect(response.status()).toBe(404);
    });
  });
});
