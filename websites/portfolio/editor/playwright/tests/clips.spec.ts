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
    await expect(video).toBeInViewport({ ratio: 0.9 });
    /* Long enough that it would have started. */
    await page.waitForTimeout(1000);
    await expect(video).toHaveJSProperty("paused", true);
    /* It plays when they ask. */
    await video.evaluate((el: HTMLVideoElement) => el.play());
    await expect(video).toHaveJSProperty("paused", false);
    await expect
      .poll(() => video.evaluate((el: HTMLVideoElement) => el.currentTime))
      .toBeGreaterThan(0);
  });

  test("the dark theme plays its own", async ({ page, resetData }) => {
    await resetData("projects");
    await addToCaseStudy("recipe-website", LINE, [
      "import.webm",
      "import.jpg",
      "import-dark.webm",
      "import-dark.jpg",
    ]);
    await page.emulateMedia({ colorScheme: "dark" });
    const asked: string[] = [];
    page.on("request", (request) => {
      if (request.url().endsWith(".webm")) asked.push(request.url());
    });
    await page.goto("/project/recipe-website");
    const [light, dark] = await page.getByTestId("clip").locator("video").all();
    await expect(light).toBeHidden();
    await dark.scrollIntoViewIfNeeded();
    await expect(dark).toHaveJSProperty("paused", false);
    expect(asked.filter((url) => !url.endsWith("-dark.webm"))).toEqual([]);
  });

  test("a clip not made yet leaves its still, or nothing", async ({
    page,
    resetData,
  }) => {
    await resetData("projects");
    await addToCaseStudy("recipe-website", LINE, ["import.jpg"]);
    await page.goto("/project/recipe-website");
    const still = page.getByTestId("clip");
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
