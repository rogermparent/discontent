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
 *   were there; nothing is kept. Every `/api/*` route, `/search/*` (r01: the
 *   search documents and `/search/version` are network-only), the manifest,
 *   the worker's own scripts, RSC fetches (a soft navigation that fails
 *   offline makes Next load the page in full, which comes back here as a
 *   navigation), `Range` requests, anything not GET, anything cross-origin,
 *   and every other file (photos, uploads, icons).
 * - "static": `/_next/static/*`, content-hashed, so cache first.
 * - "page": a navigation to one of the four pages kept for offline use:
 *   `/`, `/bookmarks`, `/recipe/<slug>` and `/shopping`. Network first,
 *   always; the kept copy is served only when the network fails.
 * - "navigate": any other navigation (`/login` and `/search` included).
 *   Network only; when the network fails, the offline page.
 */
(function (scope) {
  /** The pages kept for offline use (64b). */
  function isKeptPage(pathname) {
    return (
      pathname === "/" ||
      pathname === "/bookmarks" ||
      pathname === "/shopping" ||
      /^\/recipe\/[^/]+\/?$/.test(pathname)
    );
  }

  /** Paths never handled, as navigations too. */
  function isNetworkOnly(pathname) {
    return (
      pathname.startsWith("/api/") ||
      /* r01: `/search/all`, `/search/version` and the other documents. The
       * `/search` page itself is a navigation like any other. */
      pathname.startsWith("/search/") ||
      pathname === "/manifest.webmanifest" ||
      pathname === "/sw.js" ||
      pathname === "/sw-routes.js"
    );
  }

  /**
   * How the worker answers a request: "none", "static", "page" or
   * "navigate" (above). `request` is `{method, url, mode, range}`: `range`
   * says whether a `Range` header is present; `origin` is the worker's own.
   * An RSC fetch is never a navigation, so it is never handled.
   */
  function route(request, origin) {
    if (request.method !== "GET") return "none";
    if (request.range) return "none";
    let url;
    try {
      url = new URL(request.url);
    } catch {
      return "none";
    }
    if (url.origin !== origin) return "none";
    if (isNetworkOnly(url.pathname)) return "none";
    if (url.pathname.startsWith("/_next/static/")) return "static";
    if (request.mode === "navigate") {
      return isKeptPage(url.pathname) ? "page" : "navigate";
    }
    return "none";
  }

  /**
   * Offline, whether a kept page may stand in for the same path with other
   * search params (`/recipe/x?scale=2` → `/recipe/x`). Not `/shopping`: its
   * `?list=` names another list.
   */
  function fallbackIgnoresSearch(pathname) {
    return pathname !== "/shopping";
  }

  scope.swRoutes = { route, isKeptPage, isNetworkOnly, fallbackIgnoresSearch };
})(self);
