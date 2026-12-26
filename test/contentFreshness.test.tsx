/*
 * 67r: the browser's search documents follow the content. Each document
 * carries the content stamps it was read at (`x-content-version`);
 * `ContentFreshness` reads the stamps now (`GET /search/version`) and fetches
 * again only the documents whose types moved. `ContentFreshnessSync` asks
 * when the tab comes back into view, on focus and on a route change
 * (throttled), and does nothing at all without an endpoint (the export).
 */
import { act, render } from "@testing-library/react";
import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let pathname = "/";
vi.mock("next/navigation", () => ({
  usePathname: () => pathname,
}));

import {
  CONTENT_CHECK_THROTTLE_MS,
  CONTENT_QUERY_NAMES,
  ContentFreshness,
  contentFreshness,
  fetchContentDocument,
  invalidateContentQueries,
  parseContentStamps,
  refreshContent,
} from "../websites/recipe-website/common/context/contentFreshness";
import { getQueryClient } from "../websites/recipe-website/common/context/QueryClientContext";
import { ContentFreshnessSync } from "../websites/recipe-website/common/components/AppLayout/ContentFreshnessSync";

const URL = "/search/version";
/** 67r review 2: a check never restarts a document already being fetched. */
const KEEP_FETCH = { cancelRefetch: false };
const V1 = "recipes:r1,groups:g1,tag-terms:t1,featured-recipes:f1";

/** A stamp endpoint whose answer the test sets; `null` answers 404. */
function stampServer(initial: string | null = V1) {
  const state = { version: initial as string | null };
  const fetch = vi.fn(async (url: string) => {
    expect(url).toBe(URL);
    if (state.version === null) return new Response("nope", { status: 404 });
    return Response.json({ version: state.version });
  });
  return { state, fetch };
}

function harness(initial: string | null = V1) {
  const server = stampServer(initial);
  let clock = 1_000_000;
  const invalidate = vi.fn<(names: readonly string[]) => void>();
  const deferred: (() => void)[] = [];
  const freshness = new ContentFreshness({
    fetch: server.fetch,
    invalidate,
    now: () => clock,
    defer: (run) => deferred.push(run),
  });
  freshness.configure(URL);
  /* Every document as loaded, at V1. */
  for (const name of CONTENT_QUERY_NAMES) freshness.observe(name, V1);
  return {
    ...server,
    invalidate,
    freshness,
    /** Run what `observe` put off until its fetch settled. */
    runDeferred: () => {
      for (const run of deferred.splice(0)) run();
    },
    tick: (ms: number) => {
      clock += ms;
    },
    /** The names the last invalidation named, sorted. */
    last: () => [...(invalidate.mock.lastCall?.[0] ?? [])].sort(),
  };
}

describe("parseContentStamps", () => {
  it("reads the header form, and nothing from junk", () => {
    expect(parseContentStamps("recipes:abc,tag-terms:def")).toEqual({
      recipes: "abc",
      "tag-terms": "def",
    });
    expect(parseContentStamps(null)).toEqual({});
    expect(parseContentStamps("<!doctype html>")).toEqual({});
  });
});

