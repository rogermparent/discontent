import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WORKING_BENCH } from "@discontent/component-library/theming";
import manifest from "../websites/recipe-website/export/src/app/manifest";
import {
  appColors,
  themeColorMeta,
} from "../websites/recipe-website/export/src/pwa/themeColor";
import { appNames } from "../websites/recipe-website/export/src/pwa/identity";
import { savedSlugs } from "../websites/recipe-website/export/src/pwa/SavedOffline";

/*
 * 66d1: the static export as an installed app — its manifest, its colours,
 * the Ledger icons shared with the editor, the saved-recipe bridge and the
 * service worker's pure helpers.
 */
const SITE = path.resolve(__dirname, "../websites/recipe-website");

/** `EXPORT_SHARED` in `editor/scripts/generate-pwa-icons.ts` (not imported: it loads sharp). */
const EXPORT_SHARED = [
  "public/icons/icon-192.png",
  "public/icons/icon-512.png",
  "public/icons/icon-maskable-512.png",
  "src/app/apple-icon.png",
  "src/app/favicon.ico",
  "src/app/icon.svg",
];

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("the export's manifest", () => {
  it("is a standalone app over the whole origin, named for the site", () => {
    const m = manifest();
    expect(m).toMatchObject({
      id: "/",
      start_url: "/",
      scope: "/",
      display: "standalone",
      name: "Recipe Book",
      short_name: "Recipe Book",
    });
    expect(m.theme_color).toBe(appColors(undefined).light.chrome);
    expect(m.background_color).toBe(appColors(undefined).light.background);
    expect(m.share_target).toBeUndefined();
    expect(m.shortcuts).toBeUndefined();
    expect(m.icons?.map((icon) => `${icon.src} ${icon.purpose}`)).toEqual([
      "/icons/icon-192.png any",
      "/icons/icon-512.png any",
      "/icons/icon-maskable-512.png maskable",
    ]);
  });

  it("follows a dark site theme, and a long title gets a short name", () => {
    vi.stubEnv(
      "SITE_THEME",
      JSON.stringify({ ...WORKING_BENCH, defaultMode: "dark" }),
    );
    vi.stubEnv("NEXT_PUBLIC_SITE_TITLE", "The Parent Family Recipe Book");
    const m = manifest();
    const dark = appColors({ ...WORKING_BENCH, defaultMode: "dark" }).dark;
    expect(m.theme_color).toBe(dark.chrome);
    expect(m.background_color).toBe(dark.background);
    expect(m.name).toBe("The Parent Family Recipe Book");
    expect(m.short_name).toBe("Recipes");
    expect(appNames().shortName).toBe("Recipes");
  });
});

describe("the export's theme colours", () => {
  it("are the editor's rule: both modes by media query, or the forced one", () => {
    expect(themeColorMeta(undefined)).toEqual([
      { media: "(prefers-color-scheme: light)", color: "#fffffe" },
      { media: "(prefers-color-scheme: dark)", color: "#1e1b17" },
    ]);
    expect(themeColorMeta({ ...WORKING_BENCH, defaultMode: "dark" })).toEqual([
      { color: "#1e1b17" },
    ]);
  });
});

describe("the Ledger icons (64a2) in both apps", () => {
  it("the generator writes the same list", () => {
    const script = readFileSync(
      path.join(SITE, "editor", "scripts", "generate-pwa-icons.ts"),
      "utf8",
    );
    for (const file of EXPORT_SHARED) expect(script).toContain(`"${file}"`);
  });

  it.each(EXPORT_SHARED)(
    "export/%s is the editor's file, byte for byte",
    (file) => {
      const editor = readFileSync(path.join(SITE, "editor", file));
      const exported = readFileSync(path.join(SITE, "export", file));
      expect(exported.equals(editor)).toBe(true);
    },
  );
});

