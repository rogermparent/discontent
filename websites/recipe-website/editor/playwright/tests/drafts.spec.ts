import type { Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { fillSignInForm, markdownEditorReady } from "../support/helpers";
import { asApp, shellReady, tab } from "../support/appWindow";
import { expectHydrated } from "../support/hydration";
import { expectNoViolations } from "../support/a11y";
import { fixturePath, readContentJson } from "../support/tasks";

/*
 * 70d: what is typed in a form is there when the form is opened again: after
 * leaving the page, a reload, another tab of the app, and the window closed.
 * Which draft that is, and what two windows do, is
 * `test/draftKeeper.test.ts`'s; the merge itself is
 * `edit-changed-since.spec.ts`'s.
 */

const EDIT = "/recipe/first-recipe/edit";
const itemName = (page: Page) => page.locator('input[name="name"]');
const bar = (page: Page) => page.getByTestId("draft-bar");
const save = (page: Page) =>
  page.getByRole("button", { name: "Save", exact: true });

/** The recipe's form, ready to type in. */
async function formReady(page: Page) {
  await expectHydrated(save(page));
  await markdownEditorReady(page, "description");
}

/** What this browser keeps of the drafts' names. */
const titles = (page: Page) =>
  page.evaluate(() =>
    Object.keys(localStorage)
      .filter((key) => key.startsWith("app-state:v1:draft:"))
      .map((key) => JSON.parse(localStorage.getItem(key)!).value.title)
      .sort(),
  );

test.beforeEach(async ({ resetData }) => {
  await resetData("three-recipes-groups");
});

test.describe("a recipe's edit form", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(EDIT);
    await fillSignInForm(page);
    await formReady(page);
  });

  test("comes back after leaving, a reload and a closed page, and Save ends it", async ({
    page,
    context,
  }) => {
    await expect(bar(page)).toHaveCount(0);
    await itemName(page).fill("Typed and left");
    /* At once, by a link: nothing has had time to be written. */
    await page.getByRole("link", { name: "Cancel", exact: true }).click();
    await expect(page).toHaveURL(/\/recipe\/first-recipe$/);

    await page.goto(EDIT);
    await formReady(page);
    await expect(itemName(page)).toHaveValue("Typed and left");
    await expect(bar(page)).toContainText("Restored unsaved changes from");
    await expectNoViolations(page);

    await itemName(page).fill("Typed and reloaded");
    await page.reload();
    await formReady(page);
    await expect(itemName(page)).toHaveValue("Typed and reloaded");

    await itemName(page).fill("Typed and closed");
    const next = await context.newPage();
    await page.close({ runBeforeUnload: true });
    await next.goto(EDIT);
    await formReady(next);
    await expect(itemName(next)).toHaveValue("Typed and closed");

    await save(next).click();
    await expect(next).toHaveURL(/\/recipe\/first-recipe$/);
    await expect(
      next.getByRole("heading", { level: 1, name: "Typed and closed" }),
    ).toBeVisible();
    expect(await titles(next)).toEqual([]);
    await next.goto(EDIT);
    await formReady(next);
    await expect(bar(next)).toHaveCount(0);
  });

  test("Discard shows the saved recipe again, and Undo the draft", async ({
    page,
  }) => {
    await itemName(page).fill("Not this");
    await page.reload();
    await formReady(page);
    await bar(page).getByRole("button", { name: "Discard" }).click();
    await expect(itemName(page)).toHaveValue("First Recipe");
    expect(await titles(page)).toEqual([]);
    await bar(page).getByRole("button", { name: "Undo" }).click();
    await expect(itemName(page)).toHaveValue("Not this");
    await bar(page).getByRole("button", { name: "Discard" }).click();
    await page.reload();
    await formReady(page);
    await expect(itemName(page)).toHaveValue("First Recipe");
    await expect(bar(page)).toHaveCount(0);
  });

  test("over a recipe changed since, both are shown, and nothing is written over it", async ({
    page,
    request,
    createApiToken,
  }) => {
    await itemName(page).fill("Renamed here");
    await page.goto("/");
    const changed = await request.put("/api/recipe/first-recipe", {
      headers: { authorization: `Bearer ${await createApiToken()}` },
      data: { description: "Written on another device." },
    });
    expect(changed.ok()).toBe(true);

    await page.goto(EDIT);
    await expectHydrated(save(page));
    const panel = page.getByTestId("changed-since-opened");
    await expect(panel).toContainText(
      "This recipe changed since your unsaved changes from",
    );
    await expect(panel.getByTestId("merge-description")).toContainText(
      "Written on another device.",
    );
    await expect(itemName(page)).toHaveValue("Renamed here");
    await panel.getByRole("button", { name: "Keep both changes" }).click();
    await markdownEditorReady(page, "description");
    await save(page).click();
    await expect(page).toHaveURL(/\/recipe\/first-recipe$/);
    expect(
      await readContentJson("recipes/data/first-recipe/recipe.json"),
    ).toMatchObject({
      name: "Renamed here",
      description: "Written on another device.",
    });
  });

  test("a picked photo is named, since it isn't kept", async ({ page }) => {
    await itemName(page).fill("With a photo");
    await page
      .locator('input[type="file"][name="image"]')
      .setInputFiles(fixturePath("images", "recipe-6-test-image.png"));
    await expect
      .poll(() =>
        page.evaluate(() =>
          Object.keys(localStorage).some((key) =>
            localStorage.getItem(key)!.includes("recipe-6-test-image.png"),
          ),
        ),
      )
      .toBe(true);
    await page.reload();
    await formReady(page);
    await expect(itemName(page)).toHaveValue("With a photo");
    await expect(bar(page)).toContainText(
      "pick “recipe-6-test-image.png” again",
    );
  });

  test("signing out leaves none", async ({ page }) => {
    await itemName(page).fill("Whose was this");
    await expect.poll(() => titles(page)).toEqual(["Whose was this"]);
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByPlaceholder(/Search recipes or jump/).fill("sign out");
    await page.getByRole("option", { name: "Sign out" }).click();
    await expect
      .poll(async () =>
        (await page.context().cookies()).some(({ name }) =>
          /session_token/.test(name),
        ),
      )
      .toBe(false);
    expect(
      await page.evaluate(() => JSON.stringify(localStorage)),
    ).not.toContain("Whose was this");
    await page.goto(EDIT);
    await fillSignInForm(page);
    await formReady(page);
    await expect(itemName(page)).toHaveValue("First Recipe");
  });
});