describe("ContentFreshness (67r)", () => {
  it("fetches nothing again while no type moved", async () => {
    const h = harness();
    await h.freshness.check({ force: true });
    expect(h.fetch).toHaveBeenCalledTimes(1);
    expect(h.invalidate).not.toHaveBeenCalled();
  });

  it("a recipe write refetches every document read from recipes", async () => {
    const h = harness();
    h.state.version = V1.replace("r1", "r2");
    await h.freshness.check({ force: true });
    expect(h.last()).toEqual([
      "groups",
      "library",
      "recipe-ingredients",
      "recipe-text",
      "recipes",
      "terms",
    ]);
  });

  it("a group write refetches the groups, terms and library, never the recipe corpus", async () => {
    const h = harness();
    h.state.version = V1.replace("g1", "g2");
    await h.freshness.check({ force: true });
    expect(h.last()).toEqual(["groups", "library", "terms"]);
  });

  it("a term write refetches the terms, their descriptions and the library; a featured write nothing", async () => {
    const h = harness();
    h.state.version = V1.replace("t1", "t2");
    await h.freshness.check({ force: true });
    expect(h.last()).toEqual(["library", "term-descriptions", "terms"]);

    const featured = harness();
    featured.state.version = V1.replace("f1", "f2");
    await featured.freshness.check({ force: true });
    expect(featured.invalidate).not.toHaveBeenCalled();
  });

  it("compares each document with the stamps it was read at, not a page-wide baseline", async () => {
    const h = harness();
    /* The corpus landed after the write (its header says so); the groups
     * were read before it. */
    const V2 = V1.replace("r1", "r2");
    h.freshness.observe("recipes", V2);
    h.freshness.observe("recipe-ingredients", V2);
    h.freshness.observe("recipe-text", V2);
    h.state.version = V2;
    await h.freshness.check({ force: true });
    expect(h.last()).toEqual(["groups", "library", "terms"]);
    /* Refetched, they carry V2 too: nothing more to do. */
    h.freshness.observe("groups", V2);
    h.freshness.observe("library", V2);
    h.freshness.observe("terms", V2);
    h.invalidate.mockClear();
    await h.freshness.check({ force: true });
    expect(h.invalidate).not.toHaveBeenCalled();
  });

  it("counts a document read without a header (its stamp failed) as stale at every check", async () => {
    const h = harness();
    h.freshness.observe("term-descriptions", null);
    await h.freshness.check({ force: true });
    expect(h.last()).toEqual(["term-descriptions"]);
    h.state.version = V1.replace("r1", "r2");
    await h.freshness.check({ force: true });
    expect(h.last()).toEqual([
      "groups",
      "library",
      "recipe-ingredients",
      "recipe-text",
      "recipes",
      "term-descriptions",
      "terms",
    ]);
  });

  it("keeps a document's stamps when a later fetch of it fails, and counts one never fetched as stale", async () => {
    const h = harness();
    /* The corpus's refetch failed: the V1 data stays on screen, at V1. */
    h.freshness.failed("recipes");
    /* A query that never landed at all. */
    h.freshness.failed("brand-new");
    await h.freshness.check({ force: true });
    expect(h.last()).toEqual(["brand-new"]);
    h.state.version = V1.replace("r1", "r2");
    await h.freshness.check({ force: true });
    expect(h.last()).toContain("recipes");
  });

  it("fetches again, once, a document read before the stamps it last saw (a shared read that began before a write)", async () => {
    const h = harness();
    const V2 = V1.replace("r1", "r2");
    h.state.version = V2;
    await h.freshness.refresh();
    h.invalidate.mockClear();
    /* The corpus came back from a read that began before the write. */
    h.freshness.observe("recipes", V1);
    expect(h.invalidate).not.toHaveBeenCalled();
    h.runDeferred();
    expect(h.invalidate).toHaveBeenCalledWith(["recipes"]);
    /* Its refetch is older still (or newer): not asked again for V2. */
    h.freshness.observe("recipes", V1);
    h.runDeferred();
    expect(h.invalidate).toHaveBeenCalledTimes(1);
    /* A document at V2 is nothing to re-ask. */
    h.freshness.observe("recipe-ingredients", V2);
    h.runDeferred();
    expect(h.invalidate).toHaveBeenCalledTimes(1);
  });

  it("throttles unforced checks to one per 30 s from load; a forced one always reads", async () => {
    const h = harness();
    h.state.version = V1.replace("r1", "r2");
    await h.freshness.check();
    expect(h.fetch).not.toHaveBeenCalled();

    h.tick(CONTENT_CHECK_THROTTLE_MS);
    await h.freshness.check();
    expect(h.fetch).toHaveBeenCalledTimes(1);
    h.tick(CONTENT_CHECK_THROTTLE_MS - 1);
    await h.freshness.check();
    expect(h.fetch).toHaveBeenCalledTimes(1);

    /* Visibility forces, however recent the last read. */
    await h.freshness.check({ force: true });
    expect(h.fetch).toHaveBeenCalledTimes(2);
  });

  it("checks on the first route change after a form was sent, throttle or not", async () => {
    const h = harness();
    h.state.version = V1.replace("r1", "r2");
    await h.freshness.routeChanged();
    expect(h.fetch).not.toHaveBeenCalled();

    h.freshness.markWritten();
    await h.freshness.routeChanged();
    expect(h.fetch).toHaveBeenCalledTimes(1);
    expect(h.invalidate).toHaveBeenCalledTimes(1);
    /* Only the first: the mark is spent. */
    await h.freshness.routeChanged();
    expect(h.fetch).toHaveBeenCalledTimes(1);
  });

  it("forgets a form's mark when the endpoint changes", async () => {
    const h = harness();
    h.freshness.markWritten();
    h.freshness.configure("/elsewhere");
    h.freshness.configure(URL);
    await h.freshness.routeChanged();
    expect(h.fetch).not.toHaveBeenCalled();
  });

  it("refresh reads at once and fetches again only what moved", async () => {
    const h = harness();
    /* A Skip wrote nothing. */
    await h.freshness.refresh();
    expect(h.fetch).toHaveBeenCalledTimes(1);
    expect(h.invalidate).not.toHaveBeenCalled();
    /* An Import did. */
    h.state.version = V1.replace("r1", "r2");
    await h.freshness.refresh();
    expect(h.last()).toEqual([
      "groups",
      "library",
      "recipe-ingredients",
      "recipe-text",
      "recipes",
      "terms",
    ]);
  });

  it("does nothing without an endpoint (the static export); refresh refetches everything", async () => {
    const h = harness();
    h.freshness.configure(undefined);
    await h.freshness.check({ force: true });
    await h.freshness.routeChanged();
    expect(h.fetch).not.toHaveBeenCalled();
    expect(h.invalidate).not.toHaveBeenCalled();
    await h.freshness.refresh();
    expect(h.fetch).not.toHaveBeenCalled();
    expect(h.last()).toEqual([...CONTENT_QUERY_NAMES].sort());
  });

  it("stops asking an endpoint that answers 404, or answers no stamps, quietly", async () => {
    const h = harness(null);
    await h.freshness.check({ force: true });
    expect(h.freshness.enabled).toBe(false);
    await h.freshness.check({ force: true });
    expect(h.fetch).toHaveBeenCalledTimes(1);
    expect(h.invalidate).not.toHaveBeenCalled();

    const html = harness("<!doctype html>");
    await html.freshness.check({ force: true });
    expect(html.freshness.enabled).toBe(false);
  });

  it("after a write whose stamps it can't read, fetches every document on screen again", async () => {
    const h = harness();
    h.fetch.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await h.freshness.refresh();
    expect(h.last()).toEqual([...CONTENT_QUERY_NAMES].sort());
    /* A 500 likewise; a plain check after one fetches nothing. */
    h.fetch.mockResolvedValueOnce(new Response("down", { status: 500 }));
    await h.freshness.refresh();
    expect(h.invalidate).toHaveBeenCalledTimes(2);
    h.fetch.mockResolvedValueOnce(new Response("down", { status: 500 }));
    await h.freshness.check({ force: true });
    expect(h.invalidate).toHaveBeenCalledTimes(2);
  });

  it("verify (68b) reads at once and says whether the stamps were read", async () => {
    const h = harness();
    h.state.version = V1.replace("r1", "r2");
    expect(await h.freshness.verify()).toBe("read");
    /* It is a check: what is read from the recipes is fetched again. */
    expect(h.last()).toEqual([
      "groups",
      "library",
      "recipe-ingredients",
      "recipe-text",
      "recipes",
      "terms",
    ]);
    h.fetch.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    expect(await h.freshness.verify()).toBe("failed");
    h.fetch.mockResolvedValueOnce(new Response("down", { status: 500 }));
    expect(await h.freshness.verify()).toBe("failed");

    const gone = harness(null);
    expect(await gone.freshness.verify()).toBe("failed");
    expect(await gone.freshness.verify()).toBe("failed");
    expect(gone.fetch).toHaveBeenCalledTimes(1);

    const none = harness();
    none.freshness.configure(undefined);
    expect(await none.freshness.verify()).toBe("none");
    expect(none.fetch).not.toHaveBeenCalled();
  });

  it("goes on after a failed read (offline)", async () => {
    const h = harness();
    h.fetch.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    h.state.version = V1.replace("r1", "r2");
    await h.freshness.check({ force: true });
    expect(h.freshness.enabled).toBe(true);
    expect(h.invalidate).not.toHaveBeenCalled();
    await h.freshness.check({ force: true });
    expect(h.invalidate).toHaveBeenCalledTimes(1);
  });

  it("invalidates the named content queries and keeps their data on screen", async () => {
    const client = new QueryClient();
    const spy = vi.spyOn(client, "invalidateQueries");
    for (const name of CONTENT_QUERY_NAMES) client.setQueryData([name], "old");
    client.setQueryData(["unrelated"], "kept");
    invalidateContentQueries(client, ["groups", "terms"]);
    for (const name of CONTENT_QUERY_NAMES) {
      const state = client.getQueryState([name]);
      expect(state?.isInvalidated).toBe(name === "groups" || name === "terms");
      expect(state?.data).toBe("old");
    }
    expect(client.getQueryState(["unrelated"])?.isInvalidated).toBe(false);
    /* A fetch already in flight is kept, not cancelled and started over. */
    expect(spy).toHaveBeenCalledWith({ queryKey: ["groups"] }, KEEP_FETCH);
  });
});

