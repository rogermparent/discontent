import { resolve } from "node:path";
import { test, expect, type Page } from "../support/test";
import { signIn } from "../support/helpers";
import { expectHydrated } from "../support/hydration";
import { expectNoViolations } from "../support/a11y";

/*
 * 72c: the kitchen diary, the Made it log by month with the cook's own photos.
 * It is the cook's alone: a guest gets neither the page nor a picture.
 */

const PHOTO = resolve(__dirname, "../fixtures/images/recipe-6-test-image.png");
const FAR = { timeout: 20_000 };
const entries = (page: Page) => page.getByTestId("diary-entry");

/** Whether an image has loaded. */
const drawn = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate(
      (image: HTMLImageElement) => image.complete && image.naturalWidth > 0,
    );

async function made(page: Page, slug: string, day: string, note = "") {
  await page.goto(`/recipe/${slug}`);
  const button = page.getByTestId("made-it");
  await expectHydrated(button);
  await button.click();
  await page.getByLabel("Day you made it").fill(day);
  await page.getByLabel("Note for next time (optional)").fill(note);
}
const save = async (page: Page) => {
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByTestId("made-it-form")).toHaveCount(0, FAR);
};

/** Axe with the chrome released (41f's Tf2): the pinned tab bar covers
 * whatever straddles the fold, which axe's target-size counts. Put back
 * after, so what follows and the pictures are the page as it is used. */
async function expectAccessible(page: Page) {
  const before = await page.evaluate(() => {
    const { dataset } = document.documentElement;
    const was = dataset.stickyChrome;
    dataset.stickyChrome = "off";
    return was;
  });
  await expectNoViolations(page);
  await page.evaluate((was) => {
    const { dataset } = document.documentElement;
    if (was === undefined) delete dataset.stickyChrome;
    else dataset.stickyChrome = was;
  }, before);
}

test.describe("Kitchen diary (72c) @mobile", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test.beforeEach(async ({ page, resetData, initializeContentGit }) => {
    await resetData("two-pages");
    await initializeContentGit();
    await page.goto("/");
    await signIn(page);
  });

  test("a photo with the note, by month, and none of it for a guest", async ({
    page,
    browser,
    baseURL,
  }, testInfo) => {
    await made(page, "recipe-5", "2025-12-30");
    await save(page);
    await made(page, "recipe-6", "2026-01-05", "Take it out at 120°F");
    await page.locator('input[type="file"]').setInputFiles(PHOTO);
    await expect(page.getByAltText("The photo for this entry")).toBeVisible();
    await expectAccessible(page);
    await save(page);
    await made(page, "recipe-6", "2026-01-09", "Doubled the basil");
    await save(page);

    /* From the recipe's own log to the diary. */
    await page.getByText("All 2 times").click();
    await page.getByRole("link", { name: "Everything you’ve made" }).click();
    await expect(page).toHaveURL(/\/made$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Kitchen diary" }),
    ).toBeVisible();
    await expect(page.getByTestId("diary-count")).toContainText(
      "2 dishes cooked in January",
    );
    await expect(entries(page)).toHaveCount(2);
    await expect(entries(page).nth(0)).toContainText("made 2 times");
    await expect(entries(page).nth(1)).toContainText("first time");
    await expect(entries(page).nth(1)).toContainText("Take it out at 120°F");
    const mosaic = page.getByTestId("diary-photos");
    await expect(mosaic.getByRole("button")).toHaveCount(1);
    const img = '[data-testid="diary-photos"] img';
    await expect.poll(() => drawn(page, img), FAR).toBe(true);
    for (const mode of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: mode });
      await expectAccessible(page);
      await testInfo.attach(`diary-${mode}`, {
        body: await page.screenshot(),
        contentType: "image/png",
      });
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);

    /* The whole picture, and back. */
    const src = (await page.locator(img).getAttribute("src"))!;
    await mosaic.getByRole("button").click();
    const whole = page.getByRole("dialog");
    await expect(whole.getByRole("img")).toBeVisible();
    await expect.poll(() => drawn(page, '[role="dialog"] img'), FAR).toBe(true);
    await testInfo.attach("photo-open", {
      body: await page.screenshot(),
      contentType: "image/png",
    });
    await page.keyboard.press("Escape");
    await expect(whole).toHaveCount(0);

    /* The month before. */
    await page
      .getByRole("navigation", { name: "Months" })
      .getByRole("link", { name: /December/ })
      .click();
    await expect(page.getByTestId("diary-count")).toContainText(
      "1 dish cooked in December",
    );

    /* A guest: no page, no picture, whatever the address. */
    expect((await page.request.get(src)).status()).toBe(200);
    const guest = await browser.newContext({ baseURL });
    const guestPage = await guest.newPage();
    await guestPage.goto("/made");
    await expect(guestPage).toHaveURL(/\/login/);
    expect(await guestPage.content()).not.toContain("120°F");
    for (const address of [src, src.replace("?small=1", "")]) {
      expect((await guest.request.get(address)).status()).toBe(404);
    }
    await guest.close();
  });

  test("a photo is added, changed and taken off from the diary", async ({
    page,
    getContentGitLog,
  }) => {
    await made(page, "recipe-6", "2026-01-05");
    await save(page);
    await page.goto("/made");
    const edit = page.getByRole("button", { name: /^Edit Recipe 6/ });
    await expectHydrated(edit);
    await edit.click();
    await page.locator('input[type="file"]').setInputFiles(PHOTO);
    await save(page);
    await expect(page.getByTestId("cooked-photo")).toHaveCount(2, FAR);
    expect((await getContentGitLog())[0]).toContain("Update made it: Recipe 6");

    await page.getByRole("button", { name: /^Edit Recipe 6/ }).click();
    await page.getByRole("button", { name: "Take it off" }).click();
    await save(page);
    await expect(page.getByTestId("cooked-photo")).toHaveCount(0, FAR);
    await expect(entries(page)).toHaveCount(1);

    await page.getByRole("button", { name: /^Edit Recipe 6/ }).click();
    await page.getByRole("button", { name: "Remove", exact: true }).click();
    await expect(page.getByText("Nothing yet.")).toBeVisible(FAR);
  });
});
