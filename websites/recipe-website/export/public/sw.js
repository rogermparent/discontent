/*
 * The reader site's service worker (66d) — hand-written, as the editor's is
 * (epic 64b, D7), so what it caches is easy to audit. Registered by
 * `src/pwa/ServiceWorker.tsx` as `/sw.js?build=<build stamp>`: each build of
 * the export is a new script URL, so the browser installs it as an update.
 *
 * The site is static files, so everything here is a copy of a file the host
 * serves. What it keeps:
 *
 * - **The shell, per build** (`shell-<build>`): the home page, `/search`,
 *   `/bookmarks` and `/offline`, the search JSON `/search` reads (so search
 *   works offline), the manifest and the icons — fetched at install, with
 *   the `/_next/static/` files their pages name. An older build's shell is
 *   deleted when this worker takes over.
 * - **`/_next/static/*`** — content-hashed: cache first, in one cache every
 *   build shares (`static-v1`), so a page of the old build still finds its
 *   chunks after an update. Trimmed to STATIC_LIMIT.
 * - **Pages** — network first, always. Every page visited is kept
 *   (`pages-v1`, the newest PAGE_LIMIT) and served only when the network
 *   fails; then the saved copies, then the shell, then `/offline`.
 * - **Saved recipes** (`saved-v1`): the page sends the slugs this browser has
 *   saved (`/bookmarks`, `recipe_bookmarks`); each recipe's page and its main
 *   photo are kept whatever the page limit, fetched again after a new build,
 *   and dropped when unsaved.
 * - **Data** — the search JSON and the recipe list's pages: network first,
 *   the last copy offline (`data-v1`).
 * - **Photos** (`/image/*`, `/uploads/*`): cache first (`images-v1`, the
 *   newest IMAGE_LIMIT); a saved recipe's photo is found in `saved-v1`.
 *
 * Never cached: `/app-version` (how an open app learns of a new build), RSC
 * fetches (a soft navigation that fails offline makes Next load the page in
 * full, which lands here as a navigation), anything cross-origin or not GET.
 *
 * A new worker waits: the page activates it ("skip-waiting") on "Update ready
 * — Reload", or when the page is hidden.
 */
const BUILD = new URL(self.location.href).searchParams.get("build") || "dev";
const STATIC_CACHE = "static-v1";
const PAGES_CACHE = "pages-v1";
const DATA_CACHE = "data-v1";
const IMAGES_CACHE = "images-v1";
const SAVED_CACHE = "saved-v1";
const SHELL_PREFIX = "shell-";
const SHELL_CACHE = SHELL_PREFIX + BUILD;
const KNOWN = [
  STATIC_CACHE,
  PAGES_CACHE,
  DATA_CACHE,
  IMAGES_CACHE,
  SAVED_CACHE,
  SHELL_CACHE,
];
const OFFLINE_URL = "/offline";
/** Pages kept at install, and served offline when nothing newer is kept. */
const SHELL_PAGES = ["/", "/search", "/bookmarks", OFFLINE_URL];
/** What `/search` and ⌘K read, kept at install so search works offline. */
const SHELL_DATA = [
  "/search/all",
  "/search/ingredients",
  "/search/groups",
  "/search/terms",
  "/search/term-descriptions",
];
const SHELL_ASSETS = [
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/favicon.ico",
  "/icon.svg",
];
const PAGE_LIMIT = 100;
const STATIC_LIMIT = 800;
const IMAGE_LIMIT = 300;
/** A saved recipe's record: which build its copy is from, and its photos. */
const SAVED_META = "/__saved__/";

/* When nothing else is there. */
const FALLBACK_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:16px/1.5 system-ui,sans-serif;background:#fbf8f4;color:#2a241d}@media (prefers-color-scheme:dark){body{background:#15120f;color:#ece6dd}a{color:#e87f25}}main{max-width:28rem;padding:2rem}a{color:#b14700}</style></head><body><main><h1>You're offline</h1><p>This page isn't saved on this device. <a href="/bookmarks">Saved recipes</a> · <a href="/">Home</a></p></main></body></html>`;

function isDataPath(pathname) {
  return (
    SHELL_DATA.includes(pathname) ||
    pathname === "/recipes/head" ||
    /^\/recipes\/page\/[^/]+$/.test(pathname)
  );
}

