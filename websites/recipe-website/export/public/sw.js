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
 *   (`pages-v1`, the newest PAGE_LIMIT; a recipe or plan reached by a link
 *   inside the app too, "opened"). When the network fails, or says nothing for
 *   SLOW_MS (one bar of signal: the browser alone waits minutes), the newest
 *   copy here answers: visited, saved or the shell's; else the page is drawn
 *   from the book below; else `/offline`. The answer that comes late is kept.
 * - **How old it is** — every kept page is stamped with when it was fetched,
 *   and one served in place of the site's says so on `<html>` (`noted`), which
 *   the page shows (`src/pwa/KeptNote.tsx`). The page then asks for a newer
 *   one ("newer"), and is told whether there is one.
 * - **The book** (`library-v1`): every recipe, plan and tag as the one public
 *   file `/library/all`, and `/kept`, the page that draws any of them from it.
 *   Kept only for the installed app, or when a reader asks (`/bookmarks`): it
 *   is most of a megabyte. `/library/about`, a few bytes, says whether there
 *   is a newer one; fetched again at most once a day.
 * - **Saved recipes** (`saved-v1`): the page sends the slugs this browser has
 *   saved (`/bookmarks`, `recipe_bookmarks`); each recipe's page and its main
 *   photo are kept whatever the page limit, fetched again after a new build,
 *   and dropped when unsaved.
 * - **Data** — the search JSON and the recipe list's pages: network first,
 *   the last copy offline or after SLOW_MS (`data-v1`).
 * - **Photos** (images under `/image/` and `/uploads/`): cache first
 *   (`images-v1`, the IMAGE_LIMIT used last); a saved recipe's photo is found
 *   in `saved-v1`. A photo's address is its file's name, so a replaced photo
 *   can keep it: a copy kept under another build is asked for again behind
 *   the answer, once a build, and the next view has the new one.
 *
 * RSC fetches (soft navigations) are the network's and never kept. One that
 * fails makes Next load the page in full, which lands here as a navigation; so
 * one that has said nothing for SLOW_MS is failed, when there is a copy to show.
 *
 * Never handled: `/app-version` (how an open app learns of a new build), a
 * `Range` request (an uploaded video: a 206 is never cached), anything
 * cross-origin or not GET. Everything kept is public: this site has no other.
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
const LIBRARY_CACHE = "library-v1";
const SHELL_PREFIX = "shell-";
const SHELL_CACHE = SHELL_PREFIX + BUILD;
const KNOWN = [
  STATIC_CACHE,
  PAGES_CACHE,
  DATA_CACHE,
  IMAGES_CACHE,
  SAVED_CACHE,
  LIBRARY_CACHE,
  SHELL_CACHE,
];
/**
 * The caches this worker makes, in any version: what activate may delete
 * when it is not in KNOWN. Anything else in Cache Storage is someone else's.
 */
const OWN = /^(?:(?:static|pages|data|images|saved|library)-v\d+|shell-.+)$/;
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
/** On a kept photo or page: the build it was last checked under. */
const KEPT_BUILD = "x-kept-build";
/** On a kept page or document: when it was fetched, in milliseconds. */
const KEPT_AT = "x-kept-at";

/** A site that has said nothing for this long is slow: show what is here. */
const SLOW_MS = 4_000;
/** The wait while it is known to be slow, SLOW_FOR_MS from the last time. */
const SLOW_AGAIN_MS = 1_000;
const SLOW_FOR_MS = 60_000;
/** A Reload asks for the site's own page, so it gets longer. */
const RELOAD_MS = 10_000;
/** With no copy to show: then the offline page. */
const GIVE_UP_MS = 30_000;
/** "Show it": the page just fetched answers the reload that follows. */
const SHOW_MS = 15_000;

/** The book: where the page reads it (answered here, never fetched), what is
 * known of it, and the page that draws from it. */
const LIBRARY_URL = "/__library__";
const LIBRARY_ABOUT = "/__library__/about";
const LIBRARY_FORMAT = 1;
const KEPT_PAGE = "/kept";
/** The book is fetched again at most this often, and asked about this often. */
const BOOK_EVERY_MS = 24 * 60 * 60 * 1000;
const BOOK_ASK_EVERY_MS = 10 * 60 * 1000;
/** Most of a megabyte on a poor connection. */
const BOOK_TIMEOUT_MS = 120_000;
const ABOUT_TIMEOUT_MS = 15_000;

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