describe("savedSlugs", () => {
  it("reads the slugs of the stored bookmarks, once each, sorted", () => {
    expect(
      savedSlugs(
        JSON.stringify([
          { slug: "pie", name: "Pie" },
          { slug: "cake", name: "Cake" },
          { slug: "pie", name: "Pie" },
          { name: "no slug" },
          null,
        ]),
      ),
    ).toEqual(["cake", "pie"]);
  });

  it("reads nothing from nothing, or from what is not a list", () => {
    expect(savedSlugs(null)).toEqual([]);
    expect(savedSlugs("{")).toEqual([]);
    expect(savedSlugs('{"slug":"pie"}')).toEqual([]);
  });
});

/**
 * `public/sw.js` is a plain script, not a module: load it with a stand-in
 * `self` and take out its pure helpers.
 */
function loadWorker() {
  const source = readFileSync(
    path.join(SITE, "export", "public", "sw.js"),
    "utf8",
  );
  const listeners: Record<string, unknown> = {};
  const self = {
    location: {
      href: "https://recipes.example/sw.js?build=abc%20123",
      origin: "https://recipes.example",
    },
    addEventListener: (type: string, listener: unknown) => {
      listeners[type] = listener;
    },
  };
  const helpers = new Function(
    "self",
    `${source}\nreturn { BUILD, SHELL_CACHE, staticUrls, mainPhotoUrls, isDataPath, isImagePath };`,
  )(self) as {
    BUILD: string;
    SHELL_CACHE: string;
    staticUrls(html: string): string[];
    mainPhotoUrls(html: string): string[];
    isDataPath(path: string): boolean;
    isImagePath(path: string): boolean;
  };
  return { helpers, listeners };
}

describe("the export's service worker", () => {
  it("is versioned by the build in its URL, and listens for what it serves", () => {
    const { helpers, listeners } = loadWorker();
    expect(helpers.BUILD).toBe("abc 123");
    expect(helpers.SHELL_CACHE).toBe("shell-abc 123");
    expect(Object.keys(listeners).sort()).toEqual([
      "activate",
      "fetch",
      "install",
      "message",
    ]);
  });

  it("finds the static files a page names", () => {
    const { helpers } = loadWorker();
    expect(
      helpers.staticUrls(
        '<link href="/_next/static/chunks/a.css"><script src="/_next/static/chunks/b.js?x=1&amp;y=2"></script>',
      ),
    ).toEqual([
      "/_next/static/chunks/a.css",
      "/_next/static/chunks/b.js?x=1&y=2",
    ]);
  });

  it("keeps a recipe's main photo at every size its srcset offers", () => {
    const { helpers } = loadWorker();
    const html = [
      '<img alt="A thumbnail" src="/image/other/100.webp">',
      '<img src="/image/pie/580.webp" srcset="/image/pie/320.webp 320w, /image/pie/580.webp 580w, https://elsewhere.example/x.webp 900w" alt="Photo of Pie">',
      '<img alt="Photo of Second" src="/image/second/580.webp">',
    ].join("");
    expect(helpers.mainPhotoUrls(html)).toEqual([
      "/image/pie/580.webp",
      "/image/pie/320.webp",
    ]);
    expect(helpers.mainPhotoUrls("<p>no photo</p>")).toEqual([]);
  });

  it("knows its data and photo paths", () => {
    const { helpers } = loadWorker();
    expect(helpers.isDataPath("/search/all")).toBe(true);
    expect(helpers.isDataPath("/search/term-descriptions")).toBe(true);
    expect(helpers.isDataPath("/recipes/head")).toBe(true);
    expect(helpers.isDataPath("/recipes/page/3")).toBe(true);
    expect(helpers.isDataPath("/search")).toBe(false);
    expect(helpers.isDataPath("/app-version")).toBe(false);
    expect(helpers.isImagePath("/image/pie/580.webp")).toBe(true);
    expect(helpers.isImagePath("/uploads/recipe/pie/uploads/pie.png")).toBe(
      true,
    );
    expect(helpers.isImagePath("/recipe/pie")).toBe(false);
  });
});
