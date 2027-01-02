/*
 * The editor out of reach (epic 72a): how the worker tells, and what it has
 * then. Loaded by `sw.js`, which hands it its own helpers (`create`).
 *
 * **Is the editor there?** Away from home a phone's network often drops what
 * is sent to the editor's address instead of refusing it, and the browser
 * alone waits minutes. So a request that has had no answer for PROBE_AFTER_MS
 * is checked by the smallest question there is (`/api/version`, PROBE_MS): no
 * answer to that either means the editor is gone, and it is remembered
 * ("away", in `meta-v1`, since a worker is stopped between pages). An editor
 * that is only slow answers the question, and is waited for as before. While
 * away the question goes first and gets AWAY_MS, or AGAIN_MS within
 * AWAY_SURE_MS of a miss: always asked, so the first page opened back home is
 * the editor's. Its first answer ends it, and the open pages are told
 * ("editor-back").
 *
 * **The library** (`library-v1`): every recipe, plan and term as one document
 * (`common/library/library.ts`), which `/away` draws the pages from. At home
 * it is the editor's, fetched again when the content moved. Away, the public
 * site's stands in when it is newer: `/library/about` first, a few bytes, then
 * the library and the search documents.
 *
 * **The owner's own** (`/__mine__` in `library-v1`): leftovers, the diary, the
 * cookbooks and what's on hand, from `/library/mine`. The editor's alone, asked
 * for with the version here so that an unchanged one is not sent again. An
 * answer that there is none (signed out elsewhere) takes the copy away.
 *
 * **The public site** is only ever read: GETs without cookies or a referrer,
 * of data and photos. No page or script of it runs here, and nothing is sent
 * to it but the address asked for. Its address is the editor's setting
 * (Settings › Export › Site address), told by the page.
 *
 * Every copy is under the pages' rules (`sw.js`): an owner session only,
 * stamped with its end, fenced by the generation, deleted by a purge.
 */