/** The pages this worker serves offline: the shell's, the saved, the visited, the book's. */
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
  const book = await caches.open(LIBRARY_CACHE);
  if (await book.match(KEPT_PAGE)) {
    pages.push([book, new Request(self.location.origin + KEPT_PAGE)]);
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
        await cache.put(path, await stamped(response));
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
    await cache.put(request, await stamped(response));
    await trim(PAGES_CACHE, PAGE_LIMIT);
    await cacheStatics(html);
  } catch {
    /* No copy this time: the page was answered all the same. */
  }
}

/** When a copy was fetched; 0 when it doesn't say. */
function keptAt(response) {
  return (
    Number(response.headers.get(KEPT_AT)) ||
    /* Kept by a worker before this one: when the host answered. */
    Date.parse(response.headers.get("date") || "") ||
    0
  );
}

/**
 * The newest kept copy of a page, or null: a saved recipe's, the last
 * visit's or the shell's (in that order when they are as old).
 */
async function keptPage(url) {
  const exact = url.origin + url.pathname + url.search;
  let newest = null;
  for (const name of [SAVED_CACHE, PAGES_CACHE, SHELL_CACHE]) {
    const cache = await caches.open(name);
    const hit =
      (await cache.match(exact, { ignoreVary: true })) ||
      (await cache.match(url.origin + url.pathname, {
        ignoreSearch: true,
        ignoreVary: true,
      }));
    if (hit && (!newest || keptAt(hit) > keptAt(newest))) newest = hit;
  }
  return newest;
}

/** Pages that show this browser's own things, whatever their copy's age. */
const NO_NOTE = [OFFLINE_URL, "/shopping"];

/**
 * A kept page as it is served in place of the site's: what it is goes on
 * `<html>`, where the page reads it (`src/pwa/KeptNote.tsx`). In the document
 * itself, so a page can't be shown without it: `why` is "slow" (the site's own
 * is still on its way) or "away".
 */
async function noted(url, hit, { at, why }) {
  if (NO_NOTE.includes(url.pathname)) return hit;
  const headers = new Headers(hit.headers);
  headers.delete("content-length");
  headers.delete("content-encoding");
  const html = (await hit.text()).replace(
    /<html\b/,
    `<html data-kept-at="${Number(at) || 0}" data-kept-why="${why}"`,
  );
  return new Response(html, { status: 200, headers });
}

/** What a page has here in place of the site's own, or null. */
async function standIn(url, why) {
  const kept = await keptPage(url);
  const book = isDrawnPage(url.pathname) ? await bookAbout() : null;
  if (kept && !(book && (await isOutdated(url, kept, book)))) {
    return noted(url, kept, { at: keptAt(kept), why });
  }
  /* A slow site is waited for when the book doesn't know the page. */
  if (book && (why !== "slow" || inBook(url.pathname, book))) {
    const cache = await caches.open(LIBRARY_CACHE);
    const page = await cache.match(KEPT_PAGE, { ignoreVary: true });
    if (page) return noted(url, page, { at: book.checkedAt, why });
  }
  return kept ? noted(url, kept, { at: keptAt(kept), why }) : null;
}

