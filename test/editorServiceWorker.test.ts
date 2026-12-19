// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, it, vi } from "vitest";
import {
  canRegister,
  isKeptPath,
  OWN_CACHE,
  PURGE_PENDING,
  scriptUrl,
  sessionChanged,
  sessionMarker,
  shouldRegister,
  workerBuild,
} from "../websites/recipe-website/editor/src/pwa/serviceWorkerRules";

/*
 * 64b (69b): the editor's service worker. Its routing table
 * (`public/sw-routes.js`) on its own, then `public/sw.js` itself in a
 * sandbox with an in-memory Cache Storage and a stubbed `fetch`: online,
 * every page is the network's; offline, the four kept pages are the kept
 * copies and every other page is the offline page.
 */
const PUBLIC = path.resolve(
  __dirname,
  "../websites/recipe-website/editor/public",
);
const ROUTES_JS = readFileSync(path.join(PUBLIC, "sw-routes.js"), "utf8");
const SW_JS = readFileSync(path.join(PUBLIC, "sw.js"), "utf8");
/* 64d: the shopping outbox's Background Sync, its own script. */
const SHOPPING_JS = readFileSync(path.join(PUBLIC, "sw-shopping.js"), "utf8");
const PUSH_JS = readFileSync(path.join(PUBLIC, "sw-push.js"), "utf8");
const ORIGIN = "https://recipes.example";
const DAY = 24 * 60 * 60 * 1000;

type Kind = "none" | "static" | "page" | "navigate";
type Routes = {
  route: (
    request: { method: string; url: string; mode: string; range?: boolean },
    origin: string,
  ) => Kind;
};

function loadRoutes(): Routes {
  const sandbox = { self: {} as { swRoutes?: Routes }, URL };
  vm.runInNewContext(ROUTES_JS, sandbox);
  return sandbox.self.swRoutes!;
}

describe("the routing table (sw-routes.js)", () => {
  const { route } = loadRoutes();
  const nav = (path: string) =>
    route({ method: "GET", url: ORIGIN + path, mode: "navigate" }, ORIGIN);
  const get = (path: string, mode = "cors") =>
    route({ method: "GET", url: ORIGIN + path, mode }, ORIGIN);

  it("keeps the four pages, and only those", () => {
    for (const path of [
      "/",
      "/bookmarks",
      "/shopping",
      "/shopping?list=01abc",
      "/recipe/onion-soup",
      "/recipe/onion-soup/",
      "/recipe/onion-soup?scale=2",
    ]) {
      expect(nav(path), path).toBe("page");
    }
    for (const path of [
      "/recipe/onion-soup/edit",
      "/recipe/onion-soup/copy",
      "/recipes",
      "/groups",
      "/curator",
      "/settings",
      "/offline",
      "/search",
      "/search?q=soup",
      "/login",
      "/login?redirectTo=%2Fshopping",
      "/bookmarks/x",
    ]) {
      expect(nav(path), path).toBe("navigate");
    }
  });

  it("r01: never handles /search/*, as data or as a navigation", () => {
    for (const path of [
      "/search/all",
      "/search/version",
      "/search/ingredients",
      "/search/groups",
      "/search/terms",
      "/search/term-descriptions",
    ]) {
      expect(get(path), path).toBe("none");
      expect(nav(path), path).toBe("none");
    }
  });

  it("never handles /api/*, the manifest or its own scripts", () => {
    for (const path of [
      "/api/version",
      "/api/shopping",
      "/api/agent/waiting/count",
      "/manifest.webmanifest",
      "/sw.js?build=x",
      "/sw-routes.js?build=x",
    ]) {
      expect(get(path), path).toBe("none");
      expect(nav(path), path).toBe("none");
    }
  });

  it("caches /_next/static/ first, and nothing else that is not a page", () => {
    expect(get("/_next/static/chunks/app-abc123.js", "no-cors")).toBe("static");
    expect(get("/_next/static/media/font.woff2")).toBe("static");
    for (const path of [
      "/icons/icon-192.png",
      "/image/onion-soup/photo.webp",
      "/uploads/onion-soup/photo.jpg",
      "/favicon.ico",
      /* An RSC fetch (a soft navigation, a prefetch) is no navigation. */
      "/recipe/onion-soup?_rsc=1x2y",
      "/shopping",
    ]) {
      expect(get(path), path).toBe("none");
    }
  });

  it("never handles a non-GET, a Range request or another origin", () => {
    expect(
      route({ method: "POST", url: ORIGIN + "/", mode: "navigate" }, ORIGIN),
    ).toBe("none");
    expect(
      route(
        { method: "POST", url: ORIGIN + "/shopping", mode: "cors" },
        ORIGIN,
      ),
    ).toBe("none");
    expect(
      route(
        {
          method: "GET",
          url: ORIGIN + "/_next/static/x.js",
          mode: "cors",
          range: true,
        },
        ORIGIN,
      ),
    ).toBe("none");
    expect(
      route(
        { method: "GET", url: "https://cdn.example/", mode: "navigate" },
        ORIGIN,
      ),
    ).toBe("none");
  });
});

