// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { awayPageOf } from "../websites/recipe-website/common/components/LibraryPages/pages";
import { LIBRARY_FORMAT } from "../websites/recipe-website/common/library/library";

/*
 * The public site's worker with no signal or one bar of it: `public/sw.js`
 * itself runs, on fake time, against a site that answers, is slow or is gone.
 * Which copy a page gets, how soon, what it says of its age, and what is
 * downloaded for it.
 */
const SW_JS = readFileSync(
  path.resolve(__dirname, "../websites/recipe-website/export/public/sw.js"),
  "utf8",
);
const ORIGIN = "https://recipes.example";
const HOUR = 3_600_000;
const START = Date.parse("2026-12-20T12:00:00Z");

const html = (words: string, version = "") =>
  `<!DOCTYPE html><html lang="en"><head>${version && `<meta name="recipe-version" content="${version}"/>`}</head><body><main>${words}</main></body></html>`;

const HTML = "text/html; charset=utf-8";
type Site = Record<string, [body: string, type?: string, status?: number]>;

function site(): Site {
  const pages = ["/", "/search", "/bookmarks", "/shopping", "/suggest"];
  const data = [
    "/search/all",
    "/search/ingredients",
    "/search/groups",
    "/search/terms",
    "/search/term-descriptions",
    "/suggest/sources",
  ];
  return {
    ...Object.fromEntries(pages.map((p) => [p, [html(`page ${p}`)]])),
    ...Object.fromEntries(data.map((p) => [p, ["[]", "application/json"]])),
    "/offline": [html("offline page")],
    "/kept": [html('<div data-kept-app="">Opening…</div>')],
    "/recipe/soup": [html("Soup", "v1")],
    "/recipe/stew": [html("Stew", "v1")],
    "/groups": [html("Plans")],
    ...book(START, { soup: "v1", stew: "v1" }),
  };
}

const book = (asOf: number, versions: Record<string, string>): Site => ({
  "/library/about": [JSON.stringify({ format: LIBRARY_FORMAT, asOf })],
  "/library/all": [
    JSON.stringify({
      format: LIBRARY_FORMAT,
      asOf,
      recipes: Object.fromEntries(Object.keys(versions).map((s) => [s, {}])),
      versions,
      groups: { feast: {} },
    }),
  ],
});

interface Opened {
  /** What the page shows, or "waiting". */
  text: string;
  /** `data-kept-why` and `data-kept-at`, when it is a kept copy. */
  why?: string;
  at?: number;
}

