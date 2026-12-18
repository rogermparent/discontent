/*
 * 67r: the browser's search documents follow the content. `ContentFreshness`
 * reads the editor's stamp (`GET /search/version`) and fetches the content
 * queries again only when it moved; `ContentFreshnessSync` asks on load, when
 * the tab comes back into view, on focus and on a route change (throttled),
 * and does nothing at all without an endpoint (the static export).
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
  CONTENT_QUERY_KEYS,
  ContentFreshness,
  contentFreshness,
  invalidateContentQueries,
  refreshContent,
} from "../websites/recipe-website/common/context/contentFreshness";
import { getQueryClient } from "../websites/recipe-website/common/context/QueryClientContext";
import { ContentFreshnessSync } from "../websites/recipe-website/common/components/AppLayout/ContentFreshnessSync";

const URL = "/search/version";

/** A stamp endpoint whose answer the test sets; `null` answers 404. */
function stampServer(initial: string | null = "a") {
  const state = { version: initial as string | null };
  const fetch = vi.fn(async (url: string) => {
    expect(url).toBe(URL);
    if (state.version === null) return new Response("nope", { status: 404 });
    return Response.json({ version: state.version });
  });
  return { state, fetch };
}

function harness(initial: string | null = "a") {
  const server = stampServer(initial);
  let clock = 1_000_000;
  const invalidate = vi.fn();
  const freshness = new ContentFreshness({
    fetch: server.fetch,
    invalidate,
    now: () => clock,
  });
  return {
    ...server,
    invalidate,
    freshness,
    tick: (ms: number) => {
      clock += ms;
    },
  };
}

describe("ContentFreshness (67r)", () => {
  it("records the first stamp, and fetches the content again only when it moves", async () => {
    const h = harness("a");
    h.freshness.configure(URL);
    await h.freshness.check({ force: true });
    expect(h.fetch).toHaveBeenCalledTimes(1);
    expect(h.invalidate).not.toHaveBeenCalled();

    await h.freshness.check({ force: true });
    expect(h.invalidate).not.toHaveBeenCalled();

    h.state.version = "b";
    await h.freshness.check({ force: true });
    expect(h.invalidate).toHaveBeenCalledTimes(1);
    /* Once: the new stamp is now the one the content is at. */
    await h.freshness.check({ force: true });
    expect(h.invalidate).toHaveBeenCalledTimes(1);
  });

  it("throttles unforced checks to one per 30 s; a forced one always reads", async () => {
    const h = harness("a");
    h.freshness.configure(URL);
    await h.freshness.check({ force: true });
    h.state.version = "b";

    h.tick(CONTENT_CHECK_THROTTLE_MS - 1);
    await h.freshness.check();
    expect(h.fetch).toHaveBeenCalledTimes(1);
    expect(h.invalidate).not.toHaveBeenCalled();

    h.tick(1);
    await h.freshness.check();
    expect(h.fetch).toHaveBeenCalledTimes(2);
    expect(h.invalidate).toHaveBeenCalledTimes(1);

    /* Visibility forces, however recent the last read. */
    h.state.version = "c";
    await h.freshness.check({ force: true });
    expect(h.fetch).toHaveBeenCalledTimes(3);
    expect(h.invalidate).toHaveBeenCalledTimes(2);
  });

  it("checks on the first route change after a form was sent, throttle or not", async () => {
    const h = harness("a");
    h.freshness.configure(URL);
    await h.freshness.check({ force: true });
    h.state.version = "b";
    await h.freshness.routeChanged();
    expect(h.fetch).toHaveBeenCalledTimes(1);

    h.freshness.markWritten();
    await h.freshness.routeChanged();
    expect(h.fetch).toHaveBeenCalledTimes(2);
    expect(h.invalidate).toHaveBeenCalledTimes(1);
    /* Only the first: the mark is spent. */
    await h.freshness.routeChanged();
    expect(h.fetch).toHaveBeenCalledTimes(2);
  });

  it("refresh reads now and fetches again only if the write moved the stamp", async () => {
    const h = harness("a");
    h.freshness.configure(URL);
    await h.freshness.check({ force: true });
    /* A Skip wrote nothing. */
    await h.freshness.refresh();
    expect(h.invalidate).not.toHaveBeenCalled();
    /* An Import did. */
    h.state.version = "b";
    await h.freshness.refresh();
    expect(h.invalidate).toHaveBeenCalledTimes(1);
  });

  it("refresh with no stamp yet fetches again regardless", async () => {
    const h = harness("a");
    h.freshness.configure(URL);
    await h.freshness.refresh();
    expect(h.invalidate).toHaveBeenCalledTimes(1);
  });

  it("does nothing without an endpoint (the static export); refresh still refetches", async () => {
    const h = harness("a");
    h.freshness.configure(undefined);
    await h.freshness.check({ force: true });
    await h.freshness.routeChanged();
    expect(h.fetch).not.toHaveBeenCalled();
    expect(h.invalidate).not.toHaveBeenCalled();
    await h.freshness.refresh();
    expect(h.fetch).not.toHaveBeenCalled();
    expect(h.invalidate).toHaveBeenCalledTimes(1);
  });

  it("stops asking an endpoint that answers 404, quietly", async () => {
    const h = harness(null);
    h.freshness.configure(URL);
    await h.freshness.check({ force: true });
    expect(h.freshness.enabled).toBe(false);
    await h.freshness.check({ force: true });
    expect(h.fetch).toHaveBeenCalledTimes(1);
    expect(h.invalidate).not.toHaveBeenCalled();
  });

  it("goes on after a failed read (offline), and keeps its stamp", async () => {
    const h = harness("a");
    h.freshness.configure(URL);
    await h.freshness.check({ force: true });
    h.fetch.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await h.freshness.check({ force: true });
    expect(h.freshness.enabled).toBe(true);
    expect(h.invalidate).not.toHaveBeenCalled();
    h.state.version = "b";
    await h.freshness.check({ force: true });
    expect(h.invalidate).toHaveBeenCalledTimes(1);
  });

  it("invalidates every content query and keeps their data on screen", async () => {
    const client = new QueryClient();
    for (const key of CONTENT_QUERY_KEYS) client.setQueryData([...key], "old");
    client.setQueryData(["unrelated"], "kept");
    invalidateContentQueries(client);
    for (const key of CONTENT_QUERY_KEYS) {
      const state = client.getQueryState([...key]);
      expect(state?.isInvalidated).toBe(true);
      expect(state?.data).toBe("old");
    }
    expect(client.getQueryState(["unrelated"])?.isInvalidated).toBe(false);
  });
});

