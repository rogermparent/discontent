"use client";

/*
 * 64c (69c): whether the editor answers from here — `/api/version`, signed
 * out and never cached by the worker (`/api/*` is the network's). The
 * browser's `online` says only that some network is up: on mobile data the
 * LAN address is still out of reach. Shared by whatever must know before
 * it acts as online (the kept-copy state here; the shopping outbox).
 */

/** How long a probe waits before calling the editor unreachable. */
const PROBE_MS = 5_000;

export async function editorReachable(ms = PROBE_MS): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    const response = await fetch("/api/version", {
      cache: "no-store",
      signal: controller.signal,
    });
    return response.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
