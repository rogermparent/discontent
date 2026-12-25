import { isPrivateHost } from "@discontent/url-guard/privateHost";

/**
 * The public site's own address (`https://recipes.example.com`), which a
 * shared link's picture, the canonical links, the sitemap and the recipe data
 * for search engines all need: none of them may be site-relative.
 *
 * It is a setting (Settings › Export › Site address) that Build bakes in as
 * `ROOT_URL`. With none set the pages say nothing that needs it, rather than
 * guess: they used to say `http://localhost:3000`.
 */
export const SITE_ADDRESS_ENV = "ROOT_URL";

export type SiteAddressReading =
  { address: string; problem?: undefined } | { problem: string };

/** Whether an address opens on this network alone, for nobody it is sent to. */
export function onlyOnThisNetwork({ href, hostname }: URL): boolean {
  return (
    isPrivateHost(href) ||
    !hostname.includes(".") ||
    /\.(?:local|lan|home|internal|test|localhost)$/.test(hostname)
  );
}

/** What someone typed, as an address the public can open, or why it isn't. */
export function readSiteAddress(text: string): SiteAddressReading {
  const typed = text.trim();
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(typed)
    ? typed
    : `https://${typed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return { problem: `“${typed}” is not a web address.` };
  }
  if (onlyOnThisNetwork(url)) {
    return {
      problem: `“${typed}” only works on this network. Use the address visitors open.`,
    };
  }
  if (url.protocol !== "https:") {
    return { problem: "The site address must start with https://." };
  }
  if (url.pathname !== "/" || url.search || url.hash || url.username) {
    return {
      problem: "Use the site’s address alone, with nothing after the name.",
    };
  }
  return { address: url.origin };
}

/** The baked-in address, with no slash at its end; none when unset or bad. */
export function siteAddress(): string | undefined {
  const baked = process.env[SITE_ADDRESS_ENV];
  if (!baked) return undefined;
  const reading = readSiteAddress(baked);
  return reading.problem === undefined ? reading.address : undefined;
}

/** Stops a public build whose address nobody else could open. */
export function requireUsableSiteAddress(): void {
  const baked = process.env[SITE_ADDRESS_ENV];
  if (!baked) return;
  const { problem } = readSiteAddress(baked);
  if (problem) throw new Error(`${SITE_ADDRESS_ENV}: ${problem}`);
}

/**
 * A site path made absolute, and an absolute URL passed through. With no
 * address known the path stays as it is: a crawler reads it against the page.
 */
export function absoluteUrl(path: string): string {
  return /^https?:\/\//.test(path) ? path : (siteAddress() ?? "") + path;
}
