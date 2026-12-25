// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import { LIBRARY_FORMAT } from "../websites/recipe-website/common/library/library";
import type { TakenPlan } from "../websites/recipe-website/editor/src/taken/taken";

/*
 * Plans taken along (`docs/taken-plans.md`): `public/sw.js` itself, with
 * `sw-taken.js`, between an editor that answers or doesn't and caches that may
 * be full. What is kept, what "ready" is said of, what a refresh asks for, and
 * what a sign-out leaves.
 */
const PUBLIC = path.resolve(
  __dirname,
  "../websites/recipe-website/editor/public",
);
const read = (name: string) => readFileSync(path.join(PUBLIC, name), "utf8");
const ORIGIN = "https://editor.example";
const DAY = 86_400_000;
const at = (slug: string, width = 1080) =>
  `/image/uploads/recipe/${slug}/uploads/a.jpg/a-w${width}q75.webp`;
const PIE = at("pie");
const STEW = at("stew");
const COVER = "/image/uploads/group/cabin/uploads/c.jpg/c-w1080q75.webp";
const LISTED = "/shopping?list=01J";

const CABIN = {
  slug: "cabin",
  name: "Cabin weekend",
  recipes: 2,
  photos: [PIE, STEW, COVER],
  list: { name: "Cabin", pages: ["/shopping", LISTED] },
  from: 5,
};