// --- sw.js in a sandbox -------------------------------------------------------

/** An in-memory Cache Storage, keyed by absolute URL. */
function fakeCaches() {
  const stores = new Map<string, Map<string, Response>>();
  /** Run before each `caches.open`: a test's way into the worker's gaps. */
  const hooks: { beforeOpen?: (name: string) => Promise<void> } = {};
  const abs = (key: Request | string) =>
    new URL(typeof key === "string" ? key : key.url, ORIGIN).href;
  const strip = (href: string) => href.replace(/[?#].*$/, "");
  const open = async (name: string) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const store = stores.get(name)!;
    return {
      match: async (
        key: Request | string,
        options?: { ignoreSearch?: boolean },
      ) => {
        const href = abs(key);
        const hit =
          store.get(href) ??
          (options?.ignoreSearch
            ? [...store.entries()].find(([k]) => strip(k) === strip(href))?.[1]
            : undefined);
        return hit?.clone();
      },
      put: async (key: Request | string, response: Response) => {
        store.set(abs(key), response.clone());
      },
      delete: async (
        key: Request | string,
        options?: { ignoreSearch?: boolean },
      ) => {
        const href = abs(key);
        if (!options?.ignoreSearch) return store.delete(href);
        let deleted = false;
        for (const k of [...store.keys()]) {
          if (strip(k) === strip(href)) deleted = store.delete(k) || deleted;
        }
        return deleted;
      },
      keys: async (
        key?: Request | string,
        options?: { ignoreSearch?: boolean },
      ) =>
        [...store.keys()]
          .filter(
            (k) =>
              key === undefined ||
              k === abs(key) ||
              (options?.ignoreSearch && strip(k) === strip(abs(key))),
          )
          .map((href) => new Request(href)),
    };
  };
  return {
    stores,
    hooks,
    api: {
      open: async (name: string) => {
        if (hooks.beforeOpen) await hooks.beforeOpen(name);
        return open(name);
      },
      keys: async () => [...stores.keys()],
      delete: async (name: string) => stores.delete(name),
      has: async (name: string) => stores.has(name),
      match: async () => undefined,
    },
  };
}

const html = (body: string) =>
  new Response(`<!doctype html><html><body>${body}</body></html>`, {
    status: 200,
    headers: { "content-type": "text/html" },
  });

/** A basic (same-origin) response, as a real fetch gives one. */
function basic(response: Response): Response {
  Object.defineProperty(response, "type", { value: "basic" });
  return response;
}

function loadWorker() {
  const listeners = new Map<string, (event: unknown) => void>();
  const store = fakeCaches();
  const fetchStub =
    vi.fn<(input: Request | string, init?: RequestInit) => Promise<Response>>();
  const self: Record<string, unknown> = {
    location: {
      href: `${ORIGIN}/sw.js?build=b1`,
      origin: ORIGIN,
    },
    addEventListener: (type: string, fn: (event: unknown) => void) =>
      listeners.set(type, fn),
    clients: { claim: async () => undefined },
    skipWaiting: async () => undefined,
  };
  /** The worker's clock, moved on by `advance`. */
  const clock = { offset: 0 };
  class WorkerDate extends Date {
    static now() {
      return Date.now() + clock.offset;
    }
  }
  const context = vm.createContext({
    self,
    Date: WorkerDate,
    caches: store.api,
    fetch: (input: Request | string, init?: RequestInit) =>
      fetchStub(input, init),
    Request,
    Response,
    Headers,
    URL,
    console,
    importScripts: (url: string) => {
      if (url === "/sw-shopping.js?build=b1") {
        vm.runInContext(SHOPPING_JS, context);
        return;
      }
      /* 69n: the push handlers load too (`editorPushWorker.test.ts`). */
      if (url === "/sw-push.js?build=b1") {
        vm.runInContext(PUSH_JS, context);
        return;
      }
      expect(url).toBe("/sw-routes.js?build=b1");
      vm.runInContext(ROUTES_JS, context);
    },
  });
  vm.runInContext(SW_JS, context);

  /** Dispatch a fetch: the worker's answer, or null when it let it pass. */
  async function request(
    path: string,
    mode = "navigate",
    clientId = "",
  ): Promise<Response | null> {
    const pending: Promise<unknown>[] = [];
    let answer: Promise<Response> | null = null;
    const req = new Request(ORIGIN + path);
    Object.defineProperty(req, "mode", { value: mode });
    listeners.get("fetch")!({
      request: req,
      resultingClientId: clientId,
      respondWith: (p: Promise<Response>) => (answer = p),
      waitUntil: (p: Promise<unknown>) => pending.push(p),
    });
    const response = answer ? await answer : null;
    await Promise.all(pending);
    return response;
  }

  /**
   * Install, then (unless `session: "untold"`) tell the worker a signed-in
   * session that ends in a day: it keeps nothing under any other.
   */
  async function install({
    session = Date.now() + DAY,
  }: { session?: number | null | "untold" } = {}) {
    const pending: Promise<unknown>[] = [];
    listeners.get("install")!({
      waitUntil: (p: Promise<unknown>) => pending.push(p),
    });
    await Promise.all(pending);
    if (session !== "untold") {
      await message({ type: "session", until: session });
    }
  }

  /**
   * Post a message from the page `sourceId`, without waiting: `reply` is
   * the worker's first answer as it comes, `settled` its `waitUntil`s.
   */
  function post(data: Record<string, unknown>, sourceId = "page") {
    const pending: Promise<unknown>[] = [];
    let answer: (m: Record<string, unknown>) => void = () => undefined;
    const reply = new Promise<Record<string, unknown>>((resolve) => {
      answer = resolve;
    });
    listeners.get("message")!({
      data,
      source: { id: sourceId },
      ports: [{ postMessage: (m: Record<string, unknown>) => answer(m) }],
      waitUntil: (p: Promise<unknown>) => pending.push(p),
    });
    return { reply, settled: Promise.all(pending) };
  }

  /** Post a message and wait it out: the worker's reply, if any. */
  async function message(
    data: Record<string, unknown>,
    sourceId = "page",
  ): Promise<Record<string, unknown> | undefined> {
    const { reply, settled } = post(data, sourceId);
    await settled;
    return Promise.race([reply, Promise.resolve(undefined)]);
  }

  /** A kept page's copy, as stored. */
  const kept = (path: string) =>
    store.stores.get("pages-v1")?.get(ORIGIN + path);

  return {
    request,
    install,
    message,
    post,
    hooks: store.hooks,
    advance: (ms: number) => {
      clock.offset += ms;
    },
    kept,
    fetchStub,
    stores: store.stores,
    /** 64d: dispatch a Background Sync; what it waited on, if anything. */
    sync: (tag: string) => {
      const waited: Promise<unknown>[] = [];
      listeners.get("sync")?.({
        tag,
        waitUntil: (p: Promise<unknown>) => waited.push(p),
      });
      return waited;
    },
    hasSync: () => listeners.has("sync"),
    listens: (type: string) => listeners.has(type),
  };
}

/** The server: each path's page, read when fetched; `null` is no network. */
function serve(
  worker: ReturnType<typeof loadWorker>,
  pages: Record<string, string | null>,
) {
  worker.fetchStub.mockImplementation(async (input) => {
    const url = new URL(typeof input === "string" ? input : input.url, ORIGIN);
    const page = pages[url.pathname + url.search] ?? pages[url.pathname];
    if (page === null || pages.offline === null) {
      throw new TypeError("Failed to fetch");
    }
    if (page === undefined) return basic(new Response("", { status: 404 }));
    return basic(html(page));
  });
}

describe("sw.js", () => {
  it("loads the shopping outbox's Background Sync (64d), and answers only its tag", () => {
    const worker = loadWorker();
    expect(worker.hasSync()).toBe(true);
    expect(worker.sync("something-else")).toEqual([]);
  });

  it("loads the push handlers (69n) beside its own", () => {
    const worker = loadWorker();
    for (const type of [
      "install",
      "activate",
      "message",
      "fetch",
      "push",
      "notificationclick",
    ]) {
      expect(worker.listens(type), type).toBe(true);
    }
  });

  it("install keeps the offline page in this build's shell", async () => {
    const worker = loadWorker();
    serve(worker, { "/offline": "You're offline" });
    await worker.install();
    expect([...worker.stores.get("shell-b1")!.keys()]).toEqual([
      `${ORIGIN}/offline`,
    ]);
  });

  it("install fails without the offline page (the old worker stays)", async () => {
    const worker = loadWorker();
    serve(worker, {});
    await expect(worker.install()).rejects.toThrow(/offline page/);
  });

  it("online, a kept page is always the network's, never the copy", async () => {
    const worker = loadWorker();
    const pages: Record<string, string | null> = {
      "/offline": "offline",
      "/shopping": "eggs",
    };
    serve(worker, pages);
    await worker.install();
    expect(await (await worker.request("/shopping"))!.text()).toContain("eggs");
    pages["/shopping"] = "eggs, milk";
    const second = await worker.request("/shopping");
    expect(await second!.text()).toContain("eggs, milk");
    /* An error page online is the error page: no copy stands in. */
    worker.fetchStub.mockResolvedValueOnce(
      basic(new Response("Bad gateway", { status: 502 })),
    );
    const failing = await worker.request("/shopping");
    expect(failing!.status).toBe(502);
  });

  it("offline, the four pages are their kept copies; others the offline page", async () => {
    const worker = loadWorker();
    const pages: Record<string, string | null> = {
      "/offline": "You're offline",
      "/": "home",
      "/bookmarks": "saved",
      "/shopping": "eggs",
      "/recipe/onion-soup": "Onion Soup",
      "/groups": "plans",
    };
    serve(worker, pages);
    await worker.install();
    for (const path of [
      "/",
      "/bookmarks",
      "/shopping",
      "/recipe/onion-soup",
      "/groups",
    ]) {
      await worker.request(path);
    }
    /* Only the four were kept. */
    expect([...worker.stores.get("pages-v1")!.keys()].sort()).toEqual(
      [
        `${ORIGIN}/`,
        `${ORIGIN}/bookmarks`,
        `${ORIGIN}/recipe/onion-soup`,
        `${ORIGIN}/shopping`,
      ].sort(),
    );

    pages.offline = null;
    const body = async (path: string) =>
      (await (await worker.request(path))!.text()).replace(/<[^>]+>/g, "");
    expect(await body("/")).toBe("home");
    expect(await body("/bookmarks")).toBe("saved");
    expect(await body("/shopping")).toBe("eggs");
    expect(await body("/recipe/onion-soup")).toBe("Onion Soup");
    /* Another search on a kept recipe: the recipe's copy. */
    expect(await body("/recipe/onion-soup?scale=2")).toBe("Onion Soup");
    /* Another list is not the main list's copy. */
    expect(await body("/shopping?list=01abc")).toBe("You're offline");
    /* Visited, but not one of the four. */
    expect(await body("/groups")).toBe("You're offline");
    expect(await body("/recipe/never-opened")).toBe("You're offline");
    expect(await body("/login")).toBe("You're offline");
  });

  it("a redirect (signed out) or an error is never kept", async () => {
    const worker = loadWorker();
    serve(worker, { "/offline": "offline" });
    await worker.install();
    const redirected = basic(html("Sign in"));
    Object.defineProperty(redirected, "redirected", { value: true });
    worker.fetchStub.mockResolvedValueOnce(redirected);
    await worker.request("/shopping");
    worker.fetchStub.mockResolvedValueOnce(
      basic(new Response("oops", { status: 500 })),
    );
    await worker.request("/recipe/onion-soup");
    expect(worker.stores.get("pages-v1")?.size ?? 0).toBe(0);
  });

  it("leaves /search/* and /api/* to the network", async () => {
    const worker = loadWorker();
    serve(worker, { "/offline": "offline" });
    await worker.install();
    worker.fetchStub.mockClear();
    expect(await worker.request("/search/all", "cors")).toBeNull();
    expect(await worker.request("/search/version", "cors")).toBeNull();
    expect(await worker.request("/api/version", "cors")).toBeNull();
    expect(worker.fetchStub).not.toHaveBeenCalled();
  });

  it("serves /_next/static/ from the cache once kept", async () => {
    const worker = loadWorker();
    serve(worker, { "/offline": "offline", "/_next/static/a.js": "js" });
    await worker.install();
    await worker.request("/_next/static/a.js", "no-cors");
    worker.fetchStub.mockClear();
    const again = await worker.request("/_next/static/a.js", "no-cors");
    expect(await again!.text()).toContain("js");
    expect(worker.fetchStub).not.toHaveBeenCalled();
  });
});

describe("sw.js: sessions, purges, soft navigations (69b review)", () => {
  const HOUR = 60 * 60 * 1000;

  it("keeps a page only under a known owner session, stamped with its end", async () => {
    const worker = loadWorker();
    serve(worker, { "/offline": "offline", "/shopping": "eggs", "/": "home" });
    /* Never told whose session: nothing kept. */
    await worker.install({ session: "untold" });
    await worker.request("/");
    expect(worker.kept("/")).toBeUndefined();

    const until = Date.now() + 90 * 24 * HOUR;
    await worker.message({ type: "session", until });
    await worker.request("/shopping");
    const copy = worker.kept("/shopping")!;
    expect(copy.headers.get("x-kept-until")).toBe(String(until));
    expect(Number(copy.headers.get("x-kept-at"))).toBeGreaterThan(
      Date.now() - 5_000,
    );

    /* A guest's page is never kept (D8). */
    await worker.message({ type: "session", until: null });
    await worker.request("/");
    expect(worker.kept("/")).toBeUndefined();

    /* Nor under a session record it can't read. */
    worker.stores
      .get("meta-v1")!
      .set(
        `${ORIGIN}/__session__`,
        new Response(JSON.stringify({ until: "soon" })),
      );
    await worker.request("/");
    expect(worker.kept("/")).toBeUndefined();
  });

  it("never serves a copy past its session's end, and drops only that copy", async () => {
    const worker = loadWorker();
    const pages: Record<string, string | null> = {
      "/offline": "You're offline",
      "/shopping": "eggs",
      "/recipe/crepes": "Crepes",
      "/recipe/crepes?scale=2": "Crepes for 8",
    };
    serve(worker, pages);
    await worker.install({ session: Date.now() + HOUR });
    await worker.request("/shopping");
    await worker.request("/recipe/crepes");
    await worker.request("/recipe/crepes?scale=2");
    expect(worker.kept("/shopping")).toBeDefined();
    worker.advance(2 * HOUR);
    pages.offline = null;
    const answer = await worker.request("/shopping");
    expect(await answer!.text()).toContain("You're offline");
    expect(worker.kept("/shopping")).toBeUndefined();
    /* Another search falls back to the bare copy: only it goes. */
    await worker.request("/recipe/crepes?scale=3");
    expect(worker.kept("/recipe/crepes")).toBeUndefined();
    expect(worker.kept("/recipe/crepes?scale=2")).toBeDefined();
  });

  it("purge deletes every cache it keeps, records the session and fetches the shell again", async () => {
    const worker = loadWorker();
    const pages: Record<string, string | null> = {
      "/offline": "owner's offline",
      "/shopping": "eggs",
      "/_next/static/a.js": "js",
    };
    serve(worker, pages);
    await worker.install();
    await worker.request("/shopping");
    await worker.request("/_next/static/a.js", "no-cors");
    worker.stores.set("someone-elses", new Map());

    pages["/offline"] = "guest's offline";
    /* The reply comes once the caches are gone and the session written;
     * the shell is fetched after it, so a slow link never holds it. */
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const serveOffline = worker.fetchStub.getMockImplementation()!;
    worker.fetchStub.mockImplementationOnce(async (input, init) => {
      await held;
      return serveOffline(input, init);
    });
    const purge = worker.post({ type: "purge", until: null });
    expect(await purge.reply).toEqual({ type: "purged" });
    expect(worker.stores.get("shell-b1")?.get(`${ORIGIN}/offline`)).toBe(
      undefined,
    );
    release();
    await purge.settled;
    expect(worker.kept("/shopping")).toBeUndefined();
    expect(
      worker.stores.get("static-v1")?.has(`${ORIGIN}/_next/static/a.js`),
    ).toBeFalsy();
    expect(worker.stores.has("someone-elses")).toBe(true);
    const shell = worker.stores.get("shell-b1")!.get(`${ORIGIN}/offline`)!;
    expect(await shell.text()).toContain("guest's offline");
    const session = worker.stores.get("meta-v1")!.get(`${ORIGIN}/__session__`)!;
    expect(await session.json()).toEqual({ until: null });
  });

  it("a copy whose fetch began before a purge is never put", async () => {
    const worker = loadWorker();
    serve(worker, { "/offline": "offline" });
    await worker.install();
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    worker.fetchStub.mockImplementationOnce(async () => {
      await held;
      return basic(html("owner's list"));
    });
    const navigation = worker.request("/shopping");
    /* Signed in as someone else: a session, but not the one fetched. */
    await worker.message({ type: "purge", until: Date.now() + DAY });
    release();
    await navigation;
    expect(worker.kept("/shopping")).toBeUndefined();
  });

  it("keeps a page reached by a soft navigation, fetched as a page", async () => {
    const worker = loadWorker();
    serve(worker, { "/offline": "offline", "/shopping": "eggs" });
    await worker.install();
    worker.fetchStub.mockClear();
    await worker.message({ type: "keep", url: "/shopping" });
    expect(worker.fetchStub).toHaveBeenCalledWith(
      "/shopping",
      expect.objectContaining({
        credentials: "same-origin",
        redirect: "manual",
      }),
    );
    expect(await worker.kept("/shopping")!.text()).toContain("eggs");

    /* Only the four pages; never another origin. */
    worker.fetchStub.mockClear();
    await worker.message({ type: "keep", url: "/groups" });
    await worker.message({ type: "keep", url: "https://elsewhere.example/" });
    expect(worker.fetchStub).not.toHaveBeenCalled();

    /* A redirect (signed out) is not kept. */
    const redirect = new Response(null, { status: 302 });
    Object.defineProperty(redirect, "type", { value: "opaqueredirect" });
    worker.fetchStub.mockResolvedValueOnce(redirect);
    await worker.message({ type: "keep", url: "/recipe/onion-soup" });
    expect(worker.kept("/recipe/onion-soup")).toBeUndefined();
  });

  it("drops the copy of a page that is now 404 or 410", async () => {
    const worker = loadWorker();
    const pages: Record<string, string | null> = {
      "/offline": "offline",
      "/recipe/onion-soup": "Onion Soup",
      "/recipe/crepes": "Crepes",
    };
    serve(worker, pages);
    await worker.install();
    await worker.request("/recipe/onion-soup");
    await worker.request("/recipe/crepes");
    delete pages["/recipe/onion-soup"];
    await worker.request("/recipe/onion-soup");
    expect(worker.kept("/recipe/onion-soup")).toBeUndefined();
    worker.advance(10 * 60_000);
    worker.fetchStub.mockResolvedValueOnce(
      basic(new Response("Gone", { status: 410 })),
    );
    await worker.message({ type: "keep", url: "/recipe/crepes" });
    expect(worker.kept("/recipe/crepes")).toBeUndefined();
  });

  it("drops a recipe's copies under every search; a list only its own", async () => {
    const worker = loadWorker();
    const pages: Record<string, string | null> = {
      "/offline": "offline",
      "/recipe/crepes": "Crepes",
      "/recipe/crepes?scale=2": "Crepes for 8",
      "/shopping": "eggs",
      "/shopping?list=party": "party list",
    };
    serve(worker, pages);
    await worker.install();
    for (const path of Object.keys(pages)) {
      if (path !== "/offline") await worker.request(path);
    }
    delete pages["/recipe/crepes"];
    delete pages["/recipe/crepes?scale=2"];
    await worker.request("/recipe/crepes");
    expect(worker.kept("/recipe/crepes")).toBeUndefined();
    expect(worker.kept("/recipe/crepes?scale=2")).toBeUndefined();

    worker.fetchStub.mockResolvedValueOnce(
      basic(new Response("Gone", { status: 410 })),
    );
    await worker.request("/shopping?list=party");
    expect(worker.kept("/shopping?list=party")).toBeUndefined();
    expect(worker.kept("/shopping")).toBeDefined();
  });

  it("keep fetches no page kept in the last five minutes", async () => {
    const worker = loadWorker();
    serve(worker, { "/offline": "offline", "/shopping": "eggs" });
    await worker.install();
    await worker.request("/shopping");
    worker.fetchStub.mockClear();
    await worker.message({ type: "keep", url: "/shopping" });
    expect(worker.fetchStub).not.toHaveBeenCalled();
    worker.advance(6 * 60_000);
    await worker.message({ type: "keep", url: "/shopping" });
    expect(worker.fetchStub).toHaveBeenCalledTimes(1);
    /* `/shopping?list=…` is its own page. */
    await worker.message({ type: "keep", url: "/shopping?list=party" });
    expect(worker.kept("/shopping?list=party")).toBeDefined();
  });

  it("a purge between the check and the put takes the copy back", async () => {
    const worker = loadWorker();
    serve(worker, { "/offline": "offline", "/shopping": "owner's list" });
    await worker.install();
    let armed = true;
    worker.hooks.beforeOpen = async (name) => {
      if (!armed || name !== "pages-v1") return;
      armed = false;
      await worker.post({ type: "purge", until: null }).reply;
    };
    await worker.request("/shopping");
    expect(worker.kept("/shopping")).toBeUndefined();
  });

  it("purges and session writes run in turn: a later word is the last", async () => {
    const worker = loadWorker();
    serve(worker, { "/offline": "offline", "/shopping": "eggs" });
    await worker.install();
    /* A guest tab purges; the tab just signed in says its session after. */
    const until = Date.now() + 90 * 24 * HOUR;
    const purge = worker.post({ type: "purge", until: null });
    const session = worker.post({ type: "session", until });
    await Promise.all([purge.settled, session.settled]);
    /* A clone: the stored record is the worker's to read next. */
    const meta = worker.stores.get("meta-v1")!.get(`${ORIGIN}/__session__`)!;
    expect(await meta.clone().json()).toEqual({ until });
    await worker.request("/shopping");
    expect(worker.kept("/shopping")).toBeDefined();

    /* And the other way: a sign-out's purge after a session word wins. */
    const again = worker.post({ type: "session", until });
    const out = worker.post({ type: "purge", until: null });
    await Promise.all([again.settled, out.settled]);
    expect(worker.kept("/shopping")).toBeUndefined();
    await worker.request("/shopping");
    expect(worker.kept("/shopping")).toBeUndefined();
  });

  it("tells a page it is a kept copy, and when it was kept", async () => {
    const worker = loadWorker();
    const pages: Record<string, string | null> = {
      "/offline": "offline",
      "/shopping": "eggs",
    };
    serve(worker, pages);
    await worker.install();
    await worker.request("/shopping", "navigate", "fresh-page");
    expect(await worker.message({ type: "kept-at" }, "fresh-page")).toEqual({
      type: "kept-at",
      keptAt: null,
    });
    const keptAt = Number(worker.kept("/shopping")!.headers.get("x-kept-at"));
    pages.offline = null;
    await worker.request("/shopping", "navigate", "offline-page");
    expect(await worker.message({ type: "kept-at" }, "offline-page")).toEqual({
      type: "kept-at",
      keptAt,
    });
  });
});

describe("the registrar's rules", () => {
  it("registers on the HTTPS origin, on loopback only when allowed", () => {
    const at = (url: string, secure = true) => {
      const { protocol, hostname } = new URL(url);
      return { protocol, hostname, secure };
    };
    expect(canRegister(at("https://recipes.lan.example:3003/"), false)).toBe(
      true,
    );
    expect(canRegister(at("http://localhost:3019/"), true)).toBe(true);
    expect(canRegister(at("http://127.0.0.1:3019/"), true)).toBe(true);
    /* The workstation's own plain address is no installed app. */
    expect(canRegister(at("http://localhost:3000/"), false)).toBe(false);
    /* Plain HTTP over the LAN is no secure context: never tried. */
    expect(canRegister(at("http://192.168.1.20:3000/", false), true)).toBe(
      false,
    );
    expect(canRegister(at("http://uraninite:3000/", false), false)).toBe(false);
  });

  it("names each build's worker by its stamp", () => {
    const url = scriptUrl("2c6bbb62 2026-12-19 09:20:31Z 4f1a");
    expect(url).toBe(
      "/sw.js?build=2c6bbb62%202026-12-19%2009%3A20%3A31Z%204f1a",
    );
    expect(workerBuild({ scriptURL: ORIGIN + url })).toBe(
      "2c6bbb62 2026-12-19 09:20:31Z 4f1a",
    );
    expect(workerBuild(null)).toBeUndefined();
  });

  it("never lets an old page bring its older worker back", () => {
    expect(shouldRegister(undefined, "a", undefined)).toBe(true);
    expect(shouldRegister("a", "a", undefined)).toBe(true);
    expect(shouldRegister("a", "b", "b")).toBe(true);
    expect(shouldRegister("b", "a", "b")).toBe(false);
    expect(shouldRegister("b", "a", undefined)).toBe(false);
  });

  it("clears the kept copies when the session changes, not before one is known", () => {
    const owner = sessionMarker("a1b2c3");
    expect(owner).toBe("owner:a1b2c3");
    expect(sessionMarker(undefined)).toBe("guest");
    expect(sessionChanged(null, owner)).toBe(false);
    expect(sessionChanged(owner, owner)).toBe(false);
    expect(sessionChanged(owner, "guest")).toBe(true);
    expect(sessionChanged("guest", owner)).toBe(true);
    /* Another account is another session. */
    expect(sessionChanged(owner, sessionMarker("d4e5f6"))).toBe(true);
    /* A purge never confirmed: purge again, whoever this is. */
    expect(sessionChanged(PURGE_PENDING, owner)).toBe(true);
    expect(sessionChanged(PURGE_PENDING, "guest")).toBe(true);
  });

  it("knows the worker's own caches and no one else's", () => {
    for (const name of [
      "static-v1",
      "pages-v1",
      "meta-v1",
      "shell-b1",
      "pages-v2",
    ]) {
      expect(OWN_CACHE.test(name), name).toBe(true);
    }
    for (const name of ["saved", "other-v1", "images", "next-data"]) {
      expect(OWN_CACHE.test(name), name).toBe(false);
    }
  });

  it("asks to keep the same pages the worker keeps", () => {
    const { isKeptPage } = loadRoutes() as Routes & {
      isKeptPage: (path: string) => boolean;
    };
    for (const path of [
      "/",
      "/bookmarks",
      "/shopping",
      "/recipe/onion-soup",
      "/recipe/onion-soup/",
      "/recipe/onion-soup/edit",
      "/recipes",
      "/groups",
      "/search",
      "/login",
    ]) {
      expect(isKeptPath(path), path).toBe(isKeptPage(path));
    }
  });

  it("sw.js's own list of its caches is the registrar's", () => {
    const own = /const OWN = (\/.+\/);/.exec(SW_JS)?.[1];
    expect(own).toBe(String(OWN_CACHE));
  });
});
