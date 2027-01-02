// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LIBRARY_FORMAT } from "../websites/recipe-website/common/library/library";
import {
  OVERNIGHT_TAG,
  overnightHere,
  refreshOvernight,
} from "../websites/recipe-website/editor/src/pwa/overnight";

/*
 * Kept copies brought up to date with the app closed (`docs/overnight.md`):
 * `public/sw.js` itself with `sw-refresh.js`, woken by the browser with no page
 * open. What it asks the editor for, what it leaves alone, and when it does
 * nothing at all. Then the page's side, which asks the browser for it.
 */
const PUBLIC = path.resolve(
  __dirname,
  "../websites/recipe-website/editor/public",
);
const read = (name: string) => readFileSync(path.join(PUBLIC, name), "utf8");
const ORIGIN = "https://editor.example";
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const PARTS = ["sw-routes.js", "sw-away.js", "sw-taken.js", "sw-refresh.js"];
const photoOf = (slug: string) =>
  `/image/uploads/recipe/${slug}/uploads/a.jpg/a-w640q75.webp`;

function world() {
  const listeners = new Map<string, (event: unknown) => void>();
  const stores = new Map<string, Map<string, Response>>();
  const href = (key: Request | string) =>
    new URL(typeof key === "string" ? key : key.url, ORIGIN).href;
  const open = async (name: string) => {
    const store = stores.get(name) ?? new Map<string, Response>();
    stores.set(name, store);
    return {
      match: async (key: Request | string) => store.get(href(key))?.clone(),
      put: async (key: Request | string, response: Response) => {
        store.delete(href(key));
        store.set(href(key), response.clone());
      },
      delete: async (key: Request | string) => store.delete(href(key)),
      keys: async (key?: Request | string) =>
        [...store.keys()]
          .filter((k) => key === undefined || k === href(key))
          .map((k) => new Request(k)),
    };
  };
  const clock = { offset: 0 };
  class WorkerDate extends Date {
    static now() {
      return Date.now() + clock.offset;
    }
  }
  const editor = {
    there: true,
    version: "recipes:a,groups:a,tag-terms:a",
    gone: new Set<string>(),
    before: undefined as ((path: string) => Promise<void>) | undefined,
  };
  const network: { connection?: { type?: string; saveData?: boolean } } = {};
  const asked: string[] = [];
  const sent: string[] = [];
  const fetchStub = async (input: Request | string, init: RequestInit = {}) => {
    const url = new URL(href(input));
    const where = url.pathname + url.search;
    asked.push(where);
    if ((init.method ?? "GET") !== "GET") sent.push(where);
    await editor.before?.(where);
    if (!editor.there) throw new TypeError("Failed to fetch");
    let response: Response;
    if (editor.gone.has(where)) {
      response = new Response("", { status: 404 });
    } else if (where === "/search/version") {
      response = Response.json({ version: editor.version });
    } else if (where === "/library/all") {
      response = Response.json(
        {
          format: LIBRARY_FORMAT,
          asOf: WorkerDate.now(),
          recipes: { pie: {}, stew: {} },
          versions: { pie: "1", stew: "1" },
          groups: {},
        },
        { headers: { "x-content-version": editor.version } },
      );
    } else if (where.startsWith("/search/")) {
      response = Response.json([], {
        headers: { "x-content-version": editor.version },
      });
    } else if (where.startsWith("/image/")) {
      response = new Response("photo", { headers: { etag: '"1"' } });
    } else {
      const slug = /^\/recipe\/(.+)$/.exec(where)?.[1];
      const photo =
        slug && `<img alt="Photo of ${slug}" srcset="${photoOf(slug)} 640w">`;
      response = new Response(`<html>${where} ${photo ?? ""}</html>`, {
        headers: { "content-type": "text/html" },
      });
    }
    Object.defineProperty(response, "type", { value: "basic" });
    return response;
  };
  const context = vm.createContext({
    self: {
      location: { href: `${ORIGIN}/sw.js?build=b1`, origin: ORIGIN },
      navigator: network,
      addEventListener: (type: string, fn: (event: unknown) => void) =>
        listeners.has(type) || listeners.set(type, fn),
      clients: { claim: async () => undefined, matchAll: async () => [] },
    },
    caches: {
      open,
      keys: async () => [...stores.keys()],
      delete: async (name: string) => stores.delete(name),
    },
    fetch: fetchStub,
    Date: WorkerDate,
    Request,
    Response,
    Headers,
    URL,
    AbortController,
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms / 100),
    clearTimeout,
    importScripts: (url: string) => {
      const name = url.slice(1).split("?")[0];
      if (PARTS.includes(name)) vm.runInContext(read(name), context);
    },
  });
  vm.runInContext(read("sw.js"), context);

  async function send(type: string, event: Record<string, unknown>) {
    const pending: Promise<unknown>[] = [];
    listeners.get(type)!({
      ...event,
      waitUntil: (p: Promise<unknown>) => pending.push(p),
    });
    await Promise.all(pending);
  }
  async function message<T>(data: Record<string, unknown>): Promise<T> {
    let reply: unknown;
    await send("message", {
      data,
      ports: [{ postMessage: (answer: unknown) => (reply = answer) }],
    });
    return reply as T;
  }
  return {
    editor,
    network,
    asked,
    sent,
    stores,
    clock,
    message,
    /** The browser wakes the worker. */
    async night(tag = OVERNIGHT_TAG) {
      asked.length = 0;
      await send("periodicsync", { tag });
      return [...asked];
    },
    refreshed: async () =>
      (await message<{ refreshed: number | null }>({ type: "kept-here" }))
        .refreshed,
    keptAt: (cache: string, where: string) =>
      Number(
        stores
          .get(cache)
          ?.get(ORIGIN + where)
          ?.headers.get("x-kept-at") ?? 0,
      ),
    /** Installed, signed in, and used for a while: then closed. */
    async used({ days = 9 }: { days?: number } = {}) {
      await send("install", {});
      await message({ type: "session", until: Date.now() + days * DAY });
      await message({ type: "keep", url: "/" });
      await message({ type: "keep", url: "/shopping" });
      await message({ type: "keep", url: "/shopping?list=01J" });
      await message({ type: "keep", url: "/recipe/stew" });
      await message({
        type: "saved",
        recipes: [{ slug: "pie", date: 5 }],
        widths: [640],
      });
      for (let i = 0; i < 2; i += 1) await message({ type: "keep-search" });
      await message({
        type: "take-plan",
        plan: {
          slug: "cabin",
          name: "Cabin weekend",
          recipes: 1,
          photos: [photoOf("stew")],
          list: null,
          from: 5,
        },
      });
    },
  };
}