(function (scope) {
  const LIBRARY_CACHE = "library-v1";
  /** Where the page reads the kept library: answered here, never fetched. */
  const LIBRARY_URL = "/__library__";
  const LIBRARY_ABOUT = "/__library__/about";
  const MINE_URL = "/__mine__";
  const MINE_VERSION = "x-mine-version";
  const MINE_EVERY_MS = 60 * 1000;
  const MINE_TIMEOUT_MS = 30 * 1000;
  const AWAY_KEY = "/__away__";
  const SITE_KEY = "/__site__";
  const LIBRARY_FORMAT = 1;

  const PROBE_URL = "/api/version";
  const PROBE_AFTER_MS = 800;
  const PROBE_MS = 1_500;
  const AWAY_MS = 900;
  const AGAIN_MS = 500;
  const AWAY_SURE_MS = 10_000;

  /** The editor's library is fetched again at most this often… */
  const LIBRARY_EVERY_MS = 10 * 60 * 1000;
  /** …and once a day even when no stamp moved (the banks have none). */
  const LIBRARY_FRESH_MS = 24 * 60 * 60 * 1000;
  /** The public site is asked how new it is at most this often. */
  const SITE_EVERY_MS = 10 * 60 * 1000;
  const SITE_RETRY_MS = 30 * 1000;
  const SITE_ABOUT_TIMEOUT_MS = 10 * 1000;
  /** A megabyte or two on a poor connection. */
  const SITE_LIBRARY_TIMEOUT_MS = 90 * 1000;
  /** The widths the export has every photo at, until the site says its own. */
  const PHOTO_WIDTHS = [256, 384, 640, 1200];

  /** The three types the library's pages follow, and a document stamped with each. */
  const STAMPS = {
    recipes: "/search/all",
    groups: "/search/groups",
    "tag-terms": "/search/terms",
  };

  const json = (value) =>
    new Response(JSON.stringify(value), {
      headers: { "content-type": "application/json" },
    });

  /** The public site's address: https, and not the editor's own; or null. */
  function siteOrigin(value, own) {
    if (typeof value !== "string") return null;
    try {
      const url = new URL(value);
      return url.protocol === "https:" && url.origin !== own
        ? url.origin
        : null;
    } catch {
      return null;
    }
  }

  /** What a recipe page says its recipe's version is (`recipeVersion`). */
  function pageVersion(html) {
    const meta = /<meta name="recipe-version" content="([0-9a-z]+)"/.exec(html);
    return meta ? meta[1] : "";
  }

  /** `path` at a width the public site has: the smallest that covers it. */
  function sitePhotoPath(pathname, widths) {
    const size = /-w(\d+)(q\d+\.webp)$/.exec(pathname);
    if (!size) return pathname;
    const sorted = [...widths].sort((a, b) => a - b);
    const width =
      sorted.find((each) => each >= Number(size[1])) ||
      sorted[sorted.length - 1];
    return width
      ? `${pathname.slice(0, size.index)}-w${width}${size[2]}`
      : pathname;
  }

  function create(deps) {
    const {
      metaCache,
      searchCache,
      origin,
      keptAt: KEPT_AT,
      keptUntil: KEPT_UNTIL,
      versionHeader: VERSION_HEADER,
      searchDocuments,
      sessionUntil,
      within,
      stampOf,
      keptDocument,
      fetchWithin,
      currentGeneration,
      tellPages,
      connection,
    } = deps;

    // --- is the editor there? ----------------------------------------------

    /** Remembered: true away, false not, undefined not read yet. */
    let awayNow;
    /** When the editor last failed to answer (this worker's life). */
    let missedAt = 0;
    let probing = null;

    async function isAway() {
      if (awayNow === undefined) {
        try {
          const cache = await caches.open(metaCache);
          const hit = Boolean(await cache.match(AWAY_KEY));
          if (awayNow === undefined) awayNow = hit;
        } catch {
          awayNow = false;
        }
      }
      return awayNow;
    }

    function missed() {
      missedAt = Date.now();
      if (awayNow === true) return;
      awayNow = true;
      caches
        .open(metaCache)
        .then((cache) => cache.put(AWAY_KEY, json({ since: missedAt })))
        .catch(() => undefined);
    }

    /** The editor answered something. */
    function reached() {
      missedAt = 0;
      const was = awayNow;
      if (was === false) return;
      awayNow = false;
      caches
        .open(metaCache)
        .then((cache) => cache.delete(AWAY_KEY))
        .catch(() => undefined);
      if (was) void tellPages({ type: "editor-back" });
    }

    /** Ask the smallest question; one at a time. True when it answered. */
    function probe(ms) {
      if (probing) return probing;
      /* Its body is always read: Chrome otherwise never ends the request. */
      probing = fetchWithin(
        PROBE_URL,
        { cache: "no-store" },
        null,
        (answer) => answer.text(),
        ms,
      )
        .then(
          () => {
            reached();
            return true;
          },
          () => {
            missed();
            return false;
          },
        )
        .finally(() => {
          probing = null;
        });
      return probing;
    }

    const timer = (ms, value) =>
      new Promise((resolve) => setTimeout(() => resolve(value), ms));

    /**
     * How a request to the editor stands: `{response}`, `{failed}` (the
     * browser said so), `{gone}` (no answer, and none to the question
     * either) or `{slow}` (the editor is there; this one takes its time).
     * `reload`: a person asked for the editor's page, so what is remembered
     * doesn't shorten the wait.
     */
    async function stand(answered, { reload = false } = {}) {
      const settled = answered.then(
        (response) => {
          reached();
          return { response };
        },
        () => ({ failed: true }),
      );
      const away = !reload && (await isAway());
      if (!away && !onMobileData()) {
        const first = await Promise.race([
          settled,
          timer(PROBE_AFTER_MS, null),
        ]);
        if (first) return first;
      }
      return Promise.race([
        settled,
        probe(waitFor(away)).then((there) =>
          there ? { slow: true } : { gone: true },
        ),
      ]);
    }

    /** How long the question gets. */
    function waitFor(away) {
      if (!away) return PROBE_MS;
      return Date.now() - missedAt < AWAY_SURE_MS ? AGAIN_MS : AWAY_MS;
    }

    /** Mobile data can't reach a home address: ask at once. (Chrome says.) */
    function onMobileData() {
      const network = connection();
      return Boolean(network && network.type === "cellular");
    }

    /**
     * A request failed outright. That may be the page going elsewhere, not
     * the editor: asked, unless the browser itself has no network.
     */
    async function failed() {
      if (await isAway()) {
        missedAt = Date.now();
        return;
      }
      await probe(PROBE_MS);
    }

    // --- the public site ----------------------------------------------------

    async function site() {
      try {
        const cache = await caches.open(metaCache);
        const hit = await cache.match(SITE_KEY);
        return hit ? await hit.json() : null;
      } catch {
        return null;
      }
    }

    async function putSite(record) {
      const cache = await caches.open(metaCache);
      await cache.put(SITE_KEY, json(record));
    }

    /** The page's word: the address set in the editor, or none. */
    async function setSite(value) {
      const address = siteOrigin(value, origin);
      const had = await site();
      if ((had && had.address) === (address || undefined)) return;
      if (address) {
        await putSite({ address });
      } else {
        await (await caches.open(metaCache)).delete(SITE_KEY);
      }
    }

    const PLAIN = {
      mode: "cors",
      credentials: "omit",
      referrerPolicy: "no-referrer",
    };

    /** One of the site's documents, as text; null when it has none. */
    async function siteText(address, path, ms) {
      const { response, body } = await fetchWithin(
        address + path,
        { ...PLAIN, cache: "no-cache" },
        null,
        (answer) => (answer.status === 200 ? answer.text() : null),
        ms,
      );
      return response.status === 200 ? body : null;
    }

    /** A photo from the public site, at a width it has; or null. */
    async function sitePhoto(url) {
      const record = await site();
      if (!record) return null;
      const path = sitePhotoPath(
        url.pathname,
        record.photoWidths || PHOTO_WIDTHS,
      );
      const from = record.address + path;
      try {
        const response = await fetch(from, PLAIN);
        return response.ok ? response : null;
      } catch {
        /* A host that names no other origin still shows an image. */
      }
      try {
        return await fetch(from, { ...PLAIN, mode: "no-cors" });
      } catch {
        return null;
      }
    }

    // --- the library --------------------------------------------------------

    /** What is kept: `{asOf, source, version, versions, until}`, or null. */
    async function libraryAbout() {
      try {
        const cache = await caches.open(LIBRARY_CACHE);
        const hit = await cache.match(LIBRARY_ABOUT);
        const about = hit ? await hit.json() : null;
        return about && Date.now() <= about.until ? about : null;
      } catch {
        return null;
      }
    }

    /** The library for the page: the kept one, or a 404. */
    async function library() {
      const cache = await caches.open(LIBRARY_CACHE);
      const hit = within(await cache.match(LIBRARY_URL));
      return hit || new Response(null, { status: 404 });
    }

    async function keepLibrary(text, { source, asOf, version }, gen) {
      const until = await sessionUntil();
      if (typeof until !== "number" || until <= Date.now()) return false;
      let read;
      try {
        read = JSON.parse(text);
      } catch {
        return false;
      }
      if (!read || read.format !== LIBRARY_FORMAT || !read.recipes) {
        return false;
      }
      const about = {
        asOf: typeof asOf === "number" ? asOf : read.asOf,
        source,
        version: version || "",
        versions: read.versions || {},
        until,
      };
      if (typeof about.asOf !== "number") return false;
      if (gen !== currentGeneration()) return false;
      const cache = await caches.open(LIBRARY_CACHE);
      await cache.put(
        LIBRARY_URL,
        new Response(text, {
          status: 200,
          headers: {
            "content-type": "application/json",
            "x-library-source": source,
            "x-library-as-of": String(about.asOf),
            [KEPT_AT]: String(Date.now()),
            [KEPT_UNTIL]: String(until),
          },
        }),
      );
      await cache.put(LIBRARY_ABOUT, json(about));
      /* A purge between the check and the puts: take them back. */
      if (gen !== currentGeneration()) {
        await caches.delete(LIBRARY_CACHE);
        return false;
      }
      return true;
    }

    /** When the library kept here was read; 0 for none. */
    async function keptAsOf() {
      const about = await libraryAbout();
      return (about && about.asOf) || 0;
    }

    /** How many recipes the library kept here holds. */
    async function keptCount() {
      const about = await libraryAbout();
      return about ? Object.keys(about.versions).length : 0;
    }

    /**
     * At home: the editor's library, when the content moved since; with `now`,
     * whatever is here, and failing when it didn't come.
     */
    async function keepEditorLibrary({ now = false } = {}) {
      const gen = currentGeneration();
      const until = await sessionUntil();
      if (typeof until !== "number" || until <= Date.now()) {
        if (now) throw new Error("Nobody is signed in");
        return;
      }
      const had = await libraryAbout();
      if (!now && had && had.source === "editor") {
        const age = Date.now() - had.asOf;
        let moved = age >= LIBRARY_FRESH_MS || had.until !== until;
        for (const [type, path] of Object.entries(STAMPS)) {
          const stamp = stampOf(await keptDocument(path), type);
          if (stamp && !had.version.split(",").includes(stamp)) moved = true;
        }
        if (!moved || age < LIBRARY_EVERY_MS) return;
      }
      const { response, body } = await fetchWithin(
        "/library/all",
        { credentials: "same-origin", cache: "no-cache" },
        null,
        (answer) => (answer.status === 200 ? answer.text() : null),
        SITE_LIBRARY_TIMEOUT_MS,
      );
      const kept =
        body &&
        (await keepLibrary(
          body,
          { source: "editor", version: response.headers.get(VERSION_HEADER) },
          gen,
        ));
      if (now && !kept) throw new Error("The library did not come");
    }

    /** What only the owner sees, for the page: the kept one, or a 404. */
    async function mine() {
      const cache = await caches.open(LIBRARY_CACHE);
      const hit = within(await cache.match(MINE_URL));
      return hit || new Response(null, { status: 404 });
    }

    /** At home: that one brought up to date, at most once a minute unless `now`. */
    async function keepMine({ now = false } = {}) {
      const gen = currentGeneration();
      const until = await sessionUntil();
      if (typeof until !== "number" || until <= Date.now()) return;
      if (await isAway()) return;
      const cache = await caches.open(LIBRARY_CACHE);
      const hit = within(await cache.match(MINE_URL));
      /* Kept under this session's end, or as good as none. */
      const had =
        hit && Number(hit.headers.get(KEPT_UNTIL)) === until ? hit : null;
      if (
        !now &&
        had &&
        Date.now() - Number(had.headers.get(KEPT_AT)) < MINE_EVERY_MS
      ) {
        return;
      }
      const { response, body } = await fetchWithin(
        "/library/mine",
        {
          credentials: "same-origin",
          cache: "no-store",
          redirect: "manual",
          headers: had ? { "x-mine-have": had.headers.get(MINE_VERSION) } : {},
        },
        null,
        (answer) => (answer.status === 200 ? answer.text() : null),
        MINE_TIMEOUT_MS,
      );
      if (gen !== currentGeneration()) return;
      if (response.status === 404) {
        await cache.delete(MINE_URL);
        return;
      }
      const text = had && response.status === 204 ? await had.text() : body;
      if (!text) return;
      await cache.put(
        MINE_URL,
        new Response(text, {
          status: 200,
          headers: {
            "content-type": "application/json",
            [MINE_VERSION]: response.headers.get(MINE_VERSION) || "",
            [KEPT_AT]: String(Date.now()),
            [KEPT_UNTIL]: String(until),
          },
        }),
      );
      /* A purge between the check and the put: take it back. */
      if (gen !== currentGeneration()) {
        await cache.delete(MINE_URL);
        return;
      }
      if (body) await tellPages({ type: "mine-kept" });
    }

    let askedAt = 0;
    let asking = null;

    /**
     * Away: is the public site's library newer than the one here? Then it
     * is fetched and kept, and the search documents with it. Answers
     * "newer" (there is a new one to read), "same", "failed", or "none"
     * (no address set, or nobody signed in).
     */
    function askSite() {
      if (asking) return asking;
      asking = readSite()
        .catch(() => "failed")
        .then((state) => {
          askedAt =
            state === "failed"
              ? Date.now() - SITE_EVERY_MS + SITE_RETRY_MS
              : Date.now();
          return state;
        })
        .finally(() => {
          asking = null;
        });
      return asking;
    }

    async function readSite() {
      const gen = currentGeneration();
      const record = await site();
      const until = await sessionUntil();
      if (!record || typeof until !== "number" || until <= Date.now()) {
        return "none";
      }
      const had = await libraryAbout();
      if (had && Date.now() - askedAt < SITE_EVERY_MS) return "same";
      const text = await siteText(
        record.address,
        "/library/about",
        SITE_ABOUT_TIMEOUT_MS,
      );
      const about = text ? JSON.parse(text) : null;
      if (!about || about.format !== LIBRARY_FORMAT) return "failed";
      if (typeof about.asOf !== "number") return "failed";
      if (Array.isArray(about.photoWidths)) {
        const photoWidths = about.photoWidths.filter(
          (width) => typeof width === "number" && width > 0,
        );
        if (gen === currentGeneration()) {
          await putSite({ address: record.address, photoWidths });
        }
      }
      if (had && had.asOf >= about.asOf) return "same";
      const body = await siteText(
        record.address,
        "/library/all",
        SITE_LIBRARY_TIMEOUT_MS,
      );
      if (!body) return "failed";
      const kept = await keepLibrary(
        body,
        { source: "site", asOf: about.asOf },
        gen,
      );
      if (!kept) return "failed";
      await keepSiteSearch(record.address, about.asOf, until, gen).catch(
        () => undefined,
      );
      return "newer";
    }

    /**
     * The site's search documents, over older ones here, so search finds
     * what the library shows. Stamped as no version of the editor's: back
     * home every one is fetched again.
     */
    async function keepSiteSearch(address, asOf, until, gen) {
      for (const path of searchDocuments) {
        const had = await keptDocument(path);
        if (path === "/search/text" && !had) continue;
        if (had && Number(had.headers.get(KEPT_AT)) > asOf) continue;
        const body = await siteText(address, path, SITE_LIBRARY_TIMEOUT_MS);
        if (!body) continue;
        JSON.parse(body);
        if (gen !== currentGeneration()) return;
        const cache = await caches.open(searchCache);
        await cache.put(
          path,
          new Response(body, {
            status: 200,
            headers: {
              "content-type": "application/json",
              [VERSION_HEADER]: `site:${asOf}`,
              [KEPT_AT]: String(asOf),
              [KEPT_UNTIL]: String(until),
            },
          }),
        );
        if (gen !== currentGeneration()) {
          await cache.delete(path);
          return;
        }
      }
    }

    /** Of `slugs`, the recipes in the library here: `/away` can draw them. */
    async function has(slugs) {
      const about = await libraryAbout();
      const versions = (about && about.versions) || {};
      return new Set(slugs.filter((slug) => Object.hasOwn(versions, slug)));
    }

    /** Whether the pages can be drawn: a library here, or a site to ask. */
    async function canDraw() {
      if (await libraryAbout()) return true;
      const until = await sessionUntil();
      if (typeof until !== "number" || until <= Date.now()) return false;
      return Boolean(await site());
    }

    /**
     * Whether a kept recipe page is of an older recipe than the library's:
     * kept before it, and of another version. One that says no version (a
     * build before this) stands.
     */
    async function isOutdated(slug, kept) {
      const version = kept.headers.get("x-recipe-version");
      if (!version) return false;
      const about = await libraryAbout();
      if (!about || Number(kept.headers.get(KEPT_AT)) >= about.asOf) {
        return false;
      }
      const now = about.versions[slug];
      return Boolean(now) && now !== version;
    }

    /**
     * Of kept recipe pages (`[slug, headers]`), the slugs whose page is newer
     * than the library's recipe: `/away` leaves those to the kept page.
     */
    async function newerThanLibrary(pages) {
      const about = await libraryAbout();
      if (!about) return [];
      return pages
        .filter(([slug, headers]) => {
          const version = headers.get("x-recipe-version");
          return (
            version &&
            Number(headers.get(KEPT_AT)) > about.asOf &&
            about.versions[slug] !== version
          );
        })
        .map(([slug]) => slug);
    }

    return {
      isAway,
      isThere: probe,
      stand,
      failed,
      missed,
      reached,
      setSite,
      askSite,
      sitePhoto,
      library,
      mine,
      keepMine,
      keepEditorLibrary,
      canDraw,
      keptAsOf,
      keptCount,
      has,
      isOutdated,
      newerThanLibrary,
    };
  }

  scope.swAway = {
    create,
    siteOrigin,
    sitePhotoPath,
    pageVersion,
    LIBRARY_CACHE,
    LIBRARY_URL,
  };
})(self);
