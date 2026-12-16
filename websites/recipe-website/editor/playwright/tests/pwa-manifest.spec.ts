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

  test("the viewport draws edge to edge, with a theme colour per mode", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.locator('meta[name="viewport"]')).toHaveAttribute(
      "content",
      /viewport-fit=cover/,
    );
    const themeColors = page.locator('meta[name="theme-color"]');
    await expect(themeColors).toHaveCount(2);
    await expect(
      page.locator(
        'meta[name="theme-color"][media="(prefers-color-scheme: dark)"]',
      ),
    ).toHaveAttribute("content", /^#[0-9a-f]{6}$/);
    await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveCount(1);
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
});