describe("ContentFreshnessSync (67r)", () => {
  let server: ReturnType<typeof stampServer>;
  let invalidate: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-18T12:00:00Z"));
    pathname = "/";
    server = stampServer("a");
    vi.stubGlobal("fetch", server.fetch);
    invalidate = vi.spyOn(getQueryClient(), "invalidateQueries");
  });

  afterEach(() => {
    contentFreshness.configure(undefined);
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

  it("reads once on load, again whenever the tab is shown, and refetches when it moved", async () => {
    render(<ContentFreshnessSync versionUrl={URL} />);
    await settle();
    expect(server.fetch).toHaveBeenCalledTimes(1);
    expect(invalidate).not.toHaveBeenCalled();

    server.state.version = "b";
    document.dispatchEvent(new Event("visibilitychange"));
    await settle();
    expect(server.fetch).toHaveBeenCalledTimes(2);
    expect(invalidate).toHaveBeenCalledTimes(CONTENT_QUERY_KEYS.length);
  });

  it("throttles focus and route changes, and forces the route change after a submit", async () => {
    const { rerender } = render(<ContentFreshnessSync versionUrl={URL} />);
    await settle();
    window.dispatchEvent(new Event("focus"));
    pathname = "/search";
    rerender(<ContentFreshnessSync versionUrl={URL} />);
    await settle();
    expect(server.fetch).toHaveBeenCalledTimes(1);

    vi.setSystemTime(Date.now() + CONTENT_CHECK_THROTTLE_MS);
    window.dispatchEvent(new Event("focus"));
    await settle();
    expect(server.fetch).toHaveBeenCalledTimes(2);

    /* A form's save, then its redirect: checked at once. */
    const form = document.createElement("form");
    document.body.append(form);
    form.addEventListener("submit", (event) => event.preventDefault());
    form.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
    server.state.version = "b";
    pathname = "/recipe/monkey-bread";
    rerender(<ContentFreshnessSync versionUrl={URL} />);
    await settle();
    expect(server.fetch).toHaveBeenCalledTimes(3);
    expect(invalidate).toHaveBeenCalledTimes(CONTENT_QUERY_KEYS.length);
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

  it("refreshContent after a write refetches at once when the stamp moved", async () => {
    render(<ContentFreshnessSync versionUrl={URL} />);
    await settle();
    server.state.version = "b";
    await act(() => refreshContent());
    expect(server.fetch).toHaveBeenCalledTimes(2);
    expect(invalidate).toHaveBeenCalledTimes(CONTENT_QUERY_KEYS.length);
  });
});