describe("overnight, with no page open", () => {
  it("brings what is kept up to date, and sends nothing", async () => {
    const w = world();
    await w.used();
    w.clock.offset += 20 * HOUR;
    w.editor.version = "recipes:b,groups:a,tag-terms:a";
    const asked = await w.night();
    expect(asked).toEqual(
      expect.arrayContaining([
        "/search/all",
        "/search/ingredients",
        "/library/all",
        "/",
        "/shopping",
        "/shopping?list=01J",
        "/recipe/pie",
        "/bookmarks",
        photoOf("pie"),
      ]),
    );
    /* Plans and tags didn't move; a page only visited is in the library. */
    expect(asked).not.toContain("/search/groups");
    expect(asked).not.toContain("/search/terms");
    expect(asked).not.toContain("/recipe/stew");
    expect(w.sent).toEqual([]);
    const now = Date.now() + w.clock.offset;
    for (const [cache, where] of [
      ["pages-v1", "/shopping?list=01J"],
      ["saved-v1", "/recipe/pie"],
      ["library-v1", "/__library__"],
    ]) {
      expect(now - w.keptAt(cache, where), where).toBeLessThan(HOUR);
    }
    expect(now - (await w.refreshed())!).toBeLessThan(HOUR);
  });

  it("asks for little when nothing moved since this evening", async () => {
    const w = world();
    await w.used();
    w.clock.offset += HOUR / 2;
    /* The owner's own pages have no stamp of their own but this. */
    expect(await w.night()).toEqual([
      "/api/version",
      "/search/version",
      "/library/mine",
    ]);
    expect(await w.refreshed()).toBeGreaterThan(0);
  });

  it("asks about a taken plan's photos once a day", async () => {
    const w = world();
    await w.used();
    w.clock.offset += DAY + HOUR;
    expect(await w.night()).toContain(photoOf("stew"));
  });

  it("leaves every copy alone where the editor isn't", async () => {
    const w = world();
    await w.used();
    w.clock.offset += 20 * HOUR;
    w.editor.there = false;
    expect(await w.night()).toEqual(["/api/version"]);
    expect(w.keptAt("saved-v1", "/recipe/pie")).toBeGreaterThan(0);
    expect(await w.refreshed()).toBeNull();
  });

  it("doesn't say it is done when the editor goes partway", async () => {
    const w = world();
    await w.used();
    w.clock.offset += 20 * HOUR;
    w.editor.before = async (where) => {
      if (where === "/recipe/pie") w.editor.there = false;
    };
    await w.night();
    const kept = w.stores.get("saved-v1")!.get(`${ORIGIN}/recipe/pie`);
    expect(await kept!.clone().text()).toContain("/recipe/pie");
    expect(await w.refreshed()).toBeNull();
  });

  it("does nothing signed out, past the session, or on mobile data", async () => {
    const out = world();
    await out.used();
    await out.message({ type: "purge", until: null });
    expect(await out.night()).toEqual([]);
    expect(await out.refreshed()).toBeNull();

    const past = world();
    await past.used({ days: 1 });
    past.clock.offset += 2 * DAY;
    expect(await past.night()).toEqual([]);

    const roaming = world();
    await roaming.used();
    roaming.network.connection = { type: "cellular" };
    expect(await roaming.night()).toEqual([]);
    roaming.network.connection = { type: "wifi", saveData: true };
    expect(await roaming.night()).toEqual([]);
  });

  it("answers no other tag", async () => {
    const w = world();
    await w.used();
    expect(await w.night("something-else")).toEqual([]);
  });

  it("keeps nothing for someone who signed out meanwhile", async () => {
    const w = world();
    await w.used();
    w.clock.offset += 20 * HOUR;
    let purged: Promise<unknown> | undefined;
    w.editor.before = async (where) => {
      if (where !== "/recipe/pie") return;
      purged ??= w.message({ type: "purge", until: null });
      await purged;
    };
    await w.night();
    expect(w.keptAt("saved-v1", "/recipe/pie")).toBe(0);
    expect(w.keptAt("library-v1", "/__library__")).toBe(0);
    expect(await w.refreshed()).toBeNull();
  });
});

