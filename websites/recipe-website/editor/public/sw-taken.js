/*
 * Plans taken along (`docs/taken-plans.md`): "Take it with me" on a meal plan,
 * and what Settings › On this device says the app keeps. Loaded by `sw.js`,
 * which hands it its own helpers (`create`).
 *
 * With the editor out of reach a plan and its recipes are drawn from the
 * library (`sw-away.js`), which holds their words and no photo. Taking a plan
 * makes sure of the rest: the library fetched now, a photo of each recipe, and
 * the plan's shopping list. The page works out what a plan needs
 * (`src/taken/planNeeds.ts`) and says so ("take-plan"); this keeps it in
 * `taken-v1`, with a record per plan at `/__taken__/<slug>`.
 *
 * - One plan at a time, three photos at once. The open pages are told how it
 *   goes ("taken-plan"). The record is written first, so one the browser cut
 *   short is carried on by the next page load (`TakenPlans.tsx`).
 * - "ready" is said only of what was found in the caches afterwards: the
 *   library, the page that draws from it, every photo the editor has, and the
 *   list's page.
 * - A photo is asked again by its validators each time the plan is taken or
 *   refreshed. One the editor doesn't have (404) is counted, not waited for.
 * - The pages' rules: an owner session only and never past its end (read as it
 *   stands now, since every copy here is that session's), fenced by the
 *   generation, deleted by a purge.
 */
