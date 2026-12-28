import { onlyOnThisNetwork } from "../config/siteAddress";

/** A recipe's address on a site: the public one, or this editor. */
export function recipeLink(
  address: string,
  slug: string,
  /** What the page should open with: `scale`, `pick`, `fill`. */
  query = new URLSearchParams(),
): string {
  const search = query.toString();
  return `${address}/recipe/${encodeURIComponent(slug)}${search && `?${search}`}`;
}

/** An address that means "this computer" wherever it is opened. */
export function onlyThisComputer(hostname: string): boolean {
  return (
    /^(?:.+\.)?localhost$/i.test(hostname) ||
    /^127\./.test(hostname) ||
    hostname === "[::1]"
  );
}

/** Whether an address leads to a machine that one of `others` leads to. */
export function sameMachine(
  address: string,
  others: readonly (string | undefined)[],
): boolean {
  const { hostname } = new URL(address);
  return others.some((one) => one && new URL(one).hostname === hostname);
}

/** What someone typed as the editor's own address, or why it can't be sent. */
export function readEditorAddress(
  typed: string,
): { address: string; problem?: undefined } | { problem: string } {
  const text = typed.trim();
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return { problem: `“${text}” is not a web address.` };
  }
  if (onlyThisComputer(url.hostname)) {
    return {
      problem: `“${text}” means whichever computer it is opened on. Use the address your other devices open.`,
    };
  }
  if (url.pathname !== "/" || url.search || url.hash || url.username) {
    return {
      problem: "Use the address alone, with nothing after the name.",
    };
  }
  return { address: url.origin };
}

/**
 * Who can open a link to the editor at this address, as far as the address
 * says: a name that looks public may still lead to a home network, so it is
 * named rather than vouched for.
 */
export function editorReach(origin: string): "computer" | "network" | "name" {
  const url = new URL(origin);
  if (onlyThisComputer(url.hostname)) return "computer";
  /* A tailnet's names answer only on it. */
  return onlyOnThisNetwork(url) || url.hostname.endsWith(".ts.net")
    ? "network"
    : "name";
}
