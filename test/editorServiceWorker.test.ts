// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { IDBFactory } from "fake-indexeddb";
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
import {
  photoNeeds,
  readPersistAnswer,
  savedRecipesOf,
  shouldAskPersist,
} from "../websites/recipe-website/editor/src/pwa/savedOffline";

/*
 * 64b (69b): the editor's service worker. Its routing table
 * (`public/sw-routes.js`) on its own, then `public/sw.js` itself in a
 * sandbox with an in-memory Cache Storage and a stubbed `fetch`: online,
 * every page is the network's; offline, the five kept pages are the kept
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
/* 72a: the editor out of reach (`editorServiceWorkerAway.test.ts`). */
const AWAY_JS = readFileSync(path.join(PUBLIC, "sw-away.js"), "utf8");
/* What is done away from home (`awayOutbox.test.ts`). */
const OUTBOX_JS = readFileSync(path.join(PUBLIC, "sw-outbox.js"), "utf8");
/* Plans taken along (`takenPlans.test.ts`). */
const TAKEN_JS = readFileSync(path.join(PUBLIC, "sw-taken.js"), "utf8");
/* What other apps share in (`sharedPhotos.test.ts`). */
const SHARE_JS = readFileSync(path.join(PUBLIC, "sw-share.js"), "utf8");
/* The copies brought up to date with the app closed (`overnight.test.ts`). */
const REFRESH_JS = readFileSync(path.join(PUBLIC, "sw-refresh.js"), "utf8");
const ORIGIN = "https://recipes.example";
const DAY = 24 * 60 * 60 * 1000;

type Kind =
  | "none"
  | "static"
  | "page"
  | "navigate"
  | "search"
  | "soft"
  | "library"
  | "share";
