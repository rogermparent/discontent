import { test, expect } from "@playwright/test";
import { palette, paletteInput } from "../support/helpers";
import { expectHydrated } from "../support/hydration";
import { expectCached, isCached, waitForWorker } from "./support";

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
      display_override: ["window-controls-overlay"],
      name: "Recipe Book",
      short_name: "Recipe Book",
    });
    expect(manifest.theme_color).toMatch(/^#[0-9a-f]{6}$/);
    expect(manifest.background_color).toMatch(/^#[0-9a-f]{6}$/);
    expect(manifest.share_target).toBeUndefined();
    /* A long press on the icon: pages that open with no signal. */
    for (const { url, icons } of manifest.shortcuts as {
      url: string;
      icons: { src: string }[];
    }[]) {
      expect((await request.get(url)).ok(), url).toBe(true);
      for (const { src } of icons) {
        expect((await request.get(src)).ok(), src).toBe(true);
      }
    }
    expect(manifest.shortcuts).toHaveLength(3);
    for (const icon of manifest.icons as { src: string; sizes: string }[]) {
      const png = await request.get(icon.src);
      expect(png.ok(), icon.src).toBe(true);
      const body = await png.body();
      const size = `${body.readUInt32BE(16)}x${body.readUInt32BE(20)}`;
      expect(size, icon.src).toBe(icon.sizes);
    }

    /* 67b: dark by default — one status-bar colour, no media query. */
    await expect(page.locator('meta[name="theme-color"]')).toHaveCount(1);
    expect(manifest.theme_color).toBe("#1e1b17");
    expect(manifest.background_color).toBe("#15120f");
    await expect(page.locator('meta[name="viewport"]')).toHaveAttribute(
      "content",
      /viewport-fit=cover/,
    );
    await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveCount(1);
  });

  test("72a: publishes every recipe as one file, and how new it is", async ({
    request,
  }) => {
    const about = await (await request.get("/library/about")).json();
    const library = await (await request.get("/library/all")).json();
    expect(about.recipes).toBe(Object.keys(library.recipes).length);
    expect(about.recipes).toBeGreaterThan(10);
    /* One stamp a build: the app asks again only for another. */
    expect(library.asOf).toBe(about.asOf);
    expect(Math.abs(Date.now() - about.asOf)).toBeLessThan(24 * 3600 * 1000);
    expect(library.recipes["onion-soup"].name).toBe("Onion Soup");
    expect(library.versions["onion-soup"]).toMatch(/^[0-9a-z]+$/);
    expect(library.groups["week-of-oct-19"].items).toHaveLength(2);
    /* Every page's photo is at one of the widths it names. */
    expect(about.photoWidths).toEqual(expect.arrayContaining([640, 1200]));
  });

  test("67b: dark from the first paint, and a reader's Light choice wins", async ({
    page,
  }) => {
    /* The class as the parser reaches the end of the document: next-themes'
     * inline script has run by then, before anything below it painted. */
    await page.addInitScript(() => {
      document.addEventListener("DOMContentLoaded", () => {
        (window as unknown as { __firstClass: string }).__firstClass =
          document.documentElement.className;
      });
    });
    /* The suite's browser asks for light: dark is the site's default. */
    await page.goto("/");
    const first = await page.evaluate(
      () => (window as unknown as { __firstClass: string }).__firstClass,
    );
    expect(first.split(/\s+/)).toContain("dark");
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute(
      "content",
      "#1e1b17",
    );

    /* The reader's own choice (the masthead's toggle) is kept and wins. */
    await page.evaluate(() => localStorage.setItem("theme", "light"));
    await page.reload();
    await expect(page.locator("html")).not.toHaveClass(/\bdark\b/);
    /* The status bar follows it: the light masthead's colour. */
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute(
      "content",
      "#fffffe",
    );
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

      /* A typo too: the closest word in the recipes. */
      await page.goto("/search?q=omlette");
      await expect(page.getByTestId("search-correction")).toContainText(
        "Showing omelette. Nothing here says “omlette”",
      );
      await expect(
        page
          .getByTestId("recipe-list")
          .getByRole("heading", { name: "Spanish Omelette" }),
      ).toBeVisible();

      /* And ⌘K, never opened on this device: its code came with the worker. */
      await page.goto("/recipe/onion-soup");
      await expectHydrated(
        page.getByRole("banner").getByRole("button", { name: "Search" }),
      );
      await page.keyboard.press("ControlOrMeta+k");
      await expect(paletteInput(page)).toBeFocused();
      /* The page's own search words are still "omlette", selected. */
      await page.keyboard.type("lemonade");
      await palette(page)
        .getByRole("option", { name: /Lemonade/ })
        .first()
        .waitFor();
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
    /* The record is written last, once the page and its photos are kept. */
    await expectCached(page, "saved-v1", "/__saved__/salt-brine");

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

    /* The record names the photos it kept, each of them in the cache. */
    const photos = await page.evaluate(async () => {
      const cache = await caches.open("saved-v1");
      const meta = await cache.match("/__saved__/salt-brine");
      return ((await meta?.json()) as { photos: string[] }).photos;
    });
    expect(photos.length).toBeGreaterThan(0);

    /* Unsaved: the page, its photos and its record go. */
    await page.goto("/");
    await page.evaluate(() => {
      localStorage.setItem("recipe_bookmarks", "[]");
    });
    await page.reload();
    await expect
      .poll(() =>
        page.evaluate(async () => {
          const cache = await caches.open("saved-v1");
          return (await cache.keys()).map(
            (request) => new URL(request.url).pathname,
          );
        }),
      )
      .toEqual([]);
    for (const path of photos) {
      expect(await isCached(page, "saved-v1", path), path).toBe(false);
    }
  });

  test("an uploaded video plays past the worker: a Range request is never answered from it", async ({
    page,
  }) => {
    await page.goto("/");
    await waitForWorker(page);
    const failed: string[] = [];
    /*
     * A worker that answers a Range request from a cache fails it outright
     * (net::ERR_FAILED). The player itself may abort its own loads — this
     * Chromium has no H.264 — which is no failure of the worker's.
     */
    page.on("requestfailed", (request) => {
      const error = request.failure()?.errorText ?? "";
      if (request.url().includes("/uploads/") && !/ERR_ABORTED/.test(error)) {
        failed.push(`${request.url()} ${error}`);
      }
    });
    await page.goto("/recipe/onion-soup");
    await expect(page.locator("video")).toHaveCount(1);
    const clip = "/uploads/recipe/onion-soup/uploads/clip.mp4";
    const answers = await page.evaluate(async (path) => {
      const part = await fetch(path, { headers: { Range: "bytes=0-99" } });
      const whole = await fetch(path);
      return {
        part: part.status,
        partBytes: (await part.arrayBuffer()).byteLength,
        whole: whole.status,
      };
    }, clip);
    expect(answers).toEqual({ part: 206, partBytes: 100, whole: 200 });
    /* A video is no photo: never kept with them. */
    expect(await isCached(page, "images-v1", clip)).toBe(false);
    expect(failed).toEqual([]);
  });
});

test.describe("A first visit", () => {
  /* The worker reads the search's data for itself as it installs. */
  test.use({ serviceWorkers: "block" });

  test("fetches no search: ⌘K's files and data come when it opens", async ({
    page,
  }) => {
    const asked: string[] = [];
    page.on("request", (request) =>
      asked.push(new URL(request.url()).pathname),
    );
    const scripts = () => asked.filter((path) => path.endsWith(".js")).length;
    await page.goto("/recipe/onion-soup");
    await expectHydrated(
      page.getByRole("banner").getByRole("button", { name: "Search" }),
    );
    await page.waitForLoadState("networkidle");
    expect(
      asked.filter((path) =>
        /^\/search\/(all|groups|terms|ingredients)$/.test(path),
      ),
    ).toEqual([]);
    const before = scripts();

    await page.keyboard.press("ControlOrMeta+k");
    await expect(paletteInput(page)).toBeFocused();
    await page.keyboard.type("lemonade");
    await expect(
      palette(page)
        .getByRole("option", { name: /Lemonade/ })
        .first(),
    ).toBeVisible();
    expect(scripts()).toBeGreaterThan(before);
    expect(asked).toContain("/search/all");
  });
});
