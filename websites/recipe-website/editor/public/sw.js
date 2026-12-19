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
 *   the fetch fails, never while the editor answers — an error page
 *   included. Only a whole, unredirected 200 is kept, the newest PAGE_LIMIT;
 *   a 404 or 410 drops the copy. A page reached by a soft navigation (a
 *   `<Link>`) is kept too: the page sends "keep" and the worker fetches it.
 *   Pages are kept only under a known owner session (the page names it
 *   each load, "session"): never for a guest or a session never named. Each
 *   copy carries when it was kept (`x-kept-at`) and when that session ends
 *   (`x-kept-until`): past that it is never served (D8: a sign-out
 *   elsewhere can't reach an offline device sooner).
 * - The shell, per build (`shell-<build>`): `/offline`, shown offline for
 *   every page not kept, with its static files. Install fails without it, so
 *   the worker before stays in charge; an older build's shell is deleted
 *   when this worker takes over.
 * - The session (`meta-v1`): when the signed-in session ends, as the page
 *   last said ("session").
 *
 * Never handled (the network's alone): `/api/*`, `/search/*` (r01),
 * `/manifest.webmanifest`, RSC fetches, non-GETs, `Range` requests,
 * anything cross-origin and every other file.
 *
 * A new worker waits: the page activates it ("skip-waiting") on "New version
 * — Reload", or when the page is hidden. When the page's session changes
 * (signed out, in, or as someone else), it sends "purge": every cache here
 * is deleted under `waitUntil` and the page told, then the shell fetched
 * again. Purges and session writes run one at a time, in order. A purge
 * starts a new generation: a copy whose fetch began before it is never put,
 * or is taken back if the purge came between the check and the put.
 */
const BUILD = new URL(self.location.href).searchParams.get("build") || "dev";
importScripts("/sw-routes.js?build=" + encodeURIComponent(BUILD));
const { route, isKeptPage, fallbackIgnoresSearch } = self.swRoutes;
/* 64d: Background Sync for the shopping list's outbox (its own `sync` listener). */
importScripts("/sw-shopping.js?build=" + encodeURIComponent(BUILD));
/* 69n: push notifications — the `push` and `notificationclick` handlers. */
importScripts("/sw-push.js?build=" + encodeURIComponent(BUILD));

const STATIC_CACHE = "static-v1";
const PAGES_CACHE = "pages-v1";
const META_CACHE = "meta-v1";
const SHELL_PREFIX = "shell-";
const SHELL_CACHE = SHELL_PREFIX + BUILD;
const KNOWN = [STATIC_CACHE, PAGES_CACHE, META_CACHE, SHELL_CACHE];
/**
 * The caches this worker makes, in any version: what activate and a purge
 * may delete. Anything else in Cache Storage is someone else's.
 */
const OWN = /^(?:(?:static|pages|meta)-v\d+|shell-.+)$/;
const OFFLINE_URL = "/offline";
const SESSION_KEY = "/__session__";
const PAGE_LIMIT = 60;
const STATIC_LIMIT = 600;
/** "keep" fetches no page whose copy is younger than this (the Pi renders twice otherwise). */
const KEEP_FRESH_MS = 5 * 60 * 1000;
const KEPT_AT = "x-kept-at";
const KEPT_UNTIL = "x-kept-until";

/** Bumped by each purge: a put whose fetch began before it is dropped. */
let generation = 0;
/** Purges and session writes, one at a time and in the order sent. */
let sessionQueue = Promise.resolve();
/** Navigations answered with a kept copy: client id → when it was kept. */
const servedKept = new Map();

/* When nothing else is there: a plain page in the editor's dark colours. */
const FALLBACK_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark light"><title>Offline</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:16px/1.5 system-ui,sans-serif;background:#15120f;color:#ece6dd}a{color:#e87f25}main{max-width:28rem;padding:2rem}</style></head><body><main><h1>You're offline</h1><p>This page isn't kept on this device. <a href="/shopping">Shopping list</a> · <a href="/bookmarks">Saved recipes</a> · <a href="/">Home</a></p></main></body></html>`;

/** A whole, same-origin, unredirected 200. */
function keepable(response) {
  return (
    response &&
    response.status === 200 &&
    response.type === "basic" &&
    !response.redirected
  );
}

/** The page is gone: its copy goes too. */
function gone(response) {
  return response && (response.status === 404 || response.status === 410);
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
async function cacheStatics(html, gen) {
  const cache = await caches.open(STATIC_CACHE);
  for (const path of staticUrls(html)) {
    if (await cache.match(path)) continue;
    try {
      const response = await fetch(path);
      if (gen !== generation) return;
      if (keepable(response)) {
        await cache.put(path, response);
        /* A purge between the check and the put: take it back. */
        if (gen !== generation) await cache.delete(path);
      }
    } catch {
      /* Offline again, or the disk is full: the next visit tries. */
    }
  }
  await trim(STATIC_CACHE, STATIC_LIMIT, staticsInUse);
}

/**
 * The shell: `/offline` and its static files. Throws when it can't; a purge
 * since it began only means the purge's own refresh puts it instead.
 */
async function cacheShell() {
  const gen = generation;
  const response = await fetch(OFFLINE_URL, { cache: "reload" });
  if (!keepable(response)) {
    throw new Error("The offline page did not come: " + response.status);
  }
  if (gen !== generation) return;
  const html = await response.clone().text();
  const cache = await caches.open(SHELL_CACHE);
  await cache.put(OFFLINE_URL, response);
  if (gen !== generation) {
    await cache.delete(OFFLINE_URL);
    return;
  }
  await cacheStatics(html, gen);
}

/**
 * When the session the page last named ends: a time, null (signed out), or
 * undefined (never said, or not readable).
 */
async function sessionUntil() {
  try {
    const hit = await (await caches.open(META_CACHE)).match(SESSION_KEY);
    if (!hit) return undefined;
    const { until } = await hit.json();
    if (until === null) return null;
    return typeof until === "number" && until > 0 ? until : undefined;
  } catch {
    return undefined;
  }
}

async function writeSession(until) {
  const cache = await caches.open(META_CACHE);
  await cache.put(
    SESSION_KEY,
    new Response(JSON.stringify({ until: until ?? null }), {
      headers: { "content-type": "application/json" },
    }),
  );
}

/**
 * Keep a page fetched in generation `gen`, stamped with when it was kept
 * and when its session ends. Only under a known owner session: nothing for
 * a guest or a session never named (D8). Never when a purge came in
 * between.
 */
async function keepPage(url, response, gen) {
  try {
    const now = Date.now();
    const until = await sessionUntil();
    if (typeof until !== "number" || until <= now) return;
    const html = await response.clone().text();
    const headers = new Headers(response.headers);
    /* The body is decoded text now: no encoding or length to repeat. */
    headers.delete("content-encoding");
    headers.delete("content-length");
    headers.set(KEPT_AT, String(now));
    headers.set(KEPT_UNTIL, String(until));
    const copy = new Response(html, {
      status: 200,
      statusText: response.statusText,
      headers,
    });
    if (gen !== generation) return;
    const cache = await caches.open(PAGES_CACHE);
    const key = pageKey(url);
    /* Delete first, so the newest visit is last when trimming. */
    await cache.delete(key);
    await cache.put(key, copy);
    /* A purge between the check and the put: take it back. */
    if (gen !== generation) {
      await cache.delete(key);
      return;
    }
    await trim(PAGES_CACHE, PAGE_LIMIT);
    await cacheStatics(html, gen);
  } catch {
    /* No copy this time: the page was answered all the same. */
  }
}

/** A 404 or 410: the copy goes, with its other searches where they share it. */
async function dropPage(url) {
  try {
    const cache = await caches.open(PAGES_CACHE);
    await cache.delete(
      pageKey(url),
      fallbackIgnoresSearch(url.pathname)
        ? { ignoreSearch: true, ignoreVary: true }
        : { ignoreVary: true },
    );
  } catch {
    /* Nothing kept. */
  }
}

/** The kept request for `url`: its own, else (where allowed) its path's. */
async function keptRequest(cache, url) {
  const exact = await cache.keys(pageKey(url), { ignoreVary: true });
  if (exact.length > 0) return exact[0];
  if (!url.search || !fallbackIgnoresSearch(url.pathname)) return undefined;
  const bare = url.origin + url.pathname;
  const others = await cache.keys(bare, {
    ignoreSearch: true,
    ignoreVary: true,
  });
  return others.find((request) => request.url === bare) || others[0];
}

/**
 * A kept copy still within its session, or null. One past its session (or
 * with none) is never served, and only that request is dropped.
 */
async function keptPage(url) {
  const cache = await caches.open(PAGES_CACHE);
  const request = await keptRequest(cache, url);
  if (!request) return null;
  const hit = await cache.match(request, { ignoreVary: true });
  if (!hit) return null;
  const until = Number(hit.headers.get(KEPT_UNTIL) || 0);
  if (!until || Date.now() > until) {
    await cache.delete(request, { ignoreVary: true });
    return null;
  }
  return hit;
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

/** Remember that `clientId`'s page is a kept copy, for its notice. */
function rememberServed(clientId, hit) {
  if (!clientId) return;
  servedKept.set(clientId, Number(hit.headers.get(KEPT_AT) || 0) || null);
  while (servedKept.size > 50) {
    servedKept.delete(servedKept.keys().next().value);
  }
}

/**
 * A navigation: the network's answer whenever there is one. Only when the
 * fetch itself fails (no network, the editor unreachable) a kept copy of a
 * kept page, else the offline page.
 */
async function navigate(event, kind) {
  const url = new URL(event.request.url);
  const gen = generation;
  let response;
  try {
    response = await fetch(event.request);
  } catch {
    if (kind === "page") {
      const hit = await keptPage(url).catch(() => null);
      if (hit) {
        rememberServed(event.resultingClientId, hit);
        return hit;
      }
    }
    return offlinePage();
  }
  if (kind === "page") {
    if (keepable(response)) {
      event.waitUntil(keepPage(url, response.clone(), gen));
    } else if (gone(response)) {
      event.waitUntil(dropPage(url));
    }
  }
  return response;
}

/** "keep": a kept page reached by a soft navigation, fetched as a page. */
async function keepByUrl(href) {
  let url;
  try {
    url = new URL(href, self.location.origin);
  } catch {
    return;
  }
  if (url.origin !== self.location.origin || !isKeptPage(url.pathname)) return;
  const gen = generation;
  /* Kept a moment ago (the full load that ran first): no second render. */
  try {
    const cache = await caches.open(PAGES_CACHE);
    const recent = await cache.match(pageKey(url), { ignoreVary: true });
    const at = Number((recent && recent.headers.get(KEPT_AT)) || 0);
    if (at && Date.now() - at < KEEP_FRESH_MS) return;
  } catch {
    /* Fetch it then. */
  }
  let response;
  try {
    response = await fetch(url.pathname + url.search, {
      credentials: "same-origin",
      redirect: "manual",
      headers: { accept: "text/html" },
    });
  } catch {
    return; /* Offline: nothing to keep. */
  }
  if (keepable(response)) await keepPage(url, response, gen);
  else if (gone(response)) await dropPage(url);
}

async function cacheFirst(event) {
  const request = event.request;
  const gen = generation;
  const cache = await caches.open(STATIC_CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (keepable(response)) {
    const copy = response.clone();
    event.waitUntil(
      (async () => {
        if (gen !== generation) return;
        try {
          await cache.put(request, copy);
          if (gen !== generation) {
            await cache.delete(request);
            return;
          }
        } catch {
          return; /* The disk is full: no copy. */
        }
        await trim(STATIC_CACHE, STATIC_LIMIT, staticsInUse);
      })(),
    );
  }
  return response;
}

/**
 * "purge": every cache this worker keeps, deleted, and the session the page
 * names now recorded. The page is told then; the shell is fetched again
 * after (as that session sees it), so a slow link never holds the reply.
 */
async function purge(until) {
  generation += 1;
  servedKept.clear();
  for (const name of await caches.keys()) {
    if (OWN.test(name)) await caches.delete(name);
  }
  await writeSession(until);
}

/** Run `task` after every purge and session write sent before it. */
function inTurn(task) {
  const run = sessionQueue.then(task);
  sessionQueue = run.catch(() => undefined);
  return run;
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

/** A session's end from a message: a time, or null signed out. */
function untilOf(data) {
  return typeof data.until === "number" && data.until > 0 ? data.until : null;
}

self.addEventListener("message", (event) => {
  const data = event.data || {};
  const reply = (message) => {
    const port = event.ports && event.ports[0];
    if (port) port.postMessage(message);
  };
  if (data.type === "skip-waiting") {
    event.waitUntil(self.skipWaiting());
  } else if (data.type === "purge") {
    const until = untilOf(data);
    event.waitUntil(
      inTurn(() => purge(until)).then(
        () => {
          reply({ type: "purged" });
          return cacheShell().catch(() => undefined);
        },
        () => reply({ type: "purge-failed" }),
      ),
    );
  } else if (data.type === "session") {
    const until = untilOf(data);
    event.waitUntil(inTurn(() => writeSession(until)).catch(() => undefined));
  } else if (data.type === "keep" && typeof data.url === "string") {
    event.waitUntil(keepByUrl(data.url).catch(() => undefined));
  } else if (data.type === "kept-at") {
    const id = event.source && event.source.id;
    reply({ type: "kept-at", keptAt: (id && servedKept.get(id)) || null });
  } else if (data.type === "build") {
    reply({ type: "build", build: BUILD });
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
