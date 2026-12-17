// 65h: the installed app's icon badge. Signed in, `AppBadge` reads
// `/api/agent/waiting/count` on load and sets the badge to it (cleared at
// 0), reads again after a curator decision, and does nothing where the
// browser has no Badging API; signed out, it clears the badge. Stand-ins
// for `fetch` and the Badging API — nothing real is called.

import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { AppBadge } =
  await import("../websites/recipe-website/editor/src/pwa/AppBadge");
const { curatorDecided, publishWaitingCount } =
  await import("../websites/recipe-website/editor/src/pwa/waitingCount");

let setAppBadge: ReturnType<typeof vi.fn>;
let clearAppBadge: ReturnType<typeof vi.fn>;

function stubBadging() {
  setAppBadge = vi.fn(async () => {});
  clearAppBadge = vi.fn(async () => {});
  Object.defineProperty(navigator, "setAppBadge", {
    configurable: true,
    value: setAppBadge,
  });
  Object.defineProperty(navigator, "clearAppBadge", {
    configurable: true,
    value: clearAppBadge,
  });
}

function stubCount(...answers: (number | "guest")[]) {
  const fetch = vi.fn(async () => {
    const next = answers.length > 1 ? answers.shift()! : answers[0];
    return next === "guest"
      ? new Response(JSON.stringify({ error: {} }), { status: 401 })
      : Response.json({ pending: next, runs: next > 0 ? 1 : 0 });
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

/** Let the read and its `.then`s settle. */
async function settle() {
  await act(async () => {
    for (let i = 0; i < 5; i += 1) await Promise.resolve();
  });
}

beforeEach(() => {
  publishWaitingCount(undefined);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete (navigator as { setAppBadge?: unknown }).setAppBadge;
  delete (navigator as { clearAppBadge?: unknown }).clearAppBadge;
});

describe("AppBadge (65h)", () => {
  it("sets the badge to the waiting count on load, and reads again after a decision", async () => {
    stubBadging();
    const fetch = stubCount(3, 0);
    render(<AppBadge signedIn />);
    await settle();
    expect(fetch).toHaveBeenCalledWith(
      "/api/agent/waiting/count",
      expect.objectContaining({ cache: "no-store" }),
    );
    expect(setAppBadge).toHaveBeenLastCalledWith(3);

    act(() => curatorDecided());
    await settle();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(clearAppBadge).toHaveBeenCalled();
  });

  it("clears the badge when the count answers a guest", async () => {
    stubBadging();
    stubCount("guest");
    render(<AppBadge signedIn />);
    await settle();
    expect(setAppBadge).not.toHaveBeenCalledWith(expect.any(Number));
    expect(clearAppBadge).toHaveBeenCalled();
  });

  it("clears the badge signed out, reading nothing", async () => {
    stubBadging();
    const fetch = stubCount(3);
    render(<AppBadge signedIn={false} />);
    await settle();
    expect(fetch).not.toHaveBeenCalled();
    expect(clearAppBadge).toHaveBeenCalled();
  });

  it("does nothing where the browser has no Badging API", async () => {
    const fetch = stubCount(3);
    render(<AppBadge signedIn />);
    await settle();
    expect(fetch).not.toHaveBeenCalled();
  });
});
