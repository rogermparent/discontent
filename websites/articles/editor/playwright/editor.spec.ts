import { expect, test, type Page } from "@playwright/test";
import { expectReadable } from "./support/a11y";

async function signIn(page: Page, path: string) {
  await visit(page, path);
  await page.getByLabel("Email").fill("ada@example.com");
  await page.getByLabel("Password").fill("correct horse battery");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(path);
  await ready(page);
}

/** Until its buttons work: one pressed before then does nothing. */
async function ready(page: Page) {
  await page.waitForFunction(() =>
    [...document.querySelectorAll("main button")].every((button) =>
      Object.keys(button).some((key) => key.startsWith("__reactProps$")),
    ),
  );
}

async function visit(page: Page, path: string) {
  await page.goto(path);
  await ready(page);
}

const picture = (page: Page, name: string) =>
  page.screenshot({
    path: `test-results/pictures/${test.info().project.name}-${name}.png`,
    fullPage: true,
  });

const PAGES = {
  front: "/",
  article: "/article/the-lighthouse-was-moved",
  draft: "/article/the-singing-bridge",
  "edit-article": "/article/the-singing-bridge/edit",
  "new-article": "/new",
  cases: "/cases",
  narrowed: "/cases?evidence=own-words&only=1",
  "new-case": "/cases/new",
  case: "/cases/the-bridge-that-sings",
  import: "/cases/import",
  settings: "/settings",
  build: "/build",
};

test("nobody sees a case, a draft or an article without signing in", async ({
  request,
}) => {
  for (const path of Object.values(PAGES)) {
    /* As a page, and as the data a click inside the app would ask for. */
    for (const headers of [undefined, { RSC: "1" }]) {
      const answer = await request.get(path, { headers, maxRedirects: 0 });
      const text = await answer.text();
      expect(answer.status(), path).not.toBe(200);
      expect(text, path).not.toMatch(/recording|Lakeside|31 meters|rails/);
    }
  }
});

test("every page can be read, light and dark", async ({ page }) => {
  test.slow();
  await visit(page, "/login");
  await expectReadable(page);
  await signIn(page, "/cases");
  for (const [name, path] of Object.entries(PAGES)) {
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await visit(page, path);
      await expectReadable(page);
      await picture(page, `${name}-${colorScheme}`);
    }
  }
});

test("the links at the top stand on one line, the last one too", async ({
  page,
}) => {
  await signIn(page, "/cases");
  const links = page.getByRole("navigation", { name: "Editor" });
  const settings = await links
    .getByRole("link", { name: "Settings" })
    .boundingBox();
  const signOut = await links
    .getByRole("button", { name: "Sign out" })
    .boundingBox();
  expect(signOut!.height).toBeCloseTo(settings!.height, 0);
  /* On a phone it may start the next line, but never sit between two. */
  const lower = signOut!.y - settings!.y;
  if (test.info().project.name === "desktop") expect(lower).toBeCloseTo(0, 0);
  else expect(lower < 1 || lower >= settings!.height).toBe(true);
});

test("at 200% zoom nothing is cut off, down to 320 pixels", async ({
  page,
}) => {
  await signIn(page, "/cases");
  await page.setViewportSize({ width: 320, height: 640 });
  for (const path of [PAGES.front, PAGES.article, PAGES.cases, PAGES.case]) {
    await visit(page, path);
    await expectReadable(page);
  }
});

test("the keyboard gets past the top, and to an article", async ({ page }) => {
  await signIn(page, "/");
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to the content" });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press("Enter");
  await expect(page.locator("#content")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "New article" })).toBeFocused();
});

test("the counts narrow the list, and Back undoes it", async ({ page }) => {
  await signIn(page, "/cases");
  const rows = page.getByRole("listitem").filter({
    has: page.getByRole("heading", { level: 3 }),
  });
  await expect(rows).toHaveCount(8);
  await page.getByRole("link", { name: "Own words 5" }).click();
  await expect(rows).toHaveCount(5);
  await page
    .getByRole("link", { name: "Only those with no other kind (3)" })
    .click();
  await expect(rows).toHaveCount(3);
  await page.getByLabel("Words in it").fill("sonar");
  await page.getByRole("button", { name: "Show", exact: true }).click();
  await expect(rows).toHaveCount(1);
  await expect(page.getByRole("status")).toHaveText(/1 of 8 cases/);
  await page.getByText("Sources and notes").click();
  await expect(page.getByText("a map could settle")).toBeVisible();
  await page.goBack();
  await expect(rows).toHaveCount(3);
});

