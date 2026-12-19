/*
 * The editor's service worker (epic 64b, built in 69b). Hand-written (D7) so
 * what it keeps is easy to audit. Registered by `src/pwa/ServiceWorker.tsx`
 * as `/sw.js?build=<build stamp>`: each build of the editor is a new script
 * URL, so the browser installs it as an update. Served `no-cache`
 * (`next.config.mjs`).
 *
 * Which requests it answers is `sw-routes.js` (the routing table, tested on
 * its own). What it keeps, and nothing else:
 *
 * - `/_next/static/*` (`static-v1`): content-hashed, so cache first, in one
 *   cache every build shares — a page of the old build still finds its
 *   chunks after an update. Trimmed to STATIC_LIMIT, never a file a kept
 *   page names.
 * - The four pages (`pages-v1`): `/`, `/bookmarks`, `/recipe/<slug>` and
 *   `/shopping`. **Network first, always**: a kept copy is served only when
 *   the network fails, never while the editor answers — an error page
 *   included. Only a whole 200 is kept (a redirect to `/login` never is),
 *   the newest PAGE_LIMIT.
 * - The shell, per build (`shell-<build>`): `/offline`, shown offline for
 *   every page not kept, with its static files. Install fails without it, so
 *   the worker before stays in charge; an older build's shell is deleted
 *   when this worker takes over.
 *
 * Never handled (the network's alone): `/api/*`, `/search/*` (r01),
 * `/manifest.webmanifest`, RSC fetches, non-GETs, `Range` requests,
 * anything cross-origin and every other file.
 *
 * A new worker waits: the page activates it ("skip-waiting") on "New version
 * — Reload", or when the page is hidden. Signing out (or in) deletes these
 * caches from the page, which then asks for the shell again
 * ("refresh-shell").
 */
const BUILD = new URL(self.location.href).searchParams.get("build") || "dev";
importScripts("/sw-routes.js?build=" + encodeURIComponent(BUILD));
const { route, fallbackIgnoresSearch } = self.swRoutes;

const STATIC_CACHE = "static-v1";
const PAGES_CACHE = "pages-v1";
const SHELL_PREFIX = "shell-";
const SHELL_CACHE = SHELL_PREFIX + BUILD;
const KNOWN = [STATIC_CACHE, PAGES_CACHE, SHELL_CACHE];
/**
 * The caches this worker makes, in any version: what activate may delete
 * when it is not in KNOWN. Anything else in Cache Storage is someone else's.
 */
const OWN = /^(?:(?:static|pages)-v\d+|shell-.+)$/;
const OFFLINE_URL = "/offline";
const PAGE_LIMIT = 60;
const STATIC_LIMIT = 600;

/* When nothing else is there: a plain page in the editor's dark colours. */
const FALLBACK_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark light"><title>Offline</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:16px/1.5 system-ui,sans-serif;background:#15120f;color:#ece6dd}a{color:#e87f25}main{max-width:28rem;padding:2rem}</style></head><body><main><h1>You're offline</h1><p>This page isn't kept on this device. <a href="/shopping">Shopping list</a> · <a href="/bookmarks">Saved recipes</a> · <a href="/">Home</a></p></main></body></html>`;

/** A whole, same-origin, unredirected 200 HTML page or file. */
function keepable(response) {
  return (
    response &&
    response.status === 200 &&
    response.type === "basic" &&
    !response.redirected
  );
}

/** The key a page is kept under: its path and search, no headers. */
function pageKey(url) {
  return new Request(url.origin + url.pathname + url.search);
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
 * Past `limit`, delete the oldest entries down to 90% of it — never one in
 * `keep()`. Entries are oldest first in `keys()`.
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

/** Every `/_next/static/` file a kept page (or the shell) names. */
async function staticsInUse() {
  const used = new Set();
  for (const name of [PAGES_CACHE, SHELL_CACHE]) {
    const cache = await caches.open(name);
    for (const request of await cache.keys()) {
      const hit = await cache.match(request);
      if (!hit) continue;
      for (const path of staticUrls(await hit.text())) {
        used.add(new URL(path, self.location.origin).pathname);
      }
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
      if (keepable(response)) await cache.put(path, response);
    } catch {
      /* Offline again, or the disk is full: the next visit tries. */
    }
  }
  await trim(STATIC_CACHE, STATIC_LIMIT, staticsInUse);
}

/** The shell: `/offline` and its static files. Throws when it can't. */
async function cacheShell() {
  const response = await fetch(OFFLINE_URL, { cache: "reload" });
  if (!keepable(response)) {
    throw new Error("The offline page did not come: " + response.status);
  }
  const html = await response.clone().text();
  const cache = await caches.open(SHELL_CACHE);
  await cache.put(OFFLINE_URL, response);
  await cacheStatics(html);
}

async function keepPage(url, response) {
  try {
    const cache = await caches.open(PAGES_CACHE);
    const html = await response.clone().text();
    const key = pageKey(url);
    /* Delete first, so the newest visit is last when trimming. */
    await cache.delete(key);
    await cache.put(key, response);
    await trim(PAGES_CACHE, PAGE_LIMIT);
    await cacheStatics(html);
  } catch {
    /* No copy this time: the page was answered all the same. */
  }
}

/** A kept copy of a page, or null. */
async function keptPage(url) {
  const cache = await caches.open(PAGES_CACHE);
  const exact = await cache.match(pageKey(url), { ignoreVary: true });
  if (exact) return exact;
  if (url.search && fallbackIgnoresSearch(url.pathname)) {
    return (
      (await cache.match(url.origin + url.pathname, {
        ignoreSearch: true,
        ignoreVary: true,
      })) || null
    );
  }
  return null;
}

/** Offline: the offline page, or the plain fallback if even that is gone. */
async function offlinePage() {
  const shell = await caches.open(SHELL_CACHE);
  const offline = await shell.match(OFFLINE_URL, { ignoreVary: true });
  if (offline) return offline;
  return new Response(FALLBACK_HTML, {
    status: 503,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

/**
 * A navigation: the network's answer whenever there is one. Only when the
 * fetch itself fails (no network, the editor unreachable) a kept copy of a
 * kept page, else the offline page.
 */
async function navigate(event, kind) {
  const url = new URL(event.request.url);
  let response;
  try {
    response = await fetch(event.request);
  } catch {
    if (kind === "page") {
      const hit = await keptPage(url).catch(() => null);
      if (hit) return hit;
    }
    return offlinePage();
  }
  if (kind === "page" && keepable(response)) {
    event.waitUntil(keepPage(url, response.clone()));
  }
  return response;
}

async function cacheFirst(event) {
  const request = event.request;
  const cache = await caches.open(STATIC_CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (keepable(response)) {
    const copy = response.clone();
    event.waitUntil(
      (async () => {
        try {
          await cache.put(request, copy);
        } catch {
          return; /* The disk is full: no copy. */
        }
        await trim(STATIC_CACHE, STATIC_LIMIT, staticsInUse);
      })(),
    );
  }
  return response;
}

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
  } else if (data.type === "refresh-shell") {
    /* After the page deleted the caches (signed out or in). */
    event.waitUntil(cacheShell().catch(() => undefined));
  } else if (data.type === "build") {
    if (event.source) event.source.postMessage({ type: "build", build: BUILD });
  }
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const kind = route(
    {
      method: request.method,
      url: request.url,
      mode: request.mode,
      range: request.headers.has("range"),
    },
    self.location.origin,
  );
  if (kind === "static") {
    event.respondWith(cacheFirst(event));
  } else if (kind === "page" || kind === "navigate") {
    event.respondWith(navigate(event, kind));
  }
});