/** With nothing here for it: `/offline`. */
async function offlinePage() {
  const shell = await caches.open(SHELL_CACHE);
  const offline = await shell.match(OFFLINE_URL, { ignoreVary: true });
  if (offline) return offline;
  return new Response(FALLBACK_HTML, {
    status: 503,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

/** When the site last said nothing for too long (this worker's life). */
let slowAt = 0;

function patience() {
  return Date.now() - slowAt < SLOW_FOR_MS ? SLOW_AGAIN_MS : SLOW_MS;
}

/** The answer if it comes within `ms`: `{response}`, `{failed}` or `{late}`. */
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

/** `fetch`, given up after `ms`; `read` takes the body within that too. */
async function fetchWithin(path, init, ms, read) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await read(
      await fetch(path, { ...init, signal: controller.signal }),
    );
  } finally {
    clearTimeout(timer);
  }
}

/** Pages whose own answer is still on its way: path → "changed" | … */
const onItsWay = new Map();
/** What "Show it" is about to load: `{path, until}`. */
let showNext = null;

async function navigate(event) {
  const { request } = event;
  const url = new URL(request.url);
  const path = url.pathname + url.search;
  if (showNext && showNext.path === path && Date.now() < showNext.until) {
    showNext = null;
    const fresh = await keptPage(url).catch(() => null);
    if (fresh) return fresh;
  }
  const started = Date.now();
  const left = (ms) => Math.max(0, ms - (Date.now() - started));
  let copied = Promise.resolve();
  const answered = fetch(request).then((response) => {
    if (keepable(response)) {
      copied = keepPage(request, response.clone());
      event.waitUntil(copied);
    }
    return response;
  });
  event.waitUntil(answered.catch(() => undefined));

  const reload = request.cache === "reload" || request.cache === "no-cache";
  let answer = await answerWithin(answered, reload ? RELOAD_MS : patience());
  if (answer.late) {
    slowAt = Date.now();
    const hit = await standIn(url, "slow").catch(() => null);
    if (hit) {
      const shown = hit.clone();
      const news = answered.then(async (response) => {
        if (!keepable(response)) return "failed";
        const now = await response.text();
        if (await sameToRead(url, await shown.text(), now)) return "same";
        /* Offered once it can be shown: its scripts and styles are here. */
        await copied;
        return "changed";
      });
      onItsWay.set(path, news);
      const over = () => onItsWay.get(path) === news && onItsWay.delete(path);
      event.waitUntil(news.then(over, over));
      return hit;
    }
    answer = await answerWithin(answered, left(GIVE_UP_MS));
  }
  if (answer.response && answer.response.status < 500) {
    if (Date.now() - started < SLOW_MS) slowAt = 0;
    return answer.response;
  }
  /* No network, or a host that is failing: a kept copy beats its error page. */
  const hit = await standIn(url, "away").catch(() => null);
  return hit || answer.response || offlinePage();
}

/** A page's words and pictures, without what every build names anew. */
function toRead(html) {
  return html
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/g, "")
    .replace(/<(?:link|meta|html)\b[^>]*>/g, "");
}

/**
 * Whether the page just fetched says what the one on screen does. One drawn
 * from the book has no words of its own yet: its recipe's version tells.
 */
async function sameToRead(url, shown, now) {
  const book = await bookAbout();
  const slug = recipeSlug(url.pathname);
  const version = pageVersion(now);
  if (book && slug && version && isKeptPage(shown)) {
    return book.versions[slug] === version;
  }
  return toRead(shown) === toRead(now);
}

/**
 * "newer": the page on screen is a kept copy, and asks for the site's own.
 * The answer still on its way (`navigate`), or a new try. "changed": it is
 * kept, to be shown; "same"; or "failed".
 */
async function lookForNewer(url) {
  const path = url.pathname + url.search;
  const news = onItsWay.get(path);
  if (news) return news.catch(() => "failed");
  const book = await bookAbout();
  const had = await keptPage(url);
  const drawn =
    isDrawnPage(url.pathname) &&
    book &&
    (!had || (await isOutdated(url, had, book)));
  return fetchWithin(
    path,
    { cache: "no-cache" },
    GIVE_UP_MS,
    async (response) => {
      if (!keepable(response)) return "failed";
      const now = await response.clone().text();
      const words = had && (await had.text());
      const copied = keepPage(self.location.origin + path, response);
      slowAt = 0;
      const slug = drawn && recipeSlug(url.pathname);
      const version = slug && pageVersion(now);
      const same = drawn
        ? Boolean(version) && book.versions[slug] === version
        : Boolean(words) && toRead(words) === toRead(now);
      /* Its scripts and styles too, before it is offered. */
      await copied;
      return same ? "same" : "changed";
    },
  ).catch(() => "failed");
}

/** "opened": a recipe or plan reached by a link inside the app, which no
 * navigation kept. Not when a copy of this build, or the book, has it. */
async function keepOpened(url) {
  const kind = /^\/(recipe|group)\/[^/]+$/.exec(url.pathname);
  if (!kind) return;
  const had = await keptPage(url);
  if (had && had.headers.get(KEPT_BUILD) === BUILD) return;
  const book = await bookAbout();
  if (book && book.build === BUILD && inBook(url.pathname, book)) return;
  await fetchWithin(url.pathname, {}, GIVE_UP_MS, async (response) => {
    if (keepable(response)) {
      await keepPage(self.location.origin + url.pathname, response);
    }
  });
}

/** Next fetching ahead: a page's segments (`/__next.` files), or all of it. */
function isPrefetch(request, url) {
  return (
    Boolean(request.headers.get("next-router-prefetch")) ||
    url.pathname.includes("/__next.")
  );
}

/**
 * A soft navigation: Next's own fetch of a page's data. The network's, unless
 * it says nothing while there is a copy to show: then an error, on which Next
 * loads the page in full and `navigate` answers.
 */
