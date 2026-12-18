import { test, expect } from "@playwright/test";
import {
  controllerBuild,
  expectCached,
  hostBuild,
  serveBuild,
  waitForWorker,
} from "./support";

/**
 * 66d review: a second deploy reaching an installed copy — `serve-export.mjs`
 * builds the export twice, and `serveBuild` swaps the second in as a deploy
 * would. Each test starts on build a, in a context of its own (no worker).
 */
test.describe("A new build of the export (66d1)", () => {
  test.beforeEach(() => serveBuild("a"));
  test.afterAll(() => serveBuild("a"));

  test("an open page offers Update ready, and Reload brings the new build", async ({
    page,
  }) => {
    await page.goto("/");
    await waitForWorker(page);
    const first = await hostBuild(page);
    expect(first).toMatch(/^test-a /);
    expect(await controllerBuild(page)).toBe(first);

    /* A saved recipe: kept now, for this build. */
    await page.evaluate(() => {
      localStorage.setItem(
        "recipe_bookmarks",
        JSON.stringify([
          { slug: "salt-brine", name: "Salt Brine", date: 1792000200000 },
        ]),
      );
    });
    await page.reload();
    const savedBuild = () =>
      page.evaluate(async () => {
        const cache = await caches.open("saved-v1");
        const meta = await cache.match("/__saved__/salt-brine");
        return meta ? ((await meta.json()) as { build: string }).build : "";
      });
    await expect.poll(savedBuild).toBe(first);
    /* Nothing new yet: no prompt. */
    await expect(page.getByTestId("app-update")).toHaveCount(0);

    serveBuild("b");
    const second = await hostBuild(page);
    expect(second).toMatch(/^test-b /);
    /* The device comes back online: the page asks the host. */
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    const prompt = page.getByTestId("app-update");
    await expect(prompt).toBeVisible({ timeout: 30_000 });
    await expect(prompt).toContainText("Update ready");

    /* One press. */
    await Promise.all([
      page.waitForEvent("load"),
      prompt.getByRole("button", { name: "Reload" }).click(),
    ]);
    await waitForWorker(page);
    await expect.poll(() => controllerBuild(page)).toBe(second);
    await expect(page.getByTestId("app-update")).toHaveCount(0);

    /* The old build's shell is gone, the new one's kept. */
    await expectCached(page, `shell-${second}`, "/search/all");
    const shells = await page.evaluate(async () =>
      (await caches.keys()).filter((name) => name.startsWith("shell-")),
    );
    expect(shells).toEqual([`shell-${second}`]);

    /* The saved copy is fetched again for the new build. */
    await expect.poll(savedBuild, { timeout: 15_000 }).toBe(second);
  });

  test("a page of the newest build takes over quietly: no prompt", async ({
    page,
  }) => {
    await page.goto("/");
    await waitForWorker(page);
    const first = await controllerBuild(page);
    expect(first).toMatch(/^test-a /);

    serveBuild("b");
    /* A navigation: the network's page, of build b, under a's worker.
     * 67b: `/bookmarks`, not `/search`. Chromium activates a waiting
     * worker after `skipWaiting()` only once the old one is idle, and
     * gives up waiting after 5 minutes (its lame-duck cap). With 11 or more
     * recipes in the fixture, a `/search` page keeps worker a from being
     * idle by Chromium's count, though a had no `waitUntil` or
     * `respondWith` pending and Playwright saw no request: measured once in
     * Docker (2026-12-18), b took over under `/search` at 301 s — the cap,
     * not a bug of ours. With 6 recipes, and under `/bookmarks` at either
     * size, it takes over at once. */
    await page.goto("/bookmarks");
    await expect
      .poll(() => controllerBuild(page), { timeout: 30_000 })
      .toMatch(/^test-b /);
    await expect(page.getByTestId("app-update")).toHaveCount(0);
  });
});
