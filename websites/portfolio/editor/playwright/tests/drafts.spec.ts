import type { APIRequestContext } from "@playwright/test";
import { test, expect } from "../support/test";
import { fillSignInForm, markdownEditorReady } from "../support/helpers";
import { projectPath } from "../support/tasks";

/*
 * A project or a page kept as a draft is its editor's alone until it is
 * published. `request` is a visitor here: it never signed in.
 */
const DRAFT = "Keep as a draft, which only you can see";
const COVER = "/uploads/project/field-guide/uploads/project-cover.png";

const statusOf = async (visitor: APIRequestContext, path: string) =>
  (await visitor.get(path)).status();

/** Everywhere a visitor could come upon the project's name or its tag. */
async function mentions(visitor: APIRequestContext): Promise<string[]> {
  const found: string[] = [];
  for (const path of ["/", "/tags", "/search/all"]) {
    const text = await (await visitor.get(path)).text();
    if (/Field Guide|letterpress/.test(text)) found.push(path);
  }
  return found;
}

test.describe("Drafts", () => {
  test("a project is its editor's alone until it is published", async ({
    page,
    resetData,
    request,
  }) => {
    await resetData("projects");
    await page.goto("/projects");
    await fillSignInForm(page);
    await expect(page.getByRole("heading", { name: "Drafts" })).toHaveCount(0);
    await page.getByRole("link", { name: "New Project", exact: true }).click();
    await markdownEditorReady(page, "content");
    await page.getByLabel("Name").fill("Field Guide");
    const tag = page.getByLabel("Add a tag");
    await tag.fill("letterpress");
    await tag.press("Enter");
    await page
      .getByLabel("Image")
      .setInputFiles(projectPath("scripts/fixtures/project-cover.png"));
    await page.getByLabel(DRAFT).check();
    await page.getByRole("button", { name: "Submit", exact: true }).click();

    /* Its editor sees it, and that nobody else does. */
    await expect(
      page.getByRole("heading", { name: "Field Guide", level: 1 }),
    ).toBeVisible();
    await expect(page.getByText("This is a draft.")).toBeVisible();
    expect(await statusOf(page.request, COVER)).toBe(200);
    expect(await statusOf(request, "/project/field-guide")).toBe(404);
    expect(await statusOf(request, COVER)).toBe(404);
    expect(await mentions(request)).toEqual([]);

    /* It waits apart from the published ones, and stays one when edited. */
    await page.goto("/projects");
    const drafts = page.getByRole("region", { name: "Drafts" });
    await expect(drafts.getByRole("link")).toHaveCount(1);
    await drafts.getByRole("link", { name: /Field Guide/ }).click();
    await markdownEditorReady(page, "content");
    await expect(page.getByLabel(DRAFT)).toBeChecked();
    await expect(page.getByAltText("Existing Image")).toHaveJSProperty(
      "complete",
      true,
    );
    await expect(page.getByAltText("Existing Image")).not.toHaveJSProperty(
      "naturalWidth",
      0,
    );
    await page.getByLabel("Summary").fill("Still being written.");
    await page.getByRole("button", { name: "Submit", exact: true }).click();
    await expect(page.getByText("Still being written.")).toBeVisible();
    await expect(page.getByText("This is a draft.")).toBeVisible();
    expect(await mentions(request)).toEqual([]);

    await page.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(page.getByText("This is a draft.")).toHaveCount(0);
    expect(await statusOf(request, "/project/field-guide")).toBe(200);
    expect(await statusOf(request, COVER)).toBe(200);
    expect(await mentions(request)).toEqual(["/", "/tags", "/search/all"]);

    /* And taken back. */
    await page.getByRole("link", { name: "Edit", exact: true }).click();
    await markdownEditorReady(page, "content");
    await expect(page.getByLabel(DRAFT)).not.toBeChecked();
    await page.getByLabel(DRAFT).check();
    await page.getByRole("button", { name: "Submit", exact: true }).click();
    await expect(page.getByText("This is a draft.")).toBeVisible();
    expect(await statusOf(request, "/project/field-guide")).toBe(404);
    expect(await mentions(request)).toEqual([]);
  });

  test("a page is its editor's alone until it is published", async ({
    page,
    resetData,
    request,
  }) => {
    await resetData();
    await page.goto("/pages");
    await fillSignInForm(page);
    await page.getByRole("link", { name: "New Page", exact: true }).click();
    await page.getByLabel("Name").fill("Colophon");
    await page.getByLabel("Content").fill("Set in *two* faces.");
    await page.getByLabel(DRAFT).check();
    await page.getByRole("button", { name: "Submit", exact: true }).click();
    await expect(page.getByText("This is a draft.")).toBeVisible();
    await expect(page.getByText("Set in two faces.")).toBeVisible();
    expect(await statusOf(request, "/colophon")).toBe(404);

    await page.goto("/pages");
    await expect(page.getByText("Nothing is published yet.")).toBeVisible();
    await page
      .getByRole("region", { name: "Drafts" })
      .getByRole("link", { name: /Colophon/ })
      .click();
    await expect(page.getByLabel(DRAFT)).toBeChecked();

    await page.goto("/colophon");
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(page.getByText("This is a draft.")).toHaveCount(0);
    expect(await statusOf(request, "/colophon")).toBe(200);
  });
});
