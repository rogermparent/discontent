import type { BrowserContext, Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { fillSignInForm, signIn } from "../support/helpers";
import { expectHydrated } from "../support/hydration";
import { expectNoViolations } from "../support/a11y";

/*
 * The "Save recipe" bookmark (docs/save-bookmark.md): taken from Settings ›
 * Tools, pressed on a recipe page of another site, and the new-recipe form
 * filled from the page as it is open there. The other site is routed, so
 * nothing is asked of a real one; the editor never fetches it (a made-up
 * host would fail).
 */

const SITE = "https://paid-recipes.example";

const PAGE = `<!doctype html><html><head><title>Bookmark Pear Tart</title>
<link rel="canonical" href="${SITE}/pear-tart">
<script type="application/ld+json">${JSON.stringify({
  "@context": "https://schema.org",
  "@type": "Recipe",
  name: "Bookmark Pear Tart",
  recipeIngredient: ["2 pears", "1 sheet puff pastry"],
  recipeInstructions: [
    { "@type": "HowToStep", text: "Slice the pears." },
    { "@type": "HowToStep", text: "Bake for 40 minutes." },
  ],
})}</script></head>
<body><article><h1>Bookmark Pear Tart</h1></article></body></html>`;

async function openSite(context: BrowserContext, headers = {}): Promise<Page> {
  await context.route(`${SITE}/**`, (route) =>
    route.fulfill({ contentType: "text/html", body: PAGE, headers }),
  );
  const site = await context.newPage();
  await site.goto(`${SITE}/pear-tart?member_token=abc`);
  return site;
}

/** The bookmark's script, as Settings › Tools gives it. */
async function bookmark(page: Page): Promise<string> {
  await page.goto("/settings/tools");
  const link = page.getByRole("link", { name: "Save recipe", exact: true });
  await expect(link).toHaveAttribute("href", /^javascript:/);
  return decodeURIComponent(
    (await link.getAttribute("href"))!.slice("javascript:".length),
  );
}

test.describe("Save recipe bookmark", () => {
  test.beforeEach(async ({ resetData }) => {
    await resetData();
  });

  test("brings the open page to the new-recipe form", async ({
    page,
    context,
  }) => {
    await page.goto("/settings/tools");
    await fillSignInForm(page);
    const script = await bookmark(page);
    const site = await openSite(context);
    const opened = context.waitForEvent("page");
    await site.evaluate(script);
    const editor = await opened;
    await expect(editor).toHaveURL(/\/new-recipe\?job=/, { timeout: 30_000 });
    await expect(editor.getByLabel("Name").first()).toHaveValue(
      "Bookmark Pear Tart",
      { timeout: 30_000 },
    );
    await expect(editor.locator('[value*="member_token"]')).toHaveCount(0);
  });

  test("signs in first, then takes the page", async ({ page, context }) => {
    await page.goto("/settings/tools");
    await fillSignInForm(page);
    const script = await bookmark(page);
    await context.clearCookies();
    const site = await openSite(context);
    const opened = context.waitForEvent("page");
    await site.evaluate(script);
    const editor = await opened;
    await fillSignInForm(editor);
    await expect(editor).toHaveURL(/\/new-recipe\?job=/, { timeout: 30_000 });
  });

  test("a site that keeps its tabs apart: copied, then pasted", async ({
    page,
    context,
  }) => {
    await page.goto("/settings/tools");
    await fillSignInForm(page);
    const script = await bookmark(page);
    const site = await openSite(context, {
      "cross-origin-opener-policy": "same-origin",
    });
    await site.evaluate(script);
    await expect(
      site.getByRole("button", { name: "Copy this page" }),
    ).toBeVisible({ timeout: 30_000 });

    /* The paste itself, as the clipboard would hand it over. */
    await page.goto("/new-recipe/clip");
    const box = page.getByLabel("Paste the copied page");
    await expect(box).toBeVisible();
    await expectHydrated(box);
    await expectNoViolations(page);
    await box.fill(
      JSON.stringify({
        kind: "recipe-clip",
        url: `${SITE}/pear-tart`,
        html: PAGE,
      }),
    );
    await expect(page).toHaveURL(/\/new-recipe\?job=/, { timeout: 30_000 });
  });

  test("a page from a site it isn't on is refused", async ({
    page,
    context,
  }) => {
    await page.goto("/");
    await signIn(page);
    const site = await openSite(context);
    const opened = context.waitForEvent("page");
    await site.evaluate(
      ([editor, html]) => {
        const tab = window.open(`${editor}/new-recipe/clip`, "_blank")!;
        window.addEventListener("message", () =>
          tab.postMessage(
            { kind: "recipe-clip", url: "https://other.example/tart", html },
            editor,
          ),
        );
      },
      [new URL(page.url()).origin, PAGE],
    );
    const editor = await opened;
    await expect(
      editor.getByText("That page came from another site than it says."),
    ).toBeVisible({ timeout: 30_000 });
    await expect(editor).toHaveURL(/\/new-recipe\/clip$/);
  });
});