async function world() {
  const listeners = new Map<string, (event: unknown) => void>();
  const stores = new Map<string, Map<string, Response>>();
  const href = (key: Request | string) =>
    new URL(typeof key === "string" ? key : key.url, ORIGIN).href;
  const open = async (name: string) => {
    const store = stores.get(name) ?? new Map<string, Response>();
    stores.set(name, store);
    const find = (key: Request | string, ignoreSearch?: boolean) =>
      ignoreSearch
        ? [...store].find(([k]) => k.split("?")[0] === href(key))?.[1]
        : store.get(href(key));
    return {
      match: async (
        key: Request | string,
        options?: { ignoreSearch?: boolean },
      ) => find(key, options?.ignoreSearch)?.clone(),
      put: async (key: Request | string, response: Response) =>
        void store.set(href(key), response.clone()),
      delete: async (key: Request | string) => store.delete(href(key)),
      keys: async () => [...store.keys()].map((k) => new Request(k)),
    };
  };

  const net = {
    state: "up" as "up" | "slow" | "gone",
    site: site(),
    asked: [] as string[],
  };
  const waiting: (() => void)[] = [];
  const answerTo = (pathname: string): Response => {
    const [body, type = HTML, status = 200] = net.site[pathname] ?? [
      "not found",
      HTML,
      404,
    ];
    const response = new Response(body, {
      status,
      headers: { "content-type": type },
    });
    Object.defineProperty(response, "type", { value: "basic" });
    const clone = response.clone.bind(response);
    response.clone = () =>
      Object.defineProperty(clone(), "type", { value: "basic" });
    return response;
  };
  const fetchStub = (input: Request | string, init?: RequestInit) => {
    const { pathname } = new URL(href(input));
    net.asked.push(pathname);
    return new Promise<Response>((resolve, reject) => {
      init?.signal?.addEventListener("abort", () =>
        reject(new DOMException("Aborted", "AbortError")),
      );
      if (net.state === "gone") reject(new TypeError("Failed to fetch"));
      else if (net.state === "up") resolve(answerTo(pathname));
      else waiting.push(() => resolve(answerTo(pathname)));
    });
  };

  function worker(build: string) {
    listeners.clear();
    const context = vm.createContext({
      self: {
        location: { href: `${ORIGIN}/sw.js?build=${build}`, origin: ORIGIN },
        addEventListener: (type: string, fn: (event: unknown) => void) =>
          listeners.set(type, fn),
        clients: { claim: async () => undefined },
        skipWaiting: async () => undefined,
      },
      caches: {
        open,
        keys: async () => [...stores.keys()],
        delete: async (name: string) => stores.delete(name),
      },
      fetch: fetchStub,
      Request,
      Response,
      Headers,
      URL,
      AbortController,
      Date,
      setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
      clearTimeout: (t: ReturnType<typeof setTimeout>) => clearTimeout(t),
    });
    vm.runInContext(SW_JS, context);
    return context;
  }
  const settle = (ms = 5) => vi.advanceTimersByTimeAsync(ms);

  function request(
    pathname: string,
    { mode = "navigate", cache, headers }: Partial<RequestInit> = {},
  ): { result: Opened; done: () => Promise<Opened>; failed: () => boolean } {
    const asked = new Request(ORIGIN + pathname, { cache, headers });
    Object.defineProperty(asked, "mode", { value: mode });
    const result: Opened = { text: "waiting" };
    let failed = false;
    listeners.get("fetch")!({
      request: asked,
      respondWith: (answer: Promise<Response>) =>
        void answer.then(
          async (response) => {
            failed = response.type === "error";
            const body = failed ? "" : await response.text();
            const why = /data-kept-why="(\w+)"/.exec(body)?.[1];
            const at = /data-kept-at="(\d+)"/.exec(body)?.[1];
            result.text =
              /<main>(.*)<\/main>/.exec(body)?.[1] ?? body ?? "nothing";
            if (why) Object.assign(result, { why, at: Number(at) });
          },
          () => (failed = true),
        ),
      waitUntil: (p: Promise<unknown>) => void p.catch(() => undefined),
    });
    return {
      result,
      done: async () => {
        await settle();
        return result;
      },
      failed: () => failed,
    };
  }
  const visit = (pathname: string, init?: Partial<RequestInit>) =>
    request(pathname, init).done();

  function say(message: Record<string, unknown>) {
    const answer: { value?: Record<string, unknown> } = {};
    listeners.get("message")!({
      data: message,
      ports: [
        { postMessage: (v: Record<string, unknown>) => (answer.value = v) },
      ],
      waitUntil: (p: Promise<unknown>) => void p.catch(() => undefined),
    });
    return answer;
  }

  let context = worker("b1");
  const install = async () => {
    listeners.get("install")!({
      waitUntil: (p: Promise<unknown>) => void p,
    });
    await settle();
    listeners.get("activate")!({ waitUntil: (p: Promise<unknown>) => void p });
    await settle();
  };
  await install();
  net.asked.length = 0;
  return {
    net,
    stores,
    settle,
    visit,
    request,
    say,
    /** What was waiting on the slow site comes through. */
    arrive: async () => {
      waiting.splice(0).forEach((each) => each());
      await settle();
    },
    deploy: async (build: string) => {
      context = worker(build);
      await install();
      net.asked.length = 0;
    },
    helper: <T>(name: string) => vm.runInContext(name, context) as T,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
});
afterEach(() => {
  vi.useRealTimers();
});

