import type { Page } from "@playwright/test";
import { expectNoViolations } from "../support/a11y";
import { test, expect } from "../support/test";
import { fillSignInForm } from "../support/helpers";

/*
 * "Take it with me" on a meal plan (`docs/taken-plans.md`): at home it keeps
 * the plan's recipes, a photo of each and its shopping list; away from home,
 * with no public site to ask, the plan opens with its photos, and so does its
 * list. Settings › On this device says what is kept.
 *
 * As every spec that needs a worker: a production build only.
 */
test.use({ serviceWorkers: "allow", viewport: { width: 414, height: 896 } });
test.skip(
  !process.env.PLAYWRIGHT_BUILD,
  "The service worker registers in a production build only (64b).",
);

const PLAN = "/group/thanksgiving-table";

/** Signed in, under a worker that has heard the session. */
async function atHome(page: Page) {
  await page.goto("/shopping");
  await fillSignInForm(page);
  await expect(
    page.getByRole("heading", { name: "Shopping list" }),
  ).toBeVisible();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (navigator.serviceWorker.controller) return;
    await new Promise<void>((resolve) =>
      navigator.serviceWorker.addEventListener("controllerchange", () =>
        resolve(),
      ),
    );
  });
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("recipe-sw-session")))
    .toMatch(/^owner:[0-9a-f]+$/);
}

/** Whether the recipe's card on the plan shows its photo. */
const photoOf = (page: Page, slug: string) =>
  page.evaluate(
    (at) =>
      [...document.querySelectorAll<HTMLImageElement>("main img")].some(
        (img) =>
          img.currentSrc.includes(`/recipe/${at}/`) && img.naturalWidth > 0,
      ),
    slug,
  );

test.describe("Take it with me", () => {
  test.beforeEach(async ({ resetData }) => {
    await resetData("year-in-kitchen");
  });
  test.afterEach(async ({ context }) => {
    await context.unrouteAll({ behavior: "ignoreErrors" });
  });

  test("a plan taken along opens away from home with its photos and list", async ({
    page,
    context,
    baseURL,
  }) => {
    test.setTimeout(120_000);
    await atHome(page);
    await page.goto(`${PLAN}?mode=plan`);
    const take = page.getByTestId("take-with-me");
    await take.getByRole("button", { name: "Take it with me" }).click();
    const said = take.getByRole("status");
    await expect(said).toContainText("Ready to go: 3 recipes and 3 photos.", {
      timeout: 40_000,
    });
    await expect(said).toContainText("It isn’t on a shopping list yet.");

    /* Put on the list, it follows. */
    await page
      .getByRole("button", { name: "Add to shopping list", exact: true })
      .click();
    await expect(page.getByTestId("shopping-add-result").first()).toBeVisible();
    await page.reload();
    await expect(said).toContainText("3 recipes, 3 photos and the list “", {
      timeout: 40_000,
    });
    await expectNoViolations(page, {
      include: ['[data-testid="take-with-me"]'],
    });
    await test.info().attach("take-with-me", {
      body: await page.screenshot(),
      contentType: "image/png",
    });

    /* What is here, how big, how old. */
    await page.goto("/settings/this-device");
    const here = page.getByTestId("kept-here");
    await expect(here).toBeVisible();
    await expect(here.getByTestId("taken-plan")).toContainText(
      /Thanksgiving Table.*Ready: 3 recipes, 3 photos and the list/s,
    );
    await expect(here).toContainText(/\d+ recipes, as of/);
    await expect(here.getByTestId("kept-room")).toContainText("The app uses");
    await expectNoViolations(page, {
      include: ['[data-testid="kept-here"]'],
    });
    await test.info().attach("on-this-device", {
      body: await page.screenshot({ fullPage: true }),
      contentType: "image/png",
    });

    /* Away: the browser online, the editor's address not there. */
    const { origin } = new URL(baseURL!);
    await context.route(
      (url) => url.origin === origin,
      (route) => route.abort("addressunreachable"),
    );
    await page.goto(`${PLAN}?mode=plan`);
    await expect(page.getByTestId("away-bar")).toBeVisible();
    await expect(said).toContainText("Ready to go");
    await expect(take.getByRole("button")).toHaveCount(0);
    for (const slug of ["cranberry-relish", "pumpkin-loaf", "apple-galette"]) {
      await expect
        .poll(() => photoOf(page, slug), { message: `${slug}'s photo` })
        .toBe(true);
    }
    await test.info().attach("taken-away", {
      body: await page.screenshot(),
      contentType: "image/png",
    });
    await page.goto("/shopping");
    await expect(
      page.getByRole("heading", { name: "Shopping list" }),
    ).toBeVisible();
    await expect(page.getByRole("main")).toContainText(/cranberr/i);
  });

  test("taken off this device, nothing of it stays", async ({ page }) => {
    test.setTimeout(90_000);
    await atHome(page);
    await page.goto(PLAN);
    const take = page.getByTestId("take-with-me");
    await take.getByRole("button", { name: "Take it with me" }).click();
    await expect(take.getByRole("status")).toContainText("Ready to go", {
      timeout: 40_000,
    });
    await take.getByRole("button", { name: "Remove from this device" }).click();
    await expect(
      take.getByRole("button", { name: "Take it with me" }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        async () => (await (await caches.open("taken-v1")).keys()).length,
      ),
    ).toBe(0);
  });
});
