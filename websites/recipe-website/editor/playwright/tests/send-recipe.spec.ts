import type { Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { signIn } from "../support/helpers";
import { expectNoViolations } from "../support/a11y";
import { expectHydrated } from "../support/hydration";
import { pageOverflow } from "../support/pageWidth";

/*
 * "Send this recipe" (docs/send-recipe.md): a link to the public site, never
 * to this editor, and only once that site has the recipe; or the recipe as
 * text at the amounts on the screen. The public site and the phone's share
 * sheet are made up here.
 */
const SITE = "https://recipes.example.com";
const SLUG = "sending-cookies";

async function publicSite(page: Page, has: boolean) {
  await page.route(`${SITE}/recipe/**`, (route) =>
    route.fulfill({
      status: has ? 200 : 404,
      headers: { "access-control-allow-origin": "*" },
      contentType: "text/html",
      body: has
        ? '<script type="application/ld+json">{"@type":"Recipe"}</script>'
        : "<h1>404</h1>",
    }),
  );
  /* What the phone's share sheet was handed. */
  await page.addInitScript(() => {
    const sent: ShareData[] = [];
    Object.assign(window, { sent });
    Object.assign(navigator, {
      share: async (data: ShareData) => void sent.push(data),
    });
  });
}

const sent = (page: Page) =>
  page.evaluate(() => (window as unknown as { sent: ShareData[] }).sent);

/** Set where the menu maker sets it, so its storage is not copied here. */
async function setAddress(page: Page) {
  await page.goto("/drinks/menu");
  const address = page.getByLabel("Your public site's address");
  await expectHydrated(address);
  await address.fill("recipes.example.com");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByTestId("menu-address")).toHaveText(
    "recipes.example.com",
  );
}

async function open(page: Page) {
  const button = page.getByRole("button", {
    name: "Send or print this recipe",
  });
  await expectHydrated(button);
  await button.click();
  const sheet = page.getByRole("dialog", { name: "Send or print this recipe" });
  await expect(sheet).toBeVisible();
  return sheet;
}

test.beforeEach(async ({ request, resetData, createApiToken }) => {
  await resetData("two-pages");
  const response = await request.post("/api/recipes", {
    headers: { authorization: `Bearer ${await createApiToken()}` },
    data: {
      name: "Sending Cookies",
      slug: SLUG,
      description: "Chewy, with dark chocolate chips.",
      recipeYield: '<Multiplyable baseNumber="24" /> cookies',
      ingredients: ['<Multiplyable baseNumber="2" /> cups flour'],
      instructions: [{ text: "Mix and bake." }],
    },
  });
  expect(response.status()).toBe(201);
});

test("sends the public site's link, at the scale on the screen", async ({
  page,
}) => {
  await publicSite(page, true);
  await page.goto("/");
  await signIn(page);
  await setAddress(page);

  await page.goto(`/recipe/${SLUG}`);
  const scale = page.getByRole("textbox", { name: "Multiply" });
  await expectHydrated(scale);
  await scale.fill("2");
  const sheet = await open(page);
  await expect(sheet.getByRole("radio", { name: "A link" })).toBeChecked();
  await expect(sheet).toContainText("Opens your public site at 2×");
  await expect(sheet.getByTestId("send-preview")).toContainText(
    "Chewy, with dark chocolate chips.",
  );
  await expectNoViolations(page);
  await sheet.getByRole("button", { name: "Send", exact: true }).click();
  await expect
    .poll(() => sent(page))
    .toEqual([
      { title: "Sending Cookies", url: `${SITE}/recipe/${SLUG}?scale=2` },
    ]);

  /* The label covers its row, the radio with it, so it takes the press. */
  await sheet.getByText("The recipe as text", { exact: true }).click();
  await expect(
    sheet.getByRole("radio", { name: "The recipe as text" }),
  ).toBeChecked();
  await expect(sheet.getByTestId("send-preview")).toContainText(
    "Makes 48 cookies",
  );
  await sheet.getByRole("button", { name: "Send", exact: true }).click();
  await expect.poll(async () => (await sent(page)).length).toBe(2);
  const [, text] = await sent(page);
  expect(text.url).toBeUndefined();
  expect(text.text).toContain("- 4 cups flour");
  expect(text.text).not.toContain("localhost");
});

test("offers no link to a recipe the public site doesn't have", async ({
  page,
}) => {
  await publicSite(page, false);
  await page.goto("/");
  await signIn(page);
  await setAddress(page);

  await page.goto(`/recipe/${SLUG}`);
  const sheet = await open(page);
  await expect(sheet).toContainText("Not on your public site yet");
  await expect(sheet.getByRole("radio", { name: "A link" })).toBeDisabled();
  await expect(
    sheet.getByRole("radio", { name: "The recipe as text" }),
  ).toBeChecked();
  await expect(sheet.getByTestId("send-preview")).toContainText(
    "- 2 cups flour",
  );
});

test("a visitor to the editor sends text alone, and it fits a phone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto(`/recipe/${SLUG}`);
  expect((await pageOverflow(page)).by).toBeLessThanOrEqual(0);
  const sheet = await open(page);
  await expect(sheet.getByRole("radio", { name: "A link" })).toHaveCount(0);
  await expect(sheet.getByRole("radio")).toHaveCount(1);
  expect(
    await sheet.evaluate((node) => node.scrollWidth - node.clientWidth),
  ).toBeLessThanOrEqual(0);
});

test("prints at the scale on the screen, the boxes empty", async ({ page }) => {
  await page.addInitScript(() => {
    const at = window as unknown as { printed: string[] };
    at.printed = [];
    window.print = () => {
      at.printed.push(
        document.querySelector("[role=dialog]") ? "with the sheet" : "alone",
      );
    };
  });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto(`/recipe/${SLUG}`);
  const scale = page.getByRole("textbox", { name: "Multiply" });
  await expectHydrated(scale);
  await scale.fill("2");
  const flour = page.getByRole("checkbox", { name: "4 cups flour" });
  await flour.click();
  await expect(page.getByTestId("printed-size")).toBeHidden();
  const sheet = await open(page);
  await sheet.getByRole("button", { name: "Print at 2×" }).click();
  await expect
    .poll(() =>
      page.evaluate(() => (window as unknown as { printed: string[] }).printed),
    )
    .toEqual(["alone"]);

  await page.emulateMedia({ media: "print", colorScheme: "dark" });
  await expect(page.getByTestId("printed-size")).toHaveText(
    "Made at 2×: the amounts are for 2× the recipe. The times are the recipe’s own.",
  );
  await expect(page.getByText("4 cups flour")).toBeVisible();
  await expect(page.getByText("Clear ticks")).toBeHidden();
  await expect(flour.locator("svg")).toBeHidden();
  /* Dark words on white, in the dark theme too. */
  await expect(page.getByTestId("printed-size")).toHaveCSS(
    "color",
    "rgb(0, 0, 0)",
  );
});
