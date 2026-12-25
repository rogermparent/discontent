import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WORKING_BENCH } from "@discontent/component-library/theming";
import manifest from "../websites/recipe-website/export/src/app/manifest";
import {
  appColors,
  themeColorMeta,
} from "../websites/recipe-website/export/src/pwa/themeColor";
import {
  exportDefaultMode,
  exportTheme,
} from "../websites/recipe-website/export/src/pwa/exportTheme";
import { appNames } from "../websites/recipe-website/export/src/pwa/identity";
import { savedSlugs } from "../websites/recipe-website/export/src/pwa/SavedOffline";
import {
  scriptUrl,
  shouldRegister,
  workerBuild,
} from "../websites/recipe-website/export/src/pwa/ServiceWorker";
import { EXPORT_SHARED } from "../websites/recipe-website/editor/scripts/pwaIconsShared";
import {
  TEST_BUILD_MARKER,
  testBuildRefusal,
} from "../websites/recipe-website/editor/src/app/(editor)/(settings)/export/testBuild";

/*
 * 66d1: the static export as an installed app — its manifest, its colours,
 * the Ledger icons shared with the editor, the saved-recipe bridge and the
 * service worker's pure helpers.
 */
const SITE = path.resolve(__dirname, "../websites/recipe-website");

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
    /* 67b: dark by default — the splash and the title bar. */
    expect(m.theme_color).toBe("#1e1b17");
    expect(m.background_color).toBe("#15120f");
    expect(m.theme_color).toBe(appColors(undefined).dark.chrome);
    expect(m.share_target).toBeUndefined();
    /* Pages every visitor's worker keeps, so each opens with no signal. */
    expect(m.shortcuts?.map((shortcut) => shortcut.url)).toEqual([
      "/search",
      "/bookmarks",
      "/shopping",
    ]);
    for (const { icons } of m.shortcuts ?? []) {
      for (const { src } of icons ?? []) {
        expect(existsSync(path.join(SITE, "export", "public", src))).toBe(true);
      }
    }
    /* 70f: a launch comes to the open window, which keeps its page. */
    expect(m.launch_handler).toEqual({
      client_mode: ["focus-existing", "auto"],
    });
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

