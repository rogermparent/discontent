import type { MenuItem } from "./types";

/** A page of the site a menu item can go to. */
export interface MenuDestination {
  href: string;
  name: string;
  /** What kind of page it is ("Project"), when the name alone doesn't say. */
  kind?: string;
}

/** `/About/?ref=1#top` and `/About` are one page. */
function pagePath(href: string): string {
  const path = href.split(/[?#]/, 1)[0].replace(/\/+$/, "") || "/";
  try {
    return decodeURI(path);
  } catch {
    return path;
  }
}

/** The page an address opens, when it is one of the site's. */
export function findDestination(
  href: string,
  destinations: readonly MenuDestination[],
): MenuDestination | undefined {
  const address = href.trim();
  if (!/^\/(?!\/)/.test(address)) return undefined;
  const path = pagePath(address);
  return destinations.find((page) => pagePath(page.href) === path);
}

/**
 * Why a link opens nothing, or undefined when it opens something: a page of
 * the site, or an address the site can't vouch for (another site, a file, a
 * `mailto:`, a place on the page).
 */
export function deadLinkReason(
  href: string,
  destinations: readonly MenuDestination[],
): string | undefined {
  const address = href.trim();
  if (!address) return "This item has no address, so it goes nowhere.";
  if (/^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(address)) return undefined;
  if (!address.startsWith("/")) {
    return /^[^/]+\.[^/]+/.test(address)
      ? `“${address}” needs https:// in front to open another site.`
      : `“${address}” needs a / in front to open a page of this site.`;
  }
  if (/^\/(?:uploads|image)\//.test(address)) return undefined;
  return findDestination(address, destinations)
    ? undefined
    : `This site has no page at “${address}”.`;
}

/**
 * How many of a menu's links go nowhere, nested ones included. An item with
 * others under it may be a heading, with no address of its own.
 */
export function countDeadLinks(
  items: readonly MenuItem[] | undefined,
  destinations: readonly MenuDestination[],
): number {
  return (items ?? []).reduce((count, { href, children }) => {
    const heading = !href.trim() && Boolean(children?.length);
    const dead = !heading && deadLinkReason(href, destinations) !== undefined;
    return count + (dead ? 1 : 0) + countDeadLinks(children, destinations);
  }, 0);
}
