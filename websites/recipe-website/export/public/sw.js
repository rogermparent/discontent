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
 *   `/bookmarks`, `/shopping` (66d2: the lists are in IndexedDB),
 *   `/suggest` (67b: it picks from the search JSON, and adds from
 *   `/suggest/sources`) and `/offline`, the search JSON `/search` reads (so
 *   search works offline), the manifest and the icons — fetched at install, with
 *   the `/_next/static/` files their pages name. Install fails unless every
 *   page and the search data came, so the worker before keeps its shell;
 *   an older build's shell is deleted when this worker takes over.
 * - **`/_next/static/*`** — content-hashed: cache first, in one cache every
 *   build shares (`static-v1`), so a page of the old build still finds its
 *   chunks after an update. Trimmed to STATIC_LIMIT, never a file a kept
 *   page names.
 * - **Pages** — network first, always. Every page visited is kept
 *   (`pages-v1`, the newest PAGE_LIMIT) and served only when the network
 *   fails; then the saved copies, then the shell, then `/offline`.
 * - **Saved recipes** (`saved-v1`): the page sends the slugs this browser has
 *   saved (`/bookmarks`, `recipe_bookmarks`); each recipe's page and its main
 *   photo are kept whatever the page limit, fetched again after a new build,
 *   and dropped when unsaved.
 * - **Data** — the search JSON and the recipe list's pages: network first,
 *   the last copy offline (`data-v1`).
 * - **Photos** (images under `/image/` and `/uploads/`): cache first
 *   (`images-v1`, the IMAGE_LIMIT used last); a saved recipe's photo is found
 *   in `saved-v1`. A photo's address is its file's name, so a replaced photo
 *   can keep it: a copy kept under another build is asked for again behind
 *   the answer, once a build, and the next view has the new one.
 *
 * Never handled: `/app-version` (how an open app learns of a new build), RSC
 * fetches (a soft navigation that fails offline makes Next load the page in
 * full, which lands here as a navigation), a `Range` request (an uploaded
 * video: a 206 is never cached), anything cross-origin or not GET.
 *
 * Only a whole 200 answer is kept, and keeping it never fails the answer: a
 * full disk (quota) only means no copy.
 *
 * A new worker waits: the page activates it ("skip-waiting") on "Update ready
 * — Reload", or when the page is hidden.
 */
const BUILD = new URL(self.location.href).searchParams.get("build") || "dev";
/* 67b: the site's baked mode, when it isn't the dark default ("light" or
 * "system"), for the offline page below. */
const MODE = new URL(self.location.href).searchParams.get("mode") || "dark";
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
/**
 * The caches this worker makes, in any version: what activate may delete
 * when it is not in KNOWN. Anything else in Cache Storage is someone else's.
 */
const OWN = /^(?:(?:static|pages|data|images|saved)-v\d+|shell-.+)$/;
const OFFLINE_URL = "/offline";
/** Pages kept at install, and served offline when nothing newer is kept. */
const SHELL_PAGES = [
  "/",
  "/search",
  "/bookmarks",
  "/shopping",
  "/suggest",
  OFFLINE_URL,
];
/** What `/search` and ⌘K read, kept at install so search works offline. */
const SHELL_DATA = [
  "/search/all",
  "/search/ingredients",
  "/search/groups",
  "/search/terms",
  "/search/term-descriptions",
  /* 67b: what /search/ingredients' flattened lines lose (a linked
   * recipe, a choice, fill-ins) and each recipe's servings, for /suggest's
   * "Add all to a list"; small, the lines themselves come from the index. */
  "/suggest/sources",
];
const SHELL_ASSETS = [
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-512.png",
  "/apple-icon.png",
  "/favicon.ico",
  "/icon.svg",
];
/** The shell entries install cannot do without: it fails, and the old worker stays. */
const SHELL_CORE = [...SHELL_PAGES, ...SHELL_DATA];
const PAGE_LIMIT = 100;
const STATIC_LIMIT = 800;
/** Photos are big: the 150 used last (a saved recipe's are kept apart). */
const IMAGE_LIMIT = 150;
/** A saved recipe's record: which build its copy is from, and its photos. */
const SAVED_META = "/__saved__/";
/** On a kept photo: the build it was last checked under. */
const KEPT_BUILD = "x-kept-build";

