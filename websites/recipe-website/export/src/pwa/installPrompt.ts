/*
 * The browser's offer to install, taken before the page has hydrated. Not a
 * client module: the layout writes the script into the page.
 */

/** Fired on the window when there is an offer to take, or it was used. */
export const INSTALL_READY = "install-ready";

/**
 * Runs with the page: Chrome and Edge make their offer once, often early.
 * Taking it also stops Chrome's own bar on a phone.
 */
export function installPromptScript(): string {
  return `addEventListener("beforeinstallprompt",function(e){e.preventDefault();window.__installPrompt=e;dispatchEvent(new Event("${INSTALL_READY}"))})`;
}

/** An iPhone or iPad (which calls itself a Mac), where only the reader can. */
export function isApplePhone(
  nav: Pick<Navigator, "userAgent" | "maxTouchPoints">,
): boolean {
  return (
    /iPhone|iPad|iPod/.test(nav.userAgent) ||
    (/Macintosh/.test(nav.userAgent) && nav.maxTouchPoints > 1)
  );
}
