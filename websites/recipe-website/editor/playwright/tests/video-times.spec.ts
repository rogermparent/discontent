import { readFileSync } from "node:fs";
import { test, expect, type Page } from "../support/test";
import { expectHydrated } from "../support/hydration";
import { markdownEditorReady, signIn } from "../support/helpers";
import { fixturePath } from "../support/tasks";
import { expectMode, expectNoViolations, type Mode } from "../support/a11y";
import { expectPageFits } from "../support/pageWidth";

/*
 * Where each step is in the recipe's video (docs/step-video-times.md): set on
 * its own page with a real video, then "Show me" on the step and in the cook
 * view, stopping where the next step starts. The video is twelve seconds of
 * WebM, since the browser here plays no H.264.
 */

const SLUG = "folded-bread";

const picture = async (page: Page, name: string) =>
  test.info().attach(name, {
    body: await page.screenshot(),
    contentType: "image/png",
  });

/* Scrolled down here, so target size is judged with the pinned bars released,
 * as `my-days.spec.ts` does. */
const sweep = async (page: Page) => {
  await expectNoViolations(page, { disable: ["target-size"] });
  await page.evaluate(() => {
    document.documentElement.dataset.stickyChrome = "off";
  });
  await expectNoViolations(page, { only: ["target-size"] });
  await page.evaluate(() => {
    delete document.documentElement.dataset.stickyChrome;
  });
};

test.describe("Steps in the video", () => {
  test.beforeEach(async ({ resetData, request, createApiToken, page }) => {
    await resetData("two-pages");
    const response = await request.post("/api/recipes", {
      headers: { authorization: `Bearer ${await createApiToken()}` },
      data: {
        name: "Folded Bread",
        slug: SLUG,
        ingredients: ["500 g flour"],
        instructions: [
          { text: "Mix the dough." },
          { text: "Fold it like a letter." },
          { text: "Bake it." },
        ],
      },
    });
    expect(response.status()).toBe(201);
    await page.setViewportSize({ width: 390, height: 844 });
  });

  for (const mode of ["light", "dark"] as Mode[]) {
    test(`are set while it plays, then shown on the step, in ${mode} mode`, async ({
      page,
      request,
      browser,
      baseURL,
    }) => {
      test.slow();
      await page.emulateMedia({ colorScheme: mode });
      await page.goto(`/recipe/${SLUG}`);
      await signIn(page);
      await page.goto(`/recipe/${SLUG}/edit`);
      await markdownEditorReady(page, "description");
      await page.getByLabel("Video").setInputFiles({
        name: "twelve-seconds.webm",
        mimeType: "video/webm",
        buffer: readFileSync(fixturePath("videos", "twelve-seconds.webm")),
      });
      await expect(page.locator("video")).toHaveAttribute("src", /^blob:/);
      await page.getByRole("button", { name: "Save", exact: true }).click();
      /* The edit page's own heading has the name too: the address says it. */
      await page.waitForURL(`**/recipe/${SLUG}`, { timeout: 30_000 });
      await expect(page.locator("video")).toHaveAttribute("src", /\.webm$/);
      await expect(page.getByRole("button", { name: /^Show me/ })).toHaveCount(
        0,
      );

      await page.goto(`/recipe/${SLUG}/video-times`);
      await expectMode(page, mode);
      const starts = page.getByRole("button", { name: "Step 1 starts here" });
      await expectHydrated(starts);
      const field = (step: number) =>
        page.getByLabel(`Where step ${step} starts`);
      /* Its own player says when it is. */
      await expect
        .poll(() =>
          page
            .locator("video")
            .evaluate((video: HTMLVideoElement) => video.readyState),
        )
        .toBeGreaterThan(0);
      await page.locator("video").evaluate((video: HTMLVideoElement) => {
        video.currentTime = 2.5;
      });
      await starts.click();
      await expect(field(1)).toHaveValue("0:02");
      await field(2).fill("0:08");
      await expectPageFits(page, "the page where the times are set");
      await sweep(page);
      await picture(page, `times-${mode}`);
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await page.waitForURL(`**/recipe/${SLUG}`);

      const saved = await (await request.get(`/api/recipe/${SLUG}`)).json();
      expect(
        saved.videoTimes.steps.map(
          ({ step, at }: { step: number; at: number }) => [step, at],
        ),
      ).toEqual([
        [1, 2],
        [2, 8],
      ]);

      /* On the step: from its own second, to where the next one starts. */
      const show = page.getByRole("button", { name: /^Show me .*step 1 / });
      await expectHydrated(show);
      await expect(page.getByRole("button", { name: /^Show me/ })).toHaveCount(
        2,
      );
      await show.click();
      const shown = page.getByTestId("step-video");
      await expect(shown.getByRole("status")).toHaveText(
        "That’s this step. Press play to watch on.",
        { timeout: 20_000 },
      );
      const now = await shown
        .locator("video")
        .evaluate((video: HTMLVideoElement) => video.currentTime);
      expect(now).toBeGreaterThanOrEqual(8);
      expect(now).toBeLessThan(9.5);
      await sweep(page);
      await picture(page, `step-${mode}`);
      await shown.getByRole("button", { name: "Close video" }).click();
      await expect(shown).toHaveCount(0);
      await expect(show).toBeFocused();

      await page.getByRole("button", { name: "Cook view" }).click();
      const view = page.getByRole("dialog", { name: /^Cook view/ });
      await view.getByRole("button", { name: /^Show me .*step 1 / }).click();
      await expect(view.getByTestId("step-video")).toBeVisible();
      await expectNoViolations(page, {
        include: ['[data-testid="focus-view"]'],
      });
      await picture(page, `cook-view-${mode}`);
      /* On to the next step: its own button, and the first one's is gone. */
      await view.getByTestId("cook-done").click();
      await expect(view.getByTestId("step-video")).toHaveCount(0);
      await expect(
        view.getByRole("button", { name: /^Show me .*step 2 / }),
      ).toBeVisible();

      /* A reader sees it too, and can't set it. */
      const guest = await browser.newContext({ baseURL });
      const guestPage = await guest.newPage();
      await guestPage.goto(`/recipe/${SLUG}`);
      await expect(
        guestPage.getByRole("button", { name: /^Show me .*step 2 / }),
      ).toBeVisible();
      await expect(
        guestPage.getByRole("link", { name: "Video steps" }),
      ).toHaveCount(0);
      await guestPage.goto(`/recipe/${SLUG}/video-times`);
      await expect(guestPage).toHaveURL(/\/login/);
      await guest.close();
    });
  }
});
