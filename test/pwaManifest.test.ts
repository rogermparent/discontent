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
import {
  editorDefaultMode,
  editorTheme,
} from "../websites/recipe-website/editor/src/pwa/editorTheme";

const EDITOR = path.resolve(__dirname, "../websites/recipe-website/editor");

beforeEach(() => {
  settings.value = {};
});

describe("appColors", () => {
  it("is the built-in default's card and background with no theme saved", () => {
    expect(appColors(undefined)).toEqual({
      light: { chrome: "#fffffe", background: "#fbf8f4" },
      dark: { chrome: "#1e1b17", background: "#15120f" },
      /* 64d: a theme that follows the system gives the manifest dark. */
      manifestMode: "dark",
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

describe("64d: dark by default", () => {
  it("is dark with no theme, or a theme saved with no mode; a saved mode wins", () => {
    const before = process.env.RECIPE_DEFAULT_COLOR_MODE;
    delete process.env.RECIPE_DEFAULT_COLOR_MODE;
    try {
      expect(editorDefaultMode(undefined)).toBe("dark");
      expect(
        editorDefaultMode({ ...WORKING_BENCH, defaultMode: undefined }),
      ).toBe("dark");
      expect(
        editorDefaultMode({ ...WORKING_BENCH, defaultMode: "light" }),
      ).toBe("light");
      expect(editorDefaultMode(WORKING_BENCH)).toBe("system");
      /* The status bar: one dark colour, no media query. */
      expect(themeColorMeta(editorTheme(undefined))).toEqual([
        { color: "#1e1b17" },
      ]);
      process.env.RECIPE_DEFAULT_COLOR_MODE = "system";
      expect(editorDefaultMode(undefined)).toBe("system");
    } finally {
      if (before === undefined) delete process.env.RECIPE_DEFAULT_COLOR_MODE;
      else process.env.RECIPE_DEFAULT_COLOR_MODE = before;
    }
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
      /* 64d: dark by default — the splash and the title bar. */
      theme_color: "#1e1b17",
      background_color: "#15120f",
    });
  });

  it("64d: a saved Light choice still wins", async () => {
    settings.value = { theme: { ...WORKING_BENCH, defaultMode: "light" } };
    const m = await manifest();
    expect(m.theme_color).toBe("#fffffe");
    expect(m.background_color).toBe("#fbf8f4");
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

/*
 * 64a2: the "Ledger card" logo. The files Next links from the head by
 * convention (favicon.ico, icon.svg, apple-icon.png) and the generator's
 * legibility rule.
 */
describe("the Ledger card icons (64a2)", () => {
  const appFile = (name: string) =>
    readFileSync(path.join(EDITOR, "src/app", name));

  it("favicon.ico holds 16, 32 and 48 px PNG entries", () => {
    const ico = appFile("favicon.ico");
    expect(ico.readUInt16LE(2)).toBe(1); // an icon, not a cursor
    const sizes: number[] = [];
    for (let i = 0; i < ico.readUInt16LE(4); i++) {
      const at = 6 + 16 * i;
      const offset = ico.readUInt32LE(at + 12);
      const png = ico.subarray(offset, offset + ico.readUInt32LE(at + 8));
      expect(png.subarray(1, 4).toString()).toBe("PNG");
      expect(png.readUInt32BE(16)).toBe(ico.readUInt8(at));
      sizes.push(ico.readUInt8(at));
    }
    expect(sizes).toEqual([16, 32, 48]);
  });

  it("icon.svg is the light tile, and the dark one by media query", () => {
    const svg = appFile("icon.svg").toString();
    expect(svg).toContain(".tile{fill:#b14700}");
    expect(svg).toContain(".mark{stroke:#fffbf4}");
    expect(svg).toMatch(
      /@media \(prefers-color-scheme:dark\)\{\.tile\{fill:#e87f25\}\.mark\{stroke:#211208\}\}/,
    );
    expect(svg).toContain('stroke-width="2.4"');
  });

  it("apple-icon.png is 180 px", () => {
    const png = appFile("apple-icon.png");
    expect(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`).toBe("180x180");
  });

  it("draws the mark at stroke 2.4 at 32 px and below, 2 above", async () => {
    const { iconSvg } =
      await import("../websites/recipe-website/editor/scripts/generate-pwa-icons");
    const layout = { radius: 0, markShare: 0.5 };
    expect(iconSvg(16, layout)).toContain('stroke-width="2.4"');
    expect(iconSvg(32, layout)).toContain('stroke-width="2.4"');
    expect(iconSvg(48, layout)).toContain('stroke-width="2"');
    expect(iconSvg(512, layout)).toContain('stroke-width="2"');
  });
});
