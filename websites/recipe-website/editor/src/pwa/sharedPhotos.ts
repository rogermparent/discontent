/**
 * Photos shared into the installed app (`docs/share-target.md`), as the import
 * page finds them: the service worker (`public/sw-share.js`) wrote each share
 * in a cache of its own, and nothing has left this device yet.
 */

/** `sw-share.js`'s own names for these; the unit test holds the two together. */
export const SHARED_PHOTOS_CACHE = "shared-photos-v1";
export const SHARED_PHOTOS_PATH = "/__shared__/";
const AT = "x-shared-at";
const NAME = "x-name";

/** What `?photos=` says when they never got as far as this device's store. */
export const PHOTOS_LOST = "lost";

const ID = /^[a-z0-9]{1,32}$/;

/** A `?photos=` as the page may use it: a share's id, or that it was lost. */
export function sharedPhotosParam(
  value: string | undefined,
): string | undefined {
  return value && ID.test(value) ? value : undefined;
}

export interface SharedPhotos {
  id: string;
  /** When they were shared (ms). */
  at: number;
  files: File[];
}

/** Opened only when it is there: opening one makes it. */
async function sharedCache(): Promise<Cache | undefined> {
  try {
    if (typeof caches === "undefined") return undefined;
    if (!(await caches.has(SHARED_PHOTOS_CACHE))) return undefined;
    return await caches.open(SHARED_PHOTOS_CACHE);
  } catch {
    return undefined;
  }
}

/** The keys of each share waiting, in page order, the oldest share first. */
async function waiting(cache: Cache): Promise<Map<string, Request[]>> {
  const found = new Map<string, Request[]>();
  for (const key of await cache.keys()) {
    const { pathname } = new URL(key.url);
    if (!pathname.startsWith(SHARED_PHOTOS_PATH)) continue;
    const [id] = pathname.slice(SHARED_PHOTOS_PATH.length).split("/");
    found.set(id, [...(found.get(id) ?? []), key]);
  }
  const place = (key: Request) => Number(key.url.split("/").at(-1));
  for (const keys of found.values()) keys.sort((a, b) => place(a) - place(b));
  /* An id starts with its time. */
  return new Map([...found].sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** The share `id`, or the one that has waited longest; none when it is gone. */
export async function readSharedPhotos(
  id?: string,
): Promise<SharedPhotos | undefined> {
  const cache = await sharedCache();
  if (!cache) return undefined;
  try {
    const all = await waiting(cache);
    const wanted = id ?? all.keys().next().value;
    const keys = wanted === undefined ? undefined : all.get(wanted);
    if (!wanted || !keys) return undefined;
    let at = 0;
    const files: File[] = [];
    for (const key of keys) {
      const response = await cache.match(key);
      if (!response) continue;
      at = Number(response.headers.get(AT)) || at;
      const blob = await response.blob();
      files.push(
        new File(
          [blob],
          decodeURIComponent(response.headers.get(NAME) ?? "photo"),
          { type: response.headers.get("content-type") ?? blob.type },
        ),
      );
    }
    return files.length > 0 ? { id: wanted, at, files } : undefined;
  } catch {
    return undefined;
  }
}

/** Off this device: one share, or (signing out) all of them. */
export async function dropSharedPhotos(id?: string): Promise<void> {
  try {
    if (id === undefined) {
      if (typeof caches !== "undefined") {
        await caches.delete(SHARED_PHOTOS_CACHE);
      }
      return;
    }
    const cache = await sharedCache();
    if (!cache) return;
    for (const key of (await waiting(cache)).get(id) ?? []) {
      await cache.delete(key);
    }
  } catch {
    /* The worker lets old ones go. */
  }
}