test("a new recipe comes back, and another can be started beside it", async ({
  page,
}) => {
  await page.goto("/new-recipe");
  await fillSignInForm(page);
  const create = page.getByRole("button", { name: "Create recipe" });
  await expectHydrated(create);
  await itemName(page).fill("Leek Pie");
  await page.goto("/");
  await page.goto("/new-recipe");
  await expect(itemName(page)).toHaveValue("Leek Pie");

  await bar(page).getByRole("button", { name: "Start a new one" }).click();
  await expect(itemName(page)).toHaveValue("");
  await expect(bar(page)).toContainText("Also unsaved: Leek Pie");
  await itemName(page).fill("Dal");
  await page.reload();
  await expect(itemName(page)).toHaveValue("Dal");
  await bar(page).getByRole("button", { name: "Open Leek Pie" }).click();
  await expect(itemName(page)).toHaveValue("Leek Pie");
  expect(await titles(page)).toEqual(["Dal", "Leek Pie"]);

  await create.click();
  await expect(page).toHaveURL(/\/recipe\/leek-pie$/);
  expect(await titles(page)).toEqual(["Dal"]);
});

test("a plan's rows come back as they were left", async ({ page }) => {
  await page.goto("/group/week-of-may-4/edit");
  await fillSignInForm(page);
  const submit = page.getByRole("button", { name: "Submit", exact: true });
  await expectHydrated(submit);
  const rows = page.getByTestId("group-item-row");
  const before = await rows.count();
  await page.getByRole("button", { name: "Add recipe" }).click();
  await rows.last().getByLabel("Label").fill("Sat · Dinner");
  await page.goto("/");
  await page.goto("/group/week-of-may-4/edit");
  await expect(rows).toHaveCount(before + 1);
  await expect(rows.last().getByLabel("Label")).toHaveValue("Sat · Dinner");
  await expect(bar(page)).toContainText("Restored unsaved changes from");
});

test("in the app, each tab has its own new recipe, and a switch asks nothing", async ({
  page,
  context,
}) => {
  await asApp(context);
  await page.goto("/new-recipe");
  await fillSignInForm(page);
  await expectHydrated(page.getByRole("button", { name: "Create recipe" }));
  await shellReady(page);
  await page
    .getByRole("banner")
    .getByRole("link", { name: "Drinks", exact: true })
    .click({ button: "middle" });
  await itemName(page).fill("Leek Pie");
  await tab(page, /^Drinks/).click();
  await expect(page).toHaveURL(/\/drinks$/);
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await tab(page, /^New recipe/i).click();
  await expect(page).toHaveURL(/\/new-recipe$/);
  await expect(itemName(page)).toHaveValue("Leek Pie");

  /* The window closed, and the icon. */
  const app = await context.newPage();
  await page.close({ runBeforeUnload: true });
  await app.goto("/");
  await expect(app).toHaveURL(/\/new-recipe$/);
  await expect(itemName(app)).toHaveValue("Leek Pie");
});