function isImagePath(pathname) {
  return pathname.startsWith("/image/") || pathname.startsWith("/uploads/");
}

/** A same-origin path from an attribute value, or null. */
function localPath(value) {
  const raw = value.replace(/&amp;/g, "&").trim();
  try {
    const url = new URL(raw, self.location.origin);
    return url.origin === self.location.origin
      ? url.pathname + url.search
      : null;
  } catch {
    return null;
  }
}

/** The `/_next/static/` files a page's HTML names. */
function staticUrls(html) {
  const found = new Set();
  for (const match of html.matchAll(/\/_next\/static\/[^"'\s)\\]+/g)) {
    found.add(match[0].replace(/&amp;/g, "&"));
  }
  return [...found];
}

/**
 * A recipe page's main photo, every size its `srcset` offers (the browser
 * picks one by the screen, so all are kept): the `<img>` whose alt is
 * "Photo of …", as `RecipeView` renders it.
 */
function mainPhotoUrls(html) {
  const found = new Set();
  for (const match of html.matchAll(/<img\b[^>]*>/g)) {
    const tag = match[0];
    if (!/\balt="Photo of /.test(tag)) continue;
    const src = /\bsrc="([^"]+)"/.exec(tag);
    if (src) {
      const path = localPath(src[1]);
      if (path) found.add(path);
    }
    const srcset = /\bsrcset="([^"]+)"/i.exec(tag);
    if (srcset) {
      for (const candidate of srcset[1].split(",")) {
        const path = localPath(candidate.trim().split(/\s+/)[0] || "");
        if (path) found.add(path);
      }
    }
    break;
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
  for (const path of staticUrls(html)) {
    if (await cache.match(path)) continue;
    try {
      const response = await fetch(path);
      if (response.ok) await cache.put(path, response);
    } catch {
      /* Offline again: the next visit tries. */
    }
  }
  await trim(STATIC_CACHE, STATIC_LIMIT);
}

async function cacheShell() {
  const cache = await caches.open(SHELL_CACHE);
  const urls = [...SHELL_PAGES, ...SHELL_DATA, ...SHELL_ASSETS];
  await Promise.all(
    urls.map(async (path) => {
      try {
        const response = await fetch(path, { cache: "reload" });
        if (!response.ok) return;
        if (SHELL_PAGES.includes(path)) {
          await cacheStatics(await response.clone().text());
        }
        await cache.put(path, response);
      } catch {
        /* Offline at install: what is missing is fetched as it is visited. */
      }
    }),
  );
}

async function keepPage(request, response) {
  const cache = await caches.open(PAGES_CACHE);
  const html = await response.clone().text();
  /* Delete first, so the newest visit is last when trimming. */
  await cache.delete(request);
  await cache.put(request, response);
  await trim(PAGES_CACHE, PAGE_LIMIT);
  await cacheStatics(html);
}

/** A page offline: the visited copy, a saved one, the shell's, `/offline`. */
async function offlinePage(request) {
  const url = new URL(request.url);
  const exact = new Request(url.origin + url.pathname + url.search);
  for (const name of [PAGES_CACHE, SAVED_CACHE, SHELL_CACHE]) {
    const cache = await caches.open(name);
    const hit =
      (await cache.match(exact)) ||
      (await cache.match(url.pathname, { ignoreSearch: true }));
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

async function navigate(event) {
  try {
    const response = await fetch(event.request);
    if (response.ok && response.type === "basic" && !response.redirected) {
      event.waitUntil(keepPage(event.request, response.clone()));
    }
    return response;
  } catch {
    return offlinePage(event.request);
  }
}

async function cacheFirst(request, cacheName, limit) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok && response.type === "basic") {
    await cache.put(request, response.clone());
    if (limit) await trim(cacheName, limit);
  }
  return response;
}

async function image(request) {
  const saved = await caches.open(SAVED_CACHE);
  const hit = await saved.match(request, { ignoreSearch: false });
  if (hit) return hit;
  return cacheFirst(request, IMAGES_CACHE, IMAGE_LIMIT);
}

