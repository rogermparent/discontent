"use client";

/*
 * 64c (69c): whether the editor answers from here — `/api/version`, signed
 * out and never cached by the worker (`/api/*` is the network's). The
 * browser's `online` says only that some network is up: on mobile data the
 * LAN address is still out of reach. The one shared probe: the kept-copy
 * state here, and the shopping outbox (64d).
 */

/** How long a probe waits before calling the editor unreachable. */
const PROBE_MS = 5_000;

export async function editorReachable(ms = PROBE_MS): Promise<boolean> {
  try {
    const response = await fetch("/api/version", {
      cache: "no-store",
      signal: AbortSignal.timeout(ms),
    });
    /* Always read the body: Chrome otherwise never finishes the request,
     * so the page never goes network-idle (69d's `@visual` tests). */
    await response.text();
    return response.ok;
  } catch {
    return false;
  }
}
