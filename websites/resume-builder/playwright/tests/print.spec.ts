import { outputJson } from "fs-extra";
import { resolve } from "node:path";
import type { Page } from "@playwright/test";
import { test, expect } from "../support/test";

const resumeFile = (slug: string) =>
  resolve(__dirname, "../../test-content/resumes/data", slug, "resume.json");

const jobs = (count: number, lines: number) =>
  Array.from({ length: count }, (_, i) => ({
    company: `Company ${i + 1}`,
    title: `Title ${i + 1}`,
    startDate: "2019",
    endDate: "2021",
    description: Array.from(
      { length: lines },
      (_, line) => `- Did thing number ${line + 1} and wrote it down`,
    ).join("\n"),
  }));

/** The saved PDF's page sizes, one for each page, in points. */
async function pdfPages(page: Page): Promise<string[]> {
  const pdf = (await page.pdf({ preferCSSPageSize: true })).toString("latin1");
  const count = pdf.match(/\/Type\s*\/Page\b/g)?.length ?? 0;
  const sizes = pdf.match(/\/MediaBox\s*\[[^\]]*\]/g) ?? [];
  expect(sizes).toHaveLength(count);
  return sizes;
}

test.describe("Printed resume", () => {
  test.beforeEach(async ({ resetData }) => {
    await resetData("one-resume");
  });

  for (const [shape, experience] of [
    ["no jobs", []],
    ["three short jobs", jobs(3, 4)],
    ["jobs that fill a page and a bit", jobs(5, 7)],
    ["many jobs", jobs(14, 6)],
    ["a job longer than a page", jobs(3, 60)],
  ] as const) {
    test(`should count the pages the PDF has: ${shape}`, async ({ page }) => {
      await outputJson(resumeFile("long"), {
        company: "Acme Corp",
        job: "Engineer",
        name: "Jane Doe",
        email: "jane@example.com",
        date: 1,
        experience,
        education: [
          { school: "State", achievement: "BSc", startDate: "", endDate: "" },
        ],
        skills: ["Welding", "Filing"],
      });
      await page.goto("/resume/long");
      const checks = page.getByRole("region", { name: "Before you send it" });
      await expect(checks).toContainText("File name: Jane Doe - Engineer.pdf");
      await expect(checks).toContainText(/\d+ pages?, Letter size/);
      const said = Number(
        /(\d+) pages?,/.exec(await checks.innerText())?.[1] ?? 0,
      );

      const pages = await pdfPages(page);
      expect(pages).toHaveLength(said);
      expect(new Set(pages)).toEqual(new Set(["/MediaBox [0 0 612 792]"]));
    });
  }

  test("should name an address that can't be a link", async ({ page }) => {
    await outputJson(resumeFile("odd"), {
      company: "Acme Corp",
      job: "Engineer",
      website: "coming soon",
      date: 1,
    });
    await page.goto("/resume/odd");
    await expect(
      page.getByRole("region", { name: "Before you send it" }),
    ).toContainText("Website: “coming soon”");
    await expect(page.getByRole("link", { name: "coming soon" })).toHaveCount(
      0,
    );
  });

  test("should open the print window from Save as PDF", async ({ page }) => {
    await page.addInitScript(() => {
      window.print = () => document.body.setAttribute("data-printed", "");
    });
    await page.goto("/resume/acme-corp-engineer");
    await expect(page.getByText(/1 page, Letter size/)).toBeVisible();
    await page.getByRole("button", { name: "Save as PDF" }).click();
    await expect(page.locator("body")).toHaveAttribute("data-printed", "");
  });
});
