import { test, expect } from "@playwright/test";
import { expectCached, waitForWorker } from "./support";

/**
 * 66d1: the static export installs as an app and reads offline — the
 * manifest and the Ledger icons, the service worker, visited pages, search
 * and saved recipes (with their photo) with the network gone.
 */
test.describe("The export as an installed app (66d1)", () => {
  test("every page links a standalone manifest with the Ledger icons", async ({
    page,
    request,
  }) => {
    await page.goto("/");
    const href = await page
      .locator('link[rel="manifest"]')
      .getAttribute("href");
    expect(href).toBe("/manifest.webmanifest");

    const response = await request.get(href!);
    expect(response.ok()).toBe(true);
    const manifest = await response.json();
    expect(manifest).toMatchObject({
      id: "/",
      start_url: "/",
      scope: "/",
      display: "standalone",
      name: "Recipe Book",
      short_name: "Recipe Book",
    });
    expect(manifest.theme_color).toMatch(/^#[0-9a-f]{6}$/);
    expect(manifest.background_color).toMatch(/^#[0-9a-f]{6}$/);
    expect(manifest.share_target).toBeUndefined();
    expect(manifest.shortcuts).toBeUndefined();
    for (const icon of manifest.icons as { src: string; sizes: string }[]) {
      const png = await request.get(icon.src);
      expect(png.ok(), icon.src).toBe(true);
      const body = await png.body();
      const size = `${body.readUInt32BE(16)}x${body.readUInt32BE(20)}`;
      expect(size, icon.src).toBe(icon.sizes);
    }

    await expect(page.locator('meta[name="theme-color"]')).toHaveCount(2);
    await expect(page.locator('meta[name="viewport"]')).toHaveAttribute(
      "content",
      /viewport-fit=cover/,
    );
    await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveCount(1);
  });

  test("the service worker registers with this build's stamp", async ({
    page,
    request,
  }) => {
    await page.goto("/");
    const script = await waitForWorker(page);
    const { build } = await (await request.get("/app-version")).json();
    expect(build).toMatch(/^test-/);
    expect(script).toContain(`/sw.js?build=${encodeURIComponent(build)}`);
    /* The shell is kept at install: search's data with it. */
    await expectCached(page, `shell-${build}`, "/search/all");
    await expectCached(page, `shell-${build}`, "/offline");
  });

  test("offline: a visited recipe, search, and the offline page", async ({
    page,
    context,
  }) => {
    await page.goto("/");
    await waitForWorker(page);
    await page.goto("/recipe/onion-soup");
    await expect(
      page.getByRole("heading", { level: 1, name: "Onion Soup" }),
    ).toBeVisible();
    await expectCached(page, "pages-v1", "/recipe/onion-soup");

    await context.setOffline(true);
    try {
      await page.goto("/recipe/onion-soup");
      await expect(
        page.getByRole("heading", { level: 1, name: "Onion Soup" }),
      ).toBeVisible();
      await expect(page.getByText("6 cups beef stock")).toBeVisible();

      /* Never visited: the offline page, not the browser's error. */
      await page.goto("/recipe/spanish-omelette");
      await expect(page.getByTestId("offline-page")).toBeVisible();

      /* Search reads its JSON from the shell. */
      await page.goto("/search?q=lemonade");
      await expect(
        page
          .getByTestId("recipe-list")
          .getByRole("heading", { name: "Lemonade" }),
      ).toBeVisible();
    } finally {
      await context.setOffline(false);
    }
  });

  test("a saved recipe is kept offline with its photo, unvisited", async ({
    page,
    context,
  }) => {
    await page.goto("/");
    await waitForWorker(page);
    /* Saved in another visit: the bookmark is all this browser has. */
    await page.evaluate(() => {
      localStorage.setItem(
        "recipe_bookmarks",
        JSON.stringify([
          { slug: "salt-brine", name: "Salt Brine", date: 1792000200000 },
        ]),
      );
    });
    await page.reload();
    await expectCached(page, "saved-v1", "/recipe/salt-brine");

    await context.setOffline(true);
    try {
      await page.goto("/recipe/salt-brine");
      await expect(
        page.getByRole("heading", { level: 1, name: "Salt Brine" }),
      ).toBeVisible();
      const photo = page.getByAltText("Photo of Salt Brine");
      await expect(photo).toBeVisible();
      await expect
        .poll(() =>
          photo.evaluate(
            (img: HTMLImageElement) => img.complete && img.naturalWidth > 0,
          ),
        )
        .toBe(true);
    } finally {
      await context.setOffline(false);
    }

    /* Unsaved: the copy goes. */
    await page.goto("/");
    await page.evaluate(() => {
      localStorage.setItem("recipe_bookmarks", "[]");
    });
    await page.reload();
    await expect
      .poll(() =>
        page.evaluate(async () => {
          const cache = await caches.open("saved-v1");
          return Boolean(await cache.match("/recipe/salt-brine"));
        }),
      )
      .toBe(false);
  });
});
