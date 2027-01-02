// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  awayPageOf,
  drawsHere,
} from "../websites/recipe-website/common/components/LibraryPages/pages";
import {
  bookPageOf,
  editorDrawsHere,
} from "../websites/recipe-website/editor/src/away/pages";
import { isOutbox } from "../websites/recipe-website/editor/src/pwa/shareTarget";
import { OWN_CACHE } from "../websites/recipe-website/editor/src/pwa/serviceWorkerRules";
import {
  LIBRARY_FORMAT,
  recipeVersion,
} from "../websites/recipe-website/common/library/library";
import type { Recipe } from "../websites/recipe-website/common/controller/types";

/*
 * 72a: the installed editor with the editor out of reach. `public/sw.js`
 * itself runs, on fake time, between an editor and a public site that each
 * answer, refuse or say nothing: which copy a page gets, how soon, what is
 * asked of the public site and with what, and what a sign-out leaves.
 */
const PUBLIC = path.resolve(
  __dirname,
  "../websites/recipe-website/editor/public",
);
const read = (name: string) => readFileSync(path.join(PUBLIC, name), "utf8");
const ORIGIN = "https://editor.example";
const SITE = "https://site.example";
const DAY = 86_400_000;

type State = "up" | "refuses" | "silent";
interface Asked {
  url: string;
  init: RequestInit;
}

const soup = (name: string) => ({ name, date: 1 }) as Recipe;
const library = (asOf: number, names: Record<string, string>) => ({
  format: LIBRARY_FORMAT,
  asOf,
  recipes: Object.fromEntries(
    Object.entries(names).map(([slug, name]) => [slug, soup(name)]),
  ),
  versions: Object.fromEntries(
    Object.entries(names).map(([slug, name]) => [
      slug,
      recipeVersion(soup(name)),
    ]),
  ),
  groups: {},
  tree: {},
  terms: {},
});
const page = (name: string) =>
  `<html><head><meta name="recipe-version" content="${recipeVersion(soup(name))}"/></head><body>${name}</body></html>`;

function answer(body: string, type: string, headers = {}, kind = "basic") {
  const response = new Response(body, {
    headers: { "content-type": type, ...headers },
  });
  Object.defineProperty(response, "type", { value: kind });
  return response;
}