describe("a page opened before", () => {
  it("shows its kept copy after a few seconds of one bar, and says from when", async () => {
    const w = await world();
    expect(await w.visit("/recipe/soup")).toEqual({ text: "Soup" });
    const kept = Date.now();
    await w.settle(26 * HOUR);

    w.net.state = "slow";
    const page = w.request("/recipe/soup");
    await w.settle(3_900);
    expect(page.result.text).toBe("waiting");
    await w.settle(200);
    expect(page.result).toMatchObject({ text: "Soup", why: "slow" });
    expect(Math.abs(page.result.at! - kept)).toBeLessThan(1_000);

    /* Known to be slow: the next page hardly waits. */
    const next = w.request("/");
    await w.settle(1_100);
    expect(next.result).toMatchObject({ text: "page /", why: "slow" });
  });

  it("offers the newer one once it came, and shows it with no second wait", async () => {
    const w = await world();
    await w.visit("/recipe/soup");
    w.net.site["/recipe/soup"] = [html("Better soup", "v2")];
    w.net.state = "slow";
    const page = w.request("/recipe/soup");
    await w.settle(4_100);
    const asked = w.net.asked.length;
    const news = w.say({ type: "newer", path: "/recipe/soup" });
    await w.settle();
    expect(news.value).toBeUndefined();
    /* The one on its way answers: nothing is fetched twice. */
    expect(w.net.asked.length).toBe(asked);
    await w.arrive();
    expect(news.value).toEqual({ state: "changed" });
    expect(page.result.text).toBe("Soup");

    w.say({ type: "show", path: "/recipe/soup" });
    expect(await w.visit("/recipe/soup", { cache: "no-cache" })).toEqual({
      text: "Better soup",
    });
  });

  it("calls a page of a new build with the same words the same", async () => {
    const w = await world();
    const built = (n: number) =>
      `<html><head><link href="/_next/static/${n}.css"/></head><body><main>Soup</main><script src="/_next/static/${n}.js"></script></body></html>`;
    w.net.site["/recipe/soup"] = [built(1)];
    await w.visit("/recipe/soup");
    w.net.site["/recipe/soup"] = [built(2)];
    w.net.state = "slow";
    w.request("/recipe/soup");
    await w.settle(4_100);
    const news = w.say({ type: "newer", path: "/recipe/soup" });
    await w.arrive();
    expect(news.value).toEqual({ state: "same" });
  });

  it("with no network answers at once, and looks again when asked", async () => {
    const w = await world();
    await w.visit("/recipe/soup");
    w.net.state = "gone";
    expect(await w.visit("/recipe/soup")).toMatchObject({
      text: "Soup",
      why: "away",
    });
    const failed = w.say({ type: "newer", path: "/recipe/soup" });
    await w.settle();
    expect(failed.value).toEqual({ state: "failed" });
    w.net.state = "up";
    w.net.site["/recipe/soup"] = [html("Better soup", "v2")];
    const news = w.say({ type: "newer", path: "/recipe/soup" });
    await w.settle();
    expect(news.value).toEqual({ state: "changed" });
  });

  it("beats a failing host's error page", async () => {
    const w = await world();
    await w.visit("/recipe/soup");
    w.net.site["/recipe/soup"] = ["down", HTML, 503];
    expect(await w.visit("/recipe/soup")).toMatchObject({
      text: "Soup",
      why: "away",
    });
  });

  it("is waited for longer on a Reload, then stands in all the same", async () => {
    const w = await world();
    await w.visit("/recipe/soup");
    w.net.state = "slow";
    const page = w.request("/recipe/soup", { cache: "no-cache" });
    await w.settle(9_000);
    expect(page.result.text).toBe("waiting");
    await w.settle(1_100);
    expect(page.result).toMatchObject({ text: "Soup", why: "slow" });
  });

  it("is the newest copy here, whichever way it was kept", async () => {
    const w = await world();
    w.say({ type: "saved", slugs: ["soup"] });
    await w.settle();
    await w.settle(HOUR);
    w.net.site["/recipe/soup"] = [html("Better soup", "v2")];
    await w.visit("/recipe/soup");
    w.net.state = "gone";
    expect((await w.visit("/recipe/soup")).text).toBe("Better soup");
  });

  it("says nothing of its age on the pages that show this browser's own", async () => {
    const w = await world();
    w.net.state = "gone";
    expect(await w.visit("/shopping")).toEqual({ text: "page /shopping" });
    expect(await w.visit("/recipe/soup")).toEqual({ text: "offline page" });
  });
});

