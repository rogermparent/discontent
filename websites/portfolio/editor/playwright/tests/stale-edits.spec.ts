import { readJson, writeJson } from "fs-extra";
import { test, expect } from "../support/test";
import { fillSignInForm } from "../support/helpers";
import { expectHydrated } from "../support/hydration";
import { projectPath } from "../support/tasks";

/*
 * An edit page left open while a tool, another tab or a pull changes the
 * item: Submit says so and saves nothing, and only a second Submit saves over
 * the newer version.
 */
for (const { kind, fixture, file, edit, view } of [
  {
    kind: "page",
    fixture: "about-page",
    file: "pages/data/about/page.json",
    edit: "/pages/edit/about",
    view: "/about",
  },
  {
    kind: "project",
    fixture: "projects",
    file: "projects/data/recipe-website/project.json",
    edit: "/projects/edit/recipe-website",
    view: "/project/recipe-website",
  },
]) {
  test(`a ${kind} left open does not save over a newer version`, async ({
    page,
    resetData,
  }) => {
    await resetData(fixture);
    await page.goto(edit);
    await fillSignInForm(page);
    const submit = page.getByRole("button", { name: "Submit", exact: true });
    await expectHydrated(submit);
    const name = page.getByLabel("Name", { exact: true });
    await name.fill("Typed Here");

    const path = projectPath(`test-content/${file}`);
    const opened = await readJson(path);
    await writeJson(path, { ...opened, name: "Changed Elsewhere" });

    await submit.click();
    await expect(
      page.getByText(`This ${kind} changed since you opened it`),
    ).toBeVisible();
    expect((await readJson(path)).name).toBe("Changed Elsewhere");
    await expect(name).toHaveValue("Typed Here");
    await expect(
      page.getByRole("link", { name: "look at the newer one first" }),
    ).toHaveAttribute("href", view);

    await submit.click();
    /* The whole address: the edit page's own ends in "/about" too. */
    await expect(page).toHaveURL(view);
    expect((await readJson(path)).name).toBe("Typed Here");
  });
}