async function world() {
  const listeners = new Map<string, (event: unknown) => void>();
  const stores = new Map<string, Map<string, Response>>();
  const href = (key: Request | string) =>
    new URL(typeof key === "string" ? key : key.url, ORIGIN).href;
  const open = async (name: string) => {
    const store = stores.get(name) ?? new Map<string, Response>();
    stores.set(name, store);
    return {
      match: async (key: Request | string) => store.get(href(key))?.clone(),
      put: async (key: Request | string, response: Response) =>
        void store.set(href(key), response.clone()),
      delete: async (key: Request | string) => store.delete(href(key)),
      keys: async (key?: Request | string) =>
        [...store.keys()]
          .filter((k) => key === undefined || k === href(key))
          .map((k) => new Request(k)),
    };
  };

  const editor = {
    state: "up" as State,
    stamp: "r1",
    names: { soup: "Soup", stew: "Stew" } as Record<string, string>,
    /** What only the owner sees; null answers as to anyone else. */
    mine: "my leftovers" as string | null,
  };
  const site = {
    state: "up" as State,
    asOf: 0,
    names: { soup: "Soup", stew: "Stew", cake: "Cake" } as Record<
      string,
      string
    >,
  };
  const asked: Asked[] = [];
  const told: Record<string, unknown>[] = [];
  const network: { type?: string } = {};

  const editorAnswers = (url: URL, init: RequestInit = {}) => {
    if (url.pathname === "/library/mine") {
      if (editor.mine === null) return new Response("", { status: 404 });
      const version = `v-${editor.mine}`;
      return new Headers(init.headers).get("x-mine-have") === version
        ? new Response(null, {
            status: 204,
            headers: { "x-mine-version": version },
          })
        : answer(JSON.stringify(editor.mine), "application/json", {
            "x-mine-version": version,
          });
    }
    const stamps = `recipes:${editor.stamp},groups:g1,tag-terms:t1`;
    if (url.pathname === "/library/all") {
      return answer(
        JSON.stringify(library(Date.now(), editor.names)),
        "application/json",
        { "x-content-version": stamps },
      );
    }
    if (url.pathname.startsWith("/search/")) {
      return answer(`["editor ${editor.stamp}"]`, "application/json", {
        "x-content-version": stamps,
      });
    }
    const slug = /^\/recipe\/([^/]+)$/.exec(url.pathname)?.[1];
    if (slug) return answer(page(editor.names[slug] ?? slug), "text/html");
    return answer(`editor ${url.pathname}`, "text/html");
  };
  const siteAnswers = (url: URL) => {
    if (url.pathname === "/library/about") {
      return answer(
        JSON.stringify({
          format: LIBRARY_FORMAT,
          asOf: site.asOf,
          recipes: 3,
          photoWidths: [384, 640, 1200],
        }),
        "application/json",
        {},
        "cors",
      );
    }
    if (url.pathname === "/library/all") {
      return answer(
        JSON.stringify(library(site.asOf, site.names)),
        "application/json",
        {},
        "cors",
      );
    }
    if (url.pathname.startsWith("/search/")) {
      return answer(`["site"]`, "application/json", {}, "cors");
    }
    return answer(`site ${url.pathname}`, "image/webp", {}, "cors");
  };
  const fetchStub = (input: Request | string, init: RequestInit = {}) => {
    const url = new URL(href(input));
    asked.push({ url: url.href, init });
    const there = url.origin === ORIGIN ? editor : site;
    if (there.state === "refuses") {
      return Promise.reject(new TypeError("Failed to fetch"));
    }
    if (there.state === "silent") {
      return new Promise<Response>((_, reject) =>
        init.signal?.addEventListener("abort", () =>
          reject(new DOMException("Aborted", "AbortError")),
        ),
      );
    }
    return Promise.resolve(
      url.origin === ORIGIN ? editorAnswers(url, init) : siteAnswers(url),
    );
  };

  const context = vm.createContext({
    self: {
      location: { href: `${ORIGIN}/sw.js?build=b1`, origin: ORIGIN },
      navigator: { connection: network },
      addEventListener: (type: string, fn: (event: unknown) => void) =>
        listeners.has(type) || listeners.set(type, fn),
      clients: {
        claim: async () => undefined,
        matchAll: async () => [
          {
            postMessage: (message: Record<string, unknown>) =>
              told.push(message),
          },
        ],
      },
      skipWaiting: async () => undefined,
    },
    caches: {
      open,
      keys: async () => [...stores.keys()],
      delete: async (name: string) => stores.delete(name),
    },
    fetch: fetchStub,
    Date,
    Request,
    Response,
    Headers,
    URL,
    console,
    AbortController,
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
    clearTimeout: (timer: ReturnType<typeof setTimeout>) => clearTimeout(timer),
    importScripts: (url: string) => {
      const name = url.slice(1).split("?")[0];
      /* The outbox and push scripts listen for events of their own. */
      if (["sw-routes.js", "sw-away.js", "sw-taken.js"].includes(name)) {
        vm.runInContext(read(name), context);
      }
    },
  });
  vm.runInContext(read("sw.js"), context);

  const settle = (ms = 50) => vi.advanceTimersByTimeAsync(ms);

  /** What a request was answered with, and after how long. */
  function ask(
    address: string,
    {
      mode = "navigate",
      headers = {},
    }: { mode?: string; headers?: Record<string, string> } = {},
  ) {
    const request = new Request(ORIGIN + address, { headers });
    Object.defineProperty(request, "mode", { value: mode });
    const started = Date.now();
    const result: { text?: string; type?: string; ms?: number } = {};
    listeners.get("fetch")!({
      request,
      resultingClientId: mode === "navigate" ? "c1" : "",
      clientId: mode === "navigate" ? "" : "c1",
      respondWith: (p: Promise<Response>) =>
        void p.then(
          async (response) => {
            result.ms = Date.now() - started;
            result.type = response.type;
            result.text = await response.text();
          },
          () => (result.type = "failed"),
        ),
      waitUntil: () => undefined,
    });
    return result;
  }
  async function get(address: string, options = {}, ms = 5_000) {
    const result = ask(address, options);
    await settle(ms);
    return result;
  }

  async function message(data: Record<string, unknown>, ms = 200) {
    let reply: Record<string, unknown> | undefined;
    listeners.get("message")!({
      data,
      source: { id: "c1" },
      ports: [{ postMessage: (m: Record<string, unknown>) => (reply = m) }],
      waitUntil: () => undefined,
    });
    await settle(ms);
    return reply;
  }

  listeners.get("install")!({ waitUntil: () => undefined });
  await settle();
  const signIn = async (until: number | null = Date.now() + DAY) => {
    await message({ type: "session", until });
    await message({ type: "site", address: SITE });
  };

  return {
    editor,
    site,
    asked,
    told,
    network,
    stores,
    settle,
    ask,
    get,
    message,
    signIn,
    /** The library `/away` would read now. */
    kept: async () => {
      const got = await get("/__library__", { mode: "cors" });
      return got.text ? JSON.parse(got.text) : undefined;
    },
    /** What only the owner sees, as `/away` would read it now. */
    mine: async () => {
      const got = await get("/__mine__", { mode: "cors" });
      return got.text ? JSON.parse(got.text) : undefined;
    },
    ofSite: () => asked.filter(({ url }) => url.startsWith(SITE)),
  };
}