/* When nothing else is there. Dark, as the site is by default (67b). */
const FALLBACK_DARK = "background:#15120f;color:#ece6dd}a{color:#e87f25}";
const FALLBACK_LIGHT = "background:#faf7f2;color:#221c16}a{color:#9a4a0c}";
const FALLBACK_STYLE =
  MODE === "light"
    ? `body{${FALLBACK_LIGHT}`
    : MODE === "system"
      ? `body{${FALLBACK_DARK}@media (prefers-color-scheme: light){body{${FALLBACK_LIGHT}}`
      : `body{${FALLBACK_DARK}`;
const FALLBACK_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="${MODE === "system" ? "dark light" : MODE === "light" ? "light" : "dark"}"><title>Offline</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:16px/1.5 system-ui,sans-serif}main{max-width:28rem;padding:2rem}${FALLBACK_STYLE}</style></head><body><main><h1>You're offline</h1><p>This page isn't saved on this device. <a href="/bookmarks">Saved recipes</a> · <a href="/">Home</a></p></main></body></html>`;

function isDataPath(pathname) {
  return (
    SHELL_DATA.includes(pathname) ||
    /* 71a: the steps and notes, kept once a search has read them — too
     * large to fetch for everyone at install. */
    pathname === "/search/text" ||
    pathname === "/recipes/head" ||
    /^\/recipes\/page\/[^/]+$/.test(pathname)
  );
}

const IMAGE_EXTENSION = /\.(?:avif|webp|png|jpe?g|gif|svg|ico)$/i;

/**
 * A photo: under `/image/` (the transformed photos) or `/uploads/`, and
 * either asked for as an image or named like one — never an uploaded video,
 * which lives under `/uploads/` too.
 */
function isImagePath(pathname, destination) {
  if (!pathname.startsWith("/image/") && !pathname.startsWith("/uploads/")) {
    return false;
  }
  return destination === "image" || IMAGE_EXTENSION.test(pathname);
}

/** A whole, same-origin 200: the only answer worth a copy. */
function keepable(response) {
  return (
    response &&
    response.status === 200 &&
    response.type === "basic" &&
    !response.redirected
  );
}

/** Put a copy, or don't: a full disk never fails an answer already given. */
async function safePut(cacheName, key, response) {
  try {
    const cache = await caches.open(cacheName);
    await cache.put(key, response);
    return true;
  } catch {
    return false;
  }
}

/** A redirected answer, as one a cache will serve for the asked URL. */
async function unredirected(response) {
  if (!response.redirected) return response;
  return new Response(await response.blob(), {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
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

/**
 * Past `limit`, delete the oldest entries down to 90% of it — never one in
 * `keep` (read only then, as it can be slow). Entries are oldest first in
 * `keys()`; a cache that re-puts on use (`touch`) is thus trimmed by last use.
 */
async function trim(cacheName, limit, keep) {
  try {
    const cache = await caches.open(cacheName);
    const keys = await cache.keys();
    if (keys.length <= limit) return;
    let over = keys.length - Math.floor(limit * 0.9);
    const spared = keep ? await keep() : new Set();
    for (const request of keys) {
      if (over <= 0) break;
      if (spared.has(new URL(request.url).pathname)) continue;
      await cache.delete(request);
      over -= 1;
    }
  } catch {
    /* A trim that fails tries again with the next copy. */
  }
}

/** The pages this worker serves offline: the shell's, the saved, the visited. */
async function keptPages() {
  const pages = [];
  for (const name of [SHELL_CACHE, SAVED_CACHE, PAGES_CACHE]) {
    const cache = await caches.open(name);
    for (const request of await cache.keys()) {
      const path = new URL(request.url).pathname;
      if (path.startsWith(SAVED_META)) continue;
      if (name === SHELL_CACHE && !SHELL_PAGES.includes(path)) continue;
      pages.push([cache, request]);
    }
  }
  return pages;
}

/** Every `/_next/static/` file a kept page names: never trimmed (66d review). */
async function staticsInUse() {
  const used = new Set();
  for (const [cache, request] of await keptPages()) {
    const hit = await cache.match(request);
    if (!hit) continue;
    for (const path of staticUrls(await hit.text())) {
      used.add(new URL(path, self.location.origin).pathname);
    }
  }
  return used;
}

/** The static files `html` names that are not cached yet. */
async function cacheStatics(html) {
  const cache = await caches.open(STATIC_CACHE);
  for (const path of staticUrls(html)) {
    if (await cache.match(path)) continue;
    try {
      const response = await fetch(path);
      if (keepable(response)) await safePut(STATIC_CACHE, path, response);
    } catch {
      /* Offline again: the next visit tries. */
    }
  }
  await trim(STATIC_CACHE, STATIC_LIMIT, staticsInUse);
}

/**
 * The shell, for this build. The pages and the search data must all be
 * kept, or install fails — and the worker before this one, with its shell,
 * stays in charge until the next try. The icons are kept if they come.
 */
async function cacheShell() {
  const cache = await caches.open(SHELL_CACHE);
  const urls = [...SHELL_CORE, ...SHELL_ASSETS];
  const results = await Promise.all(
    urls.map(async (path) => {
      try {
        const fetched = await fetch(path, { cache: "reload" });
        if (fetched.status !== 200 || fetched.type !== "basic") return false;
        const response = await unredirected(fetched);
        if (SHELL_PAGES.includes(path)) {
          await cacheStatics(await response.clone().text());
        }
        await cache.put(path, response);
        return true;
      } catch {
        return false;
      }
    }),
  );
  const missing = SHELL_CORE.filter((_, index) => !results[index]);
  if (missing.length > 0) {
    throw new Error("The shell is incomplete: " + missing.join(", "));
  }
}

async function keepPage(request, response) {
  try {
    const cache = await caches.open(PAGES_CACHE);
    const html = await response.clone().text();
    /* Delete first, so the newest visit is last when trimming. */
    await cache.delete(request);
    await cache.put(request, response);
    await trim(PAGES_CACHE, PAGE_LIMIT);
    await cacheStatics(html);
  } catch {
    /* No copy this time: the page was answered all the same. */
  }
}

/**
 * A kept copy of a page, or null: a saved recipe's first (kept whole, with
 * its photo), then the last visit, then the shell's.
 */
async function keptPage(request) {
  const url = new URL(request.url);
  const exact = new Request(url.origin + url.pathname + url.search);
  for (const name of [SAVED_CACHE, PAGES_CACHE, SHELL_CACHE]) {
    const cache = await caches.open(name);
    const hit =
      (await cache.match(exact, { ignoreVary: true })) ||
      (await cache.match(url.pathname, {
        ignoreSearch: true,
        ignoreVary: true,
      }));
    if (hit) return hit;
  }
  return null;
}

/** A page offline: a kept copy, else `/offline`. */
async function offlinePage(request) {
  const hit = await keptPage(request);
  if (hit) return hit;
  const shell = await caches.open(SHELL_CACHE);
  const offline = await shell.match(OFFLINE_URL, { ignoreVary: true });
  if (offline) return offline;
  return new Response(FALLBACK_HTML, {
    status: 503,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

async function navigate(event) {
  let response;
  try {
    response = await fetch(event.request);
  } catch {
    return offlinePage(event.request);
  }
  if (keepable(response)) {
    event.waitUntil(keepPage(event.request, response.clone()));
  } else if (response.status >= 500) {
    /* The host is failing: a kept copy beats its error page. */
    const hit = await keptPage(event.request).catch(() => null);
    if (hit) return hit;
  }
  return response;
}

/** Move a used entry to the end, so a trim takes the least used first. */
async function touch(cacheName, request, hit) {
  try {
    const cache = await caches.open(cacheName);
    await cache.put(request, hit);
  } catch {
    /* Only the order is lost. */
  }
}

async function cacheFirst(event, cacheName, options = {}) {
  const request = event.request;
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (keepable(response)) {
    const copy = response.clone();
    event.waitUntil(
      (async () => {
        if (await safePut(cacheName, request, copy)) {
          await trim(cacheName, options.limit, options.keep);
        }
      })(),
    );
  }
  return response;
}

/** A photo's copy with this build's stamp (`KEPT_BUILD`). */
async function stamped(response) {
  const headers = new Headers(response.headers);
  headers.set(KEPT_BUILD, BUILD);
  return new Response(await response.blob(), { status: 200, headers });
}

/** Ask for a kept photo again: the new one kept, or a gone one dropped. */
async function renewPhoto(request) {
  try {
    const response = await fetch(request.url, { cache: "no-cache" });
    if (keepable(response)) {
      await safePut(IMAGES_CACHE, request, await stamped(response));
    } else if (response.status === 404 || response.status === 410) {
      await (await caches.open(IMAGES_CACHE)).delete(request);
    }
  } catch {
    /* Offline: the copy stays, and the next view asks. */
  }
}

async function image(event) {
  const request = event.request;
  const saved = await caches.open(SAVED_CACHE);
  /* `keepSaved` renews these, with their page, after a new build. */
  const savedHit = await saved.match(request);
  if (savedHit) return savedHit;
  const hit = await (await caches.open(IMAGES_CACHE)).match(request);
  if (hit) {
    event.waitUntil(
      hit.headers.get(KEPT_BUILD) === BUILD
        ? touch(IMAGES_CACHE, request, hit.clone())
        : renewPhoto(request),
    );
    return hit;
  }
  const response = await fetch(request);
  if (keepable(response)) {
    const copy = response.clone();
    event.waitUntil(
      (async () => {
        if (await safePut(IMAGES_CACHE, request, await stamped(copy))) {
          await trim(IMAGES_CACHE, IMAGE_LIMIT);
        }
      })(),
    );
  }
  return response;
}

async function networkFirstData(event) {
  const request = event.request;
  try {
    const response = await fetch(request);
    if (keepable(response)) {
      event.waitUntil(safePut(DATA_CACHE, request, response.clone()));
    }
    return response;
  } catch (error) {
    const hit =
      (await (await caches.open(DATA_CACHE)).match(request)) ||
      (await (await caches.open(SHELL_CACHE)).match(request));
    if (hit) return hit;
    throw error;
  }
}

async function shellAsset(event) {
  const request = event.request;
  try {
    const response = await fetch(request);
    if (keepable(response)) {
      event.waitUntil(safePut(SHELL_CACHE, request, response.clone()));
    }
    return response;
  } catch (error) {
    const cache = await caches.open(SHELL_CACHE);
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

/** Every saved recipe's record, by slug. */
async function savedMetas(cache) {
  const metas = new Map();
  for (const request of await cache.keys()) {
    const path = new URL(request.url).pathname;
    if (!path.startsWith(SAVED_META)) continue;
    const slug = decodeURIComponent(path.slice(SAVED_META.length));
    metas.set(slug, await readSavedMeta(cache, slug));
  }
  return metas;
}

/** The photos saved recipes other than `slug` still need. */
async function photosOthersNeed(cache, slug) {
  const needed = new Set();
  for (const [other, meta] of await savedMetas(cache)) {
    if (other === slug) continue;
    for (const path of (meta && meta.photos) || []) needed.add(path);
  }
  return needed;
}

/** Drop photos no saved recipe needs any more (a photo two share stays). */
async function dropPhotos(cache, slug, paths) {
  if (paths.length === 0) return;
  const needed = await photosOthersNeed(cache, slug);
  for (const path of paths) {
    if (!needed.has(path)) await cache.delete(path);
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
  if (!keepable(response)) return;
  const html = await response.clone().text();
  try {
    await cache.put(recipePath(slug), response);
    const photos = mainPhotoUrls(html);
    for (const path of photos) {
      /* Kept already, it may still have been replaced by a file of the same
       * name: asked for again, which an unchanged one answers with a 304. */
      const again = (await cache.match(path)) ? { cache: "no-cache" } : {};
      try {
        const photo = await fetch(path, again);
        if (keepable(photo)) await cache.put(path, photo);
      } catch {
        /* Fetched again with the next build or save. */
      }
    }
    /* The photos an older copy named and this one does not. */
    await dropPhotos(
      cache,
      slug,
      ((meta && meta.photos) || []).filter((old) => !photos.includes(old)),
    );
    await cache.put(
      savedMetaKey(slug),
      new Response(JSON.stringify({ build: BUILD, photos }), {
        headers: { "content-type": "application/json" },
      }),
    );
  } catch {
    /* Storage is full: what was kept stays, and the next sync tries again. */
    return;
  }
  await cacheStatics(html);
}

async function dropSaved(cache, slug) {
  const meta = await readSavedMeta(cache, slug);
  await dropPhotos(cache, slug, (meta && meta.photos) || []);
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
      /* Only this worker's own caches, of other builds or versions. */
      for (const name of await caches.keys()) {
        if (OWN.test(name) && !KNOWN.includes(name)) await caches.delete(name);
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
  /* A part of a file (a video seeking): the network's, uncached. */
  if (request.headers.has("range")) return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname === "/app-version") return;
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      cacheFirst(event, STATIC_CACHE, {
        limit: STATIC_LIMIT,
        keep: staticsInUse,
      }),
    );
    return;
  }
  if (request.mode === "navigate") {
    event.respondWith(navigate(event));
    return;
  }
  /* RSC payloads (soft navigations, prefetches) go to the network alone. */
  if (request.headers.get("RSC") || url.searchParams.has("_rsc")) return;
  if (isDataPath(url.pathname)) {
    event.respondWith(networkFirstData(event));
    return;
  }
  if (isImagePath(url.pathname, request.destination)) {
    event.respondWith(image(event));
    return;
  }
  if (
    SHELL_ASSETS.includes(url.pathname) ||
    url.pathname.startsWith("/icons/")
  ) {
    event.respondWith(shellAsset(event));
  }
});
