import { getSiteConfig } from "recipe-website-common/config/site";
import { mayHoldWork } from "./heldPages";
import { pageTitle } from "./pageTitle";
import { createShell, type Shell } from "./shell/shell";
import { SHARE_TARGET_PATH, shareDestination } from "./shareTarget";

/** Names the shell's lock, channel and records. */
export const SHELL_NAME = "recipe-shell";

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
    name: SHELL_NAME,
    startUrl: START_URL,
    skipPrefixes: ["/api/", "/uploads/", "/image/", "/_next/", "/icons/"],
    resolve: shellAddress,
    title: (title, url) => pageTitle(title, url, getSiteConfig().title),
    holdsWork: () => mayHoldWork(location.pathname),
    navigate: (url) => location.assign(url),
    /* The worker's offline page is one copy for everyone. */
    sessionUnknown: () =>
      document.querySelector('[data-testid="offline-page"]') !== null,
  });
  return shell;
}
