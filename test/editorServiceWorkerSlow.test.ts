// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, it, vi } from "vitest";

/*
 * The editor's service worker when the editor does not refuse but says
 * nothing: a phone network that drops what is sent to a home address. A kept
 * page's copy shows after a few seconds, not after the browser's own minutes,
 * and an answer that comes late still renews it. `public/sw.js` itself runs,
 * on fake time.
 */
const PUBLIC = path.resolve(
  __dirname,
  "../websites/recipe-website/editor/public",
);
const read = (name: string) => readFileSync(path.join(PUBLIC, name), "utf8");
const ORIGIN = "https://recipes.example";

function basic(body: string, status = 200): Response {
  const response = new Response(body, {
    status,
    headers: { "content-type": "text/html" },
  });
  Object.defineProperty(response, "type", { value: "basic" });
  return response;
}

/** One answer to several requests: each reads a body of its own. */
function basicClone(response: Response): Response {
  const copy = response.clone();
  Object.defineProperty(copy, "type", { value: "basic" });
  return copy;
}

async function loadWorker({ there = false } = {}) {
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
  const fetchStub = vi.fn<(input: Request | string) => Promise<Response>>();
  const context = vm.createContext({
    self: {
      location: { href: `${ORIGIN}/sw.js?build=b1`, origin: ORIGIN },
      addEventListener: (type: string, fn: (event: unknown) => void) =>
        listeners.has(type) || listeners.set(type, fn),
      clients: { claim: async () => undefined, matchAll: async () => [] },
      skipWaiting: async () => undefined,
    },
    caches: {
      open,
      keys: async () => [...stores.keys()],
      delete: async (name: string) => stores.delete(name),
    },
    fetch: (input: Request | string, init?: RequestInit) =>
      Promise.race([
        fetchStub(input),
        new Promise<never>((_, reject) =>
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("Aborted", "AbortError")),
          ),
        ),
      ]),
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
      /* The outbox and push scripts listen for events of their own. */
      if (url.startsWith("/sw-routes.js")) {
        vm.runInContext(read("sw-routes.js"), context);
      }
      if (url.startsWith("/sw-away.js")) {
        vm.runInContext(read("sw-away.js"), context);
      }
      if (url.startsWith("/sw-taken.js")) {
        vm.runInContext(read("sw-taken.js"), context);
      }
    },
  });
  vm.runInContext(read("sw.js"), context);

  const dispatch = async (type: string, event: Record<string, unknown>) => {
    const pending: Promise<unknown>[] = [];
    listeners.get(type)!({
      ...event,
      waitUntil: (p: Promise<unknown>) => pending.push(p),
    });
    await Promise.all(pending);
  };
  /** A page opened: what it was answered with once settled, or "waiting". */
  function navigate(page: string, cache?: RequestCache) {
    const request = new Request(ORIGIN + page, cache ? { cache } : {});
    Object.defineProperty(request, "mode", { value: "navigate" });
    const result: { text: string } = { text: "waiting" };
    listeners.get("fetch")!({
      request,
      resultingClientId: "c1",
      clientId: "",
      respondWith: (p: Promise<Response>) =>
        void p.then(async (response) => (result.text = await response.text())),
      waitUntil: () => undefined,
    });
    return result;
  }

  fetchStub.mockImplementation(async (input) =>
    basic(href(input).endsWith("/offline") ? "offline page" : "first visit"),
  );
  await dispatch("install", {});
  await dispatch("message", {
    data: { type: "session", until: Date.now() + 86_400_000 },
    source: { id: "c1" },
    ports: [],
  });
  const visited = navigate("/shopping");
  await vi.advanceTimersByTimeAsync(10);
  expect(visited.text).toBe("first visit");

  /**
   * From here on nothing answers until told to; `there` (72a): but the
   * smallest question, so the editor is only slow.
   */
  const answers: ((response: Response) => void)[] = [];
  fetchStub.mockImplementation((input) =>
    there && href(input).endsWith("/api/version")
      ? Promise.resolve(basic("b1"))
      : new Promise((resolve) => answers.push(resolve)),
  );
  return {
    navigate,
    answer: (response: Response) =>
      answers.splice(0).forEach((a) => a(basicClone(response))),
  };
}

describe("an editor that says nothing", () => {
  it("shows the kept copy as soon as that is known, and a late answer renews it", async () => {
    vi.useFakeTimers();
    try {
      const worker = await loadWorker();
      const page = worker.navigate("/shopping");
      await vi.advanceTimersByTimeAsync(2_000);
      expect(page.text).toBe("waiting");
      await vi.advanceTimersByTimeAsync(400);
      expect(page.text).toBe("first visit");

      worker.answer(basic("answered late"));
      await vi.advanceTimersByTimeAsync(10);
      const again = worker.navigate("/shopping");
      await vi.advanceTimersByTimeAsync(2_400);
      expect(again.text).toBe("answered late");
    } finally {
      vi.useRealTimers();
    }
  });

  it("hardly waits again once it is known (72a)", async () => {
    vi.useFakeTimers();
    try {
      const worker = await loadWorker();
      const first = worker.navigate("/groups");
      await vi.advanceTimersByTimeAsync(2_400);
      expect(first.text).toBe("offline page");
      const next = worker.navigate("/shopping");
      await vi.advanceTimersByTimeAsync(600);
      expect(next.text).toBe("first visit");
      /* A while later: a short look first. */
      await vi.advanceTimersByTimeAsync(60_000);
      const later = worker.navigate("/shopping");
      await vi.advanceTimersByTimeAsync(500);
      expect(later.text).toBe("waiting");
      await vi.advanceTimersByTimeAsync(500);
      expect(later.text).toBe("first visit");
    } finally {
      vi.useRealTimers();
    }
  });

  it("gives the editor's own answer when it comes in time", async () => {
    vi.useFakeTimers();
    try {
      const worker = await loadWorker();
      const page = worker.navigate("/shopping");
      await vi.advanceTimersByTimeAsync(2_000);
      worker.answer(basic("in time"));
      await vi.advanceTimersByTimeAsync(10);
      expect(page.text).toBe("in time");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("an editor that is there but slow", () => {
  it("shows the kept copy after a few seconds", async () => {
    vi.useFakeTimers();
    try {
      const worker = await loadWorker({ there: true });
      const page = worker.navigate("/shopping");
      await vi.advanceTimersByTimeAsync(3_000);
      expect(page.text).toBe("waiting");
      await vi.advanceTimersByTimeAsync(1_500);
      expect(page.text).toBe("first visit");
    } finally {
      vi.useRealTimers();
    }
  });

  it("waits longer for a Reload, and for a page with no copy", async () => {
    vi.useFakeTimers();
    try {
      const worker = await loadWorker({ there: true });
      const reloaded = worker.navigate("/shopping", "no-cache");
      const slow = worker.navigate("/recipe/never-seen");
      const other = worker.navigate("/groups");
      await vi.advanceTimersByTimeAsync(20_000);
      for (const page of [reloaded, slow, other]) {
        expect(page.text).toBe("waiting");
      }
      await vi.advanceTimersByTimeAsync(11_000);
      expect(reloaded.text).toBe("first visit");
      expect(slow.text).toBe("offline page");
      expect(other.text).toBe("offline page");
    } finally {
      vi.useRealTimers();
    }
  });
});