describe("a page with nothing kept", () => {
  it("is waited for, and only then is the offline page shown", async () => {
    const w = await world();
    w.net.state = "slow";
    const page = w.request("/recipe/soup");
    await w.settle(20_000);
    expect(page.result.text).toBe("waiting");
    await w.arrive();
    expect(page.result).toEqual({ text: "Soup" });

    const other = w.request("/recipe/stew");
    await w.settle(30_100);
    expect(other.result.text).toBe("offline page");
  });
});

describe("links followed inside the site", () => {
  const soft = {
    mode: "cors",
    headers: { RSC: "1" },
  } as Partial<RequestInit>;

  it("fall back to a kept copy when the site says nothing", async () => {
    const w = await world();
    await w.visit("/recipe/soup");
    w.net.state = "slow";
    const page = w.request("/recipe/soup.txt?_rsc=1", soft);
    const home = w.request("/index.txt?_rsc=1", soft);
    const never = w.request("/recipe/stew.txt?_rsc=1", soft);
    await w.settle(4_100);
    /* An error: Next then loads the page in full. */
    expect(page.failed()).toBe(true);
    expect(home.failed()).toBe(true);
    /* Nothing here to show: it goes on waiting. */
    expect(never.failed()).toBe(false);
    expect(never.result.text).toBe("waiting");
  });

  it("are left alone when they are fetched ahead", async () => {
    const w = await world();
    const ahead = w.request("/recipe/soup/__next._tree.txt?_rsc=1", soft);
    await w.settle();
    expect(ahead.result.text).toBe("waiting");
    expect(w.net.asked).toEqual([]);
  });

  it("keep the recipe or plan opened, once a build", async () => {
    const w = await world();
    w.say({ type: "opened", path: "/recipe/soup" });
    await w.settle();
    w.say({ type: "opened", path: "/recipe/soup" });
    w.say({ type: "opened", path: "/groups" });
    w.say({ type: "opened", path: "https://elsewhere.example/recipe/soup" });
    await w.settle();
    expect(w.net.asked).toEqual(["/recipe/soup"]);
    w.net.state = "gone";
    expect((await w.visit("/recipe/soup")).text).toBe("Soup");
  });
});

describe("the search documents", () => {
  it("answer from this device after a few seconds, the newest here", async () => {
    const w = await world();
    w.net.site["/search/all"] = ['["old"]', "application/json"];
    await w.visit("/search/all", { mode: "cors" });
    await w.settle(HOUR);
    /* A new build's shell holds newer ones than the last read. */
    w.net.site["/search/all"] = ['["new"]', "application/json"];
    await w.deploy("b2");
    w.net.state = "slow";
    const data = w.request("/search/all", { mode: "cors" });
    await w.settle(4_100);
    expect(data.result.text).toBe('["new"]');
  });
});

