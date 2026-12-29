// @vitest-environment node
//
// What another app shares into the installed editor (`docs/share-target.md`):
// `public/sw-share.js` in a sandbox answers the browser's POST, and the import
// page's `sharedPhotos.ts` finds the photos where it put them.
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  PHOTOS_LOST,
  SHARED_PHOTOS_CACHE,
  dropSharedPhotos,
  readSharedPhotos,
  sharedPhotosParam,
} from "../websites/recipe-website/editor/src/pwa/sharedPhotos";

const ORIGIN = "https://recipes.example";
const DAY = 86_400_000;
const WORKER_JS = readFileSync(
  path.resolve(
    __dirname,
    "../websites/recipe-website/editor/public/sw-share.js",
  ),
  "utf8",
);

/** Cache Storage, in memory; `full` refuses every put. */
function fakeCaches() {
  const stores = new Map<string, Map<string, Response>>();
  const state = { full: false };
  const href = (key: Request | string) =>
    new URL(typeof key === "string" ? key : key.url, ORIGIN).href;
  return {
    stores,
    state,
    has: async (name: string) => stores.has(name),
    delete: async (name: string) => stores.delete(name),
    open: async (name: string) => {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name)!;
      return {
        keys: async () => [...store.keys()].map((url) => new Request(url)),
        match: async (key: Request | string) => store.get(href(key))?.clone(),
        put: async (key: Request | string, response: Response) => {
          if (state.full) throw new DOMException("full", "QuotaExceededError");
          store.set(href(key), response);
        },
        delete: async (key: Request | string) => store.delete(href(key)),
      };
    },
  };
}

let store: ReturnType<typeof fakeCaches>;
let clock = 0;

/** What the browser posts, and where the worker sends it. */
async function share(
  words: Record<string, string>,
  photos: File[] = [],
): Promise<string> {
  const form = new FormData();
  for (const [name, value] of Object.entries(words)) form.set(name, value);
  for (const photo of photos) form.append("photos", photo);
  const answer = await worker(
    new Request(`${ORIGIN}/share`, { method: "POST", body: form }),
  );
  expect(answer.status).toBe(303);
  return answer.headers.get("location")!.slice(ORIGIN.length);
}
let worker: (request: Request) => Promise<Response>;

const photo = (name: string, bytes = "jpeg", type = "image/jpeg") =>
  new File([bytes], name, { type });
const idOf = (location: string) =>
  /^\/new-recipe\?photos=([a-z0-9]+)$/.exec(location)![1];

beforeEach(() => {
  store = fakeCaches();
  clock = Date.parse("2026-12-25T12:00:00Z");
  vi.stubGlobal("caches", store);
  const self = {
    caches: store,
    crypto,
    location: { origin: ORIGIN },
  } as Record<string, unknown>;
  vm.runInNewContext(WORKER_JS, {
    self,
    Response,
    URLSearchParams,
    Uint8Array,
    Date: { now: () => clock },
  });
  worker = (self.swShare as { receive: typeof worker }).receive;
});
afterEach(() => vi.unstubAllGlobals());

describe("a photo shared in", () => {
  it("waits on this device, and the import finds it as it was", async () => {
    const at = await share({ title: "IMG_2041" }, [
      photo("Nana’s card.jpg", "front"),
      photo("back.png", "back", "image/png"),
    ]);
    const id = idOf(at);
    expect(sharedPhotosParam(id)).toBe(id);
    const found = await readSharedPhotos(id);
    expect(found).toMatchObject({ id, at: clock });
    expect(found!.files.map(({ name, type }) => [name, type])).toEqual([
      ["Nana’s card.jpg", "image/jpeg"],
      ["back.png", "image/png"],
    ]);
    expect(await found!.files[0].text()).toBe("front");
  });

  it("is offered later, the first shared first, until it is dropped", async () => {
    const first = idOf(await share({}, [photo("one.jpg")]));
    clock += 60_000;
    const second = idOf(await share({}, [photo("two.jpg")]));
    expect((await readSharedPhotos())!.id).toBe(first);
    await dropSharedPhotos(first);
    expect((await readSharedPhotos())!.id).toBe(second);
    /* Signing out. */
    await dropSharedPhotos();
    expect(await readSharedPhotos()).toBeUndefined();
    expect(store.stores.has(SHARED_PHOTOS_CACHE)).toBe(false);
  });

  it("lets go of what nobody imported in a week, and of the most of many", async () => {
    const old = idOf(await share({}, [photo("old.jpg")]));
    clock += 8 * DAY;
    const ids: string[] = [];
    for (let i = 0; i < 6; i++) {
      clock += 1000;
      ids.push(idOf(await share({}, [photo(`${i}.jpg`)])));
    }
    expect(await readSharedPhotos(old)).toBeUndefined();
    expect(await readSharedPhotos(ids[0])).toBeUndefined();
    expect(await readSharedPhotos(ids[1])).toBeDefined();
    expect(await readSharedPhotos(ids[5])).toBeDefined();
  });

  it("keeps four of them, pictures only", async () => {
    const id = idOf(
      await share({}, [
        photo("notes.pdf", "pdf", "application/pdf"),
        photo("empty.jpg", ""),
        ...["1", "2", "3", "4", "5"].map((name) => photo(`${name}.jpg`)),
      ]),
    );
    expect((await readSharedPhotos(id))!.files.map((f) => f.name)).toEqual([
      "1.jpg",
      "2.jpg",
      "3.jpg",
      "4.jpg",
    ]);
  });

  it("says so when this device has no room", async () => {
    store.state.full = true;
    expect(await share({}, [photo("one.jpg")])).toBe(
      `/new-recipe?photos=${PHOTOS_LOST}`,
    );
  });
});

describe("anything else shared in", () => {
  it("goes on to the address a link always went to", async () => {
    expect(await share({ title: "Chili", url: "https://cook.example/a" })).toBe(
      `/share?${new URLSearchParams({ title: "Chili", url: "https://cook.example/a" })}`,
    );
    expect(await share({})).toBe("/share");
  });

  it("a page shared with a picture of itself is the page", async () => {
    const at = await share({ text: "Look https://cook.example/a" }, [
      photo("screenshot.png"),
    ]);
    expect(at).toMatch(/^\/share\?text=/);
    expect(await readSharedPhotos()).toBeUndefined();
  });
});

it("a ?photos= that is no id is none", () => {
  for (const bad of [undefined, "", "../x", "A b", "x".repeat(40)]) {
    expect(sharedPhotosParam(bad)).toBeUndefined();
  }
});