describe("ContentFreshnessSync (67r)", () => {
  let server: ReturnType<typeof stampServer>;
  let invalidate: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-18T12:00:00Z"));
    pathname = "/";
    server = stampServer(V1);
    vi.stubGlobal("fetch", server.fetch);
    invalidate = vi.spyOn(getQueryClient(), "invalidateQueries");
    for (const name of CONTENT_QUERY_NAMES) contentFreshness.observe(name, V1);
  });

  afterEach(() => {
    contentFreshness.configure(undefined);
    for (const name of CONTENT_QUERY_NAMES)
      contentFreshness.observe(name, null);
    invalidate.mockRestore();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  /** Let the queued reads (and their `json()`) settle. */
  const settle = () =>
    act(async () => {
      for (let i = 0; i < 5; i += 1) await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

  it("asks nothing on load, and again whenever the tab is shown", async () => {
    render(<ContentFreshnessSync versionUrl={URL} />);
    await settle();
    expect(server.fetch).not.toHaveBeenCalled();

    server.state.version = V1.replace("g1", "g2");
    document.dispatchEvent(new Event("visibilitychange"));
    await settle();
    expect(server.fetch).toHaveBeenCalledTimes(1);
    expect(invalidate).toHaveBeenCalledTimes(3);
    expect(invalidate).toHaveBeenCalledWith(
      { queryKey: ["groups"] },
      KEEP_FETCH,
    );
    expect(invalidate).toHaveBeenCalledWith(
      { queryKey: ["terms"] },
      KEEP_FETCH,
    );
  });

  it("throttles focus and route changes, and forces the route change after a submit", async () => {
    const { rerender } = render(<ContentFreshnessSync versionUrl={URL} />);
    await settle();
    window.dispatchEvent(new Event("focus"));
    pathname = "/search";
    rerender(<ContentFreshnessSync versionUrl={URL} />);
    await settle();
    expect(server.fetch).not.toHaveBeenCalled();

    vi.setSystemTime(Date.now() + CONTENT_CHECK_THROTTLE_MS);
    window.dispatchEvent(new Event("focus"));
    await settle();
    expect(server.fetch).toHaveBeenCalledTimes(1);

    /* A form's save, then its redirect: checked at once. */
    const form = document.createElement("form");
    document.body.append(form);
    form.addEventListener("submit", (event) => event.preventDefault());
    form.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
    server.state.version = V1.replace("r1", "r2");
    pathname = "/recipe/monkey-bread";
    rerender(<ContentFreshnessSync versionUrl={URL} />);
    await settle();
    expect(server.fetch).toHaveBeenCalledTimes(2);
    expect(invalidate).toHaveBeenCalledWith(
      { queryKey: ["recipes"] },
      KEEP_FETCH,
    );
    form.remove();
  });

  it("asks nothing without a versionUrl (the static export)", async () => {
    const { rerender } = render(<ContentFreshnessSync />);
    await settle();
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("focus"));
    pathname = "/search";
    rerender(<ContentFreshnessSync />);
    await settle();
    expect(server.fetch).not.toHaveBeenCalled();
    expect(invalidate).not.toHaveBeenCalled();
  });

  it("fetchContentDocument notes a document's stamps only once it is in hand", async () => {
    render(<ContentFreshnessSync versionUrl={URL} />);
    await settle();
    const documents = vi.fn(async (url: string) => {
      if (url === URL) return Response.json({ version: server.state.version });
      if (url === "/search/all") return new Response("boom", { status: 500 });
      return new Response("not json", {
        headers: { "x-content-version": V1.replace("r1", "r9") },
      });
    });
    vi.stubGlobal("fetch", documents);
    await expect(
      fetchContentDocument("recipes", "/search/all"),
    ).rejects.toThrow(/500/);
    await expect(
      fetchContentDocument("recipe-ingredients", "/search/ingredients"),
    ).rejects.toThrow();
    /* Both keep the V1 they were on screen at: nothing moved since. */
    await act(() => contentFreshness.check({ force: true }));
    expect(invalidate).not.toHaveBeenCalled();
  });

  it("refreshContent after a write refetches at once what moved", async () => {
    render(<ContentFreshnessSync versionUrl={URL} />);
    await settle();
    server.state.version = V1.replace("r1", "r2");
    await act(() => refreshContent());
    expect(server.fetch).toHaveBeenCalledTimes(1);
    expect(invalidate).toHaveBeenCalledWith(
      { queryKey: ["recipes"] },
      KEEP_FETCH,
    );
    expect(invalidate).not.toHaveBeenCalledWith(
      { queryKey: ["term-descriptions"] },
      KEEP_FETCH,
    );
  });
});