function world() {
  const listeners = new Map<string, (event: unknown) => void>();
  const stores = new Map<string, Map<string, Response>>();
  const href = (key: Request | string) =>
    new URL(typeof key === "string" ? key : key.url, ORIGIN).href;
  const room = { full: false };
  const open = async (name: string) => {
    const store = stores.get(name) ?? new Map<string, Response>();
    stores.set(name, store);
    return {
      match: async (key: Request | string) => store.get(href(key))?.clone(),
      put: async (key: Request | string, response: Response) => {
        if (room.full && href(key).includes("/image/")) {
          throw new DOMException("No room", "QuotaExceededError");
        }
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
    /** Photos and pages it doesn't have. */
    missing: new Set<string>(),
    /** Asked just before each answer: a test's way into the gaps. */
    before: undefined as ((path: string) => Promise<void>) | undefined,
  };
  const asked: { path: string; none: string | null }[] = [];
  const told: { slug: string; plan: TakenPlan | null }[] = [];
  const fetchStub = async (input: Request | string, init: RequestInit = {}) => {
    const url = new URL(href(input));
    const where = url.pathname + url.search;
    const none = new Headers(init.headers).get("if-none-match");
    asked.push({ path: where, none });
    await editor.before?.(where);
    if (!editor.there) throw new TypeError("Failed to fetch");
    let response: Response;
    if (editor.missing.has(where)) {
      response = new Response("", { status: 404 });
    } else if (url.pathname === "/library/all") {
      response = Response.json({
        format: LIBRARY_FORMAT,
        asOf: WorkerDate.now(),
        recipes: { pie: {}, stew: {} },
        versions: { pie: "1", stew: "1" },
        groups: {},
      });
    } else if (url.pathname.startsWith("/image/")) {
      if (none === '"v1"') {
        response = new Response(null, { status: 304 });
      } else {
        response = new Response("0123456789", { headers: { etag: '"v1"' } });
      }
    } else {
      response = new Response(`editor ${where}`, {
        headers: { "content-type": "text/html" },
      });
    }
    Object.defineProperty(response, "type", { value: "basic" });
    return response;
  };
  const context = vm.createContext({
    self: {
      location: { href: `${ORIGIN}/sw.js?build=b1`, origin: ORIGIN },
      addEventListener: (type: string, fn: (event: unknown) => void) =>
        listeners.has(type) || listeners.set(type, fn),
      clients: {
        claim: async () => undefined,
        matchAll: async () => [
          {
            postMessage: (message: { type: string } & (typeof told)[number]) =>
              message.type === "taken-plan" && told.push(message),
          },
        ],
      },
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
      if (["sw-routes.js", "sw-away.js", "sw-taken.js"].includes(name)) {
        vm.runInContext(read(name), context);
      }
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
  const taken = async () =>
    (await message<{ plans: TakenPlan[] }>({ type: "taken" })).plans;
  async function photo(where: string) {
    const request = new Request(ORIGIN + where);
    let answer: Promise<Response> | undefined;
    listeners.get("fetch")!({
      request,
      clientId: "c1",
      respondWith: (p: Promise<Response>) => (answer = p),
      waitUntil: () => undefined,
    });
    return answer!.then(
      (response) => response.type !== "error" && response.text(),
      () => false,
    );
  }
  return {
    editor,
    room,
    asked,
    told,
    stores,
    clock,
    message,
    taken,
    photo,
    kept: () =>
      [...(stores.get("taken-v1")?.keys() ?? [])]
        .map((key) => key.slice(ORIGIN.length))
        .sort(),
    /** Installed and signed in, with the library here. */
    async home() {
      await send("install", {});
      await message({ type: "session", until: Date.now() + DAY });
      expect(await message({ type: "take-library" })).toEqual({ kept: true });
      asked.length = 0;
    },
    take: (plan: object = CABIN, quiet = false) =>
      message({ type: "take-plan", plan, quiet }),
  };
}

describe("taking a plan along", () => {
  it("keeps its photos and its list, says how it goes, then that it's ready", async () => {
    const w = world();
    await w.home();
    await w.take();
    expect(w.told.map(({ plan }) => [plan!.state, plan!.done])).toEqual([
      ["taking", 0],
      ["taking", 1],
      ["taking", 2],
      ["taking", 3],
      ["ready", 3],
    ]);
    expect(await w.taken()).toMatchObject([
      { slug: "cabin", state: "ready", photos: 3, gone: 0, bytes: 30, from: 5 },
    ]);
    const pages = [...w.stores.get("pages-v1")!.keys()];
    expect(pages).toEqual([ORIGIN + "/shopping", ORIGIN + LISTED]);
  });

  it("shows them, at any size, with the editor out of reach", async () => {
    const w = world();
    await w.home();
    await w.take();
    w.editor.there = false;
    expect(await w.photo(PIE)).toBe("0123456789");
    expect(await w.photo(at("pie", 384))).toBe("0123456789");
    expect(await w.photo(COVER.replace("1080", "640"))).toBe("0123456789");
    expect(await w.photo(at("cake"))).toBe(false);
  });

  it("is ready without a photo the editor doesn't have either", async () => {
    const w = world();
    await w.home();
    w.editor.missing.add(STEW);
    await w.take();
    expect(await w.taken()).toMatchObject([
      { state: "ready", done: 3, gone: 1, bytes: 20 },
    ]);
  });

  it("isn't ready when the editor goes partway, and carries on later", async () => {
    const w = world();
    await w.home();
    w.editor.before = async (where) => {
      if (where === COVER) w.editor.there = false;
    };
    await w.take();
    const [cut] = await w.taken();
    expect(cut).toMatchObject({ state: "unfinished", why: "away" });
    expect(cut.done).toBeLessThan(3);

    w.editor.before = undefined;
    w.editor.there = true;
    await w.take(CABIN, true);
    expect(await w.taken()).toMatchObject([{ state: "ready", done: 3 }]);
    expect((await w.taken())[0]).not.toHaveProperty("why");
  });

  it("isn't ready while its list's page isn't here", async () => {
    const w = world();
    await w.home();
    w.editor.before = async (where) => {
      if (where === LISTED) throw new TypeError("Failed to fetch");
    };
    await w.take();
    expect(await w.taken()).toMatchObject([
      { state: "unfinished", why: "away", done: 3 },
    ]);
  });

  it("is ready without a list deleted since", async () => {
    const w = world();
    await w.home();
    w.editor.missing.add(LISTED);
    await w.take();
    expect(await w.taken()).toMatchObject([{ state: "ready", list: null }]);
  });

  it("isn't ready with no library to draw it from", async () => {
    const w = world();
    await w.home();
    w.stores.delete("library-v1");
    await w.take();
    expect(await w.taken()).toMatchObject([{ state: "unfinished" }]);
  });

  it("says when there is no room", async () => {
    const w = world();
    await w.home();
    w.room.full = true;
    await w.take();
    expect(await w.taken()).toMatchObject([
      { state: "unfinished", why: "full", done: 0, bytes: 0 },
    ]);
  });

  it("says it stopped when the worker was, not that it's still going", async () => {
    const w = world();
    await w.home();
    await w.take();
    const store = w.stores.get("taken-v1")!;
    const key = ORIGIN + "/__taken__/cabin";
    const record = await store.get(key)!.clone().json();
    store.set(key, Response.json({ ...record, state: "taking" }));
    expect(await w.taken()).toMatchObject([
      { state: "unfinished", why: "stopped" },
    ]);
  });

  it("keeps nothing for a guest", async () => {
    const w = world();
    await w.home();
    await w.message({ type: "session", until: null });
    await w.take();
    expect(w.kept()).toEqual([]);
    expect(await w.message({ type: "take-library" })).toEqual({ kept: false });
  });
});

describe("a plan taken before", () => {
  it("is refreshed without asking for photos again the same day", async () => {
    const w = world();
    await w.home();
    await w.take();
    w.asked.length = 0;
    w.told.length = 0;
    await w.take({ ...CABIN, from: 9 }, true);
    expect(w.asked).toEqual([]);
    expect(w.told.every(({ plan }) => plan!.state === "ready")).toBe(true);
    expect(await w.taken()).toMatchObject([{ from: 9, done: 3, bytes: 30 }]);

    /* The next day, only whether they changed. */
    w.clock.offset += DAY - 60_000;
    await w.message({ type: "session", until: Date.now() + 9 * DAY });
    await w.message({ type: "take-library" });
    w.clock.offset += 120_000;
    w.asked.length = 0;
    await w.take(CABIN, true);
    expect(
      w.asked.filter(({ path: p }) => p.startsWith("/image/")),
    ).toMatchObject([{ none: '"v1"' }, { none: '"v1"' }, { none: '"v1"' }]);
    expect(await w.taken()).toMatchObject([{ state: "ready", bytes: 30 }]);
  });

  it("stays ready when a refresh finds the editor gone", async () => {
    const w = world();
    await w.home();
    await w.take();
    w.clock.offset += DAY / 2;
    w.editor.there = false;
    await w.take(CABIN, true);
    expect(await w.taken()).toMatchObject([{ state: "ready", done: 3 }]);
  });

  it("gets a dish added since, and lets go of one taken out", async () => {
    const w = world();
    await w.home();
    await w.take();
    await w.take({ ...CABIN, photos: [PIE, at("cake"), COVER] }, true);
    expect(w.kept()).toEqual(
      ["/__taken__/cabin", COVER, at("cake"), PIE].sort(),
    );
  });

  it("goes with its photos, but not another plan's", async () => {
    const w = world();
    await w.home();
    await w.take();
    await w.take({ ...CABIN, slug: "supper", photos: [PIE], list: null });
    await w.message({ type: "leave-plan", slug: "cabin" });
    expect(w.kept()).toEqual(["/__taken__/supper", PIE]);
    expect(w.told.at(-1)).toMatchObject({ slug: "cabin", plan: null });
    /* A refresh begun before it was let go brings nothing back. */
    await w.take(CABIN, true);
    expect(w.kept()).toEqual(["/__taken__/supper", PIE]);
  });

  it("stopped partway, leaves nothing behind", async () => {
    const w = world();
    await w.home();
    let left: Promise<unknown> | undefined;
    w.editor.before = async (where) => {
      if (where !== STEW) return;
      left ??= w.message({ type: "leave-plan", slug: "cabin" });
      await left;
    };
    await w.take();
    expect(w.kept()).toEqual([]);
    expect(w.told.at(-1)!.plan).toBeNull();
  });

  it("is cleared by a sign-out, one under way included", async () => {
    const w = world();
    await w.home();
    await w.take();
    let purged: Promise<unknown> | undefined;
    w.editor.before = async (where) => {
      if (where !== at("cake")) return;
      purged ??= w.message({ type: "purge", until: null });
      await purged;
    };
    await w.take({ ...CABIN, slug: "supper", photos: [at("cake")] });
    expect(w.kept()).toEqual([]);
    expect(await w.taken()).toEqual([]);
    w.editor.there = false;
    expect(await w.photo(PIE)).toBe(false);
  });

  it("keeps its list however many pages are opened after", async () => {
    const w = world();
    await w.home();
    await w.take();
    for (let i = 0; i < 70; i += 1) {
      await w.message({ type: "keep", url: `/recipe/r${i}` });
    }
    const pages = [...w.stores.get("pages-v1")!.keys()];
    expect(pages.length).toBeLessThanOrEqual(61);
    expect(pages).toContain(ORIGIN + LISTED);
  });
});

describe("what is kept here", () => {
  it("is counted by kind, with its size and age", async () => {
    const w = world();
    await w.home();
    await w.take();
    const { kinds } = await w.message<{
      kinds: Record<string, { count: number; bytes: number; newest: unknown }>;
    }>({ type: "kept-here" });
    expect(kinds.taken).toMatchObject({ count: 3 });
    expect(kinds.taken.bytes).toBeGreaterThan(30);
    expect(kinds.library).toMatchObject({
      count: 2,
      newest: expect.any(Number),
    });
    expect(kinds.pages).toMatchObject({
      count: 2,
      newest: expect.any(Number),
    });
    expect(kinds.saved).toEqual({
      count: 0,
      bytes: 0,
      oldest: null,
      newest: null,
    });
  });
});
