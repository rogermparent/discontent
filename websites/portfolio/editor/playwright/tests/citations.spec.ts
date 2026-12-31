import type { Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { fillSignInForm } from "../support/helpers";
import { expectHydrated } from "../support/hydration";
import { expectNoViolations } from "../support/a11y";

/* Sources and credits in a page's text (packages/pages-collection/docs/citations.md). */

const FIRST =
  "The lighthouse on Gull Point was first lit in 1874. Its lamp was changed for an electric one in 1931.";

const REST = `

The keepers left in 1986.[^keepers] The tower has run by itself since.[^gull-point-lighthouse]

## Sources

[^keepers]: The last keepers
by: Ada Reed
publisher: Coast Quarterly
url: https://example.org/last-keepers
published: 1987-05
read: 2026-12-01
archive: https://archive.example/last-keepers
quote: “We locked the door and nobody asked for the key.”

[^credits]:
Ada Reed: found the 1874 plans
harbour_cat: photographed the lamp`;

const attach = async (page: Page, name: string) =>
  test.info().attach(name, {
    body: await page.screenshot({ fullPage: true }),
    contentType: "image/png",
  });

async function writeArticle(page: Page) {
  await page.goto("/pages/new");
  const cite = page.getByRole("button", { name: "Cite", exact: true });
  await expectHydrated(cite);
  await page.getByLabel("Name").fill("Gull Point");
  const content = page.getByLabel("Content");
  await content.fill(FIRST);
  await cite.click();
  await page.getByLabel("Title", { exact: true }).fill("Gull Point lighthouse");
  await page.getByLabel("Author or publisher").fill("Harbour Trust");
  await page.getByLabel("Web address").fill("example.org/gull-point");
  await page.getByLabel("Date you read it").fill("2026-12-02");
  await attach(page, "the-cite-panel");
  await expectNoViolations(page);
  await page.getByRole("button", { name: "Add and cite" }).click();
  await expect(content).toBeFocused();
  await expect(content).toHaveValue(
    `${FIRST}[^gull-point-lighthouse]\n\n[^gull-point-lighthouse]: Gull Point lighthouse\nby: Harbour Trust\nurl: https://example.org/gull-point\nread: 2026-12-02\n`,
  );
  await content.fill((await content.inputValue()) + REST);
}

test.describe("Citations", () => {
  test.beforeEach(async ({ page, resetData }) => {
    await resetData();
    await page.goto("/pages");
    await fillSignInForm(page);
    await expect(page.getByText("There are no pages yet.")).toBeVisible();
  });

  test("an article's sources, from the form to the page @mobile", async ({
    page,
  }) => {
    await writeArticle(page);
    await page.getByRole("button", { name: "Submit", exact: true }).click();
    await expect(page).toHaveURL(/\/gull-point$/);

    const marks = page.locator('[role="doc-noteref"]');
    await expect(marks).toHaveText(["[1]", "[2]", "[1]"]);
    await expectNoViolations(page);
    await attach(page, "the-article");
    /*
     * Nothing of the article runs off a phone's screen. Only the article: the
     * masthead is wider than a phone while its owner is signed in.
     */
    expect(
      await page
        .getByRole("main")
        .evaluate((main) =>
          [...main.querySelectorAll("*")]
            .filter(
              (element) =>
                element.getBoundingClientRect().right >
                document.documentElement.clientWidth,
            )
            .map((element) => element.outerHTML.slice(0, 200)),
        ),
    ).toEqual([]);
  });

  test("the marks and the list link to each other", async ({ page }) => {
    await writeArticle(page);
    await page.getByRole("button", { name: "Submit", exact: true }).click();
    await expect(page).toHaveURL(/\/gull-point$/);

    await page
      .getByRole("link", { name: "Source 2: The last keepers" })
      .click();
    const source = page.locator("#source-keepers");
    await expect(source).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(
      source.getByRole("link", { name: "The last keepers", exact: true }),
    ).toBeFocused();
    await source.locator('[role="doc-backlink"]').click();
    await expect(page.locator("#cite-keepers-1")).toBeFocused();

    /* On paper a link says where it goes, and "Back to the text" goes. */
    await page.emulateMedia({ media: "print" });
    await expect(
      source.getByText("(https://example.org/last-keepers)"),
    ).toBeVisible();
    await expect(source.getByText("Back to the text")).toBeHidden();
  });

  test("the credits stay closed until they are opened", async ({ page }) => {
    await writeArticle(page);
    await page.getByRole("button", { name: "Submit", exact: true }).click();
    await expect(page).toHaveURL(/\/gull-point$/);
    const name = page.getByText("harbour_cat");
    await expect(name).toBeHidden();
    await page.emulateMedia({ media: "print" });
    await expect(name).toBeHidden();
    await page.emulateMedia({ media: null });

    /*
     * A link to a phrase opens a closed <details> that holds it, by the same
     * search as the browser's Find. Not this one.
     */
    const address = page.url();
    await page.goto("about:blank");
    await page.goto(`${address}#:~:text=harbour_cat`);
    await expect(page.locator('[role="doc-noteref"]')).toHaveCount(3);
    await expect(name).toBeHidden();

    await page.getByText("Opens a list of names").click();
    await expect(name).toBeVisible();
    await expectNoViolations(page);
    await attach(page, "the-credits-open");

    await page.goto("/pages");
    await page.goBack();
    await expect(page.getByText("Opens a list of names")).toBeVisible();
    await expect(name).toBeHidden();
  });

  test("a misspelt source is said in the preview, and to its writer only", async ({
    page,
    browser,
  }) => {
    await page.goto("/pages/new");
    const preview = page.getByRole("button", { name: "Preview", exact: true });
    await expectHydrated(preview);
    await page.getByLabel("Name").fill("Gull Point");
    await page
      .getByLabel("Content")
      .fill(
        "A claim.[^keeper] More.[^keepers]\n\n[^keepers]: The last keepers",
      );
    await preview.click();
    const notes = page.getByRole("complementary", {
      name: "Citations to put right",
    });
    await expect(notes).toContainText("Did you mean [^keepers]?");
    await expectNoViolations(page);
    await page.getByRole("button", { name: "Submit", exact: true }).click();
    await expect(page).toHaveURL(/\/gull-point$/);
    await expect(notes).toBeVisible();

    const visitor = await browser.newContext();
    const reader = await visitor.newPage();
    await reader.goto(page.url());
    await expect(reader.getByText("A claim.[^keeper] More.[1]")).toBeVisible();
    await expect(
      reader.getByRole("complementary", { name: "Citations to put right" }),
    ).toHaveCount(0);
    await visitor.close();
  });
});
