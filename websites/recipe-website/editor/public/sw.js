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
 * - The five pages (`pages-v1`): `/`, `/bookmarks`, `/recipe/<slug>`,
 *   `/shopping` and `/search` (71a: one copy for every `?q=`). **Network first, always**: a kept copy is served only when
 *   the fetch fails, never while the editor answers — an error page
 *   included. Only a whole, unredirected 200 is kept, the newest PAGE_LIMIT;
 *   a 404 or 410 drops the copy. A page reached by a soft navigation (a
 *   `<Link>`) is kept too: the page sends "keep" and the worker fetches it.
 *   Pages are kept only under a known owner session (the page names it
 *   each load, "session"): never for a guest or a session never named. Each
 *   copy carries when it was kept (`x-kept-at`) and when that session ends
 *   (`x-kept-until`): past that it is never served (D8: a sign-out
 *   elsewhere can't reach an offline device sooner).
 *   An editor that says nothing at all for SLOW_MS counts as a failed fetch.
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
 * - Search (`search-v1`, 71a): the documents `/search` and ⌘K read, so both
 *   work offline; see "search" below. Network first, always: a kept one is
 *   served only when the fetch fails (r01).
 * - The library (`library-v1`, 72a, `sw-away.js`): every recipe and plan as
 *   one document. With the editor out of reach, a recipe, plan, tag, holiday
 *   or list with no kept page is drawn from it by `/away`, which the shell
 *   keeps beside `/offline`. The public site's copy stands in when newer.
 *   Beside it, what only the owner sees (`/library/mine`), for the pages made
 *   from that.
 *
 * - Plans taken along (`taken-v1`, `sw-taken.js`, `docs/taken-plans.md`): a
 *   photo of each recipe in a plan the owner asked to take, which stands in
 *   wherever a saved recipe's does.
 *
 * All of it is brought up to date about once a day with the app closed, where
 * the browser offers that (`sw-refresh.js`, `docs/overnight.md`).
 *
 * What is done meanwhile is kept outside these caches, in IndexedDB
 * (`sw-outbox.js`, `docs/away-changes.md`): a purge leaves it for its owner.
 *
 * "Out of reach" is `sw-away.js`'s to say: a failed fetch, or silence to the
 * smallest question too. An RSC fetch (a soft navigation) is the network's,
 * answered with an error at once while the editor is out of reach, so Next
 * loads the page in full instead of waiting on it.
 *
 * Never handled (the network's alone): `/api/*`, `/search/version` (r01),
 * `/manifest.webmanifest`, non-GETs, `Range` requests, anything
 * cross-origin and every other file.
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
  isAwayPage,
  needsLibrary,
  SHARE_PATH,
  OUTBOX_PATH,
  recipeSlug,
  keptSearch,
  SEARCH_DOCUMENTS,
  fallbackIgnoresSearch,
  photoFamily,
  photoWidth,
  photoCandidates,
  pickPhotos,
  nearestPhoto,
} = self.swRoutes;
/* 64d: Background Sync for the shopping list's outbox (its own `sync` listener). */
importScripts("/sw-shopping.js?build=" + encodeURIComponent(BUILD));
/* 69n: push notifications — the `push` and `notificationclick` handlers. */
importScripts("/sw-push.js?build=" + encodeURIComponent(BUILD));
/* 72a: the editor out of reach, the library and the public site. */
importScripts("/sw-away.js?build=" + encodeURIComponent(BUILD));
const { LIBRARY_CACHE, pageVersion } = self.swAway;
/* What is done while the editor is out of reach, and its Background Sync. */
importScripts("/sw-outbox.js?build=" + encodeURIComponent(BUILD));
/* Plans taken along, and what this device keeps. */
importScripts("/sw-taken.js?build=" + encodeURIComponent(BUILD));
const { TAKEN_CACHE } = self.swTaken;
/* What other apps share in: a link goes on, photos wait for the import. */
importScripts("/sw-share.js?build=" + encodeURIComponent(BUILD));
/* The copies brought up to date with the app closed. */
importScripts("/sw-refresh.js?build=" + encodeURIComponent(BUILD));

const STATIC_CACHE = "static-v1";
const PAGES_CACHE = "pages-v1";
const META_CACHE = "meta-v1";
const SHELL_PREFIX = "shell-";
const SHELL_CACHE = SHELL_PREFIX + BUILD;
const SAVED_CACHE = "saved-v1";
const SEARCH_CACHE = "search-v1";
const KNOWN = [
  STATIC_CACHE,
  PAGES_CACHE,
  META_CACHE,
  SHELL_CACHE,
  SAVED_CACHE,
  SEARCH_CACHE,
  LIBRARY_CACHE,
  TAKEN_CACHE,
];
/**
 * The caches this worker makes, in any version: what activate and a purge
 * may delete. Anything else in Cache Storage is someone else's.
 */
const OWN =
  /^(?:(?:static|pages|meta|saved|search|library|taken)-v\d+|shell-.+)$/;
const OFFLINE_URL = "/offline";
/** 72a: the page that draws the others from the library. */
const AWAY_URL = "/away";
const SESSION_KEY = "/__session__";
const PAGE_LIMIT = 60;
const STATIC_LIMIT = 600;
/** "keep" fetches no page whose copy is younger than this (the Pi renders twice otherwise). */
const KEEP_FRESH_MS = 5 * 60 * 1000;
/** An editor that is there but slow: after this, a kept page's copy is shown. */
const SLOW_MS = 4_000;
/** The same for any other page (and a Reload): then the offline page. */
const UNREACHABLE_MS = 30_000;
const KEPT_AT = "x-kept-at";
const KEPT_UNTIL = "x-kept-until";

/** Bumped by each purge: a put whose fetch began before it is dropped. */
let generation = 0;
/** Purges and session writes, one at a time and in the order sent. */
let sessionQueue = Promise.resolve();
/** Navigations answered with a kept copy: client id → when it was kept. */
const servedKept = new Map();

/** 72a: whether the editor is there, and what there is when it isn't. */
const away = self.swAway.create({
  metaCache: META_CACHE,
  searchCache: SEARCH_CACHE,
  origin: self.location.origin,
  keptAt: KEPT_AT,
  keptUntil: KEPT_UNTIL,
  versionHeader: "x-content-version",
  searchDocuments: SEARCH_DOCUMENTS,
  sessionUntil,
  within,
  stampOf,
  keptDocument,
  fetchWithin,
  currentGeneration: () => generation,
  connection: () => self.navigator && self.navigator.connection,
  tellPages,
});

async function tellPages(message) {
  const pages = await self.clients.matchAll({ includeUncontrolled: true });
  for (const page of pages) page.postMessage(message);
}

/** The plans taken along. */
const taken = self.swTaken.create({
  sessionUntil,
  fetchWithin,
  keepable,
  currentGeneration: () => generation,
  tellPages,
  photoWidth,
  nearestPhoto,
  keepPageOf: (path, freshMs) => keepByUrl(path, freshMs),
  keptPageAt: (path) => keptPage(new URL(path, self.location.origin)),
  hasShell: async () =>
    Boolean(
      await (
        await caches.open(SHELL_CACHE)
      ).match(AWAY_URL, { ignoreVary: true }),
    ),
  libraryAsOf: away.keptAsOf,
});

/* When nothing else is there: a plain page in the editor's dark colours. */
const FALLBACK_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark light"><title>Offline</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:16px/1.5 system-ui,sans-serif;background:#15120f;color:#ece6dd}a{color:#e87f25}main{max-width:28rem;padding:2rem}</style></head><body><main><h1>You're offline</h1><p>This page isn't kept on this device. <a href="/shopping">Shopping list</a> · <a href="/bookmarks">Saved recipes</a> · <a href="/search">Search</a> · <a href="/">Home</a></p></main></body></html>`;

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

/** The key a page is kept under: its path and search (`keptSearch`), no headers. */
function pageKey(url) {
  return new Request(url.origin + url.pathname + keptSearch(url));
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
 * The shell: `/offline`, `/away` (72a) and their static files. Throws when it
 * can't; a purge since it began only means the purge's own refresh puts it
 * instead.
 */
async function cacheShell() {
  const gen = generation;
  for (const path of [OFFLINE_URL, AWAY_URL]) {
    const response = await fetch(path, { cache: "reload" });
    if (!keepable(response)) {
      throw new Error(`The page ${path} did not come: ${response.status}`);
    }
    if (gen !== generation) return;
    const html = await response.clone().text();
    const cache = await caches.open(SHELL_CACHE);
    await cache.put(path, response);
    if (gen !== generation) {
      await cache.delete(path);
      return;
    }
    await cacheStatics(html, gen);
  }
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
    /* 72a: which version of the recipe this is, to compare with the library's. */
    headers.set("x-recipe-version", pageVersion(html));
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
    await trim(PAGES_CACHE, PAGE_LIMIT, taken.spared);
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

/** How a navigation's fetch stands after `ms`: `{response}`, `{failed}` or `{late}`. */
function answerWithin(answered, ms) {
  let timer;
  const late = new Promise((resolve) => {
    timer = setTimeout(() => resolve({ late: true }), ms);
  });
  return Promise.race([
    answered.then(
      (response) => ({ response }),
      () => ({ failed: true }),
    ),
    late,
  ]).finally(() => clearTimeout(timer));
}

/** A person pressed Reload: they asked for the editor's page, not the copy. */
function isReload(request) {
  return request.cache === "reload" || request.cache === "no-cache";
}

/**
 * The page for `url` with the editor out of reach: its kept copy, unless the
 * library has a newer version of the recipe; else `/away`, which draws it from
 * the library (72a); null when there is neither.
 */
async function standIn(event, url, kind) {
  const kept = kind === "page" ? await keptPage(url).catch(() => null) : null;
  const drawn =
    isAwayPage(url.pathname) &&
    (!needsLibrary(url.pathname) || (await away.canDraw()))
      ? await (
          await caches.open(SHELL_CACHE)
        ).match(AWAY_URL, {
          ignoreVary: true,
        })
      : undefined;
  if (kept) {
    const slug = recipeSlug(url.pathname);
    if (!drawn || !slug || !(await away.isOutdated(slug, kept))) {
      rememberServed(event.resultingClientId, kept);
      return kept;
    }
  }
  return drawn || null;
}

/**
 * A link shared into the app while the editor can't take it: written down, and
 * the page that lists what waits opened in its place. Null when it held
 * nothing, or this browser can't keep it.
 */
async function keepShare(url) {
  const id = await self.swOutbox.keepShare(url.searchParams).catch(() => null);
  return id ? Response.redirect(self.location.origin + OUTBOX_PATH, 303) : null;
}

/**
 * A navigation: the network's answer whenever there is one in time. When the
 * editor is out of reach (`away.stand`: the fetch failed, or neither it nor
 * the smallest question was answered; away from home a phone network drops
 * what is sent to the editor's private address), what this device has for the
 * page (`standIn`), else the offline page. An editor that is there but slow
 * is waited for: a kept copy after SLOW_MS, the offline page after
 * UNREACHABLE_MS. A page that has begun to answer is never cut off, and an
 * answer that comes late still renews the kept copy.
 */
async function navigate(event, kind) {
  const url = new URL(event.request.url);
  const gen = generation;
  const answered = fetch(event.request).then((response) => {
    /* A proxy up without the editor: a share is not left at its error page. */
    if (url.pathname === SHARE_PATH && response.status >= 500) {
      throw new TypeError("The editor is not there to take the share");
    }
    if (kind === "page") {
      if (keepable(response)) {
        event.waitUntil(keepPage(url, response.clone(), gen));
      } else if (gone(response)) {
        event.waitUntil(dropPage(url));
      }
    }
    return response;
  });
  event.waitUntil(answered.catch(() => {}));
  const reload = isReload(event.request);
  const started = Date.now();
  const left = (ms) => Math.max(0, ms - (Date.now() - started));
  let answer = await away.stand(answered, { reload });
  if (answer.response) return answer.response;
  if (answer.failed) event.waitUntil(away.failed());
  if (answer.slow && kind === "page" && !reload) {
    answer = await answerWithin(answered, left(SLOW_MS));
    if (answer.response) return answer.response;
    const hit = await keptPage(url).catch(() => null);
    if (hit) {
      rememberServed(event.resultingClientId, hit);
      return hit;
    }
  }
  if (answer.slow || answer.late) {
    answer = await answerWithin(answered, left(UNREACHABLE_MS));
    if (answer.response) return answer.response;
  }
  const kept = url.pathname === SHARE_PATH ? await keepShare(url) : null;
  return (
    kept || (await standIn(event, url, kind).catch(() => null)) || offlinePage()
  );
}

/**
 * 72a: a soft navigation (an RSC fetch) is the network's. While the editor is
 * out of reach it is an error at once, and one the editor leaves unanswered
 * is an error as soon as that is known: Next then loads the page in full,
 * which `navigate` answers. A slow editor is waited for.
 */
async function softNavigation(event) {
  if (await away.isAway()) return Response.error();
  const answered = fetch(event.request);
  event.waitUntil(answered.catch(() => {}));
  const answer = await away.stand(answered);
  if (answer.response) return answer.response;
  if (answer.gone) return Response.error();
  if (answer.failed && !event.request.signal.aborted) {
    event.waitUntil(away.failed());
  }
  return answered;
}

/**
 * "keep": a kept page reached by a soft navigation, fetched as a page, unless
 * its copy is younger than `freshMs`. "gone" when there is no such page.
 */
async function keepByUrl(href, freshMs = KEEP_FRESH_MS) {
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
    if (at && Date.now() - at < freshMs) return;
  } catch {
    /* Fetch it then. */
  }
  let response;
  try {
    response = await fetch(url.pathname + keptSearch(url), {
      credentials: "same-origin",
      redirect: "manual",
      headers: { accept: "text/html" },
    });
  } catch {
    return; /* Offline: nothing to keep. */
  }
  if (keepable(response)) await keepPage(url, response, gen);
  else if (gone(response)) {
    await dropPage(url);
    return "gone";
  }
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
 * The page sends the recipes this browser has saved ("saved": `{slug, date,
 * dateShared}`, newest saved first) on each load, on each save or unsave,
 * when the worker hears the session and when the device comes back online.
 * Each one's page and its photo (the size this device shows upright,
 * `pickPhotos`) are kept in `saved-v1`, whatever the visited-page limit,
 * and `/bookmarks` with them while anything is saved. Only the newest
 * SAVED_LIMIT are kept.
 *
 * - Every write here runs in one queue (`savedTask`): a sync, a visit's
 *   refresh. A newer saved set supersedes the run in progress (its fetches
 *   are aborted, it puts nothing more) and runs next, so an unsave never
 *   waits on a stalled fetch.
 * - Background fetches give up after FETCH_TIMEOUT_MS (an unreachable LAN
 *   address hangs until TCP gives up), and a sync stops fetching at the
 *   first that fails: the rest wait for the next sync. At most
 *   SAVED_FETCHES pages are fetched per sync.
 * - A copy is fetched again when it is a day old (give or take, so they
 *   don't all go at once) or from another build; then its photos are
 *   revalidated too. A visit refreshes it (`refreshSaved`). A 404 drops it.
 * - An unsaved recipe's copy is dropped at once. A followed rename (68b: a
 *   new slug with the old one's date, which no other recipe shares) moves
 *   the copy to the new slug, to be fetched again when reachable.
 * - Everything follows the pages' rules: an owner session only; pages and
 *   photos stamped with the session's end; every put fenced by the
 *   generation; deleted by a purge. A record (with its photo list) is
 *   written before its photos are fetched, and a photo goes when no record
 *   names it (`sweepPhotos`).
 */
const SAVED_META = "/__saved__";
const BOOKMARKS_PATH = "/bookmarks";
const SAVED_LIMIT = 100;
const SAVED_FRESH_MS = 24 * 60 * 60 * 1000;
/** Up to a tenth of a day earlier: refreshes spread out. */
const SAVED_JITTER_MS = SAVED_FRESH_MS / 10;
/** Pages fetched per sync at most; the rest wait for the next sync. */
const SAVED_FETCHES = 20;
/** A background fetch that has not finished by then has failed. */
const FETCH_TIMEOUT_MS = 15 * 1000;
/** Slugs as the editor makes them. */
const SLUG = /^[a-z0-9][a-z0-9-]*$/;

/** Bumped by each saved set: a run of an older one stops. */
let savedEpoch = 0;
/** Aborts the fetches of the saved task running now. */
let savedAbort = null;
let savedChain = Promise.resolve();

/** Run `task` after every saved-recipe task before it. */
function savedTask(task) {
  const run = savedChain.then(task);
  savedChain = run.catch(() => undefined);
  return run;
}

/**
 * A task's run: its epoch, its abort signal, what it has fetched. How old a
 * copy it asks about again, and how many at most, are a page load's unless
 * said (overnight there is nobody to keep waiting).
 */
function startRun({ freshMs = SAVED_FRESH_MS, most = SAVED_FETCHES } = {}) {
  const controller = new AbortController();
  savedAbort = controller;
  return {
    epoch: savedEpoch,
    signal: controller.signal,
    fetches: 0,
    unreachable: false,
    freshMs,
    most,
  };
}

/** Whether `run` must stop: a purge, or a newer saved set. */
function stale(run, gen) {
  return gen !== generation || run.epoch !== savedEpoch;
}

/**
 * `fetch`, then `read` the response, given up together after
 * `ms` or when `signal` aborts (both throw).
 */
async function fetchWithin(input, init, signal, read, ms = FETCH_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  const onAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener("abort", onAbort);
  }
  try {
    const response = await fetch(input, {
      ...init,
      signal: controller.signal,
    });
    return { response, body: await read(response) };
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener("abort", onAbort);
  }
}

function recipePath(slug) {
  return new URL("/recipe/" + encodeURIComponent(slug), self.location.origin)
    .pathname;
}

function isSavedPath(path) {
  return path === BOOKMARKS_PATH || /^\/recipe\/[^/]+$/.test(path);
}

function within(hit) {
  const until = Number((hit && hit.headers.get(KEPT_UNTIL)) || 0);
  return hit && until > Date.now() ? hit : null;
}

async function readSavedMeta(cache, path) {
  try {
    const hit = await cache.match(SAVED_META + path);
    return hit ? await hit.json() : null;
  } catch {
    return null;
  }
}

function writeSavedMeta(cache, path, record) {
  return cache.put(
    SAVED_META + path,
    new Response(JSON.stringify(record), {
      headers: { "content-type": "application/json" },
    }),
  );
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

/** A saved copy's page and record go; its photos too, unless `sweep: false`. */
async function dropSaved(path, { sweep = true } = {}) {
  const cache = await caches.open(SAVED_CACHE);
  await cache.delete(path);
  await cache.delete(SAVED_META + path);
  if (sweep) await sweepPhotos();
}

/** A photo kept as a page is: stamped with the session's end. */
function stampedPhoto(body, headers, until) {
  const stamped = new Headers(headers);
  stamped.delete("content-encoding");
  stamped.delete("content-length");
  stamped.set(KEPT_UNTIL, String(until));
  return new Response(body, { status: 200, headers: stamped });
}

/**
 * Keep `photos`: those not kept yet; with `revalidate` (a refresh), the
 * kept ones asked again by their validators, so a photo replaced under
 * the same name comes again. A kept photo is stamped with `until`. False
 * when the network failed: the run stops fetching.
 */
async function keepPhotos(cache, photos, until, gen, run, revalidate) {
  for (const path of photos) {
    if (stale(run, gen)) return true;
    const had = await cache.match(path);
    if (had && !revalidate) {
      if (Number(had.headers.get(KEPT_UNTIL)) !== until) {
        await cache.put(
          path,
          stampedPhoto(await had.blob(), had.headers, until),
        );
      }
      continue;
    }
    const headers = {};
    if (had && had.headers.get("etag")) {
      headers["if-none-match"] = had.headers.get("etag");
    }
    if (had && had.headers.get("last-modified")) {
      headers["if-modified-since"] = had.headers.get("last-modified");
    }
    let got;
    try {
      got = await fetchWithin(
        path,
        { cache: "no-cache", headers },
        run.signal,
        (response) => (keepable(response) ? response.blob() : null),
      );
    } catch {
      return false;
    }
    if (stale(run, gen)) return true;
    const { response, body } = got;
    if (had && response.status === 304) {
      await cache.put(path, stampedPhoto(await had.blob(), had.headers, until));
    } else if (body) {
      await cache.put(path, stampedPhoto(body, response.headers, until));
    } else {
      continue;
    }
    /* A purge between the check and the put: take it back. */
    if (gen !== generation) {
      await cache.delete(path);
      return true;
    }
  }
  return true;
}

/**
 * Keep `html` as the saved copy of `path`: the page, then its record (with
 * the photo list, so no sweep takes them), then the photos (unless the run
 * can't reach the editor) and static files. Under a known owner session
 * only; nothing once the run is stale; with `mustExist` (a visit's
 * refresh), nothing once the recipe is unsaved. `keptAt` carries a visited
 * copy's own time; `build` "" asks for a fetch when reachable.
 */
async function putSaved(path, html, headers, gen, meta, fields, run) {
  const now = Date.now();
  const until = await sessionUntil();
  if (typeof until !== "number" || until <= now) return;
  const copyHeaders = new Headers(headers);
  copyHeaders.delete("content-encoding");
  copyHeaders.delete("content-length");
  copyHeaders.set(KEPT_AT, String(fields.keptAt || now));
  copyHeaders.set(KEPT_UNTIL, String(until));
  copyHeaders.set("x-recipe-version", pageVersion(html));
  const widths = fields.widths || (meta && meta.widths) || [];
  const photos =
    path === BOOKMARKS_PATH ? [] : pickPhotos(photoCandidates(html), widths);
  const record = {
    build: fields.build === undefined ? BUILD : fields.build,
    at: now - Math.floor(Math.random() * SAVED_JITTER_MS),
    photos,
    widths,
    date: fields.date !== undefined ? fields.date : meta && meta.date,
  };
  const cache = await caches.open(SAVED_CACHE);
  if (stale(run, gen)) return;
  if (fields.mustExist && !(await readSavedMeta(cache, path))) return;
  await cache.put(
    path,
    new Response(html, { status: 200, headers: copyHeaders }),
  );
  await writeSavedMeta(cache, path, record);
  /* A purge between the check and the puts: take them back. */
  if (gen !== generation) {
    await dropSaved(path);
    return;
  }
  if (!run.unreachable) {
    const reached = await keepPhotos(
      cache,
      photos,
      until,
      gen,
      run,
      Boolean(fields.revalidate),
    );
    if (!reached) run.unreachable = true;
  }
  if (gen !== generation) {
    await dropSaved(path);
    return;
  }
  /* The photos an older copy named and this one does not. */
  await sweepPhotos();
  if (!run.unreachable) await cacheStatics(html, gen);
}

/** The visited copy of `path` (`pages-v1`), if still within its session. */
async function keptPageCopy(path) {
  const cache = await caches.open(PAGES_CACHE);
  return within(await cache.match(path, { ignoreVary: true }));
}

/** Saved with no copy and the editor out of reach: the visited copy. */
async function adoptVisited(path, gen, fields, run) {
  const visited = await keptPageCopy(path);
  if (!visited) return;
  await putSaved(
    path,
    await visited.text(),
    visited.headers,
    gen,
    null,
    {
      ...fields,
      build: "",
      keptAt: Number(visited.headers.get(KEPT_AT) || 0),
    },
    { ...run, unreachable: true },
  );
}

/**
 * Keep saved `path`: nothing when its copy is fresh (this build, under a
 * day old; a photo a failed fetch missed is fetched then); otherwise its
 * page from the network — unless the run can't reach the editor or has
 * fetched its share, when only a visited copy can stand in.
 */
async function keepSaved(path, gen, fields, run) {
  const cache = await caches.open(SAVED_CACHE);
  const meta = await readSavedMeta(cache, path);
  const page = await cache.match(path);
  const fetchable = !run.unreachable && run.fetches < run.most;
  if (
    meta &&
    page &&
    meta.build === BUILD &&
    Date.now() - meta.at < run.freshMs
  ) {
    const missing = [];
    for (const photo of meta.photos || []) {
      if (!(await cache.match(photo))) missing.push(photo);
    }
    if (missing.length > 0 && fetchable) {
      const until = await sessionUntil();
      if (typeof until !== "number") return;
      run.fetches += 1;
      if (!(await keepPhotos(cache, missing, until, gen, run, false))) {
        run.unreachable = true;
      }
    }
    return;
  }
  if (!fetchable) {
    if (!page) await adoptVisited(path, gen, fields, run);
    return;
  }
  run.fetches += 1;
  let got;
  try {
    got = await fetchWithin(
      path,
      {
        credentials: "same-origin",
        redirect: "manual",
        cache: "no-cache",
        headers: { accept: "text/html" },
      },
      run.signal,
      (response) => (keepable(response) ? response.text() : null),
    );
  } catch {
    /* Unreachable (or superseded): the rest wait for the next sync. */
    run.unreachable = true;
    if (!page && !stale(run, gen)) await adoptVisited(path, gen, fields, run);
    return;
  }
  if (stale(run, gen)) return;
  if (gone(got.response)) {
    await dropSaved(path);
    return;
  }
  if (got.body === null) return;
  await putSaved(
    path,
    got.body,
    got.response.headers,
    gen,
    meta,
    { ...fields, revalidate: Boolean(meta) },
    run,
  );
}

/**
 * A rename followed (68b): the wanted path this old copy's recipe now has
 * — its date, saved with a date no other recipe had (`dateShared: false`),
 * no copy there yet.
 */
function renamedTo(meta, wanted, metas) {
  const date = meta && meta.date;
  if (typeof date !== "number") return null;
  for (const [to, entry] of wanted) {
    if (entry.date === date && entry.dateShared === false && !metas.has(to)) {
      return to;
    }
  }
  return null;
}

/** Move a copy to its recipe's new path; fetched there when reachable. */
async function moveSaved(cache, from, to, meta) {
  const page = await cache.match(from);
  if (page) {
    await cache.put(to, page);
    await writeSavedMeta(cache, to, { ...meta, build: "" });
  }
  await dropSaved(from, { sweep: false });
}

/**
 * The saved set is `recipes` (newest saved first): drop or move the rest,
 * then keep the newest SAVED_LIMIT, one at a time, newest first (so a full
 * disk keeps the newest). Nothing under a guest.
 */
async function syncSaved({ recipes, widths }, run) {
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
  for (const [path, meta] of metas) {
    if (wanted.has(path)) continue;
    if (stale(run, gen)) return;
    const to = renamedTo(meta, wanted, metas);
    if (to) {
      await moveSaved(cache, path, to, meta);
      metas.set(to, meta);
    } else {
      await dropSaved(path, { sweep: false });
    }
  }
  await sweepPhotos();
  for (const [path, entry] of wanted) {
    if (stale(run, gen)) return;
    await keepSaved(path, gen, { widths, date: entry.date }, run);
  }
}

/** A visit to a saved page refreshes its saved copy (`keepPage`). */
function refreshSaved(path, html, headers, gen) {
  return savedTask(async () => {
    const cache = await caches.open(SAVED_CACHE);
    const meta = await readSavedMeta(cache, path);
    if (!meta) return;
    await putSaved(
      path,
      html,
      headers,
      gen,
      meta,
      { mustExist: true },
      startRun(),
    );
  }).catch(() => undefined);
}

/** Offline: the saved copy of `url`'s page, if within its session. */
async function savedCopy(url) {
  if (!isSavedPath(url.pathname)) return null;
  const cache = await caches.open(SAVED_CACHE);
  /* Past its session: never served; the next sync online fetches it. */
  return within(await cache.match(url.pathname, { ignoreVary: true }));
}

/**
 * Of `slugs` (else every saved one), those this device can open now: a
 * saved copy, a visited one (`pages-v1`), or the library (72a).
 */
async function openableSlugs(slugs) {
  let candidates = slugs;
  if (!candidates) {
    const cache = await caches.open(SAVED_CACHE);
    candidates = [...(await savedMetas(cache)).keys()]
      .filter((path) => path.startsWith("/recipe/"))
      .map((path) => decodeURIComponent(path.slice("/recipe/".length)));
  }
  const drawn = await away.has(candidates);
  const open = [];
  for (const slug of candidates) {
    const url = new URL(recipePath(slug), self.location.origin);
    if (
      drawn.has(slug) ||
      (await savedCopy(url)) ||
      (await keptPageCopy(url.pathname))
    ) {
      open.push(slug);
    }
  }
  return open;
}

/** A saved photo for `url`: that size, else the nearest kept one. */
async function savedPhoto(url) {
  const cache = await caches.open(SAVED_CACHE);
  const exact = within(
    await cache.match(url.pathname + url.search, { ignoreVary: true }),
  );
  if (exact) return exact;
  const family = photoFamily(url.pathname);
  const paths = (await cache.keys())
    .map((request) => new URL(request.url))
    .filter((kept) => kept.pathname.startsWith(family))
    .map((kept) => kept.pathname + kept.search);
  const pick = nearestPhoto(paths, photoWidth(url.pathname));
  return pick ? within(await cache.match(pick)) : null;
}

/**
 * A photo: the network's. When the network fails, a saved recipe's or a taken
 * plan's kept one, else the public site's (72a) — and at once on a page that
 * is itself a kept copy, or while the editor is out of reach (no wait on a
 * network that is not there).
 */
async function photo(event) {
  const url = new URL(event.request.url);
  const saved = async () =>
    (photoFamily(url.pathname) && (await savedPhoto(url).catch(() => null))) ||
    taken.photo(url).catch(() => null);
  const isAway = await away.isAway();
  if (isAway || (event.clientId && servedKept.has(event.clientId))) {
    const hit = (await saved()) || (isAway && (await away.sitePhoto(url)));
    if (hit) return hit;
    if (isAway) return Response.error();
  }
  try {
    return await fetch(event.request);
  } catch (error) {
    const hit = (await saved()) || (await away.sitePhoto(url));
    if (hit) return hit;
    throw error;
  }
}

// --- 71a: search -------------------------------------------------------------
/*
 * `/search` and ⌘K search in the browser, over documents the page fetches
 * (`SEARCH_DOCUMENTS`). Each one the page reads is kept as it is answered,
 * and a kept one answers only when the fetch fails. The page asks
 * ("keep-search") a few seconds after it loads for the rest: the ones no
 * page has read here yet — the ingredients come only with a first search —
 * and `/search` itself, so a first search offline works on a device that
 * never searched. The steps and notes (`/search/text`, the largest) are kept
 * only once a search has read them, and then kept up to date.
 *
 * - A document is written again only when its stamp (`x-content-version`) or
 *   the session's end moved: `/search/all` is on every page's load path.
 * - The pages' rules: an owner session only, stamped with its end, never
 *   served past it, fenced by the generation, deleted by a purge.
 */
const VERSION_HEADER = "x-content-version";
/** `/search` is fetched again once its copy is this old. */
const SEARCH_PAGE_FRESH_MS = 24 * 60 * 60 * 1000;
/** The content type whose stamp a document is compared by, and with whose. */
const SEARCH_FOLLOWS = {
  "/search/ingredients": { type: "recipes", of: "/search/all" },
  "/search/text": { type: "recipes", of: "/search/all" },
  "/search/term-descriptions": { type: "tag-terms", of: "/search/terms" },
};

/** One content type's stamp in a document's `recipes:a,groups:b`. */
function stampOf(hit, type) {
  const stamps = (hit && hit.headers.get(VERSION_HEADER)) || "";
  const own = stamps
    .split(",")
    .map((part) => part.trim())
    .find((part) => part.startsWith(type + ":"));
  return own || null;
}

async function keptDocument(path) {
  const cache = await caches.open(SEARCH_CACHE);
  return within(await cache.match(path, { ignoreVary: true }));
}

/** Keep a search document fetched in generation `gen`. */
async function keepDocument(path, response, gen) {
  try {
    const until = await sessionUntil();
    if (typeof until !== "number" || until <= Date.now()) return;
    const cache = await caches.open(SEARCH_CACHE);
    const version = response.headers.get(VERSION_HEADER);
    const had = await cache.match(path, { ignoreVary: true });
    if (
      had &&
      version &&
      had.headers.get(VERSION_HEADER) === version &&
      Number(had.headers.get(KEPT_UNTIL)) === until
    ) {
      return;
    }
    const body = await response.text();
    const headers = new Headers(response.headers);
    headers.delete("content-encoding");
    headers.delete("content-length");
    headers.set(KEPT_AT, String(Date.now()));
    headers.set(KEPT_UNTIL, String(until));
    if (gen !== generation) return;
    await cache.put(path, new Response(body, { status: 200, headers }));
    /* A purge between the check and the put: take it back. */
    if (gen !== generation) await cache.delete(path);
  } catch {
    /* No copy this time: the page was answered all the same. */
  }
}

async function searchDocument(event) {
  const path = new URL(event.request.url).pathname;
  const gen = generation;
  const kept = () => keptDocument(path).catch(() => null);
  if (await away.isAway()) {
    /* 72a: known out of reach: no wait on a network that is not there. */
    const hit = await kept();
    if (hit) return hit;
  }
  const answered = fetch(event.request);
  event.waitUntil(answered.catch(() => {}));
  const answer = await away.stand(answered);
  let response = answer.response;
  if (!response) {
    if (!answer.slow) {
      if (answer.failed) event.waitUntil(away.failed());
      const hit = await kept();
      if (hit) return hit;
    }
    response = await answered;
  }
  if (keepable(response)) {
    event.waitUntil(keepDocument(path, response.clone(), gen));
  }
  return response;
}

/** Whether `path` must be fetched for its copy to be there and current. */
async function documentMissing(path) {
  const had = await keptDocument(path);
  /* Never searched here: the steps and notes stay on the server. */
  if (!had) return path !== "/search/text";
  const follows = SEARCH_FOLLOWS[path];
  /* The rest are read by every page as it loads. */
  if (!follows) return false;
  const now = stampOf(await keptDocument(follows.of), follows.type);
  return now !== null && stampOf(had, follows.type) !== now;
}

/** Fetch a search document and keep it. */
async function fetchDocument(path, gen = generation) {
  const { response, body } = await fetchWithin(
    path,
    { credentials: "same-origin", cache: "no-cache" },
    null,
    (answer) => (keepable(answer) ? answer.text() : null),
  );
  if (body === null) return;
  await keepDocument(
    path,
    new Response(body, { status: 200, headers: response.headers }),
    gen,
  );
}

let searchRun = null;

/**
 * "keep-search": what an offline search needs, fetched where it is missing.
 * False when the editor didn't answer: the next load asks again.
 */
function keepSearch() {
  if (searchRun) return searchRun;
  searchRun = (async () => {
    /* After every session word and purge sent before it. */
    await sessionQueue;
    const until = await sessionUntil();
    if (typeof until !== "number" || until <= Date.now()) return;
    const gen = generation;
    for (const path of SEARCH_DOCUMENTS) {
      if (gen !== generation) return;
      if (await documentMissing(path)) await fetchDocument(path, gen);
    }
    const cache = await caches.open(PAGES_CACHE);
    const page = within(await cache.match("/search", { ignoreVary: true }));
    const at = Number((page && page.headers.get(KEPT_AT)) || 0);
    if (Date.now() - at >= SEARCH_PAGE_FRESH_MS) await keepByUrl("/search");
    /* 72a: and the recipes and plans themselves. */
    await away.keepEditorLibrary();
    await away.keepMine();
  })()
    .then(
      () => true,
      () => false,
    )
    .finally(() => {
      searchRun = null;
    });
  return searchRun;
}

/** 72a: the recipes with a kept page newer than the library's record. */
async function newerPages() {
  const pages = [];
  for (const name of [PAGES_CACHE, SAVED_CACHE]) {
    const cache = await caches.open(name);
    for (const request of await cache.keys()) {
      const slug = recipeSlug(new URL(request.url).pathname);
      const hit = slug && within(await cache.match(request));
      if (hit) pages.push([slug, hit.headers]);
    }
  }
  return [...new Set(await away.newerThanLibrary(pages))];
}

/** What this device keeps, by kind, for Settings › On this device. */
async function keptHere() {
  const recipe = (path) => recipeSlug(path) !== "";
  const kinds = await self.swTaken.measure(
    {
      library: { cache: LIBRARY_CACHE, counts: () => false },
      search: { cache: SEARCH_CACHE },
      saved: { cache: SAVED_CACHE, counts: recipe },
      taken: { cache: TAKEN_CACHE, counts: (p) => p.startsWith("/image/") },
      pages: { cache: PAGES_CACHE },
      files: { cache: STATIC_CACHE },
      shell: { cache: SHELL_CACHE },
    },
    KEPT_AT,
  );
  return {
    ...kinds,
    library: {
      ...kinds.library,
      count: await away.keptCount(),
      newest: (await away.keptAsOf()) || null,
    },
  };
}

/* The newest saved set not yet run, and the task that will run it. */
let savedNext = null;
let savedWaiting = null;

/**
 * Run the saved set `request` next: the run in progress is superseded
 * (its fetches aborted); one still waiting takes the newer set instead.
 */
function queueSaved(request) {
  savedEpoch += 1;
  if (savedAbort) savedAbort.abort();
  const waiting = savedNext !== null;
  savedNext = request;
  if (waiting) return savedWaiting;
  savedWaiting = savedTask(async () => {
    const next = savedNext;
    savedNext = null;
    /* After every session word and purge sent before it. */
    await sessionQueue;
    await syncSaved(next, startRun());
  }).catch(() => undefined);
  return savedWaiting;
}

/**
 * Overnight: the recipes saved here, the stalest first, as no page is open to
 * say which they are. True when the editor answered for all of them. One that
 * a page unsaves meanwhile stops this run, as any newer saved set does.
 */
function refreshSavedCopies(freshMs) {
  return savedTask(async () => {
    const cache = await caches.open(SAVED_CACHE);
    const recipes = [...(await savedMetas(cache))]
      .map(([path, meta]) => ({ slug: recipeSlug(path), ...meta }))
      .filter(({ slug }) => slug !== "")
      .sort((a, b) => (a.at || 0) - (b.at || 0));
    if (recipes.length === 0) return true;
    const run = startRun({ freshMs, most: Infinity });
    await syncSaved({ recipes }, run);
    return !run.unreachable && run.epoch === savedEpoch;
  });
}

/** When the copies here were last brought up to date overnight, or null. */
async function refreshedAt() {
  try {
    const cache = await caches.open(META_CACHE);
    const hit = await cache.match(self.swRefresh.DONE_KEY);
    return hit ? (await hit.json()).at : null;
  } catch {
    return null;
  }
}

/** The browser woke the worker to refresh what is kept (`sw-refresh.js`). */
async function refreshKept() {
  /* After every session word and purge sent before it. */
  await sessionQueue;
  const gen = generation;
  await self.swRefresh.run({
    sessionUntil,
    fetchWithin,
    keptDocument,
    stampOf,
    connection: () => self.navigator && self.navigator.connection,
    isThere: away.isThere,
    fetchDocument,
    keepSearch,
    keptPaths: async () => {
      const cache = await caches.open(PAGES_CACHE);
      return (await cache.keys()).map((request) => {
        const url = new URL(request.url);
        return url.pathname + url.search;
      });
    },
    keepPage: keepByUrl,
    refreshSaved: refreshSavedCopies,
    refreshTaken: taken.refresh,
    writeDone: async (done) => {
      if (gen !== generation) return;
      const cache = await caches.open(META_CACHE);
      await cache.put(
        self.swRefresh.DONE_KEY,
        new Response(JSON.stringify(done), {
          headers: { "content-type": "application/json" },
        }),
      );
    },
  });
}

self.addEventListener("periodicsync", (event) => {
  if (event.tag !== self.swRefresh.TAG) return;
  event.waitUntil(refreshKept().catch(() => undefined));
});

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
  } else if (data.type === "keep-search") {
    /* 71a: what an offline search needs. */
    event.waitUntil(keepSearch().then(() => reply({ type: "search-kept" })));
  } else if (data.type === "keep-mine") {
    /* Something of the owner's own may have changed: the copy here follows. */
    event.waitUntil(
      sessionQueue
        .then(() => away.keepMine({ now: true }))
        .catch(() => undefined),
    );
  } else if (data.type === "site") {
    /* 72a: the public site's address, as the editor's settings have it. */
    event.waitUntil(inTurn(() => away.setSite(data.address)).catch(() => {}));
  } else if (data.type === "editor-reached") {
    /* 72a: a page asked, and the editor answered. */
    away.reached();
  } else if (data.type === "ask-site") {
    /* 72a: `/away` asks whether the public site has a newer library. */
    event.waitUntil(away.askSite().then((state) => reply({ state })));
  } else if (data.type === "newer-pages") {
    /* 72a: the recipes whose kept page is newer than the library. */
    event.waitUntil(
      newerPages().then(
        (slugs) => reply({ slugs }),
        () => reply({ slugs: [] }),
      ),
    );
  } else if (data.type === "take-library") {
    /* A plan about to be taken: the library as the editor has it now. */
    event.waitUntil(
      away
        .keepEditorLibrary({ now: true })
        .then(
          () => true,
          () => false,
        )
        .then((kept) => reply({ kept })),
    );
  } else if (data.type === "take-plan") {
    event.waitUntil(taken.take(data.plan, data.quiet === true));
  } else if (data.type === "leave-plan") {
    event.waitUntil(taken.leave(data.slug).then(() => reply({ left: true })));
  } else if (data.type === "taken") {
    event.waitUntil(
      Promise.all([taken.list(), away.keptAsOf(), away.isAway()]).then(
        ([plans, libraryAsOf, isAway]) =>
          reply({ plans, libraryAsOf, away: isAway }),
        () => reply({ plans: [], libraryAsOf: 0, away: false }),
      ),
    );
  } else if (data.type === "kept-here") {
    event.waitUntil(
      keptHere().then(
        async (kinds) => reply({ kinds, refreshed: await refreshedAt() }),
        () => reply({ kinds: null }),
      ),
    );
  } else if (data.type === "kept-at") {
    const id = event.source && event.source.id;
    reply({ type: "kept-at", keptAt: (id && servedKept.get(id)) || null });
  } else if (data.type === "build") {
    reply({ type: "build", build: BUILD });
  } else if (data.type === "saved" && Array.isArray(data.recipes)) {
    /* 64c: the recipes this browser has saved, newest saved first. */
    const recipes = data.recipes.flatMap((recipe) =>
      recipe && typeof recipe.slug === "string" && SLUG.test(recipe.slug)
        ? [
            {
              slug: recipe.slug,
              date: typeof recipe.date === "number" ? recipe.date : undefined,
              dateShared:
                typeof recipe.dateShared === "boolean"
                  ? recipe.dateShared
                  : undefined,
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
    /* 64c: which of the page's saved slugs this device can open. */
    const slugs = Array.isArray(data.slugs)
      ? data.slugs.filter((slug) => typeof slug === "string" && SLUG.test(slug))
      : undefined;
    event.waitUntil(
      openableSlugs(slugs).then(
        (open) => reply({ type: "saved-list", slugs: open }),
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
      rsc: request.headers.has("rsc"),
    },
    self.location.origin,
  );
  if (kind === "static") {
    event.respondWith(cacheFirst(event));
  } else if (kind === "page" || kind === "navigate") {
    event.respondWith(navigate(event, kind));
  } else if (kind === "search") {
    event.respondWith(searchDocument(event));
  } else if (kind === "photo") {
    event.respondWith(photo(event));
  } else if (kind === "soft") {
    event.respondWith(softNavigation(event));
  } else if (kind === "library") {
    event.respondWith(away.library());
  } else if (kind === "mine") {
    event.respondWith(away.mine());
  } else if (kind === "share") {
    event.respondWith(self.swShare.receive(request));
  }
});