(function (scope) {
  const TAKEN_CACHE = "taken-v1";
  const RECORD = "/__taken__/";
  const AT_ONCE = 3;
  /** A photo the editor may have to make first (a Pi). */
  const PHOTO_MS = 30 * 1000;
  /** The list's page is fetched again by a refresh once it is this old. */
  const LIST_FRESH_MS = 60 * 60 * 1000;
  /** A refresh leaves photos alone that were asked about this recently. */
  const PHOTOS_FRESH_MS = 24 * 60 * 60 * 1000;
  const MAX_PHOTOS = 1000;
  const SLUG = /^[a-z0-9][a-z0-9-]*$/;

  const count = (value) =>
    typeof value === "number" && value >= 0 ? Math.floor(value) : 0;

  /** The page's word for a plan, or null when it isn't one. */
  function planOf(data) {
    if (!data || typeof data.slug !== "string" || !SLUG.test(data.slug)) {
      return null;
    }
    const list =
      data.list &&
      typeof data.list.name === "string" &&
      Array.isArray(data.list.pages)
        ? {
            name: data.list.name,
            pages: data.list.pages.filter(
              (path) =>
                typeof path === "string" && /^\/shopping(?:\?|$)/.test(path),
            ),
          }
        : null;
    return {
      slug: data.slug,
      name: typeof data.name === "string" ? data.name : data.slug,
      recipes: count(data.recipes),
      from: count(data.from),
      photos: (Array.isArray(data.photos) ? data.photos : [])
        .filter(
          (path) =>
            typeof path === "string" && path.startsWith("/image/uploads/"),
        )
        .slice(0, MAX_PHOTOS),
      list,
    };
  }

  function create(deps) {
    const {
      sessionUntil,
      fetchWithin,
      keepable,
      currentGeneration,
      tellPages,
      photoWidth,
      nearestPhoto,
      keepPageOf,
      keptPageAt,
      hasShell,
      libraryAsOf,
    } = deps;

    /** The run each plan is in; another one, or a removal, ends it. */
    const runs = new Map();
    let chain = Promise.resolve();

    const pathOf = (request) => {
      const url = new URL(request.url);
      return url.pathname + url.search;
    };
    const folder = (path) => path.slice(0, path.lastIndexOf("/") + 1);

    async function signedIn() {
      const until = await sessionUntil();
      return typeof until === "number" && until > Date.now();
    }

    async function readRecord(cache, slug) {
      try {
        const hit = await cache.match(RECORD + slug);
        return hit ? await hit.json() : null;
      } catch {
        return null;
      }
    }

    function writeRecord(cache, record) {
      return cache.put(
        RECORD + record.slug,
        new Response(JSON.stringify(record), {
          headers: { "content-type": "application/json" },
        }),
      );
    }

    async function records() {
      if (!(await caches.keys()).includes(TAKEN_CACHE)) return [];
      const cache = await caches.open(TAKEN_CACHE);
      const all = [];
      for (const request of await cache.keys()) {
        const path = new URL(request.url).pathname;
        if (!path.startsWith(RECORD)) continue;
        const record = await readRecord(cache, path.slice(RECORD.length));
        if (record) all.push(record);
      }
      return all;
    }

    /** What the pages are shown of a record. */
    function shown(record) {
      const { photos, ...rest } = record;
      /* The worker was stopped partway: nobody is taking it now. */
      const cut = record.state === "taking" && !runs.has(record.slug);
      return {
        ...rest,
        photos: photos.length,
        ...(cut ? { state: "unfinished", why: "stopped" } : {}),
      };
    }

    const tell = (record) =>
      tellPages({
        type: "taken-plan",
        slug: record.slug,
        plan: shown(record),
      }).catch(() => undefined);

    /** Photos no taken plan names any more. */
    async function sweep(cache) {
      const used = new Set();
      for (const record of await records()) {
        for (const path of record.photos) used.add(path);
      }
      for (const request of await cache.keys()) {
        const path = pathOf(request);
        if (path.startsWith("/image/") && !used.has(path)) {
          await cache.delete(request);
        }
      }
    }

    /** "kept", "gone" (the editor has no such photo), "away" or "full". */
    async function keepPhoto(cache, path, signal, stopped) {
      const had = await cache.match(path);
      const headers = {};
      const etag = had && had.headers.get("etag");
      const modified = had && had.headers.get("last-modified");
      if (etag) headers["if-none-match"] = etag;
      if (modified) headers["if-modified-since"] = modified;
      let got;
      try {
        got = await fetchWithin(
          path,
          { cache: "no-cache", headers },
          signal,
          (response) => (keepable(response) ? response.blob() : null),
          PHOTO_MS,
        );
      } catch {
        return "away";
      }
      if (stopped()) return "away";
      const { response, body } = got;
      if (!body) {
        if (response.status === 404 || response.status === 410) {
          await cache.delete(path);
          return "gone";
        }
        /* Unchanged (304), or the editor there and in trouble (5xx). */
        return response.status === 304 ? "kept" : "away";
      }
      const kept = new Headers(response.headers);
      kept.delete("content-encoding");
      kept.delete("content-length");
      try {
        await cache.put(path, new Response(body, { headers: kept }));
      } catch {
        return "full";
      }
      /* A purge, or a removal, between the check and the put. */
      if (stopped()) await cache.delete(path);
      return "kept";
    }

    async function takeNow(plan, run, quiet) {
      const gen = currentGeneration();
      const stopped = () =>
        gen !== currentGeneration() || runs.get(plan.slug) !== run;
      const cache = await caches.open(TAKEN_CACHE);
      const had = await readRecord(cache, plan.slug);
      const started = Date.now();
      if (!(await signedIn())) {
        await tell({ ...plan, state: "unfinished", why: "away" });
        return;
      }
      const same =
        had &&
        had.state === "ready" &&
        had.photos.length === plan.photos.length &&
        had.photos.every((path, i) => path === plan.photos[i]);
      const again = !(
        quiet &&
        same &&
        started - (had.photosAt || 0) < PHOTOS_FRESH_MS
      );
      let record = {
        ...plan,
        state: "taking",
        done: 0,
        gone: 0,
        bytes: (had && had.bytes) || 0,
        takenAt: (had && had.takenAt) || started,
        photosAt: (had && had.photosAt) || 0,
        /* A refresh that is cut short leaves what was ready, ready. */
        ...(quiet && same ? { state: "ready", done: had.done } : {}),
        ...(quiet && same && had.gone ? { gone: had.gone } : {}),
        checkedAt: started,
      };
      if (stopped()) return;
      const save = async () => {
        if (stopped()) return false;
        try {
          await writeRecord(cache, record);
        } catch {
          return false;
        }
        if (gen !== currentGeneration()) await caches.delete(TAKEN_CACHE);
        return !stopped();
      };
      const recorded = await save();
      if (!recorded) {
        if (stopped()) return;
        await tell({ ...record, state: "unfinished", why: "full" });
        return;
      }
      await tell(record);

      const outcomes = new Map();
      let why = "";
      if (again) {
        const queue = [...plan.photos];
        const work = async () => {
          while (queue.length > 0 && !why && !stopped()) {
            const path = queue.shift();
            const outcome = await keepPhoto(cache, path, run.signal, stopped);
            if (outcome === "away" || outcome === "full") {
              why = why || outcome;
              return;
            }
            outcomes.set(path, outcome);
            if (record.state === "taking" && !stopped()) {
              await tell({ ...record, done: outcomes.size });
            }
          }
        };
        await Promise.all(Array.from({ length: AT_ONCE }, work));
      }
      if (stopped()) return;

      let listKept = true;
      let list = plan.list;
      for (const path of (plan.list && plan.list.pages) || []) {
        const came = await keepPageOf(path, quiet ? LIST_FRESH_MS : 0).catch(
          () => undefined,
        );
        /* The list was deleted: nothing of it to wait for. */
        if (came === "gone") list = null;
        else listKept = Boolean(await keptPageAt(path)) && listKept;
      }
      if (stopped()) return;

      /* What is really there now, whatever was meant to be. */
      let bytes = 0;
      let missing = 0;
      let gone = 0;
      for (const path of plan.photos) {
        const hit = await cache.match(path);
        if (hit) bytes += (await hit.blob()).size;
        else if (outcomes.get(path) === "gone") gone += 1;
        else if (!again) gone += 1;
        else missing += 1;
      }
      const drawn = (await hasShell()) && (await libraryAsOf()) > 0;
      const ready = missing === 0 && listKept && drawn;
      record = {
        ...record,
        state: ready ? "ready" : "unfinished",
        ...(ready ? {} : { why: why || "away" }),
        done: plan.photos.length - missing,
        gone,
        bytes,
        list,
        ...(again && !why ? { photosAt: started } : {}),
        checkedAt: Date.now(),
      };
      if (!(await save())) return;
      await sweep(cache);
      await tell(record);
    }

    /** End the run `slug` is in, its fetches included. */
    function stop(slug) {
      const run = runs.get(slug);
      runs.delete(slug);
      if (run) run.abort();
    }

    /** Take `data`'s plan; `quiet`, a refresh of one taken before. */
    function take(data, quiet) {
      const plan = planOf(data);
      if (!plan) return Promise.resolve();
      const run = new AbortController();
      stop(plan.slug);
      runs.set(plan.slug, run);
      const turn = chain.then(async () => {
        if (runs.get(plan.slug) !== run) return;
        /* Taken off this device since the page read what is here. */
        if (quiet) {
          const cache = await caches.open(TAKEN_CACHE);
          if (!(await readRecord(cache, plan.slug))) return;
        }
        await takeNow(plan, run, quiet);
      });
      chain = turn
        .catch(() => undefined)
        .finally(() => {
          if (runs.get(plan.slug) === run) runs.delete(plan.slug);
        });
      return chain;
    }

    async function leave(slug) {
      if (typeof slug !== "string" || !SLUG.test(slug)) return;
      stop(slug);
      const cache = await caches.open(TAKEN_CACHE);
      await cache.delete(RECORD + slug);
      await sweep(cache);
      await tellPages({ type: "taken-plan", slug, plan: null });
    }

    /** Every taken plan, the newest first. */
    async function list() {
      if (!(await signedIn())) return [];
      return (await records()).sort((a, b) => b.takenAt - a.takenAt).map(shown);
    }

    /** A taken plan's photo for `url`: that size, else the nearest kept. */
    async function photo(url) {
      if (!(await caches.keys()).includes(TAKEN_CACHE)) return null;
      if (!(await signedIn())) return null;
      const cache = await caches.open(TAKEN_CACHE);
      const exact = await cache.match(url.pathname + url.search);
      if (exact) return exact;
      const family = folder(url.pathname);
      const paths = (await cache.keys())
        .map(pathOf)
        .filter((path) => folder(path) === family);
      const pick = nearestPhoto(paths, photoWidth(url.pathname));
      return (pick && (await cache.match(pick))) || null;
    }

    /** The kept pages the page limit must not take: the plans' lists. */
    async function spared() {
      const lists = (await records()).some((record) => record.list);
      return new Set(lists ? ["/shopping"] : []);
    }

    /** Overnight: each plan as it was last worked out by a page. */
    async function refresh() {
      if (!(await signedIn())) return;
      await Promise.all((await records()).map((record) => take(record, true)));
    }

    return { take, leave, list, photo, spared, refresh };
  }

  // --- what this device keeps ------------------------------------------------

  /**
   * Each named cache's entries: how many, how big, and when the oldest and
   * newest page or document of it was kept. A cache that isn't there is not
   * made.
   */
  async function measure(names, keptAt) {
    const there = new Set(await caches.keys());
    const out = {};
    for (const [key, { cache: name, counts }] of Object.entries(names)) {
      const row = { count: 0, bytes: 0, oldest: null, newest: null };
      out[key] = row;
      if (!there.has(name)) continue;
      const cache = await caches.open(name);
      for (const request of await cache.keys()) {
        const hit = await cache.match(request, { ignoreVary: true });
        if (!hit) continue;
        row.bytes += (await hit.blob()).size;
        if (!counts || counts(new URL(request.url).pathname)) row.count += 1;
        const at = Number(hit.headers.get(keptAt));
        if (!at) continue;
        row.oldest = row.oldest === null ? at : Math.min(row.oldest, at);
        row.newest = row.newest === null ? at : Math.max(row.newest, at);
      }
    }
    return out;
  }

  scope.swTaken = { create, planOf, measure, TAKEN_CACHE };
})(self);