describe("asking the browser for it", () => {
  afterEach(() => vi.unstubAllGlobals());

  function browser(allowed: boolean) {
    const tags = new Set<string>();
    vi.stubGlobal("navigator", {
      serviceWorker: {
        getRegistration: async () => ({
          periodicSync: {
            register: async (tag: string) => {
              if (!allowed) throw new DOMException("No", "NotAllowedError");
              tags.add(tag);
            },
            unregister: async (tag: string) => void tags.delete(tag),
            getTags: async () => [...tags],
          },
        }),
      },
    });
    return tags;
  }

  it("names what the worker listens for", () => {
    const self: { swRefresh?: { TAG: string } } = {};
    vm.runInNewContext(read("sw-refresh.js"), { self });
    expect(self.swRefresh!.TAG).toBe(OVERNIGHT_TAG);
  });

  it("is on in an installed app, and off again signed out", async () => {
    browser(true);
    await refreshOvernight(true);
    expect(await overnightHere()).toBe("on");
    await refreshOvernight(false);
    expect(await overnightHere()).toBe("tab");
  });

  it("is refused in a tab, quietly", async () => {
    browser(false);
    await refreshOvernight(true);
    expect(await overnightHere()).toBe("tab");
  });

  it("isn't there in other browsers", async () => {
    vi.stubGlobal("navigator", {
      serviceWorker: { getRegistration: async () => ({}) },
    });
    await refreshOvernight(true);
    expect(await overnightHere()).toBe("never");
    vi.stubGlobal("navigator", {});
    await refreshOvernight(true);
    expect(await overnightHere()).toBe("never");
  });
});