describe("67b: the export is dark by default", () => {
  it("with no theme, or a theme baked with no mode; a baked mode wins", () => {
    expect(exportDefaultMode(undefined)).toBe("dark");
    expect(
      exportDefaultMode({ ...WORKING_BENCH, defaultMode: undefined }),
    ).toBe("dark");
    expect(exportDefaultMode({ ...WORKING_BENCH, defaultMode: "light" })).toBe(
      "light",
    );
    expect(exportDefaultMode(WORKING_BENCH)).toBe("system");
    /* The status bar: one dark colour, no media query. */
    expect(themeColorMeta(exportTheme(undefined))).toEqual([
      { color: "#1e1b17" },
    ]);
    /* A theme that follows the system: both, by media query. */
    expect(themeColorMeta(exportTheme(WORKING_BENCH))).toHaveLength(2);
  });

  it("a baked Light theme keeps a light manifest; System reads dark there", () => {
    vi.stubEnv(
      "SITE_THEME",
      JSON.stringify({ ...WORKING_BENCH, defaultMode: "light" }),
    );
    expect(manifest().theme_color).toBe("#fffffe");
    expect(manifest().background_color).toBe("#fbf8f4");
    vi.stubEnv("SITE_THEME", JSON.stringify(WORKING_BENCH));
    expect(manifest().theme_color).toBe("#1e1b17");
  });

  it("the worker's last-resort page is dark, or the baked mode", () => {
    const page = (query = "") =>
      loadWorker(`https://recipes.example/sw.js?build=abc${query}`).helpers
        .FALLBACK_HTML;
    expect(page()).toContain("background:#15120f");
    expect(page()).not.toContain("#faf7f2");
    expect(page()).toContain('content="dark"');
    /* A baked Light: light only. */
    expect(page("&mode=light")).toContain("background:#faf7f2");
    expect(page("&mode=light")).not.toContain("#15120f");
    /* A baked System: dark, and light where the device asks. */
    expect(page("&mode=system")).toMatch(
      /background:#15120f.*@media \(prefers-color-scheme: light\)\{body\{background:#faf7f2/,
    );
    /* The worker's URL carries the mode only when it isn't dark. */
    expect(scriptUrl("b 1", "dark")).toBe("/sw.js?build=b%201");
    expect(scriptUrl("b", "light")).toBe("/sw.js?build=b&mode=light");
    expect(scriptUrl("b", "system")).toBe("/sw.js?build=b&mode=system");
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
    for (const file of EXPORT_SHARED) {
      /* A shortcut's name comes from its glyph's. */
      const written = file
        .replace("shortcut-shopping-", "shortcut-${name}-")
        .replace("-96.png", "-${SHORTCUT_PX}.png");
      expect(script).toContain(file === written ? `"${file}"` : written);
    }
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
function loadWorker(href = "https://recipes.example/sw.js?build=abc%20123") {
  const source = readFileSync(
    path.join(SITE, "export", "public", "sw.js"),
    "utf8",
  );
  const listeners: Record<string, unknown> = {};
  const self = {
    location: {
      href,
      origin: "https://recipes.example",
    },
    addEventListener: (type: string, listener: unknown) => {
      listeners[type] = listener;
    },
  };
  const helpers = new Function(
    "self",
    "caches",
    "fetch",
    `${source}\nreturn { BUILD, FALLBACK_HTML, SHELL_CACHE, OWN, staticUrls, mainPhotoUrls, isDataPath, isImagePath, keepable, cacheShell, trim };`,
  )(self, cacheStorage, fakeFetch) as {
    BUILD: string;
    FALLBACK_HTML: string;
    SHELL_CACHE: string;
    OWN: RegExp;
    staticUrls(html: string): string[];
    mainPhotoUrls(html: string): string[];
    isDataPath(path: string): boolean;
    isImagePath(path: string, destination?: string): boolean;
    keepable(response: Partial<Response>): boolean;
    cacheShell(): Promise<void>;
    trim(
      name: string,
      limit: number,
      keep?: () => Promise<Set<string>>,
    ): Promise<void>;
  };
  return { helpers, listeners };
}

/* A Cache Storage in memory, keyed by path: enough for the worker's helpers. */
const stores = new Map<string, Map<string, Response>>();
function keyOf(request: string | Request): string {
  return new URL(
    typeof request === "string" ? request : request.url,
    "https://recipes.example",
  ).pathname;
}
const cacheStorage = {
  async open(name: string) {
    if (!stores.has(name)) stores.set(name, new Map());
    const store = stores.get(name)!;
    return {
      async match(request: string | Request) {
        return store.get(keyOf(request))?.clone();
      },
      async put(request: string | Request, response: Response) {
        store.delete(keyOf(request));
        store.set(keyOf(request), response);
      },
      async delete(request: string | Request) {
        return store.delete(keyOf(request));
      },
      async keys() {
        return [...store.keys()].map(
          (path) => new Request(`https://recipes.example${path}`),
        );
      },
    };
  },
  async keys() {
    return [...stores.keys()];
  },
};
/** What the fake network answers: path → body, or absent (a failed fetch). */
const network = new Map<string, string>();
async function fakeFetch(request: string | Request) {
  const body = network.get(keyOf(request));
  if (body === undefined) throw new TypeError("Failed to fetch");
  const response = new Response(body, { status: 200 });
  Object.defineProperty(response, "type", { value: "basic" });
  return response;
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
    /* 71a: kept once read, never fetched at install. */
    expect(helpers.isDataPath("/search/text")).toBe(true);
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

  it("never takes an uploaded video, or a Range request, for a photo (66d review)", () => {
    const { helpers, listeners } = loadWorker();
    expect(
      helpers.isImagePath("/uploads/recipe/pie/uploads/clip.mp4", "video"),
    ).toBe(false);
    expect(helpers.isImagePath("/uploads/recipe/pie/uploads/clip.mp4")).toBe(
      false,
    );
    /* A photo asked for as one needs no extension. */
    expect(helpers.isImagePath("/image/pie/580", "image")).toBe(true);
    const respondWith = vi.fn();
    (listeners.fetch as (event: unknown) => void)({
      request: new Request("https://recipes.example/image/pie/580.webp", {
        headers: { range: "bytes=0-" },
      }),
      respondWith,
    });
    expect(respondWith).not.toHaveBeenCalled();
  });

  it("keeps only a whole, same-origin, unredirected 200", () => {
    const { helpers } = loadWorker();
    const ok = { status: 200, type: "basic", redirected: false } as const;
    expect(helpers.keepable(ok)).toBe(true);
    expect(helpers.keepable({ ...ok, status: 206 })).toBe(false);
    expect(helpers.keepable({ ...ok, type: "opaque" })).toBe(false);
    expect(helpers.keepable({ ...ok, redirected: true })).toBe(false);
  });

  it("deletes only its own caches of other builds", () => {
    const { helpers } = loadWorker();
    for (const name of ["shell-old", "static-v0", "pages-v2", "images-v1"]) {
      expect(helpers.OWN.test(name)).toBe(true);
    }
    for (const name of ["recipe-shopping", "workbox-precache", "static"]) {
      expect(helpers.OWN.test(name)).toBe(false);
    }
  });

  it("fails install when a shell page or the search data did not come", async () => {
    stores.clear();
    network.clear();
    for (const path of [
      "/",
      "/search",
      "/bookmarks",
      "/shopping",
      "/suggest",
      "/offline",
      "/search/all",
      "/search/ingredients",
      "/search/groups",
      "/search/terms",
    ]) {
      network.set(path, "<p>page</p>");
    }
    const { helpers } = loadWorker();
    /* No /search/term-descriptions, and no icons. */
    await expect(helpers.cacheShell()).rejects.toThrow(
      /search\/term-descriptions/,
    );
    network.set("/search/term-descriptions", "[]");
    /* 67b: nor without what /suggest adds from. */
    await expect(helpers.cacheShell()).rejects.toThrow(/suggest\/sources/);
    network.set("/suggest/sources", "{}");
    /* The icons are kept if they come; without them install goes ahead. */
    await expect(helpers.cacheShell()).resolves.toBeUndefined();
  });

  it("trims the oldest past its limit, sparing what is in use", async () => {
    stores.clear();
    const { helpers } = loadWorker();
    const cache = await cacheStorage.open("static-v1");
    for (let n = 0; n < 12; n += 1) {
      await cache.put(`/_next/static/${n}.js`, new Response(""));
    }
    await helpers.trim(
      "static-v1",
      10,
      async () => new Set(["/_next/static/0.js"]),
    );
    /* Down to 90% of the limit: nine, the one in use among them. */
    expect((await cache.keys()).map((request) => keyOf(request))).toEqual([
      "/_next/static/0.js",
      ...[4, 5, 6, 7, 8, 9, 10, 11].map((n) => `/_next/static/${n}.js`),
    ]);
  });
});

describe("the registrar (66d review)", () => {
  it("registers its own build only when that cannot bring an older worker back", () => {
    expect(shouldRegister(undefined, "b", undefined)).toBe(true);
    expect(shouldRegister("b", "b", undefined)).toBe(true);
    /* A fresh page of the newest build, under the last build's worker. */
    expect(shouldRegister("a", "b", "b")).toBe(true);
    /* An old page (offline, or a tab left open): never. */
    expect(shouldRegister("b", "a", "b")).toBe(false);
    expect(shouldRegister("b", "a", undefined)).toBe(false);
  });

  it("reads a worker's build from its URL", () => {
    expect(
      workerBuild({ scriptURL: "https://r.example/sw.js?build=test-a%201" }),
    ).toBe("test-a 1");
    expect(workerBuild(null)).toBeUndefined();
  });
});

describe("Deploy and a test build (66d review)", () => {
  it("refuses an out/ the Playwright suite marked, and goes ahead otherwise", () => {
    const root = mkdtempSync(path.join(tmpdir(), "export-deploy-"));
    try {
      expect(testBuildRefusal(root)).toBeUndefined();
      mkdirSync(path.join(root, "out"));
      expect(testBuildRefusal(root)).toBeUndefined();
      writeFileSync(path.join(root, "out", TEST_BUILD_MARKER), "test-a\n");
      expect(testBuildRefusal(root)).toMatch(/Not deployed: .* test build/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
