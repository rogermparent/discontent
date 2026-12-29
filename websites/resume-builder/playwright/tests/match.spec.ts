import { outputJson } from "fs-extra";
import { resolve } from "node:path";
import { test, expect } from "../support/test";

const resumeFile = (slug: string) =>
  resolve(__dirname, "../../test-content/resumes/data", slug, "resume.json");

const AD = `About Acme
We make widgets.

Requirements
- 3 years of experience with K8s and Postgres
- Welding

Benefits
- Dental`;

test.describe("Match a job ad", () => {
  test.beforeEach(async ({ resetData, page }) => {
    await resetData("one-resume");
    await outputJson(resumeFile("shop"), {
      company: "Shop",
      job: "Welder",
      name: "Jane Doe",
      date: 1,
      skills: ["Kubernetes"],
      experience: [
        { title: "Fitter", company: "Yard", description: "- Welded gates" },
      ],
    });
    /* Lists the resume written beside the app, as Settings does for a pull. */
    await page.goto("/settings");
    const reloaded = page.waitForResponse(
      (response) => response.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Reload Database" }).click();
    await reloaded;
    await page.goto("/");
    await expect(page.getByText("Shop", { exact: true })).toBeVisible();
  });

  test("should say what is missing without sending the ad", async ({
    page,
  }) => {
    await page.goto("/resume/acme-corp-engineer");
    await page.getByRole("link", { name: "Match a job ad" }).click();
    await expect(
      page.getByRole("heading", { name: "Match a job ad" }),
    ).toBeVisible();
    await expect(page.getByText(/1 page, Letter size/)).toBeVisible();

    const sent: string[] = [];
    page.on("request", (request) => {
      sent.push(request.url() + (request.postData() ?? ""));
    });
    await page.getByLabel("The job ad").fill(AD);

    await expect(
      page.getByText("This resume says 0 of the 3 things the ad names."),
    ).toBeVisible();
    const elsewhere = page.getByRole("region", {
      name: "Missing here, but on another of your resumes",
    });
    await expect(elsewhere).toContainText("K8s");
    await expect(elsewhere).toContainText("Kubernetes");
    await expect(elsewhere).toContainText("Welded gates");
    await expect(
      page.getByRole("region", { name: "Not on any of your resumes" }),
    ).toContainText("Postgres");
    await expect(page.getByText("Left out: “About Acme”")).toBeVisible();
    expect(sent.filter((request) => /postgres|welding/i.test(request))).toEqual(
      [],
    );
  });

  test("should still have the ad after an edit, and see the change", async ({
    page,
  }) => {
    await page.goto("/resume/shop/match");
    await expect(page.getByText(/1 page, Letter size/)).toBeVisible();
    await page.getByLabel("The job ad").fill(AD);
    await expect(
      page.getByText("This resume says 2 of the 3 things the ad names."),
    ).toBeVisible();

    await page.getByRole("link", { name: "Edit this resume" }).click();
    await page.getByLabel("Job", { exact: true }).fill("Postgres welder");
    await page.getByRole("button", { name: "Submit" }).click();
    await expect(page).toHaveURL(/\/resume\/shop$/);

    await page.getByRole("link", { name: "Match a job ad" }).click();
    await expect(
      page.getByText("This resume says 3 of the 3 things the ad names."),
    ).toBeVisible();
  });

  test("should answer 404 for a resume that isn't there", async ({
    request,
  }) => {
    const response = await request.get("/resume/no-such-resume/match");
    expect(response.status()).toBe(404);
  });
});
