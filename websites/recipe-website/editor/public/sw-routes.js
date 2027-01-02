/*
 * The editor's service worker's routing table (epic 64b, 69b): which
 * requests `sw.js` answers, and how. A classic script with no imports and no
 * state, loaded by `sw.js` through `importScripts`, and by
 * `test/editorServiceWorker.test.ts` in a sandbox, so the table is checked
 * on its own.
 *
 * Every request is one of:
 *
 * - "none": not handled at all. The browser asks the network as if no worker
 *   were there; nothing is kept. Every `/api/*` route, `/search/version` and
 *   anything under `/search/` that is not a document below, the manifest,
 *   the worker's own scripts, `Range` requests, anything not GET but a share,
 *   anything cross-origin, and every other file (uploads, icons).
 * - "static": `/_next/static/*`, content-hashed, so cache first.
 * - "page": a navigation to one of the five pages kept for offline use:
 *   `/`, `/bookmarks`, `/recipe/<slug>`, `/shopping` and (71a) `/search`.
 *   Network first, always; the kept copy is served only when the network
 *   fails.
 * - "navigate": any other navigation (`/login` included). Network only;
 *   when the network fails, the offline page.
 * - "search" (71a): a document `/search` and ⌘K read. Network first, always
 *   (r01: never an old answer while the editor answers); the kept copy only
 *   when the network fails.
 * - "photo" (64c, 69c): a recipe's, plan's or tag's photo (`/image/uploads/…`,
 *   any size). Network first; when the network fails, or the page is a kept
 *   copy, a saved recipe's kept photo (that size, else the nearest kept),
 *   else the public site's (72a).
 * - "soft" (72a): an RSC fetch, a soft navigation or its prefetch. The
 *   network's; with the editor out of reach an error at once, which makes
 *   Next load the page in full: it comes back here as a navigation.
 * - "library" (72a): `/__library__`, the kept library, for `/away` to read.
 * - "mine": `/__mine__`, what only the owner sees, for `/away` to read.
 * - "share": the form another app's share posts to `/share`: `sw-share.js`
 *   answers it itself, with where the app goes next.
 */