test("a case is added, changed, kept when refused, and deleted", async ({
  page,
}) => {
  const title = `A ferry bell ${test.info().project.name}`;
  await signIn(page, "/cases/new");
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByLabel("Reported").check();
  await page.getByLabel("Status").selectOption("Reserve");
  await page.getByLabel("What it is").fill("The bell");
  await page.getByLabel("Link", { exact: true }).fill("ftp://example.org");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("A link starts with https://")).toBeVisible();
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue(title);
  await expect(page.getByLabel("Reported")).toBeChecked();
  await expect(page.getByLabel("Status")).toHaveValue("reserve");
  await page.getByLabel("Link", { exact: true }).fill("https://example.org/b");
  await page.getByRole("button", { name: "Add a source" }).click();
  await page
    .getByRole("group", { name: "Source 2" })
    .getByLabel("What it is")
    .fill("The bell again");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL("/cases");
  const row = page.getByRole("listitem").filter({ hasText: title }).first();
  await expect(row).toContainText("2 sources, 2 not archived");

  await page.getByRole("link", { name: title, exact: true }).click();
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue(title);
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await page.getByRole("button", { name: "Delete case" }).click();
  await expect(page).toHaveURL("/cases");
  await expect(page.getByText(title)).toHaveCount(0);
});

test("a list is read, shown, and then added", async ({ page }) => {
  const name = test.info().project.name;
  await signIn(page, "/cases/import");
  await page.getByLabel("The file").setInputFiles({
    name: "cases.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      [
        "title,subject,evidence,status,owner",
        `Imported ${name},Boats,own words; reported,reserve,Ada`,
        "The bridge that sings,Buildings,,,",
        ",Boats,,,",
      ].join("\n"),
    ),
  });
  await expect(page.getByText("1 case to add")).toBeVisible();
  await expect(page.getByText("1 case left out")).toBeVisible();
  await expect(page.getByText("Row 4: Give the case a title.")).toBeVisible();
  await expect(
    page.getByText("no column is called that here: owner"),
  ).toBeVisible();
  await expectReadable(page);
  await picture(page, "import-read");
  await page.getByRole("button", { name: "Add 1 case" }).click();
  await expect(page).toHaveURL("/cases");
  await page.getByRole("link", { name: `Imported ${name}` }).click();
  await expect(page.getByLabel("Own words")).toBeChecked();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await page.getByRole("button", { name: "Delete case" }).click();
  await expect(page).toHaveURL("/cases");
});

test("a kind gets another name everywhere, and stays while a case has it", async ({
  page,
}) => {
  await signIn(page, "/settings");
  const first = page.getByLabel("Kinds of evidence 1");
  await first.fill("");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("“Own words” is still on 5 cases")).toBeVisible();
  await first.fill("In their words");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
  await visit(page, "/cases");
  await expect(
    page.getByRole("link", { name: "In their words 5" }),
  ).toBeVisible();
  await visit(page, "/settings");
  await first.fill("Own words");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
});

test("an article is written as a draft, moved with its case, and published", async ({
  page,
}) => {
  const name = `Bells of the lake ${test.info().project.name}`;
  await signIn(page, "/new");
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Subject").fill("Boats");
  await page.getByLabel("Content").fill("Text.[^lamp]\n\n#### Too deep");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("This is a draft.")).toBeVisible();
  await expect(page.getByText("skips a level")).toBeVisible();
  await expect(page.getByText(/no source called “lamp”/)).toBeVisible();
  const address = new URL(page.url()).pathname;

  await visit(page, "/cases/new");
  await page.getByLabel("Title", { exact: true }).fill(`Case of ${name}`);
  await page.getByLabel("Article that uses it").selectOption(name);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL("/cases");

  await visit(page, `${address}/edit`);
  await page.getByLabel("Slug").fill(`${address.split("/").pop()}-moved`);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page).toHaveURL(`${address}-moved`);
  await page.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByText("This is a draft.")).toHaveCount(0);

  await visit(page, "/cases");
  const row = page.getByRole("listitem").filter({ hasText: `Case of ${name}` });
  await row.getByRole("link", { name, exact: true }).click();
  await expect(page).toHaveURL(`${address}-moved`);
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await page.getByRole("button", { name: "Delete article" }).click();
  await expect(page).toHaveURL("/");

  await visit(page, "/cases");
  await expect(
    page.getByText("Names an article that isn't there"),
  ).toBeVisible();
  await page
    .getByRole("link", { name: `Case of ${name}`, exact: true })
    .click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await page.getByRole("button", { name: "Delete case" }).click();
  await expect(page).toHaveURL("/cases");
});