type Routes = {
  route: (
    request: {
      method: string;
      url: string;
      mode: string;
      range?: boolean;
      rsc?: boolean;
    },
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

  it("keeps the five pages, and only those", () => {
    for (const path of [
      "/",
      "/bookmarks",
      "/shopping",
      "/shopping?list=01abc",
      "/recipe/onion-soup",
      "/recipe/onion-soup/",
      "/recipe/onion-soup?scale=2",
      "/search",
      "/search?q=soup",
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
      "/login",
      "/login?redirectTo=%2Fshopping",
      "/bookmarks/x",
    ]) {
      expect(nav(path), path).toBe("navigate");
    }
  });

  it("71a: answers the search documents, never as a navigation", () => {
    for (const path of [
      "/search/all",
      "/search/ingredients",
      "/search/groups",
      "/search/terms",
      "/search/term-descriptions",
      "/search/text",
    ]) {
      expect(get(path), path).toBe("search");
      expect(nav(path), path).toBe("none");
    }
  });

  it("r01: never handles /search/version, nor anything else under /search/", () => {
    for (const path of ["/search/version", "/search/other"]) {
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
      "/shopping",
    ]) {
      expect(get(path), path).toBe("none");
    }
  });

  it("72a: an RSC fetch (a soft navigation, a prefetch) is its own kind", () => {
    expect(get("/recipe/onion-soup?_rsc=1x2y")).toBe("soft");
    expect(
      route(
        { method: "GET", url: ORIGIN + "/groups", mode: "cors", rsc: true },
        ORIGIN,
      ),
    ).toBe("soft");
    expect(get("/__library__")).toBe("library");
  });

  it("answers a share posted to it, and no other POST there", () => {
    const post = (path: string, mode = "navigate", origin = ORIGIN) =>
      route({ method: "POST", url: origin + path, mode }, ORIGIN);
    expect(post("/share")).toBe("share");
    expect(post("/share", "cors")).toBe("none");
    expect(post("/shares")).toBe("none");
    expect(post("/share", "navigate", "https://cdn.example")).toBe("none");
    expect(nav("/share?url=x")).toBe("navigate");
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

/**
 * `timeScale`: the worker's timers run this much faster (64c: its 15 s
 * fetch timeout is 15 ms here); 1 for real time.
 */
function loadWorker({ timeScale = 0.001 }: { timeScale?: number } = {}) {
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
    clients: { claim: async () => undefined, matchAll: async () => [] },
    skipWaiting: async () => undefined,
    indexedDB: new IDBFactory(),
    crypto,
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
    AbortController,
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms * timeScale),
    clearTimeout,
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
      if (url === "/sw-outbox.js?build=b1") {
        vm.runInContext(OUTBOX_JS, context);
        return;
      }
      if (url === "/sw-taken.js?build=b1") {
        vm.runInContext(TAKEN_JS, context);
        return;
      }
      if (url === "/sw-share.js?build=b1") {
        vm.runInContext(SHARE_JS, context);
        return;
      }
      if (url === "/sw-refresh.js?build=b1") {
        vm.runInContext(REFRESH_JS, context);
        return;
      }
      if (url === "/sw-away.js?build=b1") {
        vm.runInContext(AWAY_JS, context);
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
      /* A navigation's page-to-be; a subresource's page (64c photos). */
      resultingClientId: mode === "navigate" ? clientId : "",
      clientId: mode === "navigate" ? "" : clientId,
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
    /** What the device keeps to send. */
    waiting: () =>
      new Promise<Record<string, unknown>[]>((resolve, reject) => {
        const opened = (self.indexedDB as IDBFactory).open("recipe-outbox");
        opened.onerror = () => reject(opened.error);
        opened.onsuccess = () => {
          const db = opened.result;
          if (!db.objectStoreNames.contains("waiting")) return resolve([]);
          const all = db.transaction("waiting").objectStore("waiting").getAll();
          all.onsuccess = () => resolve(all.result);
        };
      }),
    hasSync: () => listeners.has("sync"),
    listens: (type: string) => listeners.has(type),
  };
}

const ALWAYS: Record<string, string | undefined> = {
  "/away": "away",
  "/api/version": "b1",
};

/** The server: each path's page, read when fetched; `null` is no network. */
function serve(
  worker: ReturnType<typeof loadWorker>,
  pages: Record<string, string | null>,
) {
  worker.fetchStub.mockImplementation(async (input) => {
    const url = new URL(typeof input === "string" ? input : input.url, ORIGIN);
    /* 72a: `/away` installs with the shell; the smallest question is
     * answered whenever the editor is there. */
    const page =
      pages[url.pathname + url.search] ??
      pages[url.pathname] ??
      (pages["/offline"] !== undefined ? ALWAYS[url.pathname] : undefined);
    if (page === null || pages.offline === null) {
      throw new TypeError("Failed to fetch");
    }
    if (page === undefined) return basic(new Response("", { status: 404 }));
    return basic(html(page));
  });
}

describe("a link shared into the app (docs/away-changes.md)", () => {
  const SHARE = "/share?text=Look!+https%3A%2F%2Fcook.example%2Fpie";
  const HOME = { "/offline": "offline page", "/away": "drawn here" };

  it("is the editor's to take while it is there", async () => {
    const worker = loadWorker();
    serve(worker, { ...HOME, "/share": "the import" });
    await worker.install();
    expect(await (await worker.request(SHARE))!.text()).toContain("the import");
  });

  it("is kept when the editor can't, once, and what waits is shown", async () => {
    const worker = loadWorker();
    serve(worker, HOME);
    await worker.install({ session: null });
    serve(worker, { offline: null });
    for (let i = 0; i < 2; i++) {
      const answer = await worker.request(SHARE);
      expect(answer!.status).toBe(303);
      expect(answer!.headers.get("location")).toBe(`${ORIGIN}/outbox`);
    }
    /* Drawn with no library kept, and nobody signed in. */
    expect(await (await worker.request("/outbox"))!.text()).toContain(
      "drawn here",
    );
    const waiting = await worker.waiting();
    expect(waiting).toHaveLength(1);
    expect(waiting[0]).toMatchObject({
      id: expect.stringMatching(/^[0-9a-hjkmnp-tv-z]{26}$/),
      change: { kind: "share", text: "Look! https://cook.example/pie" },
    });
  });

  it("is kept when a proxy answers for an editor that is down", async () => {
    const worker = loadWorker();
    serve(worker, HOME);
    await worker.install();
    worker.fetchStub.mockImplementation(async () =>
      basic(new Response("Bad gateway", { status: 502 })),
    );
    expect((await worker.request(SHARE))!.status).toBe(303);
  });

  it("with nothing in it is the offline page", async () => {
    const worker = loadWorker();
    serve(worker, HOME);
    await worker.install();
    serve(worker, { offline: null });
    expect(await (await worker.request("/share"))!.text()).toContain(
      "offline page",
    );
    expect(await worker.waiting()).toEqual([]);
  });
});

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

  it("install keeps the offline page and /away in this build's shell", async () => {
    const worker = loadWorker();
    serve(worker, { "/offline": "You're offline" });
    await worker.install();
    expect([...worker.stores.get("shell-b1")!.keys()]).toEqual([
      `${ORIGIN}/offline`,
      `${ORIGIN}/away`,
    ]);
  });

  it("install fails without the offline page (the old worker stays)", async () => {
    const worker = loadWorker();
    serve(worker, {});
    await expect(worker.install()).rejects.toThrow(/\/offline/);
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

  it("leaves /search/version and /api/* to the network", async () => {
    const worker = loadWorker();
    serve(worker, { "/offline": "offline" });
    await worker.install();
    worker.fetchStub.mockClear();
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
      "saved-v1",
      "search-v1",
      "taken-v1",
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
    const own = /const OWN =\s+(\/.+\/);/.exec(SW_JS)?.[1];
    expect(own).toBe(String(OWN_CACHE));
  });
});

// --- 71a: search offline ------------------------------------------------------

/**
 * The editor with its search documents, each stamped as the editor stamps
 * them; `state` moves the stamps, `down` takes the network away.
 */
function searchServer(worker: ReturnType<typeof loadWorker>) {
  const state = { recipes: "r1", terms: "t1", body: "v1", down: false };
  const asked: string[] = [];
  worker.fetchStub.mockImplementation(async (input) => {
    const url = new URL(typeof input === "string" ? input : input.url, ORIGIN);
    if (state.down) throw new TypeError("Failed to fetch");
    asked.push(url.pathname);
    if (url.pathname.startsWith("/search/")) {
      return basic(
        new Response(JSON.stringify([url.pathname, state.body]), {
          status: 200,
          headers: {
            "content-type": "application/json",
            "x-content-version": `recipes:${state.recipes},groups:g1,tag-terms:${state.terms}`,
          },
        }),
      );
    }
    if (url.pathname === "/library/all") {
      /* 72a: every recipe as one document (`editorServiceWorkerAway`). */
      return basic(
        new Response(
          JSON.stringify({ format: 1, asOf: Date.now(), recipes: [] }),
          {
            status: 200,
            headers: {
              "content-type": "application/json",
              "x-content-version": `recipes:${state.recipes},groups:g1,tag-terms:${state.terms}`,
            },
          },
        ),
      );
    }
    return basic(html(url.pathname));
  });
  return { state, asked };
}

const DOCUMENTS = [
  "/search/all",
  "/search/groups",
  "/search/terms",
  "/search/ingredients",
  "/search/term-descriptions",
];

describe("search offline (71a)", () => {
  const paths = (worker: ReturnType<typeof loadWorker>) =>
    [...(worker.stores.get("search-v1")?.keys() ?? [])]
      .map((href) => new URL(href).pathname)
      .sort();

  it("keeps a document as it is read; online the network's, offline the copy", async () => {
    const worker = loadWorker();
    const { state } = searchServer(worker);
    await worker.install();
    await worker.request("/search/all", "cors");
    state.body = "v2";
    state.recipes = "r2";
    /* r01: never an old answer while the editor answers. */
    const online = await worker.request("/search/all", "cors");
    expect(await online!.json()).toEqual(["/search/all", "v2"]);
    state.down = true;
    const offline = await worker.request("/search/all", "cors");
    expect(await offline!.json()).toEqual(["/search/all", "v2"]);
    /* The page still learns what the copy was read at. */
    expect(offline!.headers.get("x-content-version")).toContain("recipes:r2");
    /* One never kept fails as it would with no worker. */
    await expect(worker.request("/search/groups", "cors")).rejects.toThrow();
  });

  it("an error while the editor answers is the error, not the copy", async () => {
    const worker = loadWorker();
    searchServer(worker);
    await worker.install();
    await worker.request("/search/all", "cors");
    worker.fetchStub.mockResolvedValueOnce(
      basic(new Response("down", { status: 500 })),
    );
    expect((await worker.request("/search/all", "cors"))!.status).toBe(500);
  });

  it("keep-search fetches what no page read, and /search; not the steps", async () => {
    const worker = loadWorker();
    const { state } = searchServer(worker);
    await worker.install();
    expect(await worker.message({ type: "keep-search" })).toEqual({
      type: "search-kept",
    });
    expect(paths(worker)).toEqual([...DOCUMENTS].sort());
    state.down = true;
    /* One copy of the page answers every search. */
    for (const path of ["/search", "/search?q=soup"]) {
      expect(await (await worker.request(path))!.text(), path).toContain(
        "/search",
      );
    }
  });

  it("files /search under one key, whatever was searched", async () => {
    const worker = loadWorker();
    searchServer(worker);
    await worker.install();
    await worker.request("/search?q=soup");
    await worker.request("/search?q=stew");
    expect(worker.kept("/search")).toBeDefined();
    expect(worker.stores.get("pages-v1")!.size).toBe(1);
  });

  it("asks again only for what moved", async () => {
    const worker = loadWorker();
    const { state, asked } = searchServer(worker);
    await worker.install();
    await worker.message({ type: "keep-search" });
    asked.length = 0;
    await worker.message({ type: "keep-search" });
    expect(asked).toEqual([]);

    /* A page load reads the new recipes: their ingredients follow. */
    state.recipes = "r2";
    await worker.request("/search/all", "cors");
    asked.length = 0;
    await worker.message({ type: "keep-search" });
    expect(asked).toEqual(["/search/ingredients"]);

    state.terms = "t2";
    await worker.request("/search/terms", "cors");
    asked.length = 0;
    await worker.message({ type: "keep-search" });
    expect(asked).toEqual(["/search/term-descriptions"]);

    /* 72a: the library follows too, some minutes on. */
    worker.advance(DAY - 60_000);
    asked.length = 0;
    await worker.message({ type: "keep-search" });
    expect(asked).toEqual(["/library/all", "/library/mine"]);
  });

  it("keeps the steps and notes once a search read them, then up to date", async () => {
    const worker = loadWorker();
    const { state, asked } = searchServer(worker);
    await worker.install();
    await worker.message({ type: "keep-search" });
    await worker.request("/search/text", "cors");
    state.recipes = "r2";
    await worker.request("/search/all", "cors");
    asked.length = 0;
    await worker.message({ type: "keep-search" });
    expect(asked.sort()).toEqual(["/search/ingredients", "/search/text"]);
  });

  it("keeps nothing for a guest, serves nothing past the session, and a purge clears it", async () => {
    const guest = loadWorker();
    searchServer(guest);
    await guest.install({ session: null });
    await guest.request("/search/all", "cors");
    await guest.message({ type: "keep-search" });
    expect(paths(guest)).toEqual([]);

    const worker = loadWorker();
    const { state } = searchServer(worker);
    await worker.install();
    await worker.request("/search/all", "cors");
    state.down = true;
    worker.advance(DAY + 1000);
    await expect(worker.request("/search/all", "cors")).rejects.toThrow();

    const signedOut = loadWorker();
    searchServer(signedOut);
    await signedOut.install();
    await signedOut.request("/search/all", "cors");
    await signedOut.message({ type: "purge", until: null });
    expect(paths(signedOut)).toEqual([]);
  });

  it("a purge between the check and the put takes the document back", async () => {
    const worker = loadWorker();
    searchServer(worker);
    await worker.install();
    let armed = true;
    worker.hooks.beforeOpen = async (name) => {
      if (!armed || name !== "search-v1") return;
      armed = false;
      await worker.post({ type: "purge", until: null }).reply;
    };
    await worker.request("/search/all", "cors");
    expect(paths(worker)).toEqual([]);
  });
});

// --- 64c (69c): saved recipes offline -----------------------------------------

type PhotoRoutes = Routes & {
  photoFamily: (path: string) => string | null;
  photoCandidates: (html: string) => { path: string; width: number }[];
  pickPhotos: (
    candidates: { path: string; width: number }[],
    needs: number[],
  ) => string[];
  nearestPhoto: (paths: string[], width: number) => string | null;
};

const photoDir = (slug: string, file = "photo.jpg") =>
  `/image/uploads/recipe/${slug}/uploads/${file}/`;
const photoAt = (slug: string, width: number, file = "photo.jpg") =>
  `${photoDir(slug, file)}${file.replace(/\.\w+$/, "")}-w${width}q75.webp`;
/** Next's device sizes: what `srcset` offers at `sizes="100vw"`. */
const WIDTHS = [640, 750, 828, 1080, 1200, 1920, 2048, 3840];

/** A recipe page as `RecipeView` renders its photo: every size in `srcset`. */
function recipeHtml(slug: string, name: string, file = "photo.jpg"): string {
  const srcset = WIDTHS.map((w) => `${photoAt(slug, w, file)} ${w}w`).join(
    ", ",
  );
  return `<h1>${name}</h1><img alt="Photo of ${name}" sizes="100vw" srcset="${srcset}" src="${photoAt(slug, 3840, file)}"><img alt="Recipe thumbnail" src="${photoAt("other", 640)}"><script src="/_next/static/chunks/page.js"></script>`;
}

describe("64c: the routing table's photos (69c)", () => {
  const routes = loadRoutes() as PhotoRoutes;
  const get = (path: string, mode = "no-cors") =>
    routes.route({ method: "GET", url: ORIGIN + path, mode }, ORIGIN);

  it("answers a recipe's photo, any size, and no other file", () => {
    expect(get(photoAt("onion-soup", 640))).toBe("photo");
    expect(get(photoAt("onion-soup", 3840))).toBe("photo");
    /* A navigation to one is a navigation. */
    expect(get(photoAt("onion-soup", 640), "navigate")).toBe("navigate");
    /* 72a: a plan's and a tag's too, which the public site can stand in for. */
    expect(get("/image/uploads/group/plans/uploads/a.jpg/a-w640q75.webp")).toBe(
      "photo",
    );
    for (const path of [
      "/image/onion-soup/photo.webp",
      "/uploads/recipe/onion-soup/uploads/photo.jpg",
      "/image/uploads/recipe/onion-soup/uploads/photo.jpg",
    ]) {
      expect(get(path), path).toBe("none");
    }
  });

  it("keeps the one size this device shows upright, never over 2048", () => {
    const candidates = routes.photoCandidates(
      recipeHtml("onion-soup", "Onion Soup"),
    );
    /* The "Photo of" image only, each size once. */
    expect(candidates.map((c) => c.width).sort((a, b) => a - b)).toEqual(
      WIDTHS,
    );
    const pick = (needs: number[]) => routes.pickPhotos(candidates, needs);
    /* A phone 390 px wide at 3×: 1170. */
    expect(pick([1170])).toEqual([photoAt("onion-soup", 1200)]);
    expect(pick([600])).toEqual([photoAt("onion-soup", 640)]);
    /* Wider than any kept size: 2048, not 3840. */
    expect(pick([3000])).toEqual([photoAt("onion-soup", 2048)]);
    /* Unsaid: a phone upright (1080). */
    expect(pick([])).toEqual([photoAt("onion-soup", 1080)]);
    /* Only a huge one on offer: that, all the same. */
    expect(
      routes.pickPhotos([{ path: photoAt("x", 3840), width: 3840 }], [1170]),
    ).toEqual([photoAt("x", 3840)]);
    expect(routes.photoCandidates("<img alt='x' src='/a.png'>")).toEqual([]);
  });

  it("finds the nearest kept size of a photo", () => {
    const kept = [photoAt("a", 640), photoAt("a", 1920)];
    expect(routes.nearestPhoto(kept, 828)).toBe(photoAt("a", 1920));
    expect(routes.nearestPhoto(kept, 400)).toBe(photoAt("a", 640));
    expect(routes.nearestPhoto(kept, 3840)).toBe(photoAt("a", 1920));
    expect(routes.nearestPhoto([], 640)).toBeNull();
    expect(routes.photoFamily(photoAt("a", 640))).toBe(photoDir("a"));
  });
});

/** A promise that rejects as `fetch` does when `signal` aborts. */
function aborted(signal: AbortSignal | null | undefined): Promise<never> {
  return new Promise((_, reject) => {
    const fail = () => reject(new DOMException("Aborted", "AbortError"));
    if (signal?.aborted) fail();
    signal?.addEventListener("abort", fail);
  });
}

/**
 * A site for the saved-recipe tests: pages, photos (with an etag, and 304
 * to a matching `if-none-match`), statics. `offline` fails every fetch;
 * `hang` paths never answer (until aborted); `hold` paths wait on a gate.
 */
function serveSite(
  worker: ReturnType<typeof loadWorker>,
  pages: Record<string, string>,
) {
  const site = {
    pages,
    offline: false,
    gone: new Set<string>(),
    hang: new Set<string>(),
    hold: new Map<string, Promise<void>>(),
    photos: new Map<string, string>(),
  };
  worker.fetchStub.mockImplementation(async (input, init) => {
    const url = new URL(typeof input === "string" ? input : input.url, ORIGIN);
    const path = url.pathname;
    const signal = init?.signal;
    if (site.hang.has(path)) return aborted(signal);
    const gate = site.hold.get(path);
    if (gate) await Promise.race([gate, aborted(signal)]);
    if (site.offline) throw new TypeError("Failed to fetch");
    if (path === "/offline") return basic(html("You're offline"));
    if (path === "/away") return basic(html("away"));
    if (path === "/api/version") return basic(new Response("b1"));
    if (path.startsWith("/_next/static/")) return basic(new Response("js"));
    if (path.startsWith("/image/")) {
      const body = site.photos.get(path) ?? `photo ${path}`;
      const etag = JSON.stringify(body);
      const asked = (init?.headers as Record<string, string> | undefined)?.[
        "if-none-match"
      ];
      if (asked === etag) return basic(new Response(null, { status: 304 }));
      return basic(
        new Response(body, {
          headers: { "content-type": "image/webp", etag },
        }),
      );
    }
    if (site.gone.has(path)) {
      return basic(new Response("Not found", { status: 404 }));
    }
    const page = site.pages[path];
    if (page === undefined) return basic(new Response("", { status: 404 }));
    return basic(html(page));
  });
  return site;
}

describe("sw.js: saved recipes (64c, 69c)", () => {
  const HOUR = 60 * 60 * 1000;
  const LONG = () => Date.now() + 90 * 24 * HOUR;
  const saved = (store: Map<string, Map<string, Response>>) =>
    [...(store.get("saved-v1")?.keys() ?? [])]
      .map((href) => href.slice(ORIGIN.length))
      .sort();
  const fetched = (worker: ReturnType<typeof loadWorker>) =>
    worker.fetchStub.mock.calls.map(
      ([input]) =>
        new URL(typeof input === "string" ? input : input.url, ORIGIN).pathname,
    );
  const recipes = (...slugs: string[]) => slugs.map((slug) => ({ slug }));
  const stored = (worker: ReturnType<typeof loadWorker>, path: string) =>
    worker.stores
      .get("saved-v1")
      ?.get(ORIGIN + path)
      ?.clone();

  function site(worker: ReturnType<typeof loadWorker>) {
    return serveSite(worker, {
      "/bookmarks": "Saved",
      "/recipe/onion-soup": recipeHtml("onion-soup", "Onion Soup"),
      "/recipe/crepes": recipeHtml("crepes", "Crepes"),
      "/recipe/salad": recipeHtml("salad", "Salad"),
    });
  }

  it("keeps a saved recipe's page, its photo at this device's size and /bookmarks, stamped", async () => {
    const worker = loadWorker();
    site(worker);
    await worker.install();
    const before = Date.now();
    expect(
      await worker.message({
        type: "saved",
        recipes: recipes("onion-soup"),
        widths: [1170],
      }),
    ).toEqual({ type: "saved-done" });
    expect(saved(worker.stores)).toEqual(
      [
        "/__saved__/bookmarks",
        "/__saved__/recipe/onion-soup",
        "/bookmarks",
        "/recipe/onion-soup",
        photoAt("onion-soup", 1200),
      ].sort(),
    );
    /* The page and the photo carry the session's end. */
    for (const path of ["/recipe/onion-soup", photoAt("onion-soup", 1200)]) {
      expect(
        Number(stored(worker, path)!.headers.get("x-kept-until")),
        path,
      ).toBeGreaterThan(Date.now());
    }
    /* Kept "now", give or take a tenth of a day (refreshes spread out). */
    const meta = await stored(worker, "/__saved__/recipe/onion-soup")!.json();
    expect(meta.at).toBeLessThanOrEqual(Date.now());
    expect(meta.at).toBeGreaterThanOrEqual(before - 2.4 * HOUR);
    /* Its static files too, spared by the trim. */
    expect(
      worker.stores
        .get("static-v1")
        ?.has(`${ORIGIN}/_next/static/chunks/page.js`),
    ).toBe(true);
    expect(await worker.message({ type: "saved-list" })).toEqual({
      type: "saved-list",
      slugs: ["onion-soup"],
    });
  });

  it("keeps nothing for a guest or a session never told", async () => {
    for (const session of [null, "untold"] as const) {
      const worker = loadWorker();
      site(worker);
      await worker.install({ session });
      await worker.message({
        type: "saved",
        recipes: recipes("onion-soup"),
        widths: [1170],
      });
      expect(saved(worker.stores), String(session)).toEqual([]);
    }
  });

  it("ignores a slug the editor would never make", async () => {
    const worker = loadWorker();
    site(worker);
    await worker.install();
    await worker.message({
      type: "saved",
      recipes: [
        { slug: "../offline" },
        { slug: "Onion-Soup" },
        { slug: "a/b" },
        { slug: "-x" },
        { slug: "crepes" },
      ],
    });
    expect(
      saved(worker.stores).filter((path) => path.startsWith("/recipe/")),
    ).toEqual(["/recipe/crepes"]);
  });

  it("offline, a saved recipe opens with its photo, any size it is asked at", async () => {
    const worker = loadWorker();
    const s = site(worker);
    await worker.install();
    await worker.message({
      type: "saved",
      recipes: recipes("onion-soup"),
      widths: [1000],
    });
    s.offline = true;
    const page = await worker.request("/recipe/onion-soup", "navigate", "p1");
    expect(await page!.text()).toContain("Onion Soup");
    expect(await worker.message({ type: "kept-at" }, "p1")).toMatchObject({
      keptAt: expect.any(Number),
    });
    const kept = `photo ${photoAt("onion-soup", 1080)}`;
    /* The size kept, a smaller one (a card), a larger (the phone turned). */
    for (const width of [1080, 640, 1920]) {
      const hit = await worker.request(photoAt("onion-soup", width), "no-cors");
      expect(await hit!.text(), String(width)).toBe(kept);
    }
    /* A photo no saved recipe has: the network's error. */
    const missing = await worker.request(photoAt("crepes", 640), "no-cors");
    expect(missing!.type).toBe("error");
    /* A search on it, never visited: the saved copy. */
    const scaled = await worker.request("/recipe/onion-soup?scale=2");
    expect(await scaled!.text()).toContain("Onion Soup");
    const list = await worker.request("/bookmarks");
    expect(await list!.text()).toContain("Saved");
  });

  it("online, a photo is the network's; on a kept copy, the saved one at once", async () => {
    const worker = loadWorker();
    const s = site(worker);
    await worker.install();
    await worker.message({
      type: "saved",
      recipes: recipes("onion-soup"),
      widths: [1000],
    });
    worker.fetchStub.mockClear();
    await worker.request(photoAt("onion-soup", 1080), "no-cors", "fresh");
    expect(fetched(worker)).toEqual([photoAt("onion-soup", 1080)]);

    /* The editor out of reach: the page is its kept copy... */
    s.offline = true;
    await worker.request("/recipe/onion-soup", "navigate", "copy");
    s.offline = false;
    worker.fetchStub.mockClear();
    /* ...and its photos come from the copy, without a wait on the network. */
    const hit = await worker.request(
      photoAt("onion-soup", 1080),
      "no-cors",
      "copy",
    );
    expect(await hit!.text()).toContain("photo");
    expect(fetched(worker)).toEqual([]);
  });

  it("unsaving drops the page, its record and its photos; the last drops /bookmarks", async () => {
    const worker = loadWorker();
    site(worker);
    await worker.install();
    await worker.message({
      type: "saved",
      recipes: recipes("onion-soup", "crepes"),
      widths: [1000],
    });
    expect(saved(worker.stores)).toContain(photoAt("crepes", 1080));
    await worker.message({
      type: "saved",
      recipes: recipes("onion-soup"),
      widths: [1000],
    });
    const left = saved(worker.stores);
    expect(left).not.toContain("/recipe/crepes");
    expect(left).not.toContain("/__saved__/recipe/crepes");
    expect(left).not.toContain(photoAt("crepes", 1080));
    expect(left).toContain(photoAt("onion-soup", 1080));
    await worker.message({ type: "saved", recipes: [], widths: [1000] });
    expect(saved(worker.stores)).toEqual([]);
  });

  it("refreshes a copy a day old or from another build, revalidating its photo", async () => {
    const worker = loadWorker();
    const s = site(worker);
    await worker.install({ session: LONG() });
    const send = () =>
      worker.message({
        type: "saved",
        recipes: recipes("onion-soup"),
        widths: [1000],
      });
    const photo = photoAt("onion-soup", 1080);
    await send();
    worker.fetchStub.mockClear();
    s.pages["/recipe/onion-soup"] = recipeHtml("onion-soup", "Onion Soup II");
    await send();
    expect(fetched(worker)).toEqual([]);

    /* A day on: the page again, and the photo asked by its etag (304). */
    worker.advance(25 * HOUR);
    await send();
    expect(fetched(worker)).toContain("/recipe/onion-soup");
    expect(fetched(worker)).toContain(photo);
    expect(await stored(worker, "/recipe/onion-soup")!.text()).toContain(
      "Onion Soup II",
    );
    expect(await stored(worker, photo)!.text()).toBe(`photo ${photo}`);

    /* The photo replaced under the same name: the new one comes. */
    s.photos.set(photo, "a new photo");
    worker.advance(25 * HOUR);
    await send();
    expect(await stored(worker, photo)!.text()).toBe("a new photo");

    /* A copy another build kept: fetched again by this one. */
    const metaKey = `${ORIGIN}/__saved__/recipe/onion-soup`;
    const meta = await stored(worker, "/__saved__/recipe/onion-soup")!.json();
    worker.stores
      .get("saved-v1")!
      .set(metaKey, new Response(JSON.stringify({ ...meta, build: "b0" })));
    worker.fetchStub.mockClear();
    await send();
    expect(fetched(worker)).toContain("/recipe/onion-soup");
  });

  it("a visit online refreshes the saved copy", async () => {
    const worker = loadWorker();
    const s = site(worker);
    await worker.install();
    await worker.message({
      type: "saved",
      recipes: recipes("crepes"),
      widths: [1000],
    });
    s.pages["/recipe/crepes"] = recipeHtml("crepes", "Lemon Crepes", "new.jpg");
    await worker.request("/recipe/crepes");
    expect(await stored(worker, "/recipe/crepes")!.text()).toContain(
      "Lemon Crepes",
    );
    /* Its new photo kept, the old one gone. */
    const now = saved(worker.stores);
    expect(now).toContain(photoAt("crepes", 1080, "new.jpg"));
    expect(now).not.toContain(photoAt("crepes", 1080));
  });

  it("a followed rename moves the copy, offline too; a shared date does not", async () => {
    const worker = loadWorker();
    const s = site(worker);
    await worker.install();
    const date = 1_792_000_000_000;
    await worker.message({
      type: "saved",
      recipes: [{ slug: "crepes", date, dateShared: false }],
      widths: [1000],
    });
    /* Renamed (68b followed it), the editor out of reach: the copy moves. */
    s.offline = true;
    await worker.message({
      type: "saved",
      recipes: [{ slug: "lemon-crepes", date, dateShared: false }],
      widths: [1000],
    });
    let now = saved(worker.stores);
    expect(now).toContain("/recipe/lemon-crepes");
    expect(now).not.toContain("/recipe/crepes");
    /* Its photo with it. */
    expect(now).toContain(photoAt("crepes", 1080));
    expect(
      await worker.message({ type: "saved-list", slugs: ["lemon-crepes"] }),
    ).toEqual({ type: "saved-list", slugs: ["lemon-crepes"] });
    const page = await worker.request("/recipe/lemon-crepes");
    expect(await page!.text()).toContain("Crepes");

    /* Reachable again: fetched under its new name, the old photo gone. */
    s.offline = false;
    s.pages["/recipe/lemon-crepes"] = recipeHtml(
      "lemon-crepes",
      "Lemon Crepes",
    );
    await worker.message({
      type: "saved",
      recipes: [{ slug: "lemon-crepes", date, dateShared: false }],
      widths: [1000],
    });
    now = saved(worker.stores);
    expect(await stored(worker, "/recipe/lemon-crepes")!.text()).toContain(
      "Lemon Crepes",
    );
    expect(now).toContain(photoAt("lemon-crepes", 1080));
    expect(now).not.toContain(photoAt("crepes", 1080));

    /* A date another recipe had: no rename followed, the copy just goes. */
    s.offline = true;
    await worker.message({
      type: "saved",
      recipes: [{ slug: "crepes-2", date }],
      widths: [1000],
    });
    now = saved(worker.stores);
    expect(now).not.toContain("/recipe/lemon-crepes");
    expect(now).not.toContain("/recipe/crepes-2");
  });

  it("a saved recipe now 404 is dropped", async () => {
    const worker = loadWorker();
    const s = site(worker);
    await worker.install({ session: LONG() });
    await worker.message({ type: "saved", recipes: recipes("crepes") });
    worker.advance(25 * HOUR);
    s.gone.add("/recipe/crepes");
    await worker.message({ type: "saved", recipes: recipes("crepes") });
    expect(saved(worker.stores)).not.toContain("/recipe/crepes");
    expect(saved(worker.stores)).not.toContain(photoAt("crepes", 1080));
  });

  it("saved offline: the visited copy stands in, fetched again once online", async () => {
    const worker = loadWorker();
    const s = site(worker);
    await worker.install();
    await worker.request("/recipe/crepes");
    s.offline = true;
    await worker.message({ type: "saved", recipes: recipes("crepes") });
    expect(saved(worker.stores)).toContain("/recipe/crepes");
    s.offline = false;
    worker.fetchStub.mockClear();
    await worker.message({ type: "saved", recipes: recipes("crepes") });
    expect(fetched(worker)).toContain("/recipe/crepes");
  });

  it("counts a visited copy as one this device can open", async () => {
    const worker = loadWorker();
    site(worker);
    await worker.install();
    await worker.request("/recipe/salad");
    expect(
      await worker.message({
        type: "saved-list",
        slugs: ["salad", "onion-soup", "../x"],
      }),
    ).toEqual({ type: "saved-list", slugs: ["salad"] });
  });

  it("fetches at most 20 pages a sync, and keeps the newest 100", async () => {
    const worker = loadWorker();
    const pages: Record<string, string> = { "/bookmarks": "Saved" };
    const slugs = Array.from({ length: 101 }, (_, i) => `r${i}`);
    for (const slug of slugs) pages[`/recipe/${slug}`] = `<h1>${slug}</h1>`;
    serveSite(worker, pages);
    await worker.install({ session: LONG() });
    /* Newest saved first, as the page sends them. */
    const send = () =>
      worker.message({ type: "saved", recipes: recipes(...slugs) });
    worker.fetchStub.mockClear();
    await send();
    expect(fetched(worker)).toHaveLength(20);
    /* The next syncs go on where it stopped. */
    for (let i = 0; i < 5; i += 1) await send();
    const list = (await worker.message({ type: "saved-list" }))!
      .slugs as string[];
    expect(list).toHaveLength(100);
    expect(list).not.toContain("r100");
  });

  it("stops fetching at the first fetch that fails; the rest wait", async () => {
    const worker = loadWorker();
    const s = site(worker);
    await worker.install();
    s.offline = true;
    worker.fetchStub.mockClear();
    await worker.message({
      type: "saved",
      recipes: recipes("onion-soup", "crepes", "salad"),
    });
    expect(fetched(worker)).toEqual(["/bookmarks"]);
  });

  it("gives up on a fetch that hangs (an unreachable LAN address)", async () => {
    const worker = loadWorker();
    const s = site(worker);
    await worker.install();
    s.hang.add("/bookmarks");
    worker.fetchStub.mockClear();
    /* The 15 s timeout (15 ms here) ends the run: nothing else fetched. */
    expect(
      await worker.message({
        type: "saved",
        recipes: recipes("onion-soup", "crepes"),
      }),
    ).toEqual({ type: "saved-done" });
    expect(fetched(worker)).toEqual(["/bookmarks"]);
  });

  it("a newer saved set supersedes a stalled run: an unsave never waits", async () => {
    /* Real time: the timeout (15 s) must not be what ends the stall. */
    const worker = loadWorker({ timeScale: 1 });
    const s = site(worker);
    await worker.install();
    await worker.message({
      type: "saved",
      recipes: recipes("crepes", "salad"),
      widths: [1000],
    });
    s.hang.add("/recipe/onion-soup");
    const started = Date.now();
    const stalled = worker.post({
      type: "saved",
      recipes: recipes("onion-soup", "crepes", "salad"),
      widths: [1000],
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fetched(worker)).toContain("/recipe/onion-soup");
    /* Salad unsaved while the stall goes on. */
    const unsave = worker.post({
      type: "saved",
      recipes: recipes("crepes"),
      widths: [1000],
    });
    await Promise.all([stalled.settled, unsave.settled]);
    expect(Date.now() - started).toBeLessThan(5_000);
    const now = saved(worker.stores);
    expect(now).not.toContain("/recipe/salad");
    expect(now).not.toContain("/recipe/onion-soup");
    expect(now).toContain("/recipe/crepes");
  });

  it("a visit's refresh never sweeps a photo another save is fetching", async () => {
    const worker = loadWorker();
    const s = site(worker);
    await worker.install();
    await worker.message({
      type: "saved",
      recipes: recipes("crepes"),
      widths: [1000],
    });
    let release!: () => void;
    s.hold.set(
      photoAt("onion-soup", 1080),
      new Promise<void>((resolve) => (release = resolve)),
    );
    const saving = worker.post({
      type: "saved",
      recipes: recipes("onion-soup", "crepes"),
      widths: [1000],
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    /* A visit to the other saved recipe, its refresh (and sweep) meanwhile. */
    const visit = worker.request("/recipe/crepes");
    release();
    await Promise.all([saving.settled, visit]);
    expect(saved(worker.stores)).toContain(photoAt("onion-soup", 1080));
    expect(saved(worker.stores)).toContain(photoAt("crepes", 1080));
  });

  it("a visit's refresh racing an unsave keeps nothing, in either order", async () => {
    /* The unsave first, the visit's refresh after: nothing put. */
    {
      const worker = loadWorker();
      site(worker);
      await worker.install();
      await worker.message({ type: "saved", recipes: recipes("crepes") });
      const unsave = worker.post({ type: "saved", recipes: [] });
      const visit = worker.request("/recipe/crepes");
      await Promise.all([unsave.settled, visit]);
      expect(saved(worker.stores)).toEqual([]);
    }
    /* The refresh first (held on its new photo), the unsave during it. */
    {
      const worker = loadWorker();
      const s = site(worker);
      await worker.install();
      await worker.message({
        type: "saved",
        recipes: recipes("crepes"),
        widths: [1000],
      });
      s.pages["/recipe/crepes"] = recipeHtml("crepes", "Crepes", "new.jpg");
      s.hang.add(photoAt("crepes", 1080, "new.jpg"));
      const visit = worker.request("/recipe/crepes");
      await new Promise((resolve) => setTimeout(resolve, 10));
      const unsave = worker.post({ type: "saved", recipes: [] });
      await Promise.all([unsave.settled, visit]);
      expect(saved(worker.stores)).toEqual([]);
    }
  });

  it("a copy or photo past its session is not served or listed; a purge deletes them all", async () => {
    const worker = loadWorker();
    const s = site(worker);
    await worker.install({ session: Date.now() + HOUR });
    await worker.message({
      type: "saved",
      recipes: recipes("onion-soup"),
      widths: [1000],
    });
    worker.advance(2 * HOUR);
    expect(await worker.message({ type: "saved-list" })).toEqual({
      type: "saved-list",
      slugs: [],
    });
    s.offline = true;
    const page = await worker.request("/recipe/onion-soup");
    expect(await page!.text()).toContain("You're offline");
    const past = await worker.request(photoAt("onion-soup", 1080), "no-cors");
    expect(past!.type).toBe("error");

    s.offline = false;
    await worker.message({ type: "purge", until: null });
    expect(worker.stores.has("saved-v1")).toBe(false);
    /* And a guest's saved set keeps nothing. */
    await worker.message({ type: "saved", recipes: recipes("onion-soup") });
    expect(saved(worker.stores)).toEqual([]);
  });

  it("a saved copy whose fetch began before a purge is never kept", async () => {
    const worker = loadWorker();
    const s = site(worker);
    await worker.install();
    let release!: () => void;
    s.hold.set(
      "/bookmarks",
      new Promise<void>((resolve) => (release = resolve)),
    );
    const sync = worker.post({ type: "saved", recipes: recipes("crepes") });
    await new Promise((resolve) => setTimeout(resolve, 10));
    await worker.message({ type: "purge", until: null });
    release();
    await sync.settled;
    expect(saved(worker.stores)).toEqual([]);
  });
});

describe("64c: the page's rules for saved recipes (69c)", () => {
  it("sends the saved set newest saved first, each slug once", () => {
    const raw = JSON.stringify([
      { slug: "old", name: "Old", date: 1 },
      { slug: "new", name: "New", savedAt: 300, date: 2, dateShared: false },
      { slug: "mid", name: "Mid", savedAt: 200, dateShared: "no" },
      { slug: "new", name: "Twice", savedAt: 100 },
      { name: "No slug" },
      "junk",
    ]);
    expect(savedRecipesOf(raw)).toEqual([
      { slug: "new", date: 2, dateShared: false },
      { slug: "mid" },
      { slug: "old", date: 1 },
    ]);
    expect(savedRecipesOf(null)).toEqual([]);
    expect(savedRecipesOf("{")).toEqual([]);
    expect(savedRecipesOf('{"slug":"x"}')).toEqual([]);
  });

  it("asks for the photo size of the screen upright", () => {
    expect(photoNeeds({ width: 390, height: 844 }, 3)).toEqual([1170]);
    expect(photoNeeds({ width: 1920, height: 1080 }, 1)).toEqual([1080]);
    expect(photoNeeds({ width: 500, height: 500 }, 0)).toEqual([500]);
    expect(photoNeeds({ width: 0, height: 0 }, 2)).toEqual([]);
  });

  it("asks for persistent storage once, on a save, and records the answer", () => {
    expect(shouldAskPersist(0, 1, null)).toBe(true);
    expect(shouldAskPersist(3, 4, null)).toBe(true);
    /* A load, an unsave or a rename followed: no ask. */
    expect(shouldAskPersist(2, 2, null)).toBe(false);
    expect(shouldAskPersist(2, 1, null)).toBe(false);
    const answer = readPersistAnswer('{"at":5,"persisted":false}');
    expect(answer).toEqual({ at: 5, persisted: false });
    expect(shouldAskPersist(0, 1, answer)).toBe(false);
    expect(readPersistAnswer("{")).toBeNull();
    expect(readPersistAnswer('{"at":5}')).toBeNull();
  });
});