describe("the book: every recipe", () => {
  const keep = async (w: Awaited<ReturnType<typeof world>>) => {
    const answer = w.say({ type: "book", start: true });
    await w.settle();
    return answer.value;
  };

  it("is never fetched for a visitor who only reads", async () => {
    const w = await world();
    await w.visit("/recipe/soup");
    const answer = w.say({ type: "book", start: false });
    await w.settle();
    expect(answer.value).toEqual({ state: "none", about: null });
    expect(w.net.asked).toEqual(["/recipe/soup"]);
    expect(w.stores.get("library-v1")?.size ?? 0).toBe(0);
  });

  it("draws a recipe never opened, with the book's age", async () => {
    const w = await world();
    expect(await keep(w)).toEqual({
      state: "kept",
      about: { recipes: 2, checkedAt: expect.any(Number) },
    });
    const at = Date.now();
    await w.settle(5 * HOUR);
    w.net.state = "gone";
    const page = await w.visit("/recipe/stew");
    expect(page.text).toContain("data-kept-app");
    expect(page.why).toBe("away");
    expect(Math.abs(page.at! - at)).toBeLessThan(1_000);
    const data = await w.visit("/__library__", { mode: "cors" });
    expect(JSON.parse(data.text).versions.stew).toBe("v1");
  });

  it("on one bar draws what it has, and waits for what it doesn't", async () => {
    const w = await world();
    await keep(w);
    w.net.state = "slow";
    const has = w.request("/recipe/stew");
    const plan = w.request("/group/feast");
    const not = w.request("/recipe/brand-new");
    await w.settle(4_100);
    expect(has.result.text).toContain("data-kept-app");
    expect(plan.result.text).toContain("data-kept-app");
    expect(not.result.text).toBe("waiting");
    /* The page drawn is of the same version: nothing newer to offer. */
    const news = w.say({ type: "newer", path: "/recipe/stew" });
    await w.arrive();
    expect(news.value).toEqual({ state: "same" });
  });

  it("stands in for a kept page only when that one is out of date", async () => {
    const w = await world();
    await w.visit("/recipe/soup");
    await w.visit("/recipe/stew");
    await w.visit("/groups");
    await w.settle(48 * HOUR);
    w.net.site = {
      ...w.net.site,
      ...book(Date.now(), { soup: "v1", stew: "v2" }),
    };
    await keep(w);
    w.net.state = "gone";
    expect((await w.visit("/recipe/soup")).text).toBe("Soup");
    expect((await w.visit("/recipe/stew")).text).toContain("data-kept-app");
    expect((await w.visit("/groups")).text).toContain("data-kept-app");
    /* The home page's own copy is fuller than the one drawn. */
    expect((await w.visit("/")).text).toBe("page /");
  });

  it("asks a few bytes, and downloads a newer one at most once a day", async () => {
    const w = await world();
    await keep(w);
    const refresh = async (now = false) => {
      w.net.asked.length = 0;
      const answer = w.say({ type: "book", now });
      await w.settle();
      return [answer.value?.state, ...w.net.asked];
    };
    expect(await refresh()).toEqual(["same"]);
    const first = Date.now();
    await w.settle(2 * HOUR);
    /* Nothing new: only asked, and known to be the newest as of now. */
    expect(await refresh()).toEqual(["same", "/library/about"]);
    expect(JSON.stringify([...w.stores.get("library-v1")!.keys()])).toContain(
      "/__library__",
    );
    /* Published again the same day: later. A reader's own press doesn't wait. */
    w.net.site = { ...w.net.site, ...book(Date.now(), { soup: "v2" }) };
    await w.settle(HOUR);
    expect(await refresh()).toEqual(["same", "/library/about"]);
    await w.settle(22 * HOUR);
    expect(Date.now() - first).toBeGreaterThan(24 * HOUR);
    expect(await refresh()).toEqual(["kept", "/library/about", "/library/all"]);
    w.net.site = { ...w.net.site, ...book(Date.now(), { soup: "v3" }) };
    expect(await refresh(true)).toEqual([
      "kept",
      "/library/about",
      "/library/all",
    ]);
  });

  it("outlives a new build, which brings its own page to draw it", async () => {
    const w = await world();
    await keep(w);
    w.net.site["/kept"] = [html('<div data-kept-app="">Second</div>')];
    await w.deploy("b2");
    await w.settle(HOUR);
    w.say({ type: "book" });
    await w.settle();
    expect(w.net.asked).toEqual(["/library/about", "/kept"]);
    w.net.state = "gone";
    expect((await w.visit("/recipe/stew")).text).toContain("Second");
  });

  it("says it failed, and leaves what was here", async () => {
    const w = await world();
    w.net.site["/library/all"] = ["not json"];
    expect(await keep(w)).toEqual({ state: "failed", about: null });
    w.net.state = "gone";
    expect(await w.visit("/recipe/stew")).toEqual({ text: "offline page" });
  });

  it("draws exactly the pages the page can (`awayPageOf`)", async () => {
    const w = await world();
    const drawn = w.helper<(p: string) => boolean>("isDrawnPage");
    for (const page of [
      "/",
      "/recipes",
      "/recipes/3",
      "/recipes/x",
      "/groups/2",
      "/featured-recipes",
      "/tags",
      "/tags/dessert",
      "/holidays/christmas",
      "/drinks",
      "/drinks/x",
      "/recipe/soup",
      "/recipe/new",
      "/recipe/soup/edit",
      "/group/feast",
      "/featured-recipe/x",
      "/search",
      "/make",
      "/shopping",
      "/bookmarks",
      "/kept",
      "/year/2026",
    ]) {
      expect(drawn(page), page).toBe(awayPageOf(page) !== undefined);
    }
  });
});
