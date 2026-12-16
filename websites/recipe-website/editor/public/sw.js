/*
 * The editor's service worker (epic 64b, D7: hand-written, so its caching is
 * easy to audit). Registered by `src/pwa/ServiceWorker.tsx` as
 * `/sw.js?build=<build stamp>`: a new build is a new script URL, so the
 * browser installs it as an update. Served `no-cache` (next.config.mjs).
 *
 * What it caches, and nothing else:
 *
 * - `/_next/static/*` — content-hashed and immutable: cache first, one cache
 *   shared by every build, so a page of the old build still finds its chunks
 *   after a new worker takes over. Trimmed to STATIC_LIMIT entries.
 * - Navigations — network first, always. A copy is kept only of `/`,
 *   `/bookmarks`, `/recipe/<slug>` and `/shopping` (with its `?list=`), and
 *   served only when the network fails; their static files are cached with
 *   them. A redirect (signed out) is never kept. Trimmed to PAGE_LIMIT.
 * - The shell — `/offline` (shown for any other page offline), the icons and
 *   the manifest: fetched at install, refreshed when the page asks.
 *
 * Never cached: `/api/*`, server actions (POST), RSC fetches (a soft
 * navigation that fails offline makes Next load the page in full, which
 * lands here as a navigation), anything cross-origin.
 *
 * A new worker waits: the page activates it ("skip-waiting") once the
 * shopping outbox is on the device, on Reload or when the page is hidden.
 * Signing out deletes every cache from the page (`caches` is the same).
 */
const BUILD = new URL(self.location.href).searchParams.get("build") || "dev";
const STATIC_CACHE = "static-v1";
const PAGES_CACHE = "pages-v1";
const SHELL_CACHE = "shell-v1";
const KNOWN = [STATIC_CACHE, PAGES_CACHE, SHELL_CACHE];
const OFFLINE_URL = "/offline";
const SHELL_URLS = [
  OFFLINE_URL,
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/favicon.ico",
  "/icon.svg",
];
const PAGE_LIMIT = 60;
const STATIC_LIMIT = 800;

/* When nothing else is there: dark, as the editor is by default (64d). */
const FALLBACK_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#1c1a17"><title>Offline</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#1c1a17;color:#ece6dd;font:16px/1.5 system-ui,sans-serif}main{max-width:28rem;padding:2rem}a{color:#e87f25}</style></head><body><main><h1>You're offline</h1><p>This page isn't saved on this device. <a href="/shopping">Shopping list</a> · <a href="/">Home</a></p></main></body></html>`;

function cacheablePage(url) {
  return (
    url.pathname === "/" ||
    url.pathname === "/bookmarks" ||
    url.pathname === "/shopping" ||
    /^\/recipe\/[^/]+\/?$/.test(url.pathname)
  );
}

/** The `/_next/static/` files a page's HTML names. */
function staticUrls(html) {
  const found = new Set();
  for (const match of html.matchAll(/\/_next\/static\/[^"'\s)\\]+/g)) {
    found.add(match[0].replace(/&amp;/g, "&"));
  }
  return [...found];
}

async function trim(cacheName, limit) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  for (const request of keys.slice(0, Math.max(0, keys.length - limit))) {
    await cache.delete(request);
  }
}

/** The static files `html` names that are not cached yet. */
async function cacheStatics(html) {
  const cache = await caches.open(STATIC_CACHE);
  await Promise.all(
    staticUrls(html).map(async (path) => {
      if (await cache.match(path)) return;
      try {
        const response = await fetch(path);
        if (response.ok) await cache.put(path, response);
      } catch {
        /* Offline again: the next visit tries. */
      }
    }),
  );
  await trim(STATIC_CACHE, STATIC_LIMIT);
}

async function cacheShell() {
  const cache = await caches.open(SHELL_CACHE);
  await Promise.all(
    SHELL_URLS.map(async (path) => {
      try {
        const response = await fetch(path, {
          cache: "reload",
          credentials: "same-origin",
        });
        if (!response.ok || response.redirected) return;
        if (path === OFFLINE_URL) {
          await cacheStatics(await response.clone().text());
        }
        await cache.put(path, response);
      } catch {
        /* Offline at install: the fallback page stands in. */
      }
    }),
  );
}

async function keepPage(request, response) {
  const cache = await caches.open(PAGES_CACHE);
  const html = await response.clone().text();
  /* Delete first, so the newest visit is last when trimming. */
  await cache.delete(request, { ignoreVary: true });
  await cache.put(request, response);
  await trim(PAGES_CACHE, PAGE_LIMIT);
  await cacheStatics(html);
}

async function navigate(event) {
  const url = new URL(event.request.url);
  try {
    const response = await fetch(event.request);
    if (
      cacheablePage(url) &&
      response.ok &&
      response.type === "basic" &&
      !response.redirected
    ) {
      event.waitUntil(keepPage(event.request, response.clone()));
    }
    return response;
  } catch {
    if (cacheablePage(url)) {
      const cache = await caches.open(PAGES_CACHE);
      const hit = await cache.match(event.request, { ignoreVary: true });
      if (hit) return hit;
    }
    const shell = await caches.open(SHELL_CACHE);
    const offline = await shell.match(OFFLINE_URL);
    if (offline) return offline;
    return new Response(FALLBACK_HTML, {
      status: 503,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(STATIC_CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok && response.type === "basic") {
    await cache.put(request, response.clone());
  }
  return response;
}

async function shellAsset(request) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const response = await fetch(request);
    if (response.ok) await cache.put(request, response.clone());
    return response;
  } catch (error) {
    const hit = await cache.match(request, { ignoreSearch: true });
    if (hit) return hit;
    throw error;
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(cacheShell());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (!KNOWN.includes(name)) await caches.delete(name);
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  const type = event.data && event.data.type;
  if (type === "skip-waiting") {
    event.waitUntil(self.skipWaiting());
  } else if (type === "refresh-shell") {
    event.waitUntil(cacheShell());
  } else if (type === "build") {
    if (event.source) event.source.postMessage({ type: "build", build: BUILD });
  }
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(cacheFirst(request));
    return;
  }
  if (request.mode === "navigate") {
    event.respondWith(navigate(event));
    return;
  }
  if (
    url.pathname.startsWith("/icons/") ||
    url.pathname === "/manifest.webmanifest" ||
    url.pathname === "/favicon.ico" ||
    url.pathname === "/icon.svg"
  ) {
    event.respondWith(shellAsset(request));
  }
});
