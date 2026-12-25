/**
 * The address a page saved with the "Save recipe" bookmark is credited to.
 *
 * The person was signed in, or followed a link from their mail, so the
 * address bar can hold what is theirs — a gift or sign-in token, their
 * email — and a recipe's source is shown on the public site. The page's own
 * canonical address wins when it is on the same site; either way the
 * fragment, any user name and password, and the query's private and
 * tracking parts go.
 */

/** Query names that hold a secret, a person or a campaign, never a page. */
const PRIVATE_QUERY =
  /^(utm_.*|mc_.*|_hs.*|fbclid|gclid|dclid|msclkid|igshid|ref|referrer|source|r|s)$|token|secret|session|passw|passcode|signature|\bsig\b|auth|email|e-mail|user|member|account|gift|unlocked|jwt|nonce|\bkey\b|api_?key|access|code$|^sid$|^uid$|^hash$/i;

function siteOf(url: URL): string {
  return url.hostname.toLowerCase().replace(/^www\./, "");
}

function webUrl(raw: string | undefined): URL | undefined {
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    return url.protocol === "http:" || url.protocol === "https:"
      ? url
      : undefined;
  } catch {
    return undefined;
  }
}

/** The address to keep, or nothing when `raw` is no web page's. */
export function clipAddress(
  raw: string,
  canonical?: string,
): string | undefined {
  const page = webUrl(raw);
  if (!page) return undefined;
  const own = webUrl(canonical);
  /* A canonical that is the site's front page is a site's mistake. */
  const named =
    own &&
    siteOf(own) === siteOf(page) &&
    (own.pathname !== "/" || own.search !== "" || page.pathname === "/")
      ? own
      : page;
  named.hash = "";
  named.username = "";
  named.password = "";
  for (const name of [...named.searchParams.keys()]) {
    if (PRIVATE_QUERY.test(name)) named.searchParams.delete(name);
  }
  return named.href;
}
