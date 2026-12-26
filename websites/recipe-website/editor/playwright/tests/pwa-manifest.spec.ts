import { test, expect } from "../support/test";

/**
 * 64a: the editor installs as an app. Every page links the manifest; the
 * manifest is served without signing in and names a standalone app over the
 * whole origin; its icons load at the sizes it states; the viewport draws edge
 * to edge with a theme colour per mode.
 */
test.describe("Installable app (64a)", () => {
  test.beforeEach(async ({ resetData }) => {
    await resetData("three-recipes");
  });

  test("the page links a manifest that Chrome can install", async ({
    page,
    request,
  }) => {
    await page.goto("/");
    const href = await page
      .locator('link[rel="manifest"]')
      .getAttribute("href");
    expect(href).toBe("/manifest.webmanifest");

    // Signed out, as Chrome fetches it.
    const response = await request.get(href!);
    expect(response.ok()).toBe(true);
    expect(response.headers()["content-type"]).toContain(
      "application/manifest+json",
    );
    const manifest = await response.json();
    expect(manifest).toMatchObject({
      id: "/",
      start_url: "/",
      scope: "/",
      display: "standalone",
      name: "Recipe Editor",
      short_name: "Recipes",
    });
    expect(manifest.theme_color).toMatch(/^#[0-9a-f]{6}$/);
    expect(manifest.background_color).toMatch(/^#[0-9a-f]{6}$/);

    const purposes = new Map<string, string>(
      manifest.icons.map((icon: { sizes: string; purpose: string }) => [
        `${icon.sizes} ${icon.purpose}`,
        icon.sizes,
      ]),
    );
    expect([...purposes.keys()].sort()).toEqual([
      "192x192 any",
      "512x512 any",
      "512x512 maskable",
    ]);
    for (const icon of manifest.icons as { src: string; sizes: string }[]) {
      const png = await request.get(icon.src);
      expect(png.ok(), icon.src).toBe(true);
      expect(png.headers()["content-type"]).toBe("image/png");
      const body = await png.body();
      // IHDR: width and height, big-endian, at bytes 16 and 20.
      const size = `${body.readUInt32BE(16)}x${body.readUInt32BE(20)}`;
      expect(size, icon.src).toBe(icon.sizes);
    }
  });

  /*
   * 65f: a long press on the installed icon offers the app's pages, each
   * with 96 px icons that load at the size they state, "any" and
   * "maskable". 69b: by everyday use — the shopping list first (Chrome on
   * Android shows three), then the curator, then an import.
   */
  test("the manifest's shortcuts: the shopping list, the curator, an import", async ({
    request,
  }) => {
    const manifest = await (await request.get("/manifest.webmanifest")).json();
    const shortcuts = manifest.shortcuts as {
      name: string;
      short_name: string;
      url: string;
      icons: { src: string; sizes: string; purpose: string }[];
    }[];
    expect(
      shortcuts.map(({ name, short_name, url }) => ({ name, short_name, url })),
    ).toEqual([
      { name: "Shopping list", short_name: "Shopping", url: "/shopping" },
      { name: "Curator", short_name: "Curator", url: "/curator" },
      { name: "Import a recipe", short_name: "Import", url: "/new-recipe" },
    ]);
    for (const shortcut of shortcuts) {
      expect(
        shortcut.icons.map((icon) => `${icon.sizes} ${icon.purpose}`),
        shortcut.name,
      ).toEqual(["96x96 any", "96x96 maskable"]);
      for (const icon of shortcut.icons) {
        const png = await request.get(icon.src);
        expect(png.ok(), icon.src).toBe(true);
        expect(png.headers()["content-type"]).toBe("image/png");
        const body = await png.body();
        const size = `${body.readUInt32BE(16)}x${body.readUInt32BE(20)}`;
        expect(size, icon.src).toBe(icon.sizes);
      }
    }
    /* The app itself did not move (installed copies keep their own). */
    expect(manifest).toMatchObject({ id: "/", start_url: "/", scope: "/" });
  });

  test("the viewport draws edge to edge, with a theme colour per mode", async ({
    page,
    request,
  }) => {
    /*
     * As served, before hydration: both modes by media query (the test
     * servers follow the system, `RECIPE_DEFAULT_COLOR_MODE`).
     */
    const html = await (await request.get("/")).text();
    const metas = html.match(/<meta[^>]*name="theme-color"[^>]*>/g) ?? [];
    expect(metas).toHaveLength(2);
    const colorFor = (mode: string) =>
      metas
        .find((meta) =>
          meta.includes(`media="(prefers-color-scheme: ${mode})"`),
        )
        ?.match(/content="(#[0-9a-f]{6})"/)?.[1];
    const light = colorFor("light");
    const dark = colorFor("dark");
    expect(light).toMatch(/^#[0-9a-f]{6}$/);
    expect(dark).toMatch(/^#[0-9a-f]{6}$/);

    await page.goto("/");
    await expect(page.locator('meta[name="viewport"]')).toHaveAttribute(
      "content",
      /viewport-fit=cover/,
    );
    await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveCount(1);
    /*
     * 69x review: hydrated, the status bar follows the mode the page shows
     * (`ThemeColorSync`) — the light masthead, then the dark one.
     */
    const themeColors = page.locator('meta[name="theme-color"]');
    await expect(themeColors.first()).toHaveAttribute("content", light!);
    await expect(page.locator('meta[name="theme-color"][media]')).toHaveCount(
      0,
    );
    await page.emulateMedia({ colorScheme: "dark" });
    await expect(themeColors.first()).toHaveAttribute("content", dark!);
  });

  test("the head links the Ledger card tab and touch icons (64a2)", async ({
    page,
    request,
  }) => {
    await page.goto("/");
    const svgIcon = page.locator('link[rel="icon"][type="image/svg+xml"]');
    await expect(svgIcon).toHaveCount(1);
    const icoIcon = page.locator('link[rel="icon"][href^="/favicon.ico"]');
    await expect(icoIcon).toHaveCount(1);
    const touch = page.locator('link[rel="apple-touch-icon"]');

    for (const [link, type] of [
      [svgIcon, "image/svg+xml"],
      [icoIcon, "image/x-icon"],
      [touch, "image/png"],
    ] as const) {
      const href = await link.getAttribute("href");
      const response = await request.get(href!);
      expect(response.ok(), href!).toBe(true);
      expect(response.headers()["content-type"], href!).toContain(type);
    }
  });

  /*
   * 65h: sharing a link from another app lists the editor, and opens its
   * `/share` route with the share's words — a GET that redirects to the
   * import (`pwa-share-wake-badge.spec`). A photo needs a POST, which the
   * service worker answers (`photo-import.spec.ts`).
   */
  test("the manifest names a share target, for links and photos", async ({
    request,
  }) => {
    const manifest = await (await request.get("/manifest.webmanifest")).json();
    expect(manifest.share_target).toEqual({
      action: "/share",
      method: "POST",
      enctype: "multipart/form-data",
      params: {
        title: "title",
        text: "text",
        url: "url",
        files: [{ name: "photos", accept: ["image/*"] }],
      },
    });
    /* The app itself did not move (installed copies keep their own). */
    expect(manifest).toMatchObject({ id: "/", start_url: "/", scope: "/" });
    /* The action answers without signing in, sending the link on. */
    const shared = await request.get(
      `/share?text=${encodeURIComponent("See https://cook.example/a")}`,
      { maxRedirects: 0 },
    );
    expect(shared.status()).toBe(303);
    expect(shared.headers()["location"]).toBe(
      `/new-recipe?import=${encodeURIComponent("https://cook.example/a")}`,
    );
  });
});
