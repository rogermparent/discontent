import { test, expect } from "../support/test";
import { addToCaseStudy } from "../support/tasks";
import { expectNoViolations } from "../support/a11y";

/*
 * A clip in a case study: a picture line whose file is a video. When it plays
 * and what stands in for one that is missing is unit-tested
 * (`test/portfolioClips.test.tsx`); here a real browser plays one.
 *
 * The clip is a WebM: Playwright's Chromium has no H.264.
 */
const LINE =
  "![Importing a recipe from a link](/uploads/project/recipe-website/uploads/import.webm)";

test.describe("A clip in a case study", () => {
  test("plays once it is in view, and rests when it isn't", async ({
    page,
    resetData,
  }) => {
    await resetData("projects");
    await addToCaseStudy("recipe-website", LINE, ["import.webm", "import.jpg"]);
    await page.goto("/project/recipe-website");
    const video = page.getByTestId("clip").locator("video");
    await expect(video).toHaveJSProperty("paused", true);
    await video.scrollIntoViewIfNeeded();
    await expect(video).toHaveJSProperty("paused", false);
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(video).toHaveJSProperty("paused", true);
    await expectNoViolations(page);
  });

  test("waits for the reader who asked for less motion", async ({
    page,
    resetData,
  }) => {
    await resetData("projects");
    await addToCaseStudy("recipe-website", LINE, ["import.webm", "import.jpg"]);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/project/recipe-website");
    const video = page.getByTestId("clip").locator("video");
    await video.scrollIntoViewIfNeeded();
    /* Loaded, so it could have started. */
    await expect
      .poll(() => video.evaluate((el: HTMLVideoElement) => el.readyState))
      .toBeGreaterThan(0);
    await expect(video).toHaveJSProperty("paused", true);
  });

  test("a clip not made yet leaves its still, or nothing", async ({
    page,
    resetData,
  }) => {
    await resetData("projects");
    await addToCaseStudy("recipe-website", LINE, ["import.jpg"]);
    await page.goto("/project/recipe-website");
    const still = page.getByTestId("clip-still");
    await expect(still).toContainText("Importing a recipe from a link");
    await still.scrollIntoViewIfNeeded();
    await expect
      .poll(() =>
        still
          .locator("img")
          .evaluate((el: HTMLImageElement) => el.naturalWidth),
      )
      .toBe(320);
    await expect(page.locator("video")).toHaveCount(0);
  });
});