(function (scope) {
  /**
   * What `/search` and ⌘K read (71a). `/search/text` (the steps and notes) is
   * kept only once someone has searched them.
   */
  const SEARCH_DOCUMENTS = [
    "/search/all",
    "/search/groups",
    "/search/terms",
    "/search/ingredients",
    "/search/term-descriptions",
    "/search/text",
  ];

  /**
   * The query a kept page's copy is filed under: its own, except `/search`'s,
   * whose `?q=` the browser reads (one copy answers every search).
   */
  function keptSearch(url) {
    return url.pathname === "/search" ? "" : url.search;
  }

  /** What waits to be sent, and where a share to the app lands. */
  const OUTBOX_PATH = "/outbox";
  const SHARE_PATH = "/share";

  /** The pages kept for offline use (64b; `/search` 71a). */
  function isKeptPage(pathname) {
    return (
      pathname === "/" ||
      pathname === "/search" ||
      pathname === "/bookmarks" ||
      pathname === "/shopping" ||
      /^\/recipe\/[^/]+\/?$/.test(pathname)
    );
  }

  /**
   * 72a: the pages `/away` can draw from the library with the editor out of
   * reach (`LibraryPages/pages.ts`, which the unit test holds this to): the
   * home page, a recipe, a plan, a tag, a holiday, a feature, and their lists;
   * the pages made from every recipe (`src/away/pages.ts`): `/make`,
   * `/in-season`, `/compare`, `/year`, `/drinks/round` and `/drinks/party`;
   * the owner's own: `/leftovers`, `/made`, `/books` and a book;
   * and the changes waiting to be sent, which it draws with no library.
   */
  function isAwayPage(pathname) {
    return (
      pathname === "/" ||
      /^\/(?:recipes|groups|featured-recipes)(?:\/\d+)?\/?$/.test(pathname) ||
      /^\/(?:tags|holidays|drinks|outbox)\/?$/.test(pathname) ||
      /^\/(?:make|in-season|compare|year)\/?$/.test(pathname) ||
      /^\/(?:leftovers|made|books)\/?$/.test(pathname) ||
      /^\/books\/[0-9a-z]{26}\/?$/.test(pathname) ||
      /^\/year\/[1-9]\d{3}\/?$/.test(pathname) ||
      /^\/drinks\/(?:round|party)\/?$/.test(pathname) ||
      /^\/(?:recipe|group|tags|holidays|featured-recipe)\/(?!new\/?$)[^/]+\/?$/.test(
        pathname,
      )
    );
  }

  function needsLibrary(pathname) {
    return !/^\/outbox\/?$/.test(pathname);
  }

  /** The recipe a page is of, or "". */
  function recipeSlug(pathname) {
    const match = /^\/recipe\/([^/]+)\/?$/.exec(pathname);
    if (!match) return "";
    try {
      return decodeURIComponent(match[1]);
    } catch {
      return match[1];
    }
  }

  /** Paths never handled, as navigations too. */
  function isNetworkOnly(pathname) {
    return (
      pathname.startsWith("/api/") ||
      /* r01: `/search/version`, which says whether the documents moved. The
       * documents themselves are `route`'s "search", asked first. */
      pathname.startsWith("/search/") ||
      pathname === "/manifest.webmanifest" ||
      pathname === "/sw.js" ||
      pathname === "/sw-routes.js"
    );
  }

  /**
   * How the worker answers a request: "none", "static", "page", "navigate",
   * "search", "photo", "soft", "library", "mine" or "share" (above). `request` is `{method,
   * url, mode, range, rsc}`: `range` and `rsc` say whether those headers are
   * present; `origin` is the worker's own.
   */
  function route(request, origin) {
    /* What another app shares in is posted; every other POST is the editor's. */
    const posted = request.method === "POST" && request.mode === "navigate";
    if (request.method !== "GET" && !posted) return "none";
    if (request.range) return "none";
    let url;
    try {
      url = new URL(request.url);
    } catch {
      return "none";
    }
    if (url.origin !== origin) return "none";
    if (posted) return url.pathname === SHARE_PATH ? "share" : "none";
    if (
      SEARCH_DOCUMENTS.includes(url.pathname) &&
      request.mode !== "navigate"
    ) {
      return "search";
    }
    if (isNetworkOnly(url.pathname)) return "none";
    if (url.pathname.startsWith("/_next/static/")) return "static";
    if (request.mode === "navigate") {
      return isKeptPage(url.pathname) ? "page" : "navigate";
    }
    if (request.rsc || url.searchParams.has("_rsc")) return "soft";
    if (url.pathname === "/__library__") return "library";
    if (url.pathname === "/__mine__") return "mine";
    if (PHOTO.test(url.pathname)) return "photo";
    return "none";
  }

  // --- 64c (69c): saved recipes' photos ------------------------------------

  const PHOTO_PREFIX = "/image/uploads/recipe/";
  /** Any transformed photo: a recipe's, a plan's or a tag's (72a). */
  const PHOTO = /^\/image\/uploads\/.+-w\d+q\d+\.webp$/;
  /** A transformed photo's file name: `<name>-w<width>q<quality>.webp`. */
  const PHOTO_SIZE = /-w(\d+)q\d+\.webp$/;

  /**
   * The folder every size of one recipe photo shares
   * (`/image/uploads/recipe/<slug>/uploads/<file>/`), or null for anything
   * that is not a recipe photo.
   */
  function photoFamily(pathname) {
    if (!pathname.startsWith(PHOTO_PREFIX)) return null;
    if (!PHOTO_SIZE.test(pathname)) return null;
    return pathname.slice(0, pathname.lastIndexOf("/") + 1);
  }

  /** A photo's width from its file name, or 0. */
  function photoWidth(pathname) {
    const match = PHOTO_SIZE.exec(pathname);
    return match ? Number(match[1]) : 0;
  }

  /** A same-site path from an attribute value, or null. */
  function localPath(value) {
    const text = String(value || "").replace(/&amp;/g, "&");
    if (!text.startsWith("/") || text.startsWith("//")) return null;
    try {
      const url = new URL(text, "https://x.invalid");
      return url.pathname + url.search;
    } catch {
      return null;
    }
  }

  /**
   * The sizes of a recipe page's photo — the `<img>` whose alt is "Photo of
   * …", as `RecipeView` renders it — as `{path, width}`, from its `srcset`
   * and `src`.
   */
  function photoCandidates(html) {
    const found = new Map();
    const add = (value) => {
      const path = localPath(value);
      if (!path || !photoFamily(path.split("?")[0])) return;
      found.set(path, photoWidth(path.split("?")[0]));
    };
    for (const match of String(html).matchAll(/<img\b[^>]*>/g)) {
      const tag = match[0];
      if (!/\balt="Photo of /.test(tag)) continue;
      const src = /\bsrc="([^"]+)"/.exec(tag);
      if (src) add(src[1]);
      const srcset = /\bsrcset="([^"]+)"/i.exec(tag);
      if (srcset) {
        for (const candidate of srcset[1].split(",")) {
          add(candidate.trim().split(/\s+/)[0]);
        }
      }
      break;
    }
    return [...found].map(([path, width]) => ({ path, width }));
  }

  /** The width a device needs when it does not say (a phone held upright). */
  const DEFAULT_NEED = 1080;
  /** The widest size kept: 2048 px covers a 3× phone upright. */
  const PHOTO_MAX = 2048;

  /**
   * Which size of a photo to keep for a device that needs `needs` pixels
   * across (the page sends its screen's short side times its pixel ratio:
   * the photo's width upright). For each, the smallest size that covers it,
   * else the largest — the one the browser picks from the `srcset` at
   * `sizes="100vw"` — never one wider than PHOTO_MAX. Turned sideways, the
   * browser asks for a larger size, and `nearestPhoto` answers with this.
   */
  function pickPhotos(candidates, needs) {
    const all = candidates
      .filter((candidate) => candidate.width > 0)
      .sort((a, b) => a.width - b.width);
    if (all.length === 0) return candidates.slice(0, 1).map((c) => c.path);
    const capped = all.filter((candidate) => candidate.width <= PHOTO_MAX);
    const sized = capped.length > 0 ? capped : all.slice(0, 1);
    const wanted = (Array.isArray(needs) ? needs : []).filter(
      (need) => typeof need === "number" && need > 0 && need < 100000,
    );
    if (wanted.length === 0) wanted.push(DEFAULT_NEED);
    const picked = new Set();
    for (const need of wanted) {
      const fits = sized.find((candidate) => candidate.width >= need);
      picked.add((fits || sized[sized.length - 1]).path);
    }
    return [...picked];
  }

  /**
   * Of the kept sizes of one photo (`paths`), the one to show for a request
   * of `width`: the smallest that covers it, else the largest.
   */
  function nearestPhoto(paths, width) {
    const sized = paths
      .map((path) => ({ path, width: photoWidth(path.split("?")[0]) }))
      .sort((a, b) => a.width - b.width);
    if (sized.length === 0) return null;
    const fits = sized.find((candidate) => candidate.width >= width);
    return (fits || sized[sized.length - 1]).path;
  }

  /**
   * Offline, whether a kept page may stand in for the same path with other
   * search params (`/recipe/x?scale=2` → `/recipe/x`). Not `/shopping`: its
   * `?list=` names another list.
   */
  function fallbackIgnoresSearch(pathname) {
    return pathname !== "/shopping";
  }

  scope.swRoutes = {
    route,
    isKeptPage,
    isAwayPage,
    needsLibrary,
    SHARE_PATH,
    OUTBOX_PATH,
    recipeSlug,
    isNetworkOnly,
    keptSearch,
    SEARCH_DOCUMENTS,
    fallbackIgnoresSearch,
    photoFamily,
    photoWidth,
    photoCandidates,
    pickPhotos,
    nearestPhoto,
  };
})(self);
