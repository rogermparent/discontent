import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { WORKING_BENCH } from "@discontent/component-library/theming";

/*
 * Epic 64a: the installed app's manifest and theme colours. The settings
 * store is replaced so the manifest reads a theme without a settings
 * directory.
 */
const settings = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));
vi.mock("../websites/recipe-website/editor/src/settings", () => ({
  readSettings: async () => settings.value,
}));

import manifest from "../websites/recipe-website/editor/src/app/manifest";
import {
  appColors,
  themeColorMeta,
} from "../websites/recipe-website/editor/src/pwa/themeColor";

const EDITOR = path.resolve(__dirname, "../websites/recipe-website/editor");

beforeEach(() => {
  settings.value = {};
});

describe("appColors", () => {
  it("is the built-in default's card and background with no theme saved", () => {
    expect(appColors(undefined)).toEqual({
      light: { chrome: "#fffffe", background: "#fbf8f4" },
      dark: { chrome: "#1e1b17", background: "#15120f" },
      manifestMode: "light",
    });
  });

  it("follows the owner's accent hue", () => {
    const cool = appColors({
      ...WORKING_BENCH,
      accentHue: 220,
      neutral: "cool",
    });
    expect(cool.light.chrome).not.toBe(appColors(undefined).light.chrome);
  });
});

describe("themeColorMeta", () => {
  it("gives both modes by media query when the theme follows the system", () => {
    expect(themeColorMeta(undefined)).toEqual([
      { media: "(prefers-color-scheme: light)", color: "#fffffe" },
      { media: "(prefers-color-scheme: dark)", color: "#1e1b17" },
    ]);
  });

  it("gives the one mode a theme forces", () => {
    expect(themeColorMeta({ ...WORKING_BENCH, defaultMode: "dark" })).toEqual([
      { color: "#1e1b17" },
    ]);
  });
});

describe("manifest", () => {
  it("names a standalone app over the whole origin", async () => {
    const m = await manifest();
    expect(m).toMatchObject({
      id: "/",
      start_url: "/",
      scope: "/",
      display: "standalone",
      name: "Recipe Editor",
      short_name: "Recipes",
      theme_color: "#fffffe",
      background_color: "#fbf8f4",
    });
  });

  it("takes a forced dark theme's colours", async () => {
    settings.value = { theme: { ...WORKING_BENCH, defaultMode: "dark" } };
    const m = await manifest();
    expect(m.theme_color).toBe("#1e1b17");
    expect(m.background_color).toBe("#15120f");
  });

  it("lists 192 and 512 icons and a maskable one, each a PNG of its stated size", async () => {
    const { icons = [] } = await manifest();
    expect(icons.map((i) => `${i.sizes} ${i.purpose}`).sort()).toEqual([
      "192x192 any",
      "512x512 any",
      "512x512 maskable",
    ]);
    for (const icon of icons) {
      const png = readFileSync(path.join(EDITOR, "public", icon.src));
      expect(png.subarray(1, 4).toString(), icon.src).toBe("PNG");
      expect(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, icon.src).toBe(
        icon.sizes,
      );
    }
  });
});
