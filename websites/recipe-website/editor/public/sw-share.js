/*
 * What other apps share into the installed editor (`docs/share-target.md`): the
 * browser posts it to `/share` as a form, and this answers. A classic script
 * loaded by `sw.js` through `importScripts`, and by `test/sharedPhotos.test.ts`
 * in a sandbox.
 *
 * - **A link, or words**, go on to `/share?…`, the same address an older
 *   installed copy opens by itself, which is the editor's to answer (and, when
 *   it can't, `sw-outbox.js`'s to keep).
 * - **Photos** are kept on this device, in a cache of their own, and the import
 *   opened with them (`/new-recipe?photos=<id>`): `src/pwa/sharedPhotos.ts`
 *   reads them there. They go to the editor when Import is pressed and not
 *   before, so a photo shared away from home waits.
 *
 * The cache isn't one of the worker's own (`OWN` in `sw.js`): signing in clears
 * those, and a photo may be shared before the sign-in it asks for. It is
 * cleared by the import, by Remove, by signing out and by age.
 */
(function (scope) {
  const CACHE = "shared-photos-v1";
  const PATH = "/__shared__/";
  const AT = "x-shared-at";
  const NAME = "x-name";
  /** As many as an import reads (`controller/photoLimits.ts`). */
  const MOST_PHOTOS = 4;
  /** Shares waiting at once; the oldest goes first. */
  const MOST_SHARES = 5;
  const KEEP_MS = 7 * 24 * 60 * 60 * 1000;
  /** Of a title, a text or an address: a long shopping list's link fits. */
  const PART_MAX = 9000;

  /** The names waiting, as `{id, at, keys}`, the oldest first. */
  async function shares(cache) {
    const found = new Map();
    for (const key of await cache.keys()) {
      const [, id] = /\/__shared__\/([^/]+)\//.exec(key.url) || [];
      const response = id && (await cache.match(key));
      if (!response) continue;
      const one = found.get(id) || { id, at: 0, keys: [] };
      one.at = Math.max(one.at, Number(response.headers.get(AT)) || 0);
      one.keys.push(key);
      found.set(id, one);
    }
    return [...found.values()].sort((a, b) => a.at - b.at);
  }

  async function tidy(cache, now) {
    const all = await shares(cache);
    const old = all.filter(
      (one, index) =>
        now - one.at > KEEP_MS || index < all.length - MOST_SHARES,
    );
    for (const one of old) {
      for (const key of one.keys) await cache.delete(key);
    }
  }

  async function keepPhotos(files, now) {
    const id =
      now.toString(36) +
      Array.from(scope.crypto.getRandomValues(new Uint8Array(4)), (byte) =>
        (byte % 36).toString(36),
      ).join("");
    const cache = await scope.caches.open(CACHE);
    let place = 0;
    for (const file of files) {
      await cache.put(
        PATH + id + "/" + place++,
        new Response(file, {
          headers: {
            "content-type": file.type,
            [AT]: String(now),
            [NAME]: encodeURIComponent(file.name || "photo"),
          },
        }),
      );
    }
    await tidy(cache, now);
    return id;
  }

  const go = (path) => Response.redirect(scope.location.origin + path, 303);

  /** Answers the browser's `POST /share`. */
  async function receive(request) {
    let form;
    try {
      form = await request.formData();
    } catch {
      return go("/new-recipe?photos=lost");
    }
    const words = new URLSearchParams();
    for (const part of ["title", "text", "url"]) {
      const value = form.get(part);
      if (typeof value === "string" && value.trim()) {
        words.set(part, value.trim().slice(0, PART_MAX));
      }
    }
    const photos = form
      .getAll("photos")
      .filter(
        (file) =>
          typeof file !== "string" &&
          file.size > 0 &&
          file.type.startsWith("image/"),
      )
      .slice(0, MOST_PHOTOS);
    /* A page shared with a picture of itself: the page says more. */
    const linked = /https?:\/\/\S/i.test([...words.values()].join(" "));
    if (photos.length === 0 || linked) {
      const query = words.toString();
      return go("/share" + (query ? "?" + query : ""));
    }
    try {
      return go("/new-recipe?photos=" + (await keepPhotos(photos, Date.now())));
    } catch {
      /* No room for them. */
      return go("/new-recipe?photos=lost");
    }
  }

  scope.swShare = { receive };
})(self);
