import { mayHoldWork } from "./heldPages";
import { createShell, type Shell } from "./shell/shell";
import { SHARE_TARGET_PATH, shareDestination } from "./shareTarget";
import { timersRunning } from "./timersRunning";

/** The manifest's `start_url`. */
export const START_URL = "/";

/**
 * Where an address leads. `/share` answers a redirect, which the router
 * would only learn by asking: the same rule, here.
 */
export function shellAddress(url: URL): string {
  if (url.pathname === SHARE_TARGET_PATH) {
    return shareDestination({
      title: url.searchParams.get("title"),
      text: url.searchParams.get("text"),
      url: url.searchParams.get("url"),
    });
  }
  return url.pathname + url.search + url.hash;
}

let shell: Shell | null = null;

/** The document's one shell (70b), or null on the server. */
export function appShell(): Shell | null {
  if (typeof window === "undefined") return null;
  shell ??= createShell(window, {
    name: "recipe-shell",
    startUrl: START_URL,
    skipPrefixes: ["/api/", "/uploads/", "/image/", "/_next/", "/icons/"],
    resolve: shellAddress,
    holdsWork: () => mayHoldWork(location.pathname) || timersRunning(),
    navigate: (url) => location.assign(url),
  });
  return shell;
}
