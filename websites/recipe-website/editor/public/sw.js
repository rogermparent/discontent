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
 * - Saved recipes (`saved-v1`, 64c): each saved recipe's page and photo,
 *   and `/bookmarks`; see "saved recipes" below. A recipe photo
 *   (`/image/uploads/recipe/…`) is the network's, and a saved one only
 *   when the network fails or the page is itself a kept copy.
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
const {
  route,
  isKeptPage,
  fallbackIgnoresSearch,
  photoFamily,
  photoWidth,
  photoCandidates,
  pickPhotos,
  nearestPhoto,
} = self.swRoutes;

const STATIC_CACHE = "static-v1";
const PAGES_CACHE = "pages-v1";
const META_CACHE = "meta-v1";
const SHELL_PREFIX = "shell-";
const SHELL_CACHE = SHELL_PREFIX + BUILD;
const SAVED_CACHE = "saved-v1";
const KNOWN = [STATIC_CACHE, PAGES_CACHE, META_CACHE, SHELL_CACHE, SAVED_CACHE];
/**
 * The caches this worker makes, in any version: what activate and a purge
 * may delete. Anything else in Cache Storage is someone else's.
 */
const OWN = /^(?:(?:static|pages|meta|saved)-v\d+|shell-.+)$/;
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

/** Every `/_next/static/` file a kept page (or the shell, or a saved one) names. */
async function staticsInUse() {
  const used = new Set();
  for (const name of [PAGES_CACHE, SHELL_CACHE, SAVED_CACHE]) {
    const cache = await caches.open(name);
    for (const request of await cache.keys()) {
      const hit = await cache.match(request);
      if (!hit) continue;
      /* A saved recipe's photo or record names nothing. */
      if (!/html/.test(hit.headers.get("content-type") || "")) continue;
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
    /* 64c: a saved page's saved copy is this visit too. */
    if (!url.search) await refreshSaved(url.pathname, html, headers, gen);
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
  /* 64c: a saved copy (with its photo) before a visited one, unless the
   * search has a visited copy of its own (`/recipe/x?scale=2`). */
  const saved = await savedCopy(url).catch(() => null);
  const exact = request && new URL(request.url).search === url.search;
  if (saved && !(url.search && exact)) return saved;
  if (!request) return null;
  const hit = await cache.match(request, { ignoreVary: true });
  if (!hit) return saved;
  const until = Number(hit.headers.get(KEPT_UNTIL) || 0);
  if (!until || Date.now() > until) {
    await cache.delete(request, { ignoreVary: true });
    return saved;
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

// --- 64c (69c): saved recipes ------------------------------------------------
/*
 * The page sends the recipes this browser has saved ("saved", newest saved
 * first: `recipe_bookmarks`) on each load, on each save or unsave, when a
 * worker takes over and when the device comes back online. Each one's page
 * and its photo — the sizes this device uses (`pickPhotos`) — are kept in
 * `saved-v1`, whatever the visited-page limit, and `/bookmarks` with them
 * while anything is saved. A copy is fetched again when it is a day old or
 * from another build, and on any visit (`refreshSaved`). An unsaved
 * recipe's copy is dropped at once; a renamed one's (68b: the same date
 * under a new slug) once the new slug's copy is kept. Only the newest
 * SAVED_LIMIT are kept. Everything here follows the pages' rules: an owner
 * session only, each copy stamped with its end, fenced by the generation,
 * and deleted by a purge.
 */
const SAVED_META = "/__saved__";
const BOOKMARKS_PATH = "/bookmarks";
const SAVED_LIMIT = 100;
const SAVED_FRESH_MS = 24 * 60 * 60 * 1000;

function recipePath(slug) {
  return new URL("/recipe/" + encodeURIComponent(slug), self.location.origin)
    .pathname;
}

function isSavedPath(path) {
  return path === BOOKMARKS_PATH || /^\/recipe\/[^/]+$/.test(path);
}

async function readSavedMeta(cache, path) {
  try {
    const hit = await cache.match(SAVED_META + path);
    return hit ? await hit.json() : null;
  } catch {
    return null;
  }
}

/** Every saved copy's record, by its page's path. */
async function savedMetas(cache) {
  const metas = new Map();
  for (const request of await cache.keys()) {
    const path = new URL(request.url).pathname;
    if (!path.startsWith(SAVED_META + "/")) continue;
    const page = path.slice(SAVED_META.length);
    metas.set(page, await readSavedMeta(cache, page));
  }
  return metas;
}

/** Photos no saved copy names any more (unsaved, or an older photo). */
async function sweepPhotos() {
  const cache = await caches.open(SAVED_CACHE);
  const used = new Set();
  for (const meta of (await savedMetas(cache)).values()) {
    for (const path of (meta && meta.photos) || []) used.add(path);
  }
  for (const request of await cache.keys()) {
    const url = new URL(request.url);
    if (!photoFamily(url.pathname)) continue;
    if (!used.has(url.pathname + url.search)) await cache.delete(request);
  }
}

/**
 * Keep `html` as the saved copy of `path`, with its photo and static files:
 * under a known owner session only, stamped like a kept page. `keptAt`
 * carries a visited copy's own time; `build` "" asks for a fetch online.
 */
async function putSaved(path, html, headers, gen, meta, fields) {
  const now = Date.now();
  const until = await sessionUntil();
  if (typeof until !== "number" || until <= now) return false;
  const copyHeaders = new Headers(headers);
  copyHeaders.delete("content-encoding");
  copyHeaders.delete("content-length");
  copyHeaders.set(KEPT_AT, String(fields.keptAt || now));
  copyHeaders.set(KEPT_UNTIL, String(until));
  const widths = fields.widths || (meta && meta.widths) || [];
  const photos =
    path === BOOKMARKS_PATH ? [] : pickPhotos(photoCandidates(html), widths);
  if (gen !== generation) return false;
  const cache = await caches.open(SAVED_CACHE);
  await cache.put(
    path,
    new Response(html, { status: 200, headers: copyHeaders }),
  );
  for (const photo of photos) {
    if (gen !== generation) break;
    if (await cache.match(photo)) continue;
    try {
      const response = await fetch(photo);
      if (keepable(response)) await cache.put(photo, response);
    } catch {
      /* Offline: the photo comes with the next refresh. */
    }
  }
  const record = {
    build: fields.build === undefined ? BUILD : fields.build,
    at: now,
    photos,
    widths,
    date: fields.date !== undefined ? fields.date : meta && meta.date,
  };
  await cache.put(
    SAVED_META + path,
    new Response(JSON.stringify(record), {
      headers: { "content-type": "application/json" },
    }),
  );
  /* A purge between the check and the puts: take them back. */
  if (gen !== generation) {
    await dropSaved(path);
    return false;
  }
  await cacheStatics(html, gen);
  return true;
}

async function dropSaved(path) {
  const cache = await caches.open(SAVED_CACHE);
  await cache.delete(path);
  await cache.delete(SAVED_META + path);
}

/**
 * Keep saved `path` from the network, unless its copy is fresh (this build,
 * under a day old). Offline with no copy, the visited one stands in until
 * the next sync online. A 404 or 410 drops it. Whether a copy is kept.
 */
async function keepSaved(path, gen, fields) {
  const cache = await caches.open(SAVED_CACHE);
  const meta = await readSavedMeta(cache, path);
  const fresh =
    meta &&
    meta.build === BUILD &&
    Date.now() - meta.at < SAVED_FRESH_MS &&
    (await cache.match(path));
  if (fresh) return true;
  let response;
  try {
    response = await fetch(path, {
      credentials: "same-origin",
      redirect: "manual",
      cache: "no-cache",
      headers: { accept: "text/html" },
    });
  } catch {
    if (meta) return true;
    const visited = await keptPageCopy(path);
    if (!visited) return false;
    return putSaved(path, await visited.text(), visited.headers, gen, null, {
      ...fields,
      build: "",
      keptAt: Number(visited.headers.get(KEPT_AT) || 0),
    });
  }
  if (gone(response)) {
    await dropSaved(path);
    return false;
  }
  if (!keepable(response)) return Boolean(meta);
  const html = await response.text();
  return putSaved(path, html, response.headers, gen, meta, fields);
}

/** The visited copy of `path` (`pages-v1`), if still within its session. */
async function keptPageCopy(path) {
  const cache = await caches.open(PAGES_CACHE);
  const hit = await cache.match(path, { ignoreVary: true });
  const until = Number((hit && hit.headers.get(KEPT_UNTIL)) || 0);
  return hit && until > Date.now() ? hit : null;
}

/**
 * The saved set is `recipes` (`{slug, date}`, newest saved first): drop
 * the rest, keep each of the newest SAVED_LIMIT, one at a time, newest
 * first (so a full disk keeps the newest). Nothing under a guest.
 */
async function syncSaved({ recipes, widths }) {
  const until = await sessionUntil();
  if (typeof until !== "number" || until <= Date.now()) return;
  const gen = generation;
  const wanted = new Map();
  if (recipes.length > 0) wanted.set(BOOKMARKS_PATH, {});
  for (const recipe of recipes.slice(0, SAVED_LIMIT)) {
    wanted.set(recipePath(recipe.slug), recipe);
  }
  const cache = await caches.open(SAVED_CACHE);
  const metas = await savedMetas(cache);
  /* A rename followed (68b): the old copy goes once the new one is kept. */
  const held = [];
  for (const [path, meta] of metas) {
    if (wanted.has(path)) continue;
    const date = meta && meta.date;
    const renamed =
      typeof date === "number" &&
      [...wanted].find(([to, entry]) => entry.date === date && !metas.has(to));
    if (renamed) held.push([path, renamed[0]]);
    else await dropSaved(path);
  }
  for (const [path, entry] of wanted) {
    if (gen !== generation) return;
    await keepSaved(path, gen, { widths, date: entry.date });
  }
  for (const [from, to] of held) {
    if (await (await caches.open(SAVED_CACHE)).match(to)) await dropSaved(from);
  }
  await sweepPhotos();
}

/** A visit to a saved page refreshes its saved copy (`keepPage`). */
async function refreshSaved(path, html, headers, gen) {
  const cache = await caches.open(SAVED_CACHE);
  const meta = await readSavedMeta(cache, path);
  if (!meta) return;
  if (await putSaved(path, html, headers, gen, meta, {})) await sweepPhotos();
}

/** Offline: the saved copy of `url`'s page, if within its session. */
async function savedCopy(url) {
  if (!isSavedPath(url.pathname)) return null;
  const cache = await caches.open(SAVED_CACHE);
  const hit = await cache.match(url.pathname, { ignoreVary: true });
  const until = Number((hit && hit.headers.get(KEPT_UNTIL)) || 0);
  /* Past its session: never served; the next sync online fetches it. */
  return hit && until > Date.now() ? hit : null;
}

/** The slugs whose saved copy would be served now ("saved-list"). */
async function savedSlugs() {
  const cache = await caches.open(SAVED_CACHE);
  const slugs = [];
  for (const path of (await savedMetas(cache)).keys()) {
    if (!path.startsWith("/recipe/")) continue;
    const url = new URL(path, self.location.origin);
    if (await savedCopy(url)) {
      slugs.push(decodeURIComponent(path.slice("/recipe/".length)));
    }
  }
  return slugs;
}

/** A saved photo for `url`: that size, else the nearest kept one. */
async function savedPhoto(url) {
  const cache = await caches.open(SAVED_CACHE);
  const exact = await cache.match(url.pathname + url.search, {
    ignoreVary: true,
  });
  if (exact) return exact;
  const family = photoFamily(url.pathname);
  const paths = (await cache.keys())
    .map((request) => new URL(request.url))
    .filter((kept) => kept.pathname.startsWith(family))
    .map((kept) => kept.pathname + kept.search);
  const pick = nearestPhoto(paths, photoWidth(url.pathname));
  return pick ? (await cache.match(pick)) || null : null;
}

/**
 * A recipe photo: the network's, but a saved one when the network fails —
 * and at once on a page that is itself a kept copy (no wait on a network
 * that is not there).
 */
async function photo(event) {
  const url = new URL(event.request.url);
  if (event.clientId && servedKept.has(event.clientId)) {
    const hit = await savedPhoto(url).catch(() => null);
    if (hit) return hit;
  }
  try {
    return await fetch(event.request);
  } catch (error) {
    const hit = await savedPhoto(url).catch(() => null);
    if (hit) return hit;
    throw error;
  }
}

/* One sync at a time; a newer saved set replaces one still waiting. */
let savedNext = null;
let savedRun = null;
function queueSaved(request) {
  savedNext = request;
  if (!savedRun) {
    savedRun = (async () => {
      try {
        while (savedNext) {
          const next = savedNext;
          savedNext = null;
          /* After every session word and purge sent before it. */
          await sessionQueue;
          await syncSaved(next).catch(() => undefined);
        }
      } finally {
        savedRun = null;
      }
    })();
  }
  return savedRun;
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
  } else if (data.type === "saved" && Array.isArray(data.recipes)) {
    /* 64c: the recipes this browser has saved, newest saved first. */
    const recipes = data.recipes.flatMap((recipe) =>
      recipe &&
      typeof recipe.slug === "string" &&
      recipe.slug &&
      !recipe.slug.includes("/")
        ? [
            {
              slug: recipe.slug,
              date: typeof recipe.date === "number" ? recipe.date : undefined,
            },
          ]
        : [],
    );
    const widths = (Array.isArray(data.widths) ? data.widths : []).filter(
      (width) => typeof width === "number",
    );
    event.waitUntil(
      queueSaved({ recipes, widths }).then(() => reply({ type: "saved-done" })),
    );
  } else if (data.type === "saved-list") {
    event.waitUntil(
      savedSlugs().then(
        (slugs) => reply({ type: "saved-list", slugs }),
        () => reply({ type: "saved-list", slugs: [] }),
      ),
    );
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
  } else if (kind === "photo") {
    event.respondWith(photo(event));
  }
});
