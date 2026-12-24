// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, it, vi } from "vitest";

/*
 * The reader site's service worker and a photo replaced by a file of the same
 * name: kept copies answer first, but one kept under another build is asked
 * for again, once a build.
 */
const SW_JS = readFileSync(
  path.resolve(__dirname, "../websites/recipe-website/export/public/sw.js"),
  "utf8",
);
const ORIGIN = "https://recipes.example";
const PHOTO = "/image/uploads/recipe/pie/uploads/image.jpg/image-w640q75.webp";

function loadWorker(
  build: string,
  stores: Map<string, Map<string, Response>>,
  serve: () => Response,
) {
  const listeners = new Map<string, (event: unknown) => void>();
  const href = (key: Request | string) =>
    new URL(typeof key === "string" ? key : key.url, ORIGIN).href;
  const fetchStub = vi.fn(async () => {
    const response = serve();
    Object.defineProperty(response, "type", { value: "basic" });
    return response;
  });
  const context = vm.createContext({
    self: {
      location: { href: `${ORIGIN}/sw.js?build=${build}`, origin: ORIGIN },
      addEventListener: (type: string, fn: (event: unknown) => void) =>
        listeners.set(type, fn),
      clients: { claim: async () => undefined },
    },
    caches: {
      open: async (name: string) => {
        const store = stores.get(name) ?? new Map<string, Response>();
        stores.set(name, store);
        return {
          match: async (key: Request | string) => store.get(href(key))?.clone(),
          put: async (key: Request | string, response: Response) => {
            store.delete(href(key));
            store.set(href(key), response);
          },
          delete: async (key: Request | string) => store.delete(href(key)),
          keys: async () => [...store.keys()].map((k) => new Request(k)),
        };
      },
    },
    fetch: fetchStub,
    Request,
    Response,
    Headers,
    URL,
    console,
  });
  vm.runInContext(SW_JS, context);
  async function photo(): Promise<string> {
    const pending: Promise<unknown>[] = [];
    let answer: Promise<Response> | undefined;
    listeners.get("fetch")!({
      request: new Request(ORIGIN + PHOTO),
      respondWith: (p: Promise<Response>) => (answer = p),
      waitUntil: (p: Promise<unknown>) => pending.push(p),
    });
    const text = await (await answer!).text();
    await Promise.all(pending);
    return text;
  }
  return { photo, fetchStub };
}

describe("a kept photo", () => {
  it("is asked for again after a new build, once, and then shows the new one", async () => {
    const stores = new Map<string, Map<string, Response>>();
    const first = loadWorker("b1", stores, () => new Response("old"));
    expect(await first.photo()).toBe("old");
    expect(await first.photo()).toBe("old");
    expect(first.fetchStub).toHaveBeenCalledTimes(1);

    const second = loadWorker("b2", stores, () => new Response("new"));
    expect(await second.photo()).toBe("old");
    expect(await second.photo()).toBe("new");
    expect(await second.photo()).toBe("new");
    expect(second.fetchStub).toHaveBeenCalledTimes(1);
  });

  it("stays when the site can't be reached, and goes when the photo is gone", async () => {
    const stores = new Map<string, Map<string, Response>>();
    await loadWorker("b1", stores, () => new Response("old")).photo();
    const offline = loadWorker("b2", stores, () => {
      throw new TypeError("Failed to fetch");
    });
    expect(await offline.photo()).toBe("old");
    expect(await offline.photo()).toBe("old");

    const gone = loadWorker(
      "b2",
      stores,
      () => new Response("", { status: 404 }),
    );
    await gone.photo();
    expect(stores.get("images-v1")?.size).toBe(0);
  });
});