/** At home for a while: signed in, search and the library kept. */
async function home() {
  const w = await world();
  await w.signIn();
  await w.message({ type: "keep-search" });
  await w.settle(1_000);
  w.asked.length = 0;
  w.told.length = 0;
  return w;
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("which copy a page gets (72a)", () => {
  it("is always the editor's while the editor answers", async () => {
    const w = await home();
    for (const address of ["/recipe/soup", "/groups", "/tags/dessert", "/"]) {
      const got = await w.get(address);
      expect(got.text, address).not.toBe("editor /away");
      expect(got.ms, address).toBeLessThan(50);
    }
    expect(w.ofSite()).toEqual([]);
  });

  it("draws a page never opened, and keeps the offline page for the rest", async () => {
    const w = await home();
    w.editor.state = "refuses";
    for (const address of [
      "/recipe/stew",
      "/recipes/3",
      "/groups",
      "/group/christmas",
      "/tags/dessert",
      "/holidays/christmas",
    ]) {
      expect((await w.get(address)).text, address).toBe("editor /away");
    }
    for (const address of ["/settings", "/recipe/stew/edit", "/curator"]) {
      expect((await w.get(address)).text, address).toBe("editor /offline");
    }
  });

  it("shows a kept page before the library's, unless the library is newer", async () => {
    const w = await home();
    await w.get("/recipe/soup");
    w.editor.state = "refuses";
    expect((await w.get("/recipe/soup")).text).toContain("Soup");

    /* The recipe changed since, and the public site has the change. */
    w.site.asOf = Date.now();
    w.site.names.soup = "Better soup";
    expect(await w.message({ type: "ask-site" })).toEqual({ state: "newer" });
    expect((await w.get("/recipe/soup")).text).toBe("editor /away");
  });

  it("leaves an unchanged kept page alone when the library is newer", async () => {
    const w = await home();
    await w.get("/recipe/soup");
    w.editor.state = "refuses";
    w.site.asOf = Date.now();
    await w.message({ type: "ask-site" });
    expect((await w.get("/recipe/soup")).text).toContain("Soup");
  });

  it("names the recipes whose kept page is newer than the library", async () => {
    const w = await home();
    w.editor.names.soup = "Best soup";
    await w.settle(1_000);
    await w.get("/recipe/soup");
    await w.get("/recipe/stew");
    w.editor.state = "refuses";
    expect(await w.message({ type: "newer-pages" })).toEqual({
      slugs: ["soup"],
    });
  });
});

describe("noticing the editor is gone, and back (72a)", () => {
  it("takes a couple of seconds the first time and half of one after", async () => {
    const w = await home();
    w.editor.state = "silent";
    const first = await w.get("/recipe/stew");
    expect(first.text).toBe("editor /away");
    expect(first.ms).toBeLessThan(2_500);
    w.editor.state = "refuses";
    await w.get("/groups");
    w.editor.state = "silent";
    expect((await w.get("/recipe/soup")).ms).toBeLessThan(600);
  });

  it("asks at once on mobile data", async () => {
    const w = await home();
    w.editor.state = "silent";
    w.network.type = "cellular";
    expect((await w.get("/recipe/stew")).ms).toBeLessThan(1_600);
  });

  it("remembers it after the worker's memory: a soft navigation errors at once", async () => {
    const w = await home();
    w.editor.state = "silent";
    await w.get("/groups");
    const soft = await w.get("/recipe/stew?_rsc=1", { mode: "cors" });
    expect(soft.type).toBe("error");
    expect(soft.ms).toBeLessThan(50);
  });

  it("gives up on a soft navigation the editor leaves unanswered", async () => {
    const w = await home();
    w.editor.state = "silent";
    const soft = await w.get("/groups", {
      mode: "cors",
      headers: { rsc: "1" },
    });
    expect(soft.type).toBe("error");
    expect(soft.ms).toBeLessThan(2_500);
  });

  it("goes back to the editor with the first answer, and tells the pages", async () => {
    const w = await home();
    w.editor.state = "refuses";
    await w.get("/groups");
    /* At once: the first page opened back home is the editor's. */
    w.editor.state = "up";
    expect((await w.get("/groups")).text).toBe("editor /groups");
    expect(w.told).toEqual([{ type: "editor-back" }]);
    const soft = await w.get("/recipe/stew?_rsc=1", { mode: "cors" });
    expect(soft.type).toBe("basic");
  });

  it("takes a page's word that the editor answered", async () => {
    const w = await home();
    w.editor.state = "refuses";
    await w.get("/groups");
    w.editor.state = "up";
    await w.message({ type: "editor-reached" });
    expect(w.told).toEqual([{ type: "editor-back" }]);
    expect((await w.get("/groups")).text).toBe("editor /groups");
  });
});

describe("the library kept on the device (72a)", () => {
  it("is fetched at home, and again only when the content moved", async () => {
    const w = await home();
    expect(Object.keys((await w.kept()).recipes)).toEqual(["soup", "stew"]);
    const fetches = () =>
      w.asked.filter(({ url }) => url === `${ORIGIN}/library/all`).length;
    await w.settle(11 * 60_000);
    await w.message({ type: "keep-search" });
    expect(fetches()).toBe(0);
    w.editor.stamp = "r2";
    w.editor.names.pie = "Pie";
    await w.get("/search/all", { mode: "cors" });
    await w.message({ type: "keep-search" });
    expect(fetches()).toBe(1);
    expect(Object.keys((await w.kept()).recipes)).toContain("pie");
  });

  it("stays the device's when the public site is older", async () => {
    const w = await home();
    w.editor.state = "refuses";
    w.site.asOf = Date.now() - DAY;
    expect(await w.message({ type: "ask-site" })).toEqual({ state: "same" });
    /* A few bytes asked for, not the library. */
    expect(w.ofSite().map(({ url }) => url)).toEqual([`${SITE}/library/about`]);
    expect(Object.keys((await w.kept()).recipes)).not.toContain("cake");
  });

  it("is the public site's when newer, search with it, until back home", async () => {
    const w = await home();
    w.editor.state = "refuses";
    await w.settle(1_000);
    w.site.asOf = Date.now();
    expect(await w.message({ type: "ask-site" })).toEqual({ state: "newer" });
    expect(Object.keys((await w.kept()).recipes)).toContain("cake");
    const found = await w.get("/search/all", { mode: "cors" });
    expect(found.text).toBe(`["site"]`);

    w.editor.state = "up";
    await w.settle(15_000);
    await w.get("/search");
    expect((await w.get("/search/all", { mode: "cors" })).text).toBe(
      `["editor r1"]`,
    );
    await w.message({ type: "keep-search" });
    await w.settle(1_000);
    expect(Object.keys((await w.kept()).recipes)).not.toContain("cake");
    w.editor.state = "refuses";
    const groups = await w.get("/search/ingredients", { mode: "cors" });
    expect(groups.text).toBe(`["editor r1"]`);
  });

  it("comes from the public site alone on a device that kept none", async () => {
    const w = await world();
    await w.signIn();
    w.editor.state = "refuses";
    expect((await w.get("/recipe/cake")).text).toBe("editor /away");
    w.site.asOf = Date.now();
    await w.message({ type: "ask-site" });
    expect(Object.keys((await w.kept()).recipes)).toContain("cake");
  });

  it("opens a saved recipe never opened here", async () => {
    const w = await home();
    expect(
      await w.message({ type: "saved-list", slugs: ["stew", "lost"] }),
    ).toEqual({ type: "saved-list", slugs: ["stew"] });
  });

  it("says so when the public site fails, and keeps what it has", async () => {
    const w = await home();
    w.editor.state = "refuses";
    w.site.state = "refuses";
    expect(await w.message({ type: "ask-site" })).toEqual({ state: "failed" });
    expect(Object.keys((await w.kept()).recipes)).toEqual(["soup", "stew"]);
  });
});

describe("what the public site is told (72a)", () => {
  it("is an address asked for: no cookies, no referrer, never a write", async () => {
    const w = await home();
    w.editor.state = "refuses";
    await w.get("/groups");
    w.site.asOf = Date.now();
    await w.message({ type: "ask-site" });
    const photo = await w.get(
      "/image/uploads/recipe/cake/uploads/a.jpg/a-w828q75.webp",
      { mode: "no-cors" },
    );
    /* At a width it publishes. */
    expect(photo.text).toBe(
      "site /image/uploads/recipe/cake/uploads/a.jpg/a-w1200q75.webp",
    );
    expect(w.ofSite().length).toBeGreaterThan(5);
    for (const { url, init } of w.ofSite()) {
      expect(init.credentials, url).toBe("omit");
      expect(init.referrerPolicy, url).toBe("no-referrer");
      expect(init.method ?? "GET", url).toBe("GET");
      expect(init.body, url).toBeUndefined();
      expect(url).toMatch(
        /^https:\/\/site\.example\/(?:library\/(?:about|all)|search\/[a-z-]+|image\/uploads\/)/,
      );
    }
  });

  it("goes to a changed address, once the editor has said it", async () => {
    const w = await home();
    /* The site moved: from its first address to its own domain. */
    await w.message({ type: "site", address: "https://first.example" });
    await w.message({ type: "site", address: `${SITE}/` });
    w.editor.state = "refuses";
    w.site.asOf = Date.now();
    expect(await w.message({ type: "ask-site" })).toEqual({ state: "newer" });
    expect(Object.keys((await w.kept()).recipes)).toContain("cake");
    expect(w.asked.some(({ url }) => url.includes("first.example"))).toBe(
      false,
    );
  });

  it("is nothing at home, and nothing with no address set", async () => {
    const w = await home();
    await w.get("/recipe/soup");
    await w.message({ type: "site", address: null });
    w.editor.state = "refuses";
    await w.get("/recipe/stew");
    expect(await w.message({ type: "ask-site" })).toEqual({ state: "none" });
    await w.get("/image/uploads/recipe/cake/uploads/a.jpg/a-w828q75.webp", {
      mode: "no-cors",
    });
    expect(w.ofSite()).toEqual([]);
  });

  it("takes https addresses only, and never the editor's own", async () => {
    for (const address of [
      "http://site.example",
      "http://localhost:3000",
      "javascript:alert(1)",
      ORIGIN,
      "nonsense",
      7,
    ]) {
      const w = await world();
      await w.signIn();
      await w.message({ type: "site", address });
      w.editor.state = "refuses";
      expect(await w.message({ type: "ask-site" }), String(address)).toEqual({
        state: "none",
      });
    }
  });
});

describe("what only the owner sees", () => {
  const ofMine = (w: Awaited<ReturnType<typeof world>>) =>
    w.asked.filter(({ url }) => url.endsWith("/library/mine"));

  it("is kept at home, and read with the editor out of reach", async () => {
    const w = await home();
    w.editor.state = "refuses";
    expect(await w.mine()).toBe("my leftovers");
    for (const address of ["/leftovers", "/made?month=2026-12", "/books"]) {
      expect((await w.get(address)).text, address).toBe("editor /away");
    }
    /* The public site is never asked for it. */
    await w.message({ type: "ask-site" });
    expect(w.ofSite().filter(({ url }) => /mine/.test(url))).toEqual([]);
  });

  it("is sent again only when it changed, and the pages are told", async () => {
    const w = await home();
    await w.message({ type: "keep-mine" });
    expect(ofMine(w)).toHaveLength(1);
    expect(w.told).toEqual([]);
    w.editor.mine = "eaten";
    await w.message({ type: "keep-mine" });
    expect(w.told).toEqual([{ type: "mine-kept" }]);
    expect(await w.mine()).toBe("eaten");
  });

  it("goes when the editor no longer knows the owner", async () => {
    const w = await home();
    w.editor.mine = null;
    await w.message({ type: "keep-mine" });
    expect(await w.mine()).toBeUndefined();
  });

  it("goes at sign-out, and is never asked for a guest", async () => {
    const w = await home();
    await w.message({ type: "purge", until: null });
    expect(await w.mine()).toBeUndefined();
    w.asked.length = 0;
    await w.message({ type: "keep-mine" });
    await w.message({ type: "keep-search" }, 1_000);
    expect(ofMine(w)).toEqual([]);
    expect(await w.mine()).toBeUndefined();
  });

  it("is not put back by an answer that comes after a sign-out", async () => {
    const w = await home();
    w.editor.mine = "someone's";
    /* Asked, and signed out before the copy is kept. */
    void w.message({ type: "keep-mine" }, 0);
    void w.message({ type: "purge", until: null }, 0);
    await w.settle(1_000);
    expect(await w.mine()).toBeUndefined();
  });

  it("is never served past the session", async () => {
    const w = await world();
    await w.signIn(Date.now() + 60_000);
    await w.message({ type: "keep-mine" });
    expect(await w.mine()).toBe("my leftovers");
    await w.settle(61_000);
    expect(await w.mine()).toBeUndefined();
  });
});

describe("signed out (72a)", () => {
  it("deletes the library and the address, and draws nothing", async () => {
    const w = await home();
    await w.message({ type: "purge", until: null });
    w.editor.state = "refuses";
    expect((await w.get("/recipe/stew")).text).toBe("editor /offline");
    expect(w.stores.get("library-v1")?.size ?? 0).toBe(0);
    expect(await w.message({ type: "ask-site" })).toEqual({ state: "none" });
    expect(w.ofSite()).toEqual([]);
    expect(OWN_CACHE.test("library-v1")).toBe(true);
  });

  it("keeps nothing for a guest", async () => {
    const w = await world();
    await w.signIn(null);
    await w.message({ type: "keep-search" });
    expect(await w.kept()).toBeUndefined();
    w.editor.state = "refuses";
    expect((await w.get("/groups")).text).toBe("editor /offline");
  });

  it("serves no library past the session", async () => {
    const w = await home();
    await w.settle(DAY + 1_000);
    expect(await w.kept()).toBeUndefined();
    w.editor.state = "refuses";
    expect((await w.get("/groups")).text).toBe("editor /offline");
  });
});

describe("the pages `/away` draws (72a)", () => {
  const { isAwayPage } = (() => {
    const context = vm.createContext({ self: {}, URL });
    vm.runInContext(read("sw-routes.js"), context);
    return (
      context.self as {
        swRoutes: { isAwayPage: (pathname: string) => boolean };
      }
    ).swRoutes;
  })();

  it("are the ones the worker sends it", () => {
    for (const pathname of [
      "/",
      "/recipes",
      "/recipes/2",
      "/recipes/new",
      "/groups",
      "/groups/4",
      "/group/christmas",
      "/group/christmas/edit",
      "/new-group",
      "/recipe/soup",
      "/recipe/soup/",
      "/recipe/soup/edit",
      "/recipe/new",
      "/tags",
      "/tags/dessert",
      "/tags/dessert/edit",
      "/holidays",
      "/holidays/christmas",
      "/drinks",
      "/drinks/x",
      "/featured-recipes",
      "/featured-recipe/abc",
      "/featured-recipe/new",
      "/bookmarks",
      "/shopping",
      "/search",
      "/make",
      "/make/x",
      "/in-season",
      "/in-season/",
      "/compare",
      "/year",
      "/year/2026",
      "/year/2026/",
      "/year/new",
      "/year/0026",
      "/drinks/round",
      "/drinks/party",
      "/drinks/menu",
      "/drinks/bar",
      "/leftovers",
      "/made",
      "/books",
      "/books/",
      "/books/01kd0000000000000000000000",
      "/books/short",
      "/made/photo/01kd0000000000000000000000.webp",
      "/settings",
      "/away",
      "/offline",
      "/outbox",
      "/outbox/",
      "/outbox/x",
      "/share",
    ]) {
      /* What waits to be sent is the editor's own, and needs no library. */
      expect(
        awayPageOf(pathname) !== undefined ||
          bookPageOf(pathname) !== undefined ||
          isOutbox(pathname),
        pathname,
      ).toBe(isAwayPage(pathname));
    }
  });

  it("draw a link in place, but for home and a newer kept recipe", () => {
    expect(drawsHere("/recipe/soup", [])).toBe(true);
    expect(drawsHere("/recipe/soup", ["soup"])).toBe(false);
    expect(drawsHere("/", [])).toBe(false);
    expect(drawsHere("/shopping", [])).toBe(false);
    expect(editorDrawsHere("/recipe/soup", ["soup"])).toBe(false);
    expect(editorDrawsHere("/make", [])).toBe(true);
    expect(editorDrawsHere("/year/2026", [])).toBe(true);
    expect(editorDrawsHere("/drinks/bar", [])).toBe(false);
  });
});