async function networkFirstData(request) {
  const cache = await caches.open(DATA_CACHE);
  try {
    const response = await fetch(request);
    if (response.ok && response.type === "basic") {
      await cache.put(request, response.clone());
    }
    return response;
  } catch (error) {
    const hit =
      (await cache.match(request)) ||
      (await (await caches.open(SHELL_CACHE)).match(request));
    if (hit) return hit;
    throw error;
  }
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

// --- saved recipes ------------------------------------------------------------

function savedMetaKey(slug) {
  return SAVED_META + encodeURIComponent(slug);
}

function recipePath(slug) {
  return "/recipe/" + encodeURIComponent(slug);
}

async function readSavedMeta(cache, slug) {
  const hit = await cache.match(savedMetaKey(slug));
  if (!hit) return null;
  try {
    return await hit.json();
  } catch {
    return null;
  }
}

/** Keep one saved recipe: its page, its photo, the page's static files. */
async function keepSaved(cache, slug) {
  const meta = await readSavedMeta(cache, slug);
  if (meta && meta.build === BUILD) return;
  let response;
  try {
    response = await fetch(recipePath(slug), { cache: "no-cache" });
  } catch {
    return; /* Offline: the copy kept (if any) stays. */
  }
  if (!response.ok || response.redirected) return;
  const html = await response.clone().text();
  await cache.put(recipePath(slug), response);
  const photos = mainPhotoUrls(html);
  for (const path of photos) {
    try {
      const photo = await fetch(path);
      if (photo.ok) await cache.put(path, photo);
    } catch {
      /* Fetched again with the next build or save. */
    }
  }
  /* The photos an older copy named and this one does not. */
  for (const old of (meta && meta.photos) || []) {
    if (!photos.includes(old)) await cache.delete(old);
  }
  await cache.put(
    savedMetaKey(slug),
    new Response(JSON.stringify({ build: BUILD, photos }), {
      headers: { "content-type": "application/json" },
    }),
  );
  await cacheStatics(html);
}

async function dropSaved(cache, slug) {
  const meta = await readSavedMeta(cache, slug);
  for (const path of (meta && meta.photos) || []) await cache.delete(path);
  await cache.delete(recipePath(slug));
  await cache.delete(savedMetaKey(slug));
}

/** The saved set is `slugs`: keep each (one at a time), drop the rest. */
async function syncSaved(slugs) {
  const cache = await caches.open(SAVED_CACHE);
  const wanted = new Set(slugs);
  for (const request of await cache.keys()) {
    const path = new URL(request.url).pathname;
    if (!path.startsWith(SAVED_META)) continue;
    const slug = decodeURIComponent(path.slice(SAVED_META.length));
    if (!wanted.has(slug)) await dropSaved(cache, slug);
  }
  for (const slug of wanted) await keepSaved(cache, slug);
}

/* One sync at a time: a later message waits for the one before it. */
let savedQueue = Promise.resolve();

// --- events -------------------------------------------------------------------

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
  const data = event.data || {};
  if (data.type === "skip-waiting") {
    event.waitUntil(self.skipWaiting());
  } else if (data.type === "saved" && Array.isArray(data.slugs)) {
    const slugs = data.slugs.filter(
      (slug) => typeof slug === "string" && slug && !slug.includes("/"),
    );
    savedQueue = savedQueue.then(() => syncSaved(slugs)).catch(() => {});
    const source = event.source;
    event.waitUntil(
      savedQueue.then(() => {
        if (source)
          source.postMessage({ type: "saved-done", count: slugs.length });
      }),
    );
  } else if (data.type === "build") {
    if (event.source) event.source.postMessage({ type: "build", build: BUILD });
  }
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname === "/app-version") return;
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(cacheFirst(request, STATIC_CACHE, STATIC_LIMIT));
    return;
  }
  if (request.mode === "navigate") {
    event.respondWith(navigate(event));
    return;
  }
  /* RSC payloads (soft navigations, prefetches) go to the network alone. */
  if (request.headers.get("RSC") || url.searchParams.has("_rsc")) return;
  if (isDataPath(url.pathname)) {
    event.respondWith(networkFirstData(request));
    return;
  }
  if (isImagePath(url.pathname)) {
    event.respondWith(image(request));
    return;
  }
  if (
    SHELL_ASSETS.includes(url.pathname) ||
    url.pathname.startsWith("/icons/")
  ) {
    event.respondWith(shellAsset(request));
  }
});