async function softNavigation(event, url) {
  const answered = fetch(event.request);
  const answer = await answerWithin(answered, patience());
  if (!answer.late) return answered;
  const path = url.pathname.replace(/\.txt$/, "").replace(/^\/index$/, "/");
  const page = new URL(path, url.origin);
  if (!(await standIn(page, "slow").catch(() => null))) return answered;
  slowAt = Date.now();
  answered.catch(() => undefined);
  return Response.error();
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

/** A copy that says when it was fetched, and under which build. */
async function stamped(response) {
  const headers = new Headers(response.headers);
  headers.set(KEPT_BUILD, BUILD);
  headers.set(KEPT_AT, String(Date.now()));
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

/** The newest kept copy of a document: the last one read, or the shell's. */
async function keptData(request) {
  let newest = null;
  for (const name of [DATA_CACHE, SHELL_CACHE]) {
    const hit = await (await caches.open(name)).match(request);
    if (hit && (!newest || keptAt(hit) > keptAt(newest))) newest = hit;
  }
  return newest;
}

async function networkFirstData(event) {
  const request = event.request;
  const answered = fetch(request).then((response) => {
    if (keepable(response)) {
      const copy = response.clone();
      event.waitUntil(
        stamped(copy).then((kept) => safePut(DATA_CACHE, request, kept)),
      );
    }
    return response;
  });
  event.waitUntil(answered.catch(() => undefined));
  const answer = await answerWithin(answered, patience());
  if (answer.response) return answer.response;
  const hit = await keptData(request);
  if (!hit) return answered;
  if (answer.late) slowAt = Date.now();
  return hit;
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
    await cache.put(recipePath(slug), await stamped(response));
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

// --- the book -------------------------------------------------------------------

/**
 * The pages `/kept` can draw from the book: `awayPageOf`
 * (`common/components/LibraryPages/pages.ts`), which a unit test holds this to.
 */
function isDrawnPage(pathname) {
  return (
    pathname === "/" ||
    /^\/(?:recipes|groups|featured-recipes)(?:\/\d+)?\/?$/.test(pathname) ||
    /^\/(?:tags|holidays|drinks)\/?$/.test(pathname) ||
    /^\/(?:recipe|group|tags|holidays|featured-recipe)\/(?!new\/?$)[^/]+\/?$/.test(
      pathname,
    )
  );
}

function slugIn(pathname, kind) {
  const [, first, slug] = pathname.split("/");
  if (first !== kind || !slug) return "";
  try {
    return decodeURIComponent(slug);
  } catch {
    return slug;
  }
}

const recipeSlug = (pathname) => slugIn(pathname, "recipe");

/** Whether the book has what this address names (a list is always there). */
function inBook(pathname, book) {
  const recipe = recipeSlug(pathname);
  if (recipe) return Object.hasOwn(book.versions, recipe);
  const group = slugIn(pathname, "group");
  return !group || book.groups.includes(group);
}

/** What a recipe page says its recipe's version is (`recipeVersion`). */
function pageVersion(html) {
  const meta = /<meta name="recipe-version" content="([0-9a-z]+)"/.exec(html);
  return meta ? meta[1] : "";
}

/** The page drawn from the book, by its marker. */
const isKeptPage = (html) => html.includes("data-kept-app");

/**
 * Whether a kept page is from before the book and says less than it: a recipe
 * of another version, or any list, plan or tag. The home page's copy stands: it
 * is fuller than the one drawn.
 */
async function isOutdated(url, kept, book) {
  if (url.pathname === "/" || keptAt(kept) >= book.asOf) return false;
  const slug = recipeSlug(url.pathname);
  if (!slug) return true;
  const now = book.versions[slug];
  if (!now) return false;
  const version = pageVersion(await kept.clone().text());
  return Boolean(version) && version !== now;
}

/**
 * What is known of the book here, or null: `asOf` (the site's build), when it
 * was last known to be the site's newest (`checkedAt`, its age on a page), when
 * it was fetched, the build of its page, and what is in it.
 */
async function bookAbout() {
  try {
    const cache = await caches.open(LIBRARY_CACHE);
    const hit = await cache.match(LIBRARY_ABOUT);
    return hit ? await hit.json() : null;
  } catch {
    return null;
  }
}

async function putBookAbout(about) {
  const cache = await caches.open(LIBRARY_CACHE);
  await cache.put(
    LIBRARY_ABOUT,
    new Response(JSON.stringify(about), {
      headers: { "content-type": "application/json" },
    }),
  );
}

const okText = (response) => (keepable(response) ? response.text() : null);

/** The book for a page to talk about: how much, and from when. */
async function bookSummary() {
  const book = await bookAbout();
  return book && { recipes: book.recipes, checkedAt: book.checkedAt };
}

let bookAskedAt = 0;
/**
 * The site's newest book, when `start` (the installed app, or a reader asked)
 * or when one is here already: "kept" (fetched), "same", "failed", or "none".
 * `now`: a reader asked, so a day-old one is no reason to wait.
 */
async function keepBook({ start, now }) {
  const had = await bookAbout();
  if (!had && !start) return "none";
  if (had && !now && Date.now() - bookAskedAt < BOOK_ASK_EVERY_MS) {
    return "same";
  }
  bookAskedAt = Date.now();
  const text = await fetchWithin(
    "/library/about",
    { cache: "no-cache" },
    ABOUT_TIMEOUT_MS,
    okText,
  );
  const about = text ? JSON.parse(text) : null;
  if (!about || about.format !== LIBRARY_FORMAT) return "failed";
  if (typeof about.asOf !== "number") return "failed";

  /* The page first: a book with nothing to draw it is no use. */
  const cache = await caches.open(LIBRARY_CACHE);
  if (!had || had.build !== BUILD) {
    const page = await fetchWithin(
      KEPT_PAGE,
      { cache: "no-cache" },
      GIVE_UP_MS,
      async (response) => (keepable(response) ? stamped(response) : null),
    );
    if (!page) return "failed";
    await cacheStatics(await page.clone().text());
    await cache.put(KEPT_PAGE, page);
    if (had) await putBookAbout({ ...had, build: BUILD });
  }
  if (had && had.asOf >= about.asOf) {
    await putBookAbout({ ...had, build: BUILD, checkedAt: Date.now() });
    return "same";
  }
  if (had && !now && Date.now() - had.fetchedAt < BOOK_EVERY_MS) return "same";

  const checkedAt = Date.now();
  const body = await fetchWithin("/library/all", {}, BOOK_TIMEOUT_MS, okText);
  const book = body ? JSON.parse(body) : null;
  if (!book || book.format !== LIBRARY_FORMAT || !book.recipes) return "failed";
  await cache.put(
    LIBRARY_URL,
    new Response(body, { headers: { "content-type": "application/json" } }),
  );
  await putBookAbout({
    asOf: book.asOf,
    checkedAt,
    fetchedAt: Date.now(),
    build: BUILD,
    recipes: Object.keys(book.recipes).length,
    versions: book.versions || {},
    groups: Object.keys(book.groups || {}),
  });
  return "kept";
}

/* One at a time, as the saved recipes. */
let bookQueue = Promise.resolve();
function queueBook(options) {
  const run = bookQueue.then(() => keepBook(options)).catch(() => "failed");
  bookQueue = run;
  return run;
}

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
  const reply = (message) => {
    const port = event.ports && event.ports[0];
    if (port) port.postMessage(message);
  };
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
  } else if (data.type === "newer" && typeof data.path === "string") {
    const url = localPath(data.path);
    event.waitUntil(
      (url
        ? lookForNewer(new URL(url, self.location.origin))
        : Promise.resolve("failed")
      )
        .catch(() => "failed")
        .then((state) => reply({ state })),
    );
  } else if (data.type === "show" && typeof data.path === "string") {
    showNext = { path: localPath(data.path), until: Date.now() + SHOW_MS };
    reply({ state: "ready" });
  } else if (data.type === "opened" && typeof data.path === "string") {
    const url = localPath(data.path);
    if (url) {
      event.waitUntil(
        keepOpened(new URL(url, self.location.origin)).catch(() => undefined),
      );
    }
  } else if (data.type === "book") {
    /* `start`: the installed app, or a reader's press (`now`). */
    event.waitUntil(
      queueBook({ start: data.start === true, now: data.now === true }).then(
        async (state) => reply({ state, about: await bookSummary() }),
      ),
    );
  } else if (data.type === "book-about") {
    event.waitUntil(bookSummary().then((about) => reply({ about })));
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
  if (url.pathname === LIBRARY_URL) {
    event.respondWith(
      caches
        .open(LIBRARY_CACHE)
        .then((cache) => cache.match(LIBRARY_URL))
        .then((hit) => hit || new Response(null, { status: 404 })),
    );
    return;
  }
  /* RSC payloads (soft navigations, prefetches) are never kept, and a
   * prefetch is the browser's alone. */
  if (request.headers.get("RSC") || url.searchParams.has("_rsc")) {
    if (isPrefetch(request, url)) return;
    event.respondWith(softNavigation(event, url));
    return;
  }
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
